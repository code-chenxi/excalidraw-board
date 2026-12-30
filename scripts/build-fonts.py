#!/usr/bin/env python3
"""自托管 Excalidraw 画布字体，并把默认字体换成两套自定义字体。

原理：@excalidraw/excalidraw 通过 window.EXCALIDRAW_ASSET_PATH 加载
fonts/<家族>/<分片>.woff2，英文走 Excalifont 分片、中文走 Xiaolai 分片，
每个分片带 unicode-range。本脚本把包内全部字体拷到
public/excalidraw-assets-v2/fonts/ 自托管（v2 路径防浏览器旧缓存），
再按每个分片的 unicode-range 重新子集化替换文件内容：
  - Excalifont 分片 -> JetBrains Mono（英文数字）
  - Xiaolai 分片    -> Maple Mono NF CN unhinted（中文）
显示名由 scripts/patch-font-names.py 在包源码层改注册表。
另外生成界面用 Maple Mono CN 子集 src/assets/fonts/maple-ui.woff2。
"""
import glob
import hashlib
import os
import re
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache-fonts")
OUT = os.path.join(ROOT, "public", "excalidraw-assets-v2", "fonts")
MAPLE_VERSION = "v7.9"
MAPLE_ZIP = "MapleMono-NF-CN-unhinted.zip"
MAPLE_URL = (
    "https://github.com/subframe7536/maple-font/releases/download/"
    f"{MAPLE_VERSION}/{MAPLE_ZIP}"
)
MAPLE_SHA256 = (
    "ab88522932cf4015dffeaef6dedc59a22a5fefecdcc6e583d9fcd997da5b7cac"
)
JETBRAINS = os.path.join(ROOT, "src", "assets", "fonts", "jetbrains-mono-400.woff2")


def ensure_maple():
    os.makedirs(CACHE, exist_ok=True)
    ttf = os.path.join(CACHE, "MapleMono-NF-CN-Regular.ttf")
    if os.path.exists(ttf):
        return ttf
    zpath = os.path.join(CACHE, MAPLE_ZIP)
    if not os.path.exists(zpath):
        print(f"下载 Maple Mono NF CN unhinted {MAPLE_VERSION}（官方发布包）…")
        urllib.request.urlretrieve(MAPLE_URL, zpath)
    digest = hashlib.sha256(open(zpath, "rb").read()).hexdigest()
    if digest != MAPLE_SHA256:
        raise SystemExit(f"Maple 发布包 sha256 不符：{digest}")
    with zipfile.ZipFile(zpath) as z:
        z.extract("MapleMono-NF-CN-Regular.ttf", CACHE)
        z.extract("LICENSE.txt", CACHE)
    return ttf


def parse_chunks():
    """从包的 JS 里解析每个字体分片文件与其 unicode-range。

    注意变量名可能含 $（如 $f），正则必须包含，否则会漏掉分片
    （此前漏了 4 个中文分片，「标」等字仍是原 Xiaolai）。
    """
    entries = []
    for js in glob.glob(os.path.join(
            ROOT, "node_modules/@excalidraw/excalidraw/dist/prod/*.js")):
        s = open(js, encoding="utf-8").read()
        vars_ = dict(re.findall(r'var ([\w$]+)="(\./fonts/[^"]+)"', s))
        for var, rng in re.findall(
                r'\{uri:([\w$]+),descriptors:\{unicodeRange:"([^"]+)"', s):
            uri = vars_.get(var)
            if uri:
                entries.append((uri, rng))
    return entries


def subset_one(job):
    src, unicodes, dest = job
    # brotli 默认质量 11 极慢，降到 5（体积略大，构建快一个数量级）
    code = (
        "import brotli,sys;"
        "_c=brotli.compress;"
        "brotli.compress=lambda d,**k:_c(d,quality=5,**k);"
        "from fontTools.subset import main;main(sys.argv[1:])"
    )
    subprocess.run(
        [sys.executable, "-c", code, src,
         f"--unicodes={unicodes}", "--flavor=woff2",
         f"--output-file={dest}", "--layout-features=*"],
        check=True, capture_output=True)
    return dest


def build_ui_subset(maple):
    """界面字体子集：GB2312 全部汉字 + ASCII + 常用标点。"""
    chars = set(chr(c) for c in range(0x20, 0x7F))
    chars.update("，。！？、；：「」『』（）《》〈〉【】—…·～")
    for hi in range(0xA1, 0xF8):
        for lo in range(0xA1, 0xFF):
            try:
                chars.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    unicodes = ",".join(f"U+{ord(c):04X}" for c in sorted(chars))
    dest = os.path.join(ROOT, "src", "assets", "fonts", "maple-ui.woff2")
    subset_one((maple, unicodes, dest))
    print(f"界面字体子集 {dest} {os.path.getsize(dest) / 1e6:.2f} MB")


def main():
    maple = ensure_maple()
    src_fonts = os.path.join(
        ROOT, "node_modules/@excalidraw/excalidraw/dist/prod/fonts")
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(src_fonts, OUT)
    old = os.path.join(ROOT, "public", "excalidraw-assets")
    if os.path.exists(old):
        shutil.rmtree(old)

    jobs = []
    for uri, rng in parse_chunks():
        rel = uri.removeprefix("./fonts/")
        family = rel.split("/")[0]
        if family == "Excalifont":
            jobs.append((JETBRAINS, rng, os.path.join(OUT, rel)))
        elif family == "Xiaolai":
            jobs.append((maple, rng, os.path.join(OUT, rel)))
    en = sum(1 for j in jobs if j[0] == JETBRAINS)
    zh = len(jobs) - en
    for family, expect in (("Excalifont", en), ("Xiaolai", zh)):
        files = glob.glob(os.path.join(OUT, family, "*.woff2"))
        if len(files) != expect:
            raise SystemExit(
                f"{family} 分片文件 {len(files)} 个，只解析到 {expect} 个，"
                "有漏换，终止构建")
    # 先把 Maple 预子集到中文分片并集，后续每片从小字体切，快很多
    union = ",".join(sorted({r for uri, r in parse_chunks()
                             if uri.startswith("./fonts/Xiaolai/")}))
    maple_small = os.path.join(CACHE, "MapleMono-CN-union.ttf")
    subprocess.run(
        [sys.executable, "-m", "fontTools.subset", maple,
         f"--unicodes={union}", f"--output-file={maple_small}",
         "--layout-features=*"], check=True, capture_output=True)
    jobs = [(maple_small if src == maple else src, rng, dest)
            for src, rng, dest in jobs]
    print(f"子集化替换 {len(jobs)} 个分片（Excalifont {en}→JetBrains Mono，"
          f"Xiaolai {zh}→Maple Mono CN）…")
    with Pool(4) as pool:
        pool.map(subset_one, jobs)
    build_ui_subset(maple)
    total = sum(os.path.getsize(os.path.join(d, f))
                for d, _, fs in os.walk(OUT) for f in fs)
    print(f"完成：{OUT} 共 {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
