import { useEffect, useRef, useState } from "react";
import {
  Excalidraw,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "@fontsource/noto-sans-sc/400.css";
import "./fonts.css";

// 画布字体自托管：英文数字 JetBrains Mono、中文 Noto Sans SC
// （分片文件由 scripts/build-fonts.py 生成，见 README）
window.EXCALIDRAW_ASSET_PATH = `${import.meta.env.BASE_URL}excalidraw-assets/`;

const STORAGE_KEY = "excalidraw-board-scene";
const THEME_KEY = "excalidraw-board-theme";

function loadInitialData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* 忽略损坏的本地数据 */
  }
  // 首次打开放一行示例字，方便确认中英两套字体
  return {
    elements: convertToExcalidrawElements([
      {
        type: "text",
        x: 120,
        y: 120,
        text: "Hello Excalidraw 123\n中文标注 ABC 456\n汉字 Noto / 英文 Mono",
        fontSize: 28,
      },
    ]),
    appState: { viewBackgroundColor: "#ffffff" },
  };
}

export default function App() {
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem(THEME_KEY) ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"),
  );
  const saveTimer = useRef(null);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const onChange = (elements, appState, files) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            elements,
            appState: { viewBackgroundColor: appState.viewBackgroundColor },
            files,
          }),
        );
      } catch {
        /* 超出 localStorage 配额时静默放弃自动保存 */
      }
    }, 500);
  };

  return (
    <div className="app">
      <header className="topbar">
        <span className="title">画板</span>
        <button
          className="theme-toggle"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          {theme === "dark" ? "浅色" : "深色"}
        </button>
      </header>
      <main className="board">
        <Excalidraw
          langCode="zh-CN"
          theme={theme}
          initialData={loadInitialData()}
          onChange={onChange}
        />
      </main>
    </div>
  );
}
