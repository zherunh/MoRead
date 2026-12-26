import { invoke, emit, ROLE } from "./api.js";

export const DEFAULTS = {
  theme: "neu",
  accent: "",
  bgColor: "",
  uiRadius: 1,
  novelDir: "",
  dark: false,
  mode: "day",
  readBg: "",
  fontFamily: "serif",
  fontPath: "",
  fontSize: 19,
  lineHeight: 1.9,
  letterSpacing: 0.02,
  margin: 56,
  paragraphSpacing: 1.1,
  justify: true,
  pageMode: "scroll",
  columns: 1,
  writingMode: "horizontal",
  titleAlign: "center",
  direction: "ltr",
  convert: "none",
  punctSqueeze: true,
  wordBreak: "normal",
  autoTurnSec: 0,
  reminderMin: 0,
  highContrast: false,
  customCss: "",
  cssLib: [],
  activeCssId: "",
  newFontFamily: "",
  newThemeMode: "day",
  newPageMode: "paged",
  newColumns: 1,
  formatDefaults: {},
  downloadDir: "",
  cacheLimitMb: 512,
  fontDir: "",
  bossKey: "Alt+`",
  trayEnabled: true,
  closeToTray: false,
  autoHideOnBlur: false,
  showHeader: true,
  sidebarCollapsed: false,
  uiScale: 1,
  statsEnabled: true,
  lockEnabled: false,
  btndDir: "",
  btndAutoRefresh: true,
  mini: {
    bg: "",
    opacity: 0.96,
    fontSize: 18,
    fontFamily: "serif",
    fontPath: "",
    lineHeight: 1.9,
    margin: 28,
    gap: 1,
    autoTurnSec: 0,
    alwaysOnTop: true,
    width: 366,
    height: 376,
    x: 0,
    y: 0,
  },
  davUrl: "",
  davUser: "",
  davPass: "",
  davAuto: false,
  davBooks: false,
  lastBook: "",
  window: [],
  firstRun: true,
  categories: [],
  showEndCard: true,
};

export const state = {
  settings: { ...DEFAULTS },
  library: [],
  stats: { days: {}, slots: {} },
  fonts: [],
  systemFonts: [],
  appFocused: true,
  version: "",
  dataDir: "",
  view: "library",
  source: "local",
  btnd: { books: [], updates: [], status: null, busy: false, progress: null, error: "" },
  unlocked: false,
  filter: "all",
  sort: "recent",
  query: "",
  layout: "grid",
  book: null,
  chapter: null,
  chapterIndex: 0,
  chapterCount: 0,
  panel: null,
  readerEl: null,
  readSeconds: 0,
  customFontPath: "",
  customFontLoaded: false,
  autoTurnTimer: null,
  reminderTimer: null,
  selectionMenu: null,
  shelfCategory: "",
  shelfTag: "",
  quickOpen: false,
  lastSelection: "",
  lastStatsPercent: 0,
  sessionCounted: false,
};

export function hashString(str = "") {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const COVER_PALETTES = [
  ["#2E3A34", "#C9A36A", "#161B18", "#F4EBD8"],
  ["#232A3C", "#8FA7C9", "#11141F", "#ECEFF5"],
  ["#3A2A23", "#C98B6A", "#1B120E", "#F6E8DC"],
  ["#2A2F25", "#9BAF7C", "#141710", "#EFF1E4"],
  ["#302638", "#B49ACB", "#18121C", "#F0E7F5"],
  ["#1F3038", "#77B4B8", "#0E181C", "#E6F1F1"],
  ["#3B2F1F", "#D6B36A", "#1A150E", "#F7EEDB"],
  ["#2A2A2E", "#B9A9A0", "#141416", "#F2EEEA"],
];

export function coverPalette(book) {
  const p = COVER_PALETTES[hashString(book.title + (book.author || "")) % COVER_PALETTES.length];
  return { c1: p[0], c2: p[1], c3: p[2], ink: p[3] };
}

export function coverUrl(book) {
  if (!book || !book.cover) return "";
  return `http://book.localhost/${book.id}/${book.cover}`;
}

export function fontStack(s = state.settings) {
  const fam = String(s.fontFamily || "serif");
  if (fam.startsWith("sys:")) {
    const name = fam.slice(4).replace(/["\\<>]/g, "").trim();
    if (name) {
      const sans = /yahei|hei|gothic|黑|等线|deng|arial|segoe|calibri|sans/i.test(name);
      return `"${name}", ${sans ? `"Microsoft YaHei UI", "Microsoft YaHei", sans-serif` : `"Source Han Serif SC", "Songti SC", SimSun, serif`}`;
    }
  }
  if (fam === "sans") return `var(--font-ui)`;
  if (fam === "kai") return `"KaiTi", "STKaiti", "Kaiti SC", "楷体", serif`;
  if (fam === "fzxbs") return `"FZXBS", "Source Han Serif SC", "Songti SC", SimSun, serif`;
  if (fam === "custom") return `"MRCustom", "Source Han Serif SC", "Songti SC", SimSun, serif`;
  return `"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, "STSong", serif`;
}

export function readerCfg() {
  const s = state.settings;
  const base = {
    fontFamily: s.fontFamily,
    fontPath: s.fontPath,
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    margin: s.margin,
    paragraphSpacing: s.paragraphSpacing,
    justify: s.justify,
    pageMode: s.pageMode,
    columns: s.columns || 1,
    writingMode: "horizontal",
    titleAlign: s.titleAlign || "center",
    direction: s.direction || "ltr",
    convert: s.convert || "none",
    punctSqueeze: s.punctSqueeze !== false,
    wordBreak: s.wordBreak || "normal",
    themeMode: s.mode || "day",
    readBg: s.bgColor || "",
    autoTurnSec: s.autoTurnSec || 0,
  };
  const r = state.book?.reading;
  const merged = r ? { ...base, ...r } : base;
  // 统一软件整体风格、阅读风格与背景色：风格和背景色都以全局设置为准。
  merged.themeMode = base.themeMode;
  merged.readBg = base.readBg;
  if (base.themeMode === "nighteye") {
    merged.fontSize = Number(s.fontSize) || 22;
    merged.margin = Number(s.margin) || 22;
  }
  merged.writingMode = "horizontal";
  if (merged.pageMode === "vertical") merged.pageMode = "scroll";
  // 旧数据中的自定义字体若已不在已导入字体列表里（迁移或文件缺失），回退到默认宋体。
  if (merged.fontFamily === "custom") {
    const hit = resolveManagedFont(merged.fontPath);
    if (hit) merged.fontPath = hit.path;
    else { merged.fontFamily = "serif"; merged.fontPath = ""; }
  }
  return merged;
}

export function defaultReadingFor(book) {
  const s = state.settings;
  const fmtRaw = String(book?.format || "").toLowerCase();
  const fmt = ["cbz", "cbr", "zip", "comic", "漫画"].includes(fmtRaw) ? "comic" : fmtRaw;
  const fd = { ...((s.formatDefaults || {})[fmt] || {}) };
  if (fd.pageMode === "vertical") fd.pageMode = "scroll";
  fd.writingMode = "horizontal";
  if ("readBg" in fd) fd.readBg = "";
  const nfRaw = s.newFontFamily || "";
  let fontFamily = s.fontFamily || "serif";
  let fontPath = s.fontPath || "";
  if (nfRaw.startsWith("custom|")) {
    fontFamily = "custom";
    fontPath = nfRaw.slice(7);
  } else if (nfRaw) {
    fontFamily = nfRaw;
    fontPath = nfRaw.startsWith("sys:") ? "" : s.fontPath || "";
  }
  if (fontFamily === "custom") {
    const hit = resolveManagedFont(fontPath);
    if (hit) fontPath = hit.path; else { fontFamily = "serif"; fontPath = ""; }
  }
  return {
    fontFamily,
    fontPath,
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    margin: s.margin,
    paragraphSpacing: s.paragraphSpacing,
    justify: s.justify,
    pageMode: s.newPageMode || s.pageMode,
    columns: s.newColumns || s.columns || 1,
    writingMode: "horizontal",
    titleAlign: s.titleAlign || "center",
    direction: "ltr",
    convert: "none",
    punctSqueeze: true,
    wordBreak: "normal",
    themeMode: s.mode || "day",
    readBg: s.bgColor || "",
    autoTurnSec: 0,
    ...fd,
  };
}

function applyCustomCss(css = "") {
  let el = document.getElementById("userCss");
  if (!el) {
    el = document.createElement("style");
    el.id = "userCss";
    document.head.appendChild(el);
  }
  el.textContent = css || "";
}

export function newCssId() {
  return `css-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 兼容旧版单段 customCss：第一次打开时自动收进 CSS 库，之后不再重复迁移。 */
let normalizedFor = null;
export function normalizeCssLibrary() {
  const s = state.settings;
  if (normalizedFor === s && Array.isArray(s.cssLib)) return s.cssLib;
  if (!Array.isArray(s.cssLib)) s.cssLib = [];
  s.cssLib = s.cssLib
    .filter((item) => item && typeof item.css === "string" && item.css.trim())
    .map((item, i) => ({
      id: String(item.id || `css-${i}-${Date.now().toString(36)}`),
      name: String(item.name || "未命名 CSS").trim() || "未命名 CSS",
      css: item.css,
    }));
  const legacy = String(s.customCss || "").trim();
  if (legacy) {
    let hit = s.cssLib.find((item) => item.css === s.customCss);
    if (!hit) {
      hit = { id: newCssId(), name: "我的 CSS", css: s.customCss };
      s.cssLib.unshift(hit);
    }
    if (!s.activeCssId) s.activeCssId = hit.id;
  }
  if (s.activeCssId && !s.cssLib.some((item) => item.id === s.activeCssId)) s.activeCssId = "";
  if (s.activeCssId && !String(s.customCss || "").trim()) {
    const hit = s.cssLib.find((item) => item.id === s.activeCssId);
    if (hit) s.customCss = hit.css;
  }
  normalizedFor = s;
  return s.cssLib;
}

/** 选择空 id 表示不使用 CSS；否则把选中的库内样式注入阅读器。 */
export function activateCssPreset(id = "") {
  const s = state.settings;
  normalizeCssLibrary();
  if (!id) {
    s.activeCssId = "";
    s.customCss = "";
    applyAppearance();
    return true;
  }
  const hit = s.cssLib.find((item) => item.id === id);
  if (!hit) return false;
  s.activeCssId = hit.id;
  s.customCss = hit.css;
  applyAppearance();
  return true;
}

export function hexToRgba(hex = "", alpha = 1) {
  const m = String(hex).replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(m)) return `rgba(214, 122, 90, ${alpha})`;
  const n = parseInt(m, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function shade(hex = "", k = 0) {
  const m = String(hex).replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(m)) return "#D67A5A";
  const n = parseInt(m, 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + k * 255)));
  return `#${[f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** 主题色对整套新拟态阴影/光晕重新推导，避免"只换按钮颜色、阴影还是旧色"的割裂。 */
export function applyAccent(accent = "") {
  const root = document.documentElement;
  const hex = String(accent || "").trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-ink");
    root.style.removeProperty("--accent-soft");
    root.style.removeProperty("--accent-glow");
    return;
  }
  const dark = (root.dataset.mode || "light") === "dark";
  root.style.setProperty("--accent", hex);
  root.style.setProperty("--accent-soft", hexToRgba(hex, dark ? 0.2 : 0.14));
  root.style.setProperty("--accent-glow", hexToRgba(hex, dark ? 0.42 : 0.3));
  const n = parseInt(hex.replace("#", ""), 16);
  const luma = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  root.style.setProperty("--accent-ink", luma > 0.62 ? "#20180F" : "#FFF8F2");
  document.querySelectorAll(".accent-dot").forEach((el) => {
    el.classList.toggle("active", (el.dataset.accent || "").toLowerCase() === hex.toLowerCase());
  });
}

function modeToAttr(mode) {
  return mode === "night" || mode === "nighteye" ? "dark" : mode === "eye" ? "eye" : "light";
}

/** 统一的“整体风格 / 阅读风格”入口：切换日夜/护眼/夜晚护眼，夜晚护眼自动使用 22px 字号与 22px 边距。 */
export function setGlobalMode(mode) {
  const s = state.settings;
  const next = ["day", "night", "eye", "nighteye"].includes(mode) ? mode : "day";
  s.mode = next;
  s.dark = modeToAttr(next) === "dark";
  if (next === "nighteye") {
    s.fontSize = 22;
    s.margin = 22;
    s.readBg = "";
    if (state.book?.reading) {
      state.book.reading.fontSize = 22;
      state.book.reading.margin = 22;
      state.book.reading.themeMode = next;
      state.book.reading.readBg = "";
      invoke("save_book_reading", { id: state.book.id, reading: state.book.reading }).catch(() => {});
    }
  }
  applyAppearance();
  return next;
}

export function applyAppearance() {
  const s = state.settings;
  normalizeCssLibrary();
  const root = document.documentElement;
  const prevLook = [root.dataset.theme, root.dataset.mode, root.dataset.contrast].join("|");
  root.dataset.theme = s.theme || "neu";
  const mode = s.mode || (s.dark ? "night" : "day");
  root.dataset.mode = modeToAttr(mode);
  root.dataset.contrast = s.highContrast ? "high" : "normal";
  // v1.17：主题/明暗/高对比切换时短暂开启全局柔和过渡
  const nextLook = [root.dataset.theme, root.dataset.mode, root.dataset.contrast].join("|");
  if (prevLook !== nextLook) {
    try {
      root.classList.remove("theme-anim");
      void root.offsetWidth;
      root.classList.add("theme-anim");
      clearTimeout(window.__themeAnimTimer);
      window.__themeAnimTimer = setTimeout(() => root.classList.remove("theme-anim"), 520);
    } catch (e) {}
  }
  // 纸质（自然有机）主题使用固定配色，不被自定义主题色覆盖。
  applyAccent((s.theme || "neu") === "paper" ? "" : s.accent || "");
  applyBgColor(s.bgColor || "");
  applyRadius(s.uiRadius);
  document.querySelector(".app")?.classList.toggle("rail-min", !!s.sidebarCollapsed);
  applyCustomCss(s.customCss);
  const reader = document.querySelector(".reader");
  if (reader) applyReaderStyle(reader);
}

/** 圆角大小：系数 0.5 ~ 1.6，1 为默认。统一覆盖 --r-card / --r-ctl / --r-sm。 */
export function applyRadius(k) {
  const root = document.documentElement;
  const n = Number(k);
  const f = Number.isFinite(n) ? Math.min(1.6, Math.max(0.5, n)) : 1;
  root.style.setProperty("--r-card", Math.round(24 * f) + "px");
  root.style.setProperty("--r-ctl", Math.round(15 * f) + "px");
  root.style.setProperty("--r-sm", Math.round(10 * f) + "px");
  root.style.setProperty("--r-pill", f >= 0.99 ? "999px" : Math.round(999) + "px");
}

const BG_VARS = ["--bg", "--bg-deep", "--surface", "--surface-2", "--sunken", "--lo", "--hi", "--ink", "--ink-2", "--faint", "--line", "--line-strong"];

/** 统一背景色：同一颜色同时用于软件界面与阅读页，并按明暗自动推导表面与文字色。 */
export function applyBgColor(bg = "") {
  const root = document.documentElement;
  for (const k of BG_VARS) root.style.removeProperty(k);
  const hex = String(bg || "").trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
  const darkBg = isDarkColor(hex);
  root.style.setProperty("--bg", hex);
  root.style.setProperty("--bg-deep", shade(hex, darkBg ? -0.04 : -0.035));
  root.style.setProperty("--surface", darkBg ? shade(hex, 0.035) : hex);
  root.style.setProperty("--surface-2", shade(hex, darkBg ? 0.07 : 0.05));
  root.style.setProperty("--sunken", shade(hex, -0.03));
  root.style.setProperty("--lo", darkBg ? "rgba(0,0,0,.42)" : hexToRgba(shade(hex, -0.16), 0.55));
  root.style.setProperty("--hi", darkBg ? "rgba(255,255,255,.07)" : hexToRgba(shade(hex, 0.7), 0.95));
  if (darkBg) {
    root.style.setProperty("--ink", "#ECE7DF");
    root.style.setProperty("--ink-2", "#C4BDB2");
    root.style.setProperty("--faint", "#928A7E");
    root.style.setProperty("--line", "rgba(255,255,255,.1)");
    root.style.setProperty("--line-strong", "rgba(255,255,255,.2)");
  } else {
    root.style.setProperty("--ink", "#2A3140");
    root.style.setProperty("--ink-2", "#5B6475");
    root.style.setProperty("--faint", "#8A92A2");
    root.style.setProperty("--line", "rgba(38,48,66,.1)");
    root.style.setProperty("--line-strong", "rgba(38,48,66,.2)");
  }
}

function isDarkColor(value) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value || "").trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 118;
}

export function applyReaderStyle(reader) {
  const s = readerCfg();
  reader.style.setProperty("--read-size", `${Number(s.fontSize)}px`);
  reader.style.setProperty("--read-lh", String(s.lineHeight));
  reader.style.setProperty("--read-ls", `${s.letterSpacing}em`);
  reader.style.setProperty("--read-gap", `${s.paragraphSpacing}em`);
  reader.style.setProperty("--read-margin", `${s.margin}px`);
  reader.style.setProperty("--read-align", s.justify ? "justify" : "left");
  reader.style.setProperty("--read-font", fontStack(s));
  if (s.readBg) reader.style.setProperty("--read-bg", s.readBg);
  else reader.style.removeProperty("--read-bg");
  reader.classList.toggle("read-dark-bg", isDarkColor(s.readBg));
  reader.dataset.readMode = s.themeMode || "day";
  document.documentElement.dataset.readerMode = s.themeMode || "day";
  reader.dataset.writing = "horizontal";
  reader.dataset.titleAlign = s.titleAlign === "left" ? "left" : "center";
  reader.dataset.columns = reader.dataset.mode === "memorial" ? "1" : String(s.columns || 1);
  reader.dataset.direction = s.direction || "ltr";
  reader.dataset.wordBreak = s.wordBreak || "normal";
  reader.style.setProperty("--word-break", s.wordBreak === "break-all" ? "break-all" : s.wordBreak === "keep-all" ? "keep-all" : "normal");
  reader.classList.toggle("dropcap", state.settings.theme === "paper");
  reader.classList.toggle("punct-squeeze", s.punctSqueeze !== false);
  reader.classList.toggle("high-contrast", !!state.settings.highContrast);
}

export async function ensureCustomFont(config = null) {
  const s = config || readerCfg();
  if (s.fontFamily !== "custom" || !s.fontPath) return;
  if (state.customFontPath === s.fontPath) return;
  const res = await invoke("read_font", { path: s.fontPath });
  let bytes = res;
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
  else if (ArrayBuffer.isView(bytes)) bytes = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  else if (Array.isArray(bytes)) bytes = new Uint8Array(bytes);
  if (!(bytes instanceof Uint8Array)) throw new Error("字体数据格式异常");
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  // 直接给 FontFace 传 BufferSource，避免 MIME 固定成 font/ttf 导致 OTF/WOFF 被误判。
  const face = new FontFace("MRCustom", copy);
  try {
    await face.load();
  } catch (e) {
    state.customFontLoaded = false;
    throw new Error("这个字体文件无法被 WebView 解析，请换一个字体文件");
  }
  document.fonts.add(face);
  state.customFontPath = s.fontPath;
  state.customFontLoaded = document.fonts.check('16px "MRCustom"');
  applyAppearance();
  // 字体度量变化会改变分页高度/栏宽；等字体真正可用后让阅读器重新排版。
  window.dispatchEvent(new Event("resize"));
}

let saveTimer = null;
export function saveSettings(delay = 420) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const warning = await invoke("save_settings", { settings: state.settings });
      if (typeof warning === "string" && warning) {
        const { toast } = await import("./ui.js");
        toast(warning, "err", 4600);
      }
      emit("settings-changed", { from: ROLE });
    } catch (e) {
      console.warn("save settings failed", e);
    }
  }, delay);
}

export function persistSettingsNow() {
  clearTimeout(saveTimer);
  return invoke("save_settings", { settings: state.settings })
    .then((res) => {
      emit("settings-changed", { from: ROLE });
      return res;
    })
    .catch(() => null);
}

export function findBook(id) {
  return state.library.find((b) => b.id === id) || null;
}

export function upsertBook(book) {
  const i = state.library.findIndex((b) => b.id === book.id);
  if (i >= 0) state.library[i] = { ...state.library[i], ...book };
  else state.library.unshift(book);
}

export function removeBookLocal(id) {
  state.library = state.library.filter((b) => b.id !== id);
  if (state.settings.lastBook === id) state.settings.lastBook = "";
}

export function lastReadBook() {
  const explicit = findBook(state.settings.lastBook);
  if (explicit) return explicit;
  return (
    [...state.library].sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0))[0] || null
  );
}

export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function daysAgo(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
}

export function fmtMinutes(min) {
  if (!min || min < 1) return "不足 1 分钟";
  if (min < 60) return `${Math.round(min)} 分钟`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function fmtDurationShort(min) {
  if (!min || min < 1) return "<1 分";
  if (min < 60) return `${Math.round(min)} 分`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h${m}m` : `${h}h`;
}

export function fmtRelative(ms) {
  if (!ms) return "尚未阅读";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "刚刚";
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  if (diff < 7 * 86400_000) return `${Math.floor(diff / 86400_000)} 天前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function fmtNumber(n) {
  return new Intl.NumberFormat("zh-CN").format(Math.round(n || 0));
}

export function estimateRemaining(book) {
  if (!book || !book.wordCount) return 0;
  const total = book.wordCount / 380;
  return total * (1 - Math.min(100, book.progress?.percent || 0) / 100);
}

export function percent(book) {
  return Math.max(0, Math.min(100, book?.progress?.percent || 0));
}

export function setTitleMeta(text, tone = "") {
  const el = document.getElementById("tbMeta");
  const dot = document.getElementById("tbDot");
  if (el) el.textContent = text;
  if (dot) dot.className = `tb-dot ${tone}`;
}

export function chapterTextOf(html) {
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return (div.textContent || "").replace(/\s+/g, " ").trim();
}

export function cancelPendingSave() {
  clearTimeout(saveTimer);
}

const BUILTIN_FONTS = [
  ["serif", "宋体（默认）"],
  ["sans", "黑体"],
  ["kai", "楷体"],
  ["fzxbs", "仿宋"],
];

function escAttr(v = "") {
  return String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function resolveManagedFont(fontPath = "") {
  const list = state.fonts || [];
  if (!fontPath) return null;
  const exact = list.find((f) => f.path === fontPath);
  if (exact) return exact;
  const base = String(fontPath).split(/[\\/]/).pop();
  return base ? list.find((f) => f.fileName === base || String(f.path || "").split(/[\\/]/).pop() === base) || null : null;
}

export function fontChoiceValue(fontFamily = "serif", fontPath = "") {
  if (fontFamily === "custom") {
    const hit = resolveManagedFont(fontPath);
    return hit ? `custom|${hit.path}` : "serif";
  }
  return fontFamily || "serif";
}

/** 下拉选项：内置字体、已导入字体、系统已安装字体。 */
export function fontOptionsHtml(selected = "serif", opts = {}) {
  const val = escAttr(selected);
  let html = "";
  if (opts.allowFollow) html += `<option value=""${selected ? "" : " selected"}>跟随全局</option>`;
  html += `<optgroup label="内置字体">`;
  for (const [v, label] of BUILTIN_FONTS) {
    html += `<option value="${v}"${selected === v ? " selected" : ""}>${label}</option>`;
  }
  html += `</optgroup>`;
  const managed = state.fonts || [];
  if (managed.length) {
    html += `<optgroup label="已导入字体">`;
    for (const f of managed) {
      const v = `custom|${f.path}`;
      html += `<option value="${escAttr(v)}"${selected === v ? " selected" : ""}>${escAttr(f.family || f.fileName)}</option>`;
    }
    html += `</optgroup>`;
  }
  const sys = state.systemFonts || [];
  if (sys.length) {
    html += `<optgroup label="系统字体">`;
    for (const name of sys) {
      const v = `sys:${name}`;
      html += `<option value="${escAttr(v)}"${selected === v ? " selected" : ""}>${escAttr(name)}</option>`;
    }
    html += `</optgroup>`;
  }
  if (val && !html.includes(`value="${val}"`)) {
    // 之前选择但已不存在的字体：保留占位，避免下拉框显示错项。
    html += `<optgroup label="当前"><option value="${val}" selected>当前字体</option></optgroup>`;
  }
  return html;
}

/** 解析下拉选择值为阅读器配置里的 fontFamily / fontPath / systemFont。 */
export function decodeFontChoice(value = "serif") {
  const v = String(value || "serif");
  if (v.startsWith("custom|")) return { fontFamily: "custom", fontPath: v.slice(7) };
  if (v.startsWith("sys:")) return { fontFamily: v, fontPath: "" };
  return { fontFamily: v || "serif", fontPath: "" };
}
