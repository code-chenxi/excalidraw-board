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
// 颜色/字体/字号控件渲染进原生左侧面板：锚点由
// scripts/patch-native-panel.py 注入包内 PanelComponent 渲染树，
// 应用层用 React Portal 把控件挂进锚点（标题栏不再放颜色/字体）。

const STORAGE_KEY = "excalidraw-board-scene";
const THEME_KEY = "excalidraw-board-theme";
const RECENT_COLORS_KEY = "excalidraw-board-recent-colors";
const FONT_PREFS_KEY = "excalidraw-board-font-prefs";

const BUILTIN_FONTS = [
  { id: 5, name: "JetBrains Mono + Maple Mono CN", builtin: true },
  { id: 6, name: "Nunito", builtin: true },
  { id: 8, name: "Comic Shanns", builtin: true },
  { id: 7, name: "Lilita One", builtin: true },
];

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

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(255 * x).toString(16).padStart(2, "0");
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}
const PALETTE = [
  ...[85, 70, 55, 40, 25].map((l) =>
    [0, 15, 30, 45, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((h) =>
      hslToHex(h, 75, l))),
  ["#ffffff", "#e9ecef", "#ced4da", "#adb5bd", "#868e96", "#495057", "#343a40", "#212529", "#000000"],
];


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

export default function App() {
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem(THEME_KEY) ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  );
  const [slots, setSlots] = useState({}); // 原生面板锚点 {color,font,size}
  const [colorTarget, setColorTarget] = useState("stroke");
  const [recentColors, setRecentColors] = useState(() => {
    try { return JSON.parse(localStorage.getItem(RECENT_COLORS_KEY)) || []; }
    catch { return []; }
  });
  const [hexInput, setHexInput] = useState("#e03131");
  const [hexError, setHexError] = useState("");
  const [customFonts, setCustomFonts] = useState([]);
  const [fontPrefs, setFontPrefs] = useState(() => {
    try {
      return { pinned: [], hidden: [], order: [], ...JSON.parse(localStorage.getItem(FONT_PREFS_KEY)) };
    } catch { return { pinned: [], hidden: [], order: [] }; }
  });
  const [showHidden, setShowHidden] = useState(false);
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
  useEffect(() => {
    localStorage.setItem(FONT_PREFS_KEY, JSON.stringify(fontPrefs));
  }, [fontPrefs]);

  // 原生左侧面板随选中元素/工具挂载卸载，锚点出现/消失时同步 Portal 目标
  useEffect(() => {
    const scan = () => {
      const next = {};
      document.querySelectorAll("[data-board-slot]").forEach((el) => {
        next[el.dataset.boardSlot] = el;
      });
      setSlots((prev) => {
        const keys = ["color", "font", "size"];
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
    const face = new FontFace(rec.family, buf);
    await face.load();
    document.fonts.add(face);
    faceRefs.current.set(rec.id, face);
    window.__boardCustomFonts[rec.id] = rec.family;
  };

  useEffect(() => {
    (async () => {
      try {
        const recs = await idbAll();
        for (const rec of recs) {
          try { await registerFont(rec); } catch { /* 坏字体跳过 */ }
        }
        setCustomFonts(recs.map(({ id, name, family }) => ({ id, name, family, custom: true })));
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

  const applyColor = (color) => {
    const api = apiRef.current;
    if (!api) return;
    const ids = selectedIds();
    const key = colorTarget === "stroke" ? "strokeColor" : "backgroundColor";
    const elements = api.getSceneElements().map((el) =>
      ids.has(el.id) ? { ...el, [key]: color, version: el.version + 1 } : el);
    api.updateScene({
      elements,
      appState: colorTarget === "stroke"
        ? { currentItemStrokeColor: color }
        : { currentItemBackgroundColor: color },
    });
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      const next = [color.toLowerCase(),
        ...recentColors.filter((c) => c !== color.toLowerCase())].slice(0, 16);
      setRecentColors(next);
      localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
      setHexInput(color.toLowerCase());
    }
  };

  const applyHex = () => {
    let v = hexInput.trim();
    if (/^[0-9a-f]{6}$/i.test(v)) v = `#${v}`;
    if (/^#[0-9a-f]{3}$/i.test(v)) {
      v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
    }
    if (!/^#[0-9a-f]{6}$/i.test(v)) {
      setHexError("HEX 格式不对，如 #e03131");
      return;
    }
    setHexError("");
    applyColor(v.toLowerCase());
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
    const rec = { id, name, family: `BoardCustom${id}`, blob: file };
    try {
      await registerFont(rec);
    } catch {
      alert("这个字体文件读不出来，换一个试试");
      return;
    }
    await idbPut(rec);
    setCustomFonts((prev) => [...prev, { id, name, family: rec.family, custom: true }]);
    applyFont(id);
  };

  const deleteCustomFont = async (font) => {
    await idbDelete(font.id);
    const face = faceRefs.current.get(font.id);
    if (face) document.fonts.delete(face);
    delete window.__boardCustomFonts[font.id];
    setCustomFonts((prev) => prev.filter((f) => f.id !== font.id));
    if (currentFontId === font.id) applyFont(5);
  };

  const allFonts = [...BUILTIN_FONTS, ...customFonts];
  const orderedFonts = [...allFonts].sort((a, b) => {
    const pa = fontPrefs.pinned.includes(a.id) ? 0 : 1;
    const pb = fontPrefs.pinned.includes(b.id) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const oa = fontPrefs.order.indexOf(a.id);
    const ob = fontPrefs.order.indexOf(b.id);
    return (oa === -1 ? 999 : oa) - (ob === -1 ? 999 : ob);
  });
  const visibleFonts = orderedFonts.filter(
    (f) => showHidden || !fontPrefs.hidden.includes(f.id));

  const togglePin = (id) => setFontPrefs((p) => ({
    ...p,
    pinned: p.pinned.includes(id) ? p.pinned.filter((x) => x !== id) : [...p.pinned, id],
  }));
  const toggleHidden = (id) => setFontPrefs((p) => ({
    ...p,
    hidden: p.hidden.includes(id) ? p.hidden.filter((x) => x !== id) : [...p.hidden, id],
  }));
  const moveFont = (id, dir) => {
    const ids = orderedFonts.map((f) => f.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setFontPrefs((p) => ({ ...p, order: ids }));
  };

  const stopKeys = (e) => e.stopPropagation();

  const colorControls = (
    <div className="native-controls color-controls">
      <div className="panel-row">
        <button className={colorTarget === "stroke" ? "chip active" : "chip"}
          onClick={() => setColorTarget("stroke")}>描边</button>
        <button className={colorTarget === "fill" ? "chip active" : "chip"}
          onClick={() => setColorTarget("fill")}>填充</button>
        {colorTarget === "fill" && (
          <button className="chip" onClick={() => applyColor("transparent")}>透明</button>
        )}
      </div>
      <div className="panel-row">
        <label className="chip color-input-label">
          色盘
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(hexInput) ? hexInput : "#e03131"}
            onChange={(e) => applyColor(e.target.value)} />
        </label>
        <input className="hex-input" value={hexInput} placeholder="#e03131"
          aria-label="HEX 颜色"
          onChange={(e) => setHexInput(e.target.value)}
          onKeyDown={(e) => { stopKeys(e); if (e.key === "Enter") applyHex(); }} />
        <button className="chip" onClick={applyHex}>应用</button>
        {hexError && <span className="panel-error">{hexError}</span>}
      </div>
      <div className="swatch-grid">
        {PALETTE.flat().map((c) => (
          <button key={c} className="swatch" title={c} aria-label={c}
            style={{ background: c }} onClick={() => applyColor(c)} />
        ))}
      </div>
      {recentColors.length > 0 && (
        <>
          <div className="panel-label">最近使用</div>
          <div className="swatch-grid">
            {recentColors.map((c) => (
              <button key={c} className="swatch" title={c} aria-label={c}
                style={{ background: c }} onClick={() => applyColor(c)} />
            ))}
          </div>
        </>
      )}
    </div>
  );

  const fontControls = (
    <div className="native-controls font-controls">
      <div className="panel-row">
        <label className="chip upload-label">
          上传字体
          <input type="file" accept=".ttf,.otf,.woff,.woff2" hidden
            onChange={onUploadFont} />
        </label>
        <label className="panel-label">
          <input type="checkbox" checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)} /> 显示已隐藏
        </label>
      </div>
      <div className="font-list">
        {visibleFonts.map((f) => (
          <div key={f.id}
            className={currentFontId === f.id ? "font-row active" : "font-row"}>
            <button className="font-name" title={f.name}
              style={f.custom ? { fontFamily: `"${f.family}", sans-serif` } : undefined}
              onClick={() => applyFont(f.id)}>
              {f.name}
            </button>
            <span className="font-actions">
              <button className="mini" title="置顶/收藏" onClick={() => togglePin(f.id)}>
                {fontPrefs.pinned.includes(f.id) ? "★" : "☆"}
              </button>
              <button className="mini" title="上移" onClick={() => moveFont(f.id, -1)}>↑</button>
              <button className="mini" title="下移" onClick={() => moveFont(f.id, 1)}>↓</button>
              {f.builtin && f.id !== 5 && (
                <button className="mini" title="隐藏/显示" onClick={() => toggleHidden(f.id)}>
                  {fontPrefs.hidden.includes(f.id) ? "显示" : "隐藏"}
                </button>
              )}
              {f.custom && (
                <button className="mini" title="删除上传字体"
                  onClick={() => deleteCustomFont(f)}>删除</button>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="panel-note">
        上传字体存浏览器 IndexedDB，刷新还在；导出 PNG 能带上，SVG 只引用字体名不内嵌文件。
      </div>
    </div>
  );

  const sizeControls = (
    <div className="native-controls size-controls">
      <input className="size-input" type="number" min="8" max="200"
        aria-label="字号数字输入"
        value={sizeInput}
        onChange={(e) => setSizeInput(e.target.value)}
        onKeyDown={(e) => { stopKeys(e); if (e.key === "Enter") applySize(Number(sizeInput)); }}
        onBlur={() => applySize(Number(sizeInput))} />
      <span>px</span>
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

      {slots.color && createPortal(colorControls, slots.color)}
      {slots.font && createPortal(fontControls, slots.font)}
      {slots.size && createPortal(sizeControls, slots.size)}
    </div>
  );
}
