# 画板 · Excalidraw 自部署

自己部署的 Excalidraw 画板，托管在 GitHub Pages，完全免费、数据只存自己浏览器。

在线使用：https://code-chenxi.github.io/excalidraw-board/

## 功能

- 全屏画板，中文界面，深浅主题可切（顶栏按钮，默认跟随系统）
- 场景自动保存到浏览器 localStorage，刷新不丢
- 导出用画板自带菜单（左上角）：PNG、SVG、`.excalidraw` 源文件，也可导入
  `.excalidraw` 继续编辑；导出 PNG 可选嵌场景数据，拖回画板能再改
- 标题栏只留深色切换；字体功能在左侧原生属性面板里
  （选中元素或用绘图/文字工具时出现）；颜色用原生面板（自带十六进制值）
- 选字体只用原生字体选择器（左侧不重复列字体）；原生字体区只留紧凑
  「上传字体」入口：上传 ttf/otf/woff/woff2 后字体出现在原生选择器
  Available fonts 里可选，存 IndexedDB 刷新还在，
  删除入口是上传区下方已上传字体小标签的删除按钮
- 原生「字体大小」区：S/M/L/XL 旁有数字输入（8–200px），与高亮同步

上传字体导出限制：PNG 导出走画布渲染，能带上上传字体；SVG 导出只引用
字体名、不内嵌字体文件，换台没装该字体的机器打开会回退默认字体。

## 字体：英文数字与中文两套

- 英文数字：**JetBrains Mono**
- 中文汉字：**Maple Mono NF CN unhinted**（Maple Mono CN）

字体选择器里默认字体显示真名「JetBrains Mono + Maple Mono CN」。

实现方式（源码层，不是 CSS 遮盖）：

1. `scripts/patch-native-panel.py`（npm postinstall 自动跑）：改包内
   `changeFontFamily` / `changeFontSize` 两个
   PanelComponent 的渲染树，分别注入 `data-board-slot="font|size"`
   锚点；应用层用 React Portal 把字体/字号控件渲染进原生左侧面板。
   颜色不注入锚点，保持原生描边区原样。
   补丁幂等，预期代码出现次数不对会报错。
2. `scripts/patch-font-names.py`（npm postinstall 自动跑）：改
   `@excalidraw/excalidraw` 包内字体注册表——`Excalifont:5` 改名为
   `"JetBrains Mono + Maple Mono CN":5`（id 不变，旧场景兼容）、
   中文回退家族 `Xiaolai` 改名 `Maple Mono CN` 并更新 metrics、
   font 字符串加引号（新名含 `+`）、选择器显示名去引号、
   `ea()` 注入 `window.__boardCustomFonts` 查询支持上传字体，并暴露
   `__boardRegisterCustomFont` / `__boardUnregisterCustomFont`
   把上传字体写进包内字体注册表，原生选择器直接读这张表。
   补丁幂等，找不到预期代码会报错，避免包升级后静默失效。
3. `scripts/build-fonts.py`：把包内字体拷到
   `public/excalidraw-assets-v2/fonts/` 自托管（v2 路径防浏览器旧缓存），
   按每个分片的 unicode-range 子集化替换文件内容：
   Excalifont 7 个分片 → JetBrains Mono，Xiaolai 209 个分片 → Maple Mono CN。
   Maple 从官方 GitHub `subframe7536/maple-font` v7.9 发布包
   `MapleMono-NF-CN-unhinted.zip` 下载并校验 sha256，只取 Regular。
   脚本断言两个家族每个分片都被替换（此前变量名含 `$` 的 4 个中文分片
   被解析漏掉，「标」等字仍是原字体，已修复）。
   Maple 未覆盖的生僻字分片为空，浏览器回退系统字体。
   界面中文字体同样是 Maple Mono CN（GB2312 子集自托管）。

两套字体均为 OFL 许可：JetBrains Mono 许可在 `src/assets/fonts/OFL.txt`，
Maple Mono 为 OFL-1.1（发布包内 LICENSE.txt）。

## 本地运行

```bash
npm install            # postinstall 自动打字体真名与原生面板锚点补丁
pip install fonttools brotli
python3 scripts/build-fonts.py # 生成自托管字体分片（首次下载 Maple 发布包）
npm run dev
```

构建：`npm run build`（产物在 `dist/`）。

## 部署

推到 `main` 分支后 GitHub Actions 自动构建并部署到 GitHub Pages
（`.github/workflows/deploy.yml`），构建时同样先跑字体子集化脚本，
Maple 发布包走 Actions 缓存。

## 说明

- 基于官方 `@excalidraw/excalidraw` React 包集成，未 fork 官方仓库
- Excalidraw 本体 MIT 许可；本仓库代码同样 MIT
- 没有协作/云同步功能，换设备请导出 `.excalidraw` 文件带走
