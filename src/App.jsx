import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Excalidraw,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import "./fonts.css";

// 画布字体自托管 v2 路径（防旧缓存）：英文 JetBrains Mono、中文 Maple Mono CN
// 分片由 scripts/build-fonts.py 生成，显示名由 scripts/patch-font-names.py
// 在包源码注册表层改真名。
window.EXCALIDRAW_ASSET_PATH = `${import.meta.env.BASE_URL}excalidraw-assets-v2/`;
// 上传字体 id -> FontFace family，包内 ea() 补丁会查这张表
window.__boardCustomFonts = window.__boardCustomFonts || {};
// 字体/字号控件渲染进原生左侧面板：锚点由
// scripts/patch-native-panel.py 注入包内 PanelComponent 渲染树，
// 应用层用 React Portal 把控件挂进锚点。颜色用原生面板，不再自定义。

const STORAGE_KEY = "excalidraw-board-scene";
const THEME_KEY = "excalidraw-board-theme";

function loadInitialData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* 忽略损坏的本地数据 */
  }
  return {
    elements: convertToExcalidrawElements([
      {
        type: "text",
        x: 120,
        y: 120,
        text: "Hello 123 中文标注 FastAPI\n英文 JetBrains Mono / 中文 Maple Mono CN",
        fontSize: 28,
      },
      {
        type: "rectangle",
        x: 120,
        y: 240,
        width: 220,
        height: 110,
        strokeColor: "#1971c2",
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
      },
    ]),
    appState: { viewBackgroundColor: "#ffffff" },
  };
}

/* ---------- IndexedDB：上传字体持久化 ---------- */
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("excalidraw-board", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("fonts", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbAll() {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("fonts").objectStore("fonts").getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(rec) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("fonts", "readwrite");
    tx.objectStore("fonts").put(rec);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function idbDelete(id) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("fonts", "readwrite");
    tx.objectStore("fonts").delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

const FONT_CSS = {
  5: '"JetBrains Mono + Maple Mono CN", "Maple Mono CN"',
  6: "Nunito",
  7: '"Lilita One"',
  8: '"Comic Shanns"',
};
function measureTextElement(el) {
  const family = FONT_CSS[el.fontFamily] ||
    window.__boardCustomFonts[el.fontFamily] || "sans-serif";
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.font = `${el.fontSize}px ${family}`;
  const lines = (el.text || "").split("\n");
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
  return { ...el, width, height: lines.length * el.fontSize * 1.25, lineHeight: 1.25 };
}


const Icon = ({ d, fill }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"}
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  upload: "M12 16V4 M6 10l6-6 6 6 M4 20h16",
};

export default function App() {
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem(THEME_KEY) ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  );
  const [slots, setSlots] = useState({}); // 原生面板锚点 {font,size}
  const [customFonts, setCustomFonts] = useState([]);
  const [currentFontId, setCurrentFontId] = useState(5);
  const [fontSize, setFontSize] = useState(20);
  const [sizeInput, setSizeInput] = useState("20");
  const apiRef = useRef(null);
  const saveTimer = useRef(null);
  const faceRefs = useRef(new Map());

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // 原生左侧面板随选中元素/工具挂载卸载，锚点出现/消失时同步 Portal 目标
  useEffect(() => {
    const scan = () => {
      const next = {};
      document.querySelectorAll("[data-board-slot]").forEach((el) => {
        next[el.dataset.boardSlot] = el;
      });
      setSlots((prev) => {
        const keys = ["font", "size"];
        return keys.every((k) => prev[k] === next[k]) ? prev : next;
      });
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const registerFont = async (rec) => {
    const buf = await rec.blob.arrayBuffer();
    // FontFace family 用显示名：原生选择器显示名取 fontFace.family
    const family = rec.name.replace(/["\\]/g, "").trim() || `BoardCustom${rec.id}`;
    const face = new FontFace(family, buf);
    await face.load();
    document.fonts.add(face);
    faceRefs.current.set(rec.id, face);
    window.__boardCustomFonts[rec.id] = family;
    // 写进包内字体注册表，出现在原生选择器 Available fonts
    window.__boardRegisterCustomFont?.(rec.id, face);
    return family;
  };

  useEffect(() => {
    (async () => {
      try {
        const recs = await idbAll();
        for (const rec of recs) {
          try { await registerFont(rec); } catch { /* 坏字体跳过 */ }
        }
        setCustomFonts(recs.map(({ id, name }) => ({ id, name })));
      } catch { /* IndexedDB 不可用时静默 */ }
    })();
  }, []);

  const onChange = (elements, appState, files) => {
    if (appState.currentItemFontFamily != null &&
        appState.currentItemFontFamily !== currentFontId) {
      setCurrentFontId(appState.currentItemFontFamily);
    }
    if (appState.currentItemFontSize != null &&
        appState.currentItemFontSize !== fontSize) {
      setFontSize(appState.currentItemFontSize);
      setSizeInput(String(appState.currentItemFontSize));
    }
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          elements,
          appState: { viewBackgroundColor: appState.viewBackgroundColor },
          files,
        }));
      } catch { /* 超配额静默 */ }
    }, 500);
  };

  const selectedIds = () => {
    const st = apiRef.current?.getAppState();
    return new Set(Object.keys(st?.selectedElementIds || {}).filter(
      (id) => st.selectedElementIds[id]));
  };

  const applyFont = (id) => {
    const api = apiRef.current;
    if (!api) return;
    const ids = selectedIds();
    const elements = api.getSceneElements().map((el) =>
      ids.has(el.id) && el.type === "text"
        ? measureTextElement({ ...el, fontFamily: id, version: el.version + 1 }) : el);
    api.updateScene({ elements, appState: { currentItemFontFamily: id } });
    setCurrentFontId(id);
  };

  const applySize = (size) => {
    const v = Math.min(200, Math.max(8, Math.round(size)));
    const api = apiRef.current;
    if (!api || Number.isNaN(v)) return;
    const ids = selectedIds();
    const elements = api.getSceneElements().map((el) =>
      ids.has(el.id) && el.type === "text"
        ? measureTextElement({ ...el, fontSize: v, version: el.version + 1 }) : el);
    api.updateScene({ elements, appState: { currentItemFontSize: v } });
    setFontSize(v);
    setSizeInput(String(v));
  };

  const onUploadFont = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.(ttf|otf|woff|woff2)$/i.test(file.name)) {
      alert("只支持 ttf / otf / woff / woff2 字体文件");
      return;
    }
    const id = 1000 + Math.floor(Math.random() * 900000);
    const name = file.name.replace(/\.(ttf|otf|woff|woff2)$/i, "");
    const rec = { id, name, blob: file };
    try {
      await registerFont(rec);
    } catch {
      alert("这个字体文件读不出来，换一个试试");
      return;
    }
    await idbPut(rec);
    setCustomFonts((prev) => [...prev, { id, name }]);
    applyFont(id);
  };

  const deleteCustomFont = async (font) => {
    await idbDelete(font.id);
    const face = faceRefs.current.get(font.id);
    if (face) document.fonts.delete(face);
    delete window.__boardCustomFonts[font.id];
    window.__boardUnregisterCustomFont?.(font.id);
    setCustomFonts((prev) => prev.filter((f) => f.id !== font.id));
    if (currentFontId === font.id) applyFont(5);
  };

  const stopKeys = (e) => e.stopPropagation();

  // 选字体只用原生选择器；左侧只留紧凑上传入口 + 已上传字体删除小字
  const fontControls = (
    <div className="native-controls font-controls">
      <label className="font-upload" title="上传 ttf / otf / woff / woff2，存浏览器刷新还在；上传后在原生字体选择器里选；导出 PNG 能带上，SVG 只引用字体名">
        <Icon d={ICONS.upload} /> 上传字体
        <input type="file" accept=".ttf,.otf,.woff,.woff2" hidden
          onChange={onUploadFont} />
      </label>
      {customFonts.length > 0 && (
        <div className="uploaded-fonts">
          {customFonts.map((f) => (
            <span key={f.id} className="uploaded-font" title={f.name}>
              <span className="uploaded-font-name">{f.name}</span>
              <button type="button" className="uploaded-font-delete"
                title={`删除上传字体 ${f.name}`} aria-label={`删除上传字体 ${f.name}`}
                onClick={() => deleteCustomFont(f)}>
                <Icon d={ICONS.trash} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );

  const sizeControls = (
    <div className="native-controls size-controls">
      <input className="size-slider" type="range" min="8" max="200" step="1"
        aria-label="字号滑杆"
        value={Math.min(200, Math.max(8, fontSize))}
        style={{ "--size-fill": `${((Math.min(200, Math.max(8, fontSize)) - 8) / 192) * 100}%` }}
        onChange={(e) => applySize(Number(e.target.value))} />
      <label className="size-field">
        <input className="size-input" type="number" min="8" max="200"
          aria-label="字号数字输入"
          value={sizeInput}
          onChange={(e) => setSizeInput(e.target.value)}
          onKeyDown={(e) => { stopKeys(e); if (e.key === "Enter") applySize(Number(sizeInput)); }}
          onBlur={() => applySize(Number(sizeInput))} />
        <span className="size-unit">px</span>
      </label>
    </div>
  );

  return (
    <div className="app">
      <header className="topbar">
        <span className="title">画板</span>
        <span className="topbar-actions">
          <button className="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? "浅色" : "深色"}
          </button>
        </span>
      </header>

      <main className="board">
        <Excalidraw
          langCode="zh-CN"
          theme={theme}
          initialData={loadInitialData()}
          onChange={onChange}
          excalidrawAPI={(api) => { apiRef.current = api; }}
        />
      </main>

      {slots.font && createPortal(fontControls, slots.font)}
      {slots.size && createPortal(sizeControls, slots.size)}
    </div>
  );
}
