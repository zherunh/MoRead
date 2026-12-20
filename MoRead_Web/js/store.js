window.MR = window.MR || {};

/* 全局状态、设置默认值、外观应用与持久化 */
MR.store = (function () {
  const U = MR.util;
  const db = MR.db;

  const DEFAULT_READING = {
    fontFamily: "serif",
    fontSize: 19,
    lineHeight: 1.85,
    letterSpacing: 0.02,
    margin: 22,
    paragraphSpacing: 1.0,
    justify: true,
    pageMode: "paged",
    dualColumn: false,
    convert: "none",
    autoTurnSec: 0,
  };

  function normPageMode(p) {
    return p === "scroll" || p === "memorial" ? p : "paged";
  }
  function normConvert(c) {
    return c === "s2t" || c === "t2s" ? c : "none";
  }

  const DEFAULTS = {
    theme: "neu",
    accent: "",
    bgColor: "",
    mode: "day",
    brightness: 1,
    blueLight: 0,
    readBg: "",
    fontFamily: "serif",
    fontSize: 19,
    lineHeight: 1.85,
    letterSpacing: 0.02,
    margin: 22,
    paragraphSpacing: 1.0,
    justify: true,
    pageMode: "paged",
    dualColumn: false,
    convert: "none",
    autoTurnSec: 0,
    showEndCard: true,
    statsEnabled: true,
    categories: [],
    rssFeeds: [],
    lastBook: "",
    libView: "grid",
    libSort: "recent",
    firstRun: true,
    customCss: "",
    formatDefaults: {},
  };

  const AI_DEFAULTS = {
    provider: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    apiKey: "",
    model: "deepseek-chat",
    selfName: "墨悦",
    userName: "读者",
    temperature: 0.7,
  };

  const state = {
    settings: Object.assign({}, DEFAULTS),
    ai: Object.assign({}, AI_DEFAULTS),
    library: [],
    stats: { days: {}, slots: {}, sessions: {}, words: {}, books: {} },
    fonts: [],           // 已导入字体元数据 [{id, name, family, size}]
    fontBlobs: {},       // family -> ArrayBuffer
    coverUrls: {},       // bookId -> objectURL
    view: "library",
    ready: false,
    appVisible: true,
    readerOpen: false,
  };

  function normalizeStats(s) {
    s = s || {};
    return {
      days: s.days || {},
      slots: s.slots || {},
      sessions: s.sessions || {},
      words: s.words || {},
      books: s.books || {},
    };
  }

  function normBook(b) {
    b.bookmarks = b.bookmarks || [];
    b.highlights = b.highlights || [];
    b.progress = Object.assign({ chapter: 0, page: 0, scroll: 0, percent: 0, updatedAt: 0 }, b.progress || {});
    b.reading = Object.assign({}, b.reading || {});
    b.tags = b.tags || [];
    b.favorite = !!b.favorite;
    b.finished = !!b.finished;
    b.category = b.category || "";
    return b;
  }

  let saveTimer = null;
  async function persistSettingsNow() {
    clearTimeout(saveTimer); saveTimer = null;
    await db.kvSet("settings", state.settings);
  }
  function saveSettings() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; db.kvSet("settings", state.settings); }, 260);
  }

  function saveAiConfig() {
    try { localStorage.setItem("moread.ai", JSON.stringify(state.ai)); } catch (e) {}
    db.kvSet("ai", state.ai);
  }

  async function persistStats() {
    await db.kvSet("stats", state.stats);
  }
  const persistStatsDebounced = U.debounce(() => { db.kvSet("stats", state.stats); }, 800);

  async function persistBook(book) {
    if (!book) return;
    try { await db.put("books", book); } catch (e) { console.warn("persistBook", e); }
  }
  function persistBookDebounced(book) {
    if (!book) return;
    if (!book.__saveTimer) {
      book.__saveTimer = setTimeout(() => {
        const b = book; b.__saveTimer = null;
        const clean = JSON.parse(JSON.stringify(b, (k, v) => (k === "__saveTimer" ? undefined : v)));
        db.put("books", clean).catch(() => {});
      }, 500);
    }
  }

  /* ---------------- 外观 ---------------- */
  const ACCENTS = [
    { name: "星蓝", color: "#6C79F0" },
    { name: "松绿", color: "#3E9B7C" },
    { name: "陶橘", color: "#DD8748" },
    { name: "玫红", color: "#D9648A" },
    { name: "湖蓝", color: "#3B8FC4" },
    { name: "梅紫", color: "#9A6BD6" },
    { name: "墨青", color: "#4E7A78" },
    { name: "朱砂", color: "#C75B4A" },
  ];

  function effectiveMode() {
    const m = state.settings.mode || "day";
    if (m === "eye") return "eye";
    if (m === "night" || m === "nighteye") return "dark";
    return "light";
  }

  function applyAppearance() {
    const s = state.settings;
    const root = document.documentElement;
    root.dataset.theme = s.theme || "neu";
    const mode = effectiveMode();
    root.dataset.mode = mode;

    // 清除上一次的内联覆盖
    ["--accent", "--accent-ink", "--accent-soft", "--accent-glow", "--bg", "--bg-deep", "--surface", "--surface-2", "--sunken", "--ink", "--ink-2"].forEach((p) => root.style.removeProperty(p));

    // 主题色：新拟态默认取主题自带强调色；用户自定义时覆盖
    const themeAccent = s.theme === "paper" ? "#5C4033" : s.theme === "minimal" ? "#1F6F5C" : "#6C79F0";
    const accent = s.accent || ((s.theme === "neu") ? ACCENTS[0].color : themeAccent);
    if (s.theme === "neu" || s.accent) {
      root.style.setProperty("--accent", accent);
      root.style.setProperty("--accent-ink", "#FFFFFF");
      root.style.setProperty("--accent-soft", U.rgba(accent, mode === "dark" ? 0.2 : 0.13));
      root.style.setProperty("--accent-glow", U.rgba(accent, 0.36));
    }

    // 自定义背景色（浅色模式下作用于新拟态/纸质主题）
    if (s.bgColor && mode !== "dark" && mode !== "eye") {
      const bg = s.bgColor;
      const dark = U.isDarkColor(bg);
      const surf2 = U.mixHex(bg, dark ? "#ffffff" : "#ffffff", dark ? 0.045 : 0.5);
      root.style.setProperty("--bg", bg);
      root.style.setProperty("--surface", bg);
      root.style.setProperty("--surface-2", surf2);
      root.style.setProperty("--sunken", U.mixHex(bg, dark ? "#000000" : "#5c6a80", dark ? 0.12 : 0.05));
      root.style.setProperty("--bg-deep", U.mixHex(bg, "#000000", 0.06));
    }

    const cs = getComputedStyle(root);
    const bgNow = (cs.getPropertyValue("--bg") || "#E7EAF0").trim();
    let meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", bgNow);
    MR.bridge.setSystemBars(bgNow, bgNow, !U.isDarkColor(bgNow), !U.isDarkColor(bgNow));
  }

  function readPalette() {
    const s = state.settings;
    const cs = getComputedStyle(document.documentElement);
    let bg = (cs.getPropertyValue("--bg") || "#E7EAF0").trim();
    let ink = (cs.getPropertyValue("--ink") || "#2E3644").trim();
    let fs = Number(s.fontSize) || 19;
    let margin = Number(s.margin) || 22;
    if (s.mode === "nighteye") {
      bg = "#191C22";
      ink = "#8A93A4";
      fs = 22;
      margin = 22;
    } else if (s.mode === "night") {
      bg = s.bgColor && U.isDarkColor(s.bgColor) ? s.bgColor : "#15181E";
      ink = "#C8CFDB";
    } else if (s.mode === "eye") {
      if (s.bgColor) bg = s.bgColor; else bg = "#E4EAE0";
      ink = "#2B3328";
    } else if (s.bgColor) {
      bg = s.bgColor;
    }
    if (s.mode !== "nighteye" && s.readBg) bg = s.readBg;
    return { bg, ink, fontSize: fs, margin };
  }

  /* ---------------- 阅读配置合并 ---------------- */
  function readingCfgFor(book) {
    const s = state.settings;
    const base = {
      fontFamily: s.fontFamily, fontSize: Number(s.fontSize) || 19, lineHeight: Number(s.lineHeight) || 1.85,
      letterSpacing: Number(s.letterSpacing), margin: Number(s.margin) || 22,
      paragraphSpacing: Number(s.paragraphSpacing) || 1.0, justify: s.justify !== false,
      pageMode: normPageMode(s.pageMode), dualColumn: !!s.dualColumn, convert: normConvert(s.convert), autoTurnSec: Number(s.autoTurnSec) || 0,
    };
    const cfg = book && book.reading ? Object.assign({}, base, book.reading) : base;
    cfg.dualColumn = !!cfg.dualColumn;
    cfg.fontSize = Number(cfg.fontSize) || 19;
    cfg.lineHeight = Number(cfg.lineHeight) || 1.85;
    cfg.letterSpacing = Number(cfg.letterSpacing) || 0;
    cfg.margin = Number(cfg.margin) || 22;
    cfg.paragraphSpacing = Number(cfg.paragraphSpacing) || 1.0;
    cfg.pageMode = normPageMode(cfg.pageMode);
    cfg.convert = normConvert(cfg.convert);
    cfg.justify = cfg.justify !== false;
    return cfg;
  }

  function fontStack(family) {
    family = String(family || "serif");
    if (family.startsWith("custom:")) {
      const name = family.slice(7);
      return '"' + name.replace(/["\\]/g, "") + '", var(--font-serif)';
    }
    if (family === "sans") return '"MiSans","PingFang SC","HarmonyOS Sans SC","Noto Sans SC",system-ui,sans-serif';
    if (family === "canger" || family === "kai") return '"CangerJinkai",var(--font-serif)';
    if (family === "fzxbs") return '"FZXBS",var(--font-serif)';
    return 'var(--font-serif)';
  }

  /* ---------------- 阅读统计 ---------------- */
  function todayKey() { return U.dateKey(Date.now()); }

  function commitReading(book, deltaSec, deltaWords, newSession) {
    if (!state.settings.statsEnabled) return;
    deltaSec = Math.max(0, Math.round(deltaSec));
    if (deltaSec <= 0 && !newSession) return;
    const now = Date.now();
    const key = U.dateKey(now);
    const st = state.stats;
    st.days[key] = (st.days[key] || 0) + deltaSec;
    const slot = Math.min(11, Math.floor(new Date(now).getHours() / 2));
    if (!Array.isArray(st.slots[key])) st.slots[key] = new Array(12).fill(0);
    st.slots[key][slot] = (st.slots[key][slot] || 0) + deltaSec;
    if (newSession) st.sessions[key] = (st.sessions[key] || 0) + 1;
    if (deltaWords > 0) st.words[key] = Math.round((st.words[key] || 0) + deltaWords);
    if (book && book.id) {
      const bs = st.books[book.id] || { seconds: 0, sessions: 0, words: 0, firstAt: now, lastAt: now, title: book.title };
      bs.seconds += deltaSec;
      if (newSession) bs.sessions += 1;
      if (deltaWords > 0) bs.words += deltaWords;
      if (!bs.firstAt) bs.firstAt = now;
      bs.lastAt = now;
      bs.title = book.title;
      st.books[book.id] = bs;
    }
    persistStatsDebounced();
  }

  function streakDays() {
    let n = 0;
    const d = new Date();
    for (;;) {
      const key = U.dateKey(d);
      if ((state.stats.days[key] || 0) > 0) { n++; d.setDate(d.getDate() - 1); }
      else break;
    }
    return n;
  }

  MR.store = {
    DEFAULT_READING, DEFAULTS, AI_DEFAULTS, ACCENTS, normPageMode, normConvert,
    state,
    normalizeStats, normBook,
    load: async function () {
      const [savedSettings, savedStats, aiSaved, books, fonts] = await Promise.all([
        db.kvGet("settings", null),
        db.kvGet("stats", null),
        db.kvGet("ai", null),
        db.getAll("books"),
        db.getAll("fonts"),
      ]);
      state.settings = Object.assign({}, DEFAULTS, savedSettings || {});
      // 迁移旧字段
      if (state.settings.mode === "light") state.settings.mode = "day";
      state.stats = normalizeStats(savedStats);
      let aiObj = aiSaved;
      if (!aiObj) { try { aiObj = JSON.parse(localStorage.getItem("moread.ai") || "null"); } catch (e) {} }
      state.ai = Object.assign({}, AI_DEFAULTS, aiObj || {});
      state.library = (books || []).map(normBook).sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
      state.fonts = fonts || [];
    },
    applyAppearance, readPalette, readingCfgFor, fontStack,
    effectiveMode, saveSettings, persistSettingsNow,
    saveAiConfig, persistStats, persistBook, persistBookDebounced,
    commitReading, streakDays, todayKey,
  };
  return MR.store;
})();