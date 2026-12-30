#!/usr/bin/env python3
"""构建期补丁：给包内原生左侧面板的 PanelComponent 注入挂载锚点。

颜色/字体/字号数字输入不再放应用标题栏，而是进 Excalidraw 原生
左侧属性面板。包不暴露面板扩展点，本补丁在 npm ci 后（postinstall）
改 dist/prod/index.js 里三个 PanelComponent 的渲染树：
  1. changeStrokeColor（描边区）末尾加 data-board-slot="color"
  2. changeFontFamily（字体区）末尾加 data-board-slot="font"
  3. changeFontSize（字体大小区，S/M/L/XL 旁）加 data-board-slot="size"
应用层用 React Portal 把真实控件渲染进这些锚点（不是 DOM 遮盖：
锚点是原生组件渲染树的一部分，随面板挂载/卸载）。
幂等：锚点已存在则跳过；预期代码找不到或锚点数量不对直接报错，
避免包升级后静默失效。
"""
import glob
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "node_modules/@excalidraw/excalidraw/dist/prod")
INDEX = os.path.join(DIST, "index.js")


def anchor(slot):
    return f'ae("div",{{"data-board-slot":"{slot}",className:"board-native-slot"}})'


# (旧代码, 新代码, 锚点名)；旧代码在 index.js 中必须恰好出现一次
REPLACEMENTS = [
    (
        'onChange:n=>t({currentItemStrokeColor:n}),elements:e,appState:o,'
        'updateData:t})]})}),H2=',
        'onChange:n=>t({currentItemStrokeColor:n}),elements:e,appState:o,'
        'updateData:t}),' + anchor("color") + ']})}),H2=',
        "color",
    ),
    (
        'onChange:n=>t(n)})]})}),Up=D({name:"decreaseFontSize"',
        'onChange:n=>t(n)}),' + anchor("size") + ']})}),'
        'Up=D({name:"decreaseFontSize"',
        "size",
    ),
    (
        's.current?r({...a,...d}):l(d),n.current.clear()}}})]})}}),$2=',
        's.current?r({...a,...d}):l(d),n.current.clear()}}}),'
        + anchor("font") + ']})}}),$2=',
        "font",
    ),
]


def main():
    if not os.path.isfile(INDEX):
        print("未找到 @excalidraw/excalidraw，跳过原生面板补丁")
        return
    s = open(INDEX, encoding="utf-8").read()
    orig = s
    for old, new, slot in REPLACEMENTS:
        marker = f'"data-board-slot":"{slot}"'
        if marker in s:
            continue  # 已补丁，幂等跳过
        count = s.count(old)
        if count != 1:
            sys.exit(
                f"原生面板补丁失败：{slot} 锚点预期代码出现 {count} 次"
                "（应为 1 次，包版本可能已变）")
        s = s.replace(old, new)
    if s != orig:
        open(INDEX, "w", encoding="utf-8").write(s)
        print("已补丁 index.js（原生面板锚点）")
    # 校验：三个锚点各恰好一个，且不在其他 chunk 重复
    joined = "".join(
        open(js, encoding="utf-8").read()
        for js in glob.glob(os.path.join(DIST, "*.js")))
    for _, _, slot in REPLACEMENTS:
        count = joined.count(f'"data-board-slot":"{slot}"')
        if count != 1:
            sys.exit(f"原生面板补丁校验失败：{slot} 锚点数量 {count}（应为 1）")
    print("原生面板锚点补丁完成（color/font/size 各 1 个）")


if __name__ == "__main__":
    main()
