import { emit, invoke, listen, platformWindow, ROLE } from "./api.js";
import { bus, go } from "./bus.js";
import { mountSprite } from "./icons.js";
import { importFiles } from "./library.js";
import { renderLibrary, refreshBtndShelf, btndProgressUpdate } from "./library.js";
import { renderNotes } from "./notes.js";
import { renderAi } from "./ai.js";
import { renderExcerpts } from "./excerpts.js";
import { openPalette } from "./palette.js";
import {
  closeReader,
  flushReader,
  leaveReader,
  openReader,
  readerCommand,
  readerKey,
} from "./reader.js";
import { renderStats } from "./stats.js";
import {
  applyAppearance,
  DEFAULTS,
  ensureCustomFont,
  lastReadBook,
  persistSettingsNow,
  saveSettings,
  setTitleMeta,
  state,
} from "./store.js";
import { closeLayers, toast } from "./ui.js";

const NAV = [
  ["library", "书架", "books"],
  ["notes", "笔记", "note"],
  ["excerpts", "摘录", "quote"],
  ["stats", "统计", "chart"],
  ["ai", "AI 问答", "sparkle"],
];

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

let APP_VERSION = "1.17-1227";
const VERSION_BIG = "1.17";
const VERSION_CODE = "1227";
let VERSION_READY = false;

/** 设置页改为独立窗口（类似阅读小窗），不再在主窗口内弹层。 */
function openSettingsWindow(tab = "") {
  invoke("settings_open", { tab })
    .catch((e) => toast(`设置窗口打开失败：${e?.message || e}`, "err", 4200));
}

function railHtml() {
  const s = state.settings || {};
  return `${NAV.map(
    ([id, label, ico]) => `<button class="rail-item ${id === "library" ? "active" : ""}" data-nav="${id}" title="${label}">
      <span class="rail-ico">${iconSvg(ico)}</span><span class="rail-label">${label}</span>
    </button>`
  ).join("")}
  <div class="rail-spacer"></div>
  <button class="rail-ghost" data-act="palette" title="命令面板 · Ctrl K">${iconSvg("command")}<span class="rail-label">命令</span></button>
  <button class="rail-ghost" data-act="mini" title="阅读小窗">${iconSvg("window")}<span class="rail-label">小窗</span></button>
  <button class="rail-ghost rail-settings" data-act="settings" title="设置">${iconSvg("gear")}<span class="rail-label">设置</span></button>
  <div class="rail-divider"></div>
  <div class="rail-foot">
    <span class="rail-ver" title="版本 ${APP_VERSION}">v${VERSION_BIG}<small class="rail-ver-code">-${VERSION_CODE}</small></span>
    <button class="rail-toggle" data-act="rail" title="${s.sidebarCollapsed ? "展开侧栏" : "收起侧栏"}">${iconSvg(s.sidebarCollapsed ? "right" : "left")}</button>
  </div>`;
}

function dockHtml() {
  return (
    NAV.map(
      ([id, label, ico]) => `<button data-nav="${id}" class="${id === "library" ? "active" : ""}" title="${label}">
      ${iconSvg(ico)}<small>${label}</small>
    </button>`
    ).join("") +
    `<button data-act="mini" title="阅读小窗">${iconSvg("window")}<small>小窗</small></button>
     <button data-act="settings" title="设置">${iconSvg("gear")}<small>设置</small></button>`
  );
}

function iconSvg(name) {
  return `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function applyNav(view) {
  document.querySelectorAll("[data-nav]").forEach((btn) => btn.classList.toggle("active", btn.dataset.nav === view));
}

function toggleRail() {
  state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
  document.getElementById("app")?.classList.toggle("rail-min", !!state.settings.sidebarCollapsed);
  const btn = document.querySelector(".rail-toggle");
  if (btn) {
    btn.innerHTML = iconSvg(state.settings.sidebarCollapsed ? "right" : "left");
    btn.title = state.settings.sidebarCollapsed ? "展开侧栏" : "收起侧栏";
  }
  saveSettings();
}

function renderView(view, detail = {}) {
  const main = document.getElementById("main");
  if (view === "reader") return applyNav(view);
  if (view === "settings") {
    openSettingsWindow();
    return;
  }
  if (view === "library") {
    renderLibrary(main);
    setTitleMeta("书架");
  } else if (view === "notes") {
    renderNotes(main);
    setTitleMeta("书签与笔记");
  } else if (view === "excerpts") {
    renderExcerpts(main);
    setTitleMeta("摘录整理");
  } else if (view === "stats") {
    renderStats(main);
    setTitleMeta("阅读统计");
  } else if (view === "ai") {
    renderAi(main);
    setTitleMeta("AI 问答");
  }
  applyNav(view);
  main.scrollTop = 0;
}

function leaveBtndIfNeeded(nextView) {
  if (nextView === "library") return;
  if (state.source === "btnd") {
    state.source = "local";
    invoke("btnd_stop").catch(() => {});
  }
}

async function navigate(view) {
  if (view === "settings") return openSettingsWindow();
  if (view === "sync") return openSettingsWindow("sync");
  leaveBtndIfNeeded(view);
  if (state.view === "reader" && view !== "reader") {
    leaveReader();
  }
  if (view === "reader") {
    const b = state.book || lastReadBook();
    if (!b) return toast("还没有打开过书，先去书架挑一本", "", 2600);
    return openReader(b.id);
  }
  go(view);
}

function openMiniFromRail() {
  const b = state.book || lastReadBook();
  if (!b) return toast("还没有打开过书，先挑一本", "", 2600);
  const chapter = state.view === "reader" ? state.chapterIndex : b.progress?.chapter || 0;
  invoke("mini_open", { id: b.id, chapter })
    .then(() => toast("已放入阅读小窗", "ok", 2200))
    .catch((e) => toast(String(e), "err", 3600));
}

function bindShell() {
  bindSettingsBridge();
  mountSprite();
  const rail = document.getElementById("rail");
  rail.innerHTML = railHtml();
  const dock = document.getElementById("dock");
  if (dock) dock.innerHTML = dockHtml();

  const onNavClick = (e) => {
    const nav = e.target.closest("[data-nav]")?.dataset.nav;
    if (nav) return navigate(nav);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "palette") return openPalette();
    if (act === "rail") return toggleRail();
    if (act === "mini") return openMiniFromRail();
    if (act === "settings") {
      leaveBtndIfNeeded("settings");
      return openSettingsWindow();
    }
  };
  rail.addEventListener("click", onNavClick);
  dock?.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]")?.dataset.nav;
    if (nav) return navigate(nav);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "mini") return openMiniFromRail();
    if (act === "settings") {
      leaveBtndIfNeeded("settings");
      return openSettingsWindow();
    }
  });

  document.getElementById("winMin")?.addEventListener("click", () => invoke("win_min").catch(() => {}));
  document.getElementById("winMax")?.addEventListener("click", () => invoke("win_max").catch(() => {}));
  document.getElementById("winClose")?.addEventListener("click", () => invoke("win_close").catch(() => {}));

  const titlebar = document.getElementById("titlebar");
  titlebar?.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button, input, select, a")) return;
    invoke("win_drag").catch(() => {});
  });
  titlebar?.addEventListener("dblclick", (e) => {
    if (e.target.closest("button, input, select, a")) return;
    invoke("win_max").catch(() => {});
  });

  bus.on("nav", ({ view, ...detail }) => {
    if (view === "settings") return openSettingsWindow();
    if (view === "sync") return openSettingsWindow("sync");
    state.view = view;
    renderView(view, detail);
  });
  bus.on("route", ({ view }) => applyNav(view));
  bus.on("library:refresh", () => {
    if (state.view === "library") renderLibrary(document.getElementById("main"));
  });

  window.addEventListener("keydown", onGlobalKey, true);
  window.addEventListener("beforeunload", () => {
    try {
      persistSettingsNow();
      flushReader();
    } catch {}
  });
  state.appFocused = document.hasFocus();
  window.addEventListener("focus", () => {
    state.appFocused = true;
  });
  window.addEventListener("blur", () => {
    state.appFocused = false;
    flushReader();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      state.appFocused = false;
      flushReader();
    } else {
      state.appFocused = document.hasFocus();
    }
  });

  listen("tray::continue", () => {
    const b = lastReadBook();
    if (b) openReader(b.id);
    else go("library");
  });

  // 小窗里翻过的页同步回主窗口，避免"关了小窗进度回退"。
  listen("mini-progress", (e) => {
    const p = e?.payload || {};
    if (!p.id) return;
    const book = state.library.find((b) => b.id === p.id);
    if (!book) return;
    book.progress = { chapter: Number(p.chapter) || 0, scroll: Number(p.scroll) || 0, percent: Number(p.percent) || 0 };
    book.lastReadAt = Date.now();
    if (state.view === "library") renderLibrary(document.getElementById("main"));
  });

  listen("btnd-progress", (e) => {
    const p = e?.payload;
    if (p) btndProgressUpdate(p);
  });

  listen("btnd-finished", () => {
    toast("番茄书库已完成更新", "ok", 2600);
    refreshBtndShelf(true);
  });

  // 自定义小说目录有新增 / 更新 / 移除时：刷新书架并提示
  listen("novel-sync", async (e) => {
    const r = e?.payload || {};
    try {
      await reloadState();
    } catch {}
    if (state.view === "library") renderLibrary(document.getElementById("main"));
    const msg = r.message || `目录同步：新增 ${r.added || 0} 本`;
    toast(`小说目录同步：${msg}`, "ok", 3200);
  });

  document.addEventListener("contextmenu", (e) => {
    if (document.getElementById("reader") && state.view === "reader") {
      e.preventDefault();
    }
  });

  bindDrop();
}

function onGlobalKey(e) {
  if (state.view === "reader" && readerKey(e)) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = (e.key || "").toLowerCase();
  if (mod && key === "k") {
    e.preventDefault();
    if (document.getElementById("paletteLayer")) closeLayers();
    else openPalette();
    return;
  }
  if (mod && key === "f") {
    e.preventDefault();
    if (state.view === "reader") readerCommand("search");
    else {
      go("library");
      setTimeout(() => document.getElementById("libSearch")?.focus(), 90);
    }
    return;
  }
  if (e.key === "Escape") {
    if (document.getElementById("overlayRoot")?.innerHTML) {
      closeLayers();
      return;
    }
  }
  if (mod && ["1", "2", "3", "4", "5", "6"].includes(e.key)) {
    e.preventDefault();
    const target = ["library", "notes", "excerpts", "stats", "ai", "settings"][Number(e.key) - 1];
    navigate(target);
  }
}

function bindDrop() {
  const veil = document.getElementById("dropVeil");
  const win = platformWindow();
  if (!win?.onDragDropEvent) return;
  win.onDragDropEvent((event) => {
    const type = event?.payload?.type;
    if (type === "enter" || type === "over") {
      veil.classList.add("show");
    } else if (type === "leave") {
      veil.classList.remove("show");
    } else if (type === "drop") {
      veil.classList.remove("show");
      const paths = event.payload.paths || [];
      if (paths.length) importFiles(paths);
    }
  });
}

/** 从后端刷新全局状态（主窗口与独立设置窗口共用）。 */
async function reloadState(data = null) {
  const d = data || (await invoke("bootstrap"));
  state.settings = { ...DEFAULTS, ...(d.settings || {}) };
  state.settings.writingMode = "horizontal";
  state.library = d.library || [];
  state.stats = d.stats || { days: {}, slots: {} };
  state.fonts = d.fonts || [];
  state.systemFonts = d.systemFonts || [];
  state.version = d.version || APP_VERSION;
  if (d.version) APP_VERSION = d.version;
  state.dataDir = d.dataDir || "";
  applyAppearance();
  const bootSub = document.querySelector(".boot-sub");
  if (bootSub) bootSub.textContent = `版本 ${APP_VERSION}`;
  return d;
}

/** 主窗口：设置窗口里保存设置后，同步外观与当前视图。 */
function bindSettingsBridge() {
  listen("settings-changed", async (e) => {
    if (e?.payload?.from === ROLE) return;
    try {
      await reloadState();
      if (state.view === "reader") return;
      renderView(state.view || "library");
    } catch {}
  });
}

/** 独立设置窗口：只渲染设置页，隐藏主窗口骨架，标题栏只保留最小化与关闭。 */
async function setupSettingsWindow() {
  // 独立设置窗口不会走 bindShell()，必须自行挂载 SVG 图标精灵，否则设置页图标全部空白
  mountSprite();
  document.body.classList.add("settings-win");
  document.title = "墨悦 · 设置";
  const app = document.getElementById("app");
  for (const id of ["shell", "dock", "dropVeil"]) {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  }
  const tb = document.getElementById("titlebar");
  if (tb) {
    tb.innerHTML = `<div class="tb-drag" id="dragRegion"><span class="tb-win-title">设置</span></div>
      <div class="win-controls">
        <button class="wbtn" id="setWinMin" title="最小化" aria-label="最小化"><svg viewBox="0 0 12 12"><path d="M2 6h8"/></svg></button>
        <button class="wbtn wbtn-close" id="setWinClose" title="关闭" aria-label="关闭"><svg viewBox="0 0 12 12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
      </div>`;
    tb.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("button, input, select, a")) return;
      invoke("settings_drag").catch(() => {});
    });
    document.getElementById("setWinMin")?.addEventListener("click", () => invoke("settings_win_min").catch(() => {}));
    document.getElementById("setWinClose")?.addEventListener("click", () => invoke("settings_close").catch(() => {}));
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      invoke("settings_close").catch(() => {});
    }
  });
  app.hidden = false;
  const { openSettings } = await import("./settings.js");
  openSettings();
  // 主窗口再次点击「设置」时：刷新数据并跳到请求的分类。
  listen("settings-tab", async (e) => {
    const tab = e?.payload || "";
    if (!tab) return;
    try {
      await reloadState();
    } catch {}
    const mod = await import("./settings.js");
    mod.openSettings(tab);
  });
  listen("settings-reload", async () => {
    try {
      await reloadState();
    } catch {}
    const mod = await import("./settings.js");
    mod.openSettings();
  });
  // 主窗口修改了设置（如阅读器里调字号）：设置窗口静默同步数据。
  listen("settings-changed", async (e) => {
    if (e?.payload?.from === ROLE) return;
    try {
      await reloadState();
    } catch {}
  });
}

async function boot() {
  const bootEl = document.getElementById("boot");
  const app = document.getElementById("app");
  try {
    if (ROLE !== "settings") invoke("ui_ready").catch(() => {});
    const [, data] = await Promise.all([delay(140), invoke("bootstrap")]);
    await reloadState(data);
    if (ROLE === "settings") {
      state.unlocked = false;
      await setupSettingsWindow();
      bootEl.classList.add("done");
      setTimeout(() => bootEl.remove(), 620);
      return;
    }
    state.unlocked = false;
    bindShell();
    renderView("library");
    app.hidden = false;
    bootEl.classList.add("done");
    setTimeout(() => bootEl.remove(), 620);
    if (state.settings.fontFamily === "custom" && state.settings.fontPath) {
      ensureCustomFont().catch((e) => {
        state.customFontLoaded = false;
        toast(`字体加载失败：${e?.message || e}`, "err", 5200);
      });
    }
    if (state.settings.davAuto && state.settings.davUrl) {
      setTimeout(() => {
        invoke("webdav_sync", { mode: "merge" })
          .then((r) => toast(`自动同步：${r.message}`, "ok", 3600))
          .catch(() => {});
      }, 2600);
    }
    // 从资源管理器双击电子书启动时，等首屏稳定后再导入，避免拖慢启动。
    setTimeout(async () => {
      try {
        const paths = await invoke("startup_files");
        if (Array.isArray(paths) && paths.length) await importFiles(paths);
      } catch {}
    }, 700);
  } catch (e) {
    bootEl.classList.add("failed");
    bootEl.innerHTML = `<div class="boot-mark" style="opacity:.6">
      <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M20 12v9m0 5v.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
    </div>
    <div class="boot-name" style="font-size:22px">启动失败</div>
    <div class="boot-sub" style="max-width:420px;text-align:center;line-height:1.9;letter-spacing:0">${String(e?.message || e)}</div>
    <button class="btn" style="margin-top:22px" onclick="location.reload()">重试</button>`;
  }
}

boot();

