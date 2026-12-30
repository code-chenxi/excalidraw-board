# 画板 · Excalidraw 自部署

自己部署的 Excalidraw 画板，托管在 GitHub Pages，完全免费、数据只存自己浏览器。

在线使用：https://code-chenxi.github.io/excalidraw-board/

## 功能

- 全屏画板，中文界面，深浅主题可切（顶栏按钮，默认跟随系统）
- 场景自动保存到浏览器 localStorage，刷新不丢
- 导出用画板自带菜单（左上角）：PNG、SVG、`.excalidraw` 源文件，也可导入
  `.excalidraw` 继续编辑；导出 PNG 可选嵌场景数据，拖回画板能再改

## 字体：英文数字与中文两套

- 英文数字：**JetBrains Mono**
- 中文汉字：**Noto Sans SC**

实现方式：Excalidraw 画布英文走 Excalifont 字体分片、中文走 Xiaolai
分片，每个分片带 unicode-range。`scripts/build-fonts.py` 把包内字体拷到
`public/excalidraw-assets/fonts/` 自托管（不依赖境外 CDN），再按每个
分片的 unicode-range 用 JetBrains Mono / Noto Sans SC 重新子集化替换
文件内容，文件名不变。所以画布显示和导出 PNG/SVG 内嵌的都是这两套字体。
界面字体同样是这两套（`src/fonts.css` 用 unicode-range 分开拉丁与汉字）。

两套字体均为 OFL 许可：JetBrains Mono 许可在 `src/assets/fonts/OFL.txt`，
Noto Sans SC 构建时从 Google Fonts 官方仓库下载。

## 本地运行

```bash
npm install
pip install fonttools brotli   # 字体子集化用
python3 scripts/build-fonts.py # 生成自托管字体分片（首次会下载 Noto Sans SC）
npm run dev
```

构建：`npm run build`（产物在 `dist/`）。

## 部署

推到 `main` 分支后 GitHub Actions 自动构建并部署到 GitHub Pages
（`.github/workflows/deploy.yml`），构建时同样先跑字体子集化脚本。

## 说明

- 基于官方 `@excalidraw/excalidraw` React 包集成，未 fork 官方仓库
- Excalidraw 本体 MIT 许可；本仓库代码同样 MIT
- 没有协作/云同步功能，换设备请导出 `.excalidraw` 文件带走
