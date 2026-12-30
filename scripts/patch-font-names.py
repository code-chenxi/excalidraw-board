#!/usr/bin/env python3
"""构建期补丁：改 @excalidraw/excalidraw 包内字体注册表（源码层改真名）。

包不暴露字体覆盖点，显示名来自内部注册表：
  Ie = {Virgil:1, ..., Excalifont:5, Nunito:6, ...}   # id -> 显示名
  Mn = "Xiaolai"                                       # 中文回退家族
  ea({fontFamily}) 按 id 反查 Ie 得到画布 font 字符串
本补丁在 npm ci 后（postinstall）改 dist/prod 的 JS：
  1. Excalifont:5 -> "JetBrains Mono + Maple Mono CN":5（id 不变，旧场景兼容）
  2. Ie.Excalifont / Kr.Excalifont -> Ie["JetBrains Mono + Maple Mono CN"]
  3. n("Excalifont", ...) 注册调用改新名
  4. Mn="Xiaolai" -> Mn="Maple Mono CN"，Un.Xiaolai -> Un[Mn]
  5. 中文回退 metrics 改 Maple 实际值（asc 1020 / desc -300）
  6. ea() 注入 window.__boardCustomFonts 查询，支持上传自定义字体
     （应用层注册 FontFace 并把 id->family 写进该全局表）
  7. 暴露 window.__boardRegisterCustomFont / __boardUnregisterCustomFont：
     把上传字体写进包内字体注册表（ne.registered），原生字体选择器
     的 Available fonts 直接读这张表，上传字体因此出现在原生选择器里，
     不再需要左侧自定义字体列表。metadata.local=true 表示字体已由
     应用层 document.fonts 注册，包不再重复加载、SVG 导出不内嵌。
幂等：已补丁则跳过；找不到预期代码直接报错，避免包升级后静默失效。
"""
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "node_modules/@excalidraw/excalidraw/dist/prod")
NEW = "JetBrains Mono + Maple Mono CN"

REPLACEMENTS = [
    ('Mn="Xiaolai"', 'Mn="Maple Mono CN"'),
    ("Excalifont:5", f'"{NEW}":5'),
    ("Ie.Excalifont", f'Ie["{NEW}"]'),
    ("Kr.Excalifont", f'Kr["{NEW}"]'),
    ('n("Excalifont",', f'n("{NEW}",'),
    ("Un.Xiaolai", "Un[Mn]"),
    # 中文回退 metrics：Xiaolai 880/-144 -> Maple 1020/-300
    ("ascender:880,descender:-144", "ascender:1020,descender:-300"),
    # 新名含 + 号，font 字符串里必须加引号否则 FontFaceSet 解析失败
    ("return`${t}${bo(n)", 'return`"${t}"${bo(n)'),
    # 选择器显示名去掉 FontFace.family 序列化带的引号
    ('text:M[0]?.fontFace?.family??"Unknown"',
     'text:(M[0]?.fontFace?.family??"Unknown").replace(/^"|"$/g,"")'),
    # 自定义字体注入点：ea 反查前先查全局表（family 可能含空格，必须加引号）
    (
        "ea=({fontFamily:e})=>{for(let[t,n]of Object.entries(Ie))",
        "ea=({fontFamily:e})=>{let _c=typeof window!==\"undefined\""
        "&&window.__boardCustomFonts&&window.__boardCustomFonts[e];"
        "if(_c)return '\"'+_c+'\", Maple Mono CN, Segoe UI Emoji';"
        "for(let[t,n]of Object.entries(Ie))",
    ),
    # 上传字体注册进包内字体注册表，原生选择器 Available fonts 直接读它。
    # ne 是 Fonts 类，registered 是 Map<id,{metadata,fontFaces}>，
    # 选择器显示名取 fontFaces[0].fontFace.family。
    (
        "var Nn=ne,Go=",
        "var Nn=ne;"
        "if(typeof window!==\"undefined\"){"
        "window.__boardRegisterCustomFont=(id,face)=>{"
        "ne.registered.set(id,{metadata:{local:!0,metrics:"
        "{unitsPerEm:1e3,ascender:886,descender:-374,lineHeight:1.25}},"
        "fontFaces:[{fontFace:face,urls:[]}]});};"
        "window.__boardUnregisterCustomFont=(id)=>{ne.registered.delete(id);};}"
        "var Go=",
    ),
]


def main():
    if not os.path.isdir(DIST):
        print("未找到 @excalidraw/excalidraw，跳过补丁")
        return
    total = 0
    for js in glob.glob(os.path.join(DIST, "*.js")):
        s = open(js, encoding="utf-8").read()
        orig = s
        for old, new in REPLACEMENTS:
            if old in s:
                total += s.count(old)
                s = s.replace(old, new)
        if s != orig:
            open(js, "w", encoding="utf-8").write(s)
            print(f"已补丁 {os.path.basename(js)}")
    # 校验：注册表里必须是新名，且不再有旧显示名定义
    joined = "".join(
        open(js, encoding="utf-8").read()
        for js in glob.glob(os.path.join(DIST, "*.js")))
    if f'"{NEW}":5' not in joined or 'Mn="Maple Mono CN"' not in joined:
        sys.exit("补丁校验失败：字体注册表未改成真名（包版本可能已变）")
    if "Excalifont:5" in joined or 'Mn="Xiaolai"' in joined:
        sys.exit("补丁校验失败：仍有旧字体名定义残留")
    if "__boardRegisterCustomFont" not in joined:
        sys.exit("补丁校验失败：上传字体注册注入点缺失")
    print(f"字体真名补丁完成（本次替换 {total} 处，0 表示此前已补丁）")


if __name__ == "__main__":
    main()
