window.MR = window.MR || {};

/* Web 版增强层（纯静态站点可用）：
   1. Cookie 保存阅读进度与最近阅读书籍，作为 IndexedDB 之外的第二份轻量备份；
   2. localStorage 镜像设置与 AI 配置，尽量保留用户本地设置；
   3. 桌面 UI 的侧边栏品牌区注入（与 Tab 栏重绘兼容）；
   4. 清空 Cookie 的辅助方法（恢复出厂设置时调用）。 */
MR.web = (function () {
  const COOKIE_PROGRESS = "moread_progress";
  const COOKIE_LAST = "moread_last_book";
  const LS_SETTINGS = "moread.settings";
  const MAX_COOKIE_CHARS = 3600;
  const MAX_BOOKS_IN_COOKIE = 40;

  function cfg() { return window.MR_WEB || {}; }

  function cookieSet(name, value, days) {
    try {
      const maxAge = Math.max(1, Math.floor((days || 365) * 86400));
      document.cookie = name + "=" + encodeURIComponent(String(value == null ? "" : value)) + "; max-age=" + maxAge + "; path=/; SameSite=Lax";
      return document.cookie.indexOf(name + "=") >= 0;
    } catch (e) { return false; }
  }

  function cookieGet(name) {
    try {
      const parts = String(document.cookie || "").split(";");
      for (const p of parts) {
        const i = p.indexOf("=");
        if (i < 0) continue;
        if (p.slice(0, i).trim() === name) return decodeURIComponent(p.slice(i + 1).trim());
      }
    } catch (e) {}
    return "";
  }

  function cookieDel(name) {
    try {
      document.cookie = name + "=; max-age=0; path=/";
      document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    } catch (e) {}
  }

  function clearCookies() {
    cookieDel(COOKIE_PROGRESS);
    cookieDel(COOKIE_LAST);
    try { localStorage.removeItem(LS_SETTINGS); } catch (e) {}
  }

  function readProgressMap() {
    const raw = cookieGet(COOKIE_PROGRESS);
    if (!raw) return {};
    try {
      const obj = JSON.parse(raw);
      return obj && typeof obj === "object" ? obj : {};
    } catch (e) { return {}; }
  }

  function writeProgressMap(map) {
    const entries = Object.keys(map).map((id) => [id, map[id]]).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).slice(0, MAX_BOOKS_IN_COOKIE);
    const slim = {};
    entries.forEach(([id, v]) => { slim[id] = v; });
    let str = JSON.stringify(slim);
    // Cookie 单条通常不超过 4KB：超出时优先保留最近的书籍进度
    while (entries.length > 1 && str.length > MAX_COOKIE_CHARS) {
      entries.pop();
      const s2 = {};
      entries.forEach(([id, v]) => { s2[id] = v; });
      slim && Object.keys(slim).forEach((k) => delete slim[k]);
      Object.assign(slim, s2);
      str = JSON.stringify(slim);
    }
    let ok = cookieSet(COOKIE_PROGRESS, str, 365);
    if (!ok) {
      // 某些浏览器/宿主限制 Cookie 大小，继续缩减后重试
      const keys = Object.keys(slim);
      while (keys.length > 0 && !ok) {
        const drop = keys.splice(0, Math.max(1, Math.ceil(keys.length / 3)));
        drop.forEach((k) => delete slim[k]);
        ok = cookieSet(COOKIE_PROGRESS, JSON.stringify(slim), 365);
      }
    }
    return ok;
  }

  function progressOf(book) {
    const p = (book && book.progress) || {};
    return {
      c: Number(p.chapter) || 0,
      pg: Number(p.page) || 0,
      s: Math.max(0, Number(p.scroll) || 0),
      pc: Number(p.percent) || 0,
      mem: Math.min(1, Math.max(0, Number(p.mem) || 0)),
      t: Number(p.updatedAt) || Date.now(),
    };
  }

  function saveProgressCookie(book) {
    if (!book || !book.id) return;
    try {
      const map = readProgressMap();
      map[book.id] = progressOf(book);
      // 同时记下书名缩写，便于在 Cookie 中辨认（不影响阅读逻辑）
      if (book.title) map[book.id].n = String(book.title).slice(0, 24);
      writeProgressMap(map);
    } catch (e) {}
  }

  function hydrateProgress() {
    try {
      const st = MR.store.state;
      const map = readProgressMap();
      const ids = Object.keys(map);
      if (ids.length && Array.isArray(st.library)) {
        for (const b of st.library) {
          const c = map[b.id];
          if (!b || !c) continue;
          const p = b.progress || (b.progress = { chapter: 0, page: 0, scroll: 0, percent: 0, updatedAt: 0 });
          const ct = Number(c.t) || 0;
          const pt = Number(p.updatedAt) || 0;
          if (ct > pt) {
            p.chapter = Number(c.c) || 0;
            p.page = Number(c.pg) || 0;
            p.scroll = Math.max(0, Number(c.s) || 0);
            p.percent = Number(c.pc) || p.percent || 0;
            if (typeof c.mem === "number") p.mem = c.mem;
            p.updatedAt = ct;
            if (MR.store && MR.store.persistBook) {
              // 把 Cookie 中更新的进度写回 IndexedDB（异步，不阻塞启动）
              setTimeout(() => { try { MR.store.persistBook(b); } catch (e) {} }, 50);
            }
          }
        }
      }
      const last = cookieGet(COOKIE_LAST);
      if (last && st.settings && !st.settings.lastBook) st.settings.lastBook = last;
      // 最近阅读书籍（只在当前设置没有记录时使用）
      const lastT = Number(cookieGet(COOKIE_LAST + "_t")) || 0;
    } catch (e) {}
  }

  function mirrorSettings() {
    try {
      const st = MR.store.state;
      const s = st.settings || {};
      localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
      if (s.lastBook) {
        cookieSet(COOKIE_LAST, s.lastBook, 365);
        cookieSet(COOKIE_LAST + "_t", String(Date.now()), 365);
      }
    } catch (e) {}
  }

  function readLocalSettings() {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === "object" ? obj : null;
    } catch (e) { return null; }
  }

  /* ---------------- 包装 store 持久化方法 ---------------- */
  function hookStore() {
    const store = MR.store;
    if (!store || store.__webHooked) return;
    store.__webHooked = true;

    const origLoad = store.load;
    store.load = async function () {
      let hasDbSettings = null;
      try { hasDbSettings = await MR.db.kvGet("settings", null); } catch (e) {}
      await origLoad();
      // IndexedDB 中没有设置时，回退到 localStorage 镜像
      if (!hasDbSettings) {
        const ls = readLocalSettings();
        if (ls) {
          try {
            store.state.settings = Object.assign({}, store.DEFAULTS, ls);
            if (store.state.settings.mode === "light") store.state.settings.mode = "day";
            // 回写到 IndexedDB，后续保持一致
            try { await MR.db.kvSet("settings", store.state.settings); } catch (e) {}
          } catch (e) {}
        }
      }
      hydrateProgress();
      mirrorSettings();
    };

    const origSaveSettings = store.saveSettings;
    store.saveSettings = function () {
      mirrorSettings();
      return origSaveSettings.apply(this, arguments);
    };

    const origPersistSettingsNow = store.persistSettingsNow;
    store.persistSettingsNow = async function () {
      mirrorSettings();
      return origPersistSettingsNow.apply(this, arguments);
    };

    const origPersistBook = store.persistBook;
    store.persistBook = async function (book) {
      saveProgressCookie(book);
      return origPersistBook.apply(this, arguments);
    };

    const origPersistBookDebounced = store.persistBookDebounced;
    store.persistBookDebounced = function (book) {
      saveProgressCookie(book);
      return origPersistBookDebounced.apply(this, arguments);
    };
  }

  /* ---------------- 桌面侧栏品牌区 ---------------- */
  function ensureBrand() {
    if (cfg().ui !== "desktop") return;
    const bar = document.getElementById("tabbar");
    if (!bar) return;
    if (!bar.querySelector(".web-brand")) {
      const brand = document.createElement("div");
      brand.className = "web-brand";
      brand.innerHTML = '<img src="./assets/logo.png" alt="墨悦"><div><b>墨悦</b><span>MoRead · Web</span></div>';
      bar.insertBefore(brand, bar.firstChild);
    }
    if (!bar.querySelector(".web-rail-foot")) {
      const foot = document.createElement("div");
      foot.className = "web-rail-foot";
      const ver = (MR.bridge && typeof MR.bridge.version === "function") ? MR.bridge.version() : ((MR.bridge && MR.bridge.version) || "1.17");
      foot.innerHTML = "<span>v" + ver + " · 本地优先</span>";
      bar.appendChild(foot);
    }
  }

  function initDesktop() {
    if (cfg().ui !== "desktop") return;
    const bar = document.getElementById("tabbar");
    if (!bar) return;
    ensureBrand();
    try {
      const mo = new MutationObserver(() => ensureBrand());
      mo.observe(bar, { childList: true });
    } catch (e) {}
    window.addEventListener("resize", () => { try { if (MR.reader && MR.reader.relayout) MR.reader.relayout(); } catch (e) {} });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    hookStore();
    try {
      if (cfg().ui === "desktop") {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initDesktop);
        else initDesktop();
      }
    } catch (e) {}
  }

  // UI 初始化早于 main.boot 调用 store.load，确保在 load 前完成包装
  init();

  const api = {
    cookieSet, cookieGet, cookieDel, clearCookies,
    saveProgressCookie, hydrateProgress, readProgressMap,
    mirrorSettings, readLocalSettings,
    init,
  };
  MR.web = api;
  return api;
})();