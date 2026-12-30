#!/usr/bin/env python3
"""自托管 Excalidraw 画布字体，并把默认字体换成两套自定义字体。

原理：@excalidraw/excalidraw 通过 window.EXCALIDRAW_ASSET_PATH 加载
fonts/<家族>/<分片>.woff2，英文走 Excalifont 分片、中文走 Xiaolai 分片，
每个分片带 unicode-range。本脚本把包内全部字体拷到
public/excalidraw-assets/fonts/ 自托管，再按每个分片的 unicode-range
重新子集化替换文件内容：
  - Excalifont 分片 -> JetBrains Mono（英文数字）
  - Xiaolai 分片    -> Noto Sans SC（中文）
这样画布显示和导出 PNG/SVG 内嵌的都是这两套字体，文件名不变。
"""
import glob
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache-fonts")
OUT = os.path.join(ROOT, "public", "excalidraw-assets", "fonts")
NOTO_URL = "https://github.com/google/fonts/raw/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf"
JETBRAINS = os.path.join(ROOT, "src", "assets", "fonts", "jetbrains-mono-400.woff2")


def ensure_noto():
    os.makedirs(CACHE, exist_ok=True)
    var = os.path.join(CACHE, "NotoSansSC-var.ttf")
    inst = os.path.join(CACHE, "NotoSansSC-400.ttf")
    if not os.path.exists(var):
        print("下载 Noto Sans SC 可变字体…")
        urllib.request.urlretrieve(NOTO_URL, var)
    if not os.path.exists(inst):
        print("实例化 wght=400…")
        subprocess.run(
            [sys.executable, "-m", "fontTools.varLib.instancer", var,
             "wght=400", "-o", inst],
            check=True, capture_output=True)
    return inst


def parse_chunks():
    """从包的 JS 里解析每个字体分片文件与其 unicode-range。"""
    entries = []
    for js in glob.glob(os.path.join(
            ROOT, "node_modules/@excalidraw/excalidraw/dist/prod/*.js")):
        s = open(js, encoding="utf-8").read()
        vars_ = dict(re.findall(r'var (\w+)="(\./fonts/[^"]+)"', s))
        for var, rng in re.findall(
                r'\{uri:(\w+),descriptors:\{unicodeRange:"([^"]+)"', s):
            uri = vars_.get(var)
            if uri:
                entries.append((uri, rng))
    return entries


def subset_one(job):
    src, unicodes, dest = job
    subprocess.run(
        [sys.executable, "-m", "fontTools.subset", src,
         f"--unicodes={unicodes}", "--flavor=woff2",
         f"--output-file={dest}", "--layout-features=*"],
        check=True, capture_output=True)
    return dest


def main():
    noto = ensure_noto()
    src_fonts = os.path.join(
        ROOT, "node_modules/@excalidraw/excalidraw/dist/prod/fonts")
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(src_fonts, OUT)

    jobs = []
    for uri, rng in parse_chunks():
        rel = uri.removeprefix("./fonts/")
        family = rel.split("/")[0]
        if family == "Excalifont":
            jobs.append((JETBRAINS, rng, os.path.join(OUT, rel)))
        elif family == "Xiaolai":
            jobs.append((noto, rng, os.path.join(OUT, rel)))
    print(f"子集化替换 {len(jobs)} 个分片（Excalifont→JetBrains Mono，"
          f"Xiaolai→Noto Sans SC）…")
    with Pool(8) as pool:
        pool.map(subset_one, jobs)
    total = sum(os.path.getsize(os.path.join(d, f))
                for d, _, fs in os.walk(OUT) for f in fs)
    print(f"完成：{OUT} 共 {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
