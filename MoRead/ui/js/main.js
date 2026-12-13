import { invoke, listen, platformWindow } from "./api.js";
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
import { renderSettings } from "./settings.js";
import { renderStats } from "./stats.js";
import { renderSync } from "./sync.js";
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
  ["reader", "阅读", "book"],
  ["notes", "笔记", "note"],
  ["excerpts", "摘录", "quote"],
  ["stats", "统计", "chart"],
  ["sync", "同步", "sync"],
  ["ai", "AI 问答", "sparkle"],
  ["settings", "设置", "gear"],
];

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const APP_VERSION = "0.17Beta";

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
  <div class="rail-divider"></div>
  <div class="rail-foot">
    <span class="rail-ver">v${APP_VERSION}</span>
    <button class="rail-toggle" data-act="rail" title="${s.sidebarCollapsed ? "展开侧栏" : "收起侧栏"}">${iconSvg(s.sidebarCollapsed ? "right" : "left")}</button>
  </div>`;
}

function dockHtml() {
  return NAV.map(
    ([id, label, ico]) => `<button data-nav="${id}" class="${id === "library" ? "active" : ""}" title="${label}">
      ${iconSvg(ico)}<small>${label}</small>
    </button>`
  ).join("");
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

function renderView(view) {
  const main = document.getElementById("main");
  if (!main || view === "reader") return applyNav(view);
  if (view === "library") {
    renderLibrary(main);
    setTitleMeta("本地书库");
  } else if (view === "notes") {
    renderNotes(main);
    setTitleMeta("书签与笔记");
  } else if (view === "excerpts") {
    renderExcerpts(main);
    setTitleMeta("摘录整理");
  } else if (view === "stats") {
    renderStats(main);
    setTitleMeta("阅读痕迹");
  } else if (view === "sync") {
    renderSync(main);
    setTitleMeta("云端同步");
  } else if (view === "ai") {
    renderAi(main);
    setTitleMeta("AI 问答");
  } else if (view === "settings") {
    renderSettings(main);
    setTitleMeta("偏好设置");
  }
  applyNav(view);
  main.scrollTop = 0;
}

async function navigate(view) {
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

const WINDOW_PRESETS = [
  ["phone", "手机", "390 × 844", 390, 844],
  ["tablet", "平板", "820 × 1080", 820, 1080],
  ["square", "小窗", "540 × 540", 540, 540],
  ["compact", "竖屏", "460 × 720", 460, 720],
  ["wide", "宽屏", "1280 × 800", 1280, 800],
];

function closeSizeMenu() {
  document.querySelector(".win-size-pop")?.remove();
}
function bindWindowSizeMenu() {
  const anchor = document.getElementById("winSize");
  if (!anchor) return;
  anchor.addEventListener("click", (e) => {
    e.stopPropagation();
    if (document.querySelector(".win-size-pop")) return closeSizeMenu();
    const pop = document.createElement("div");
    pop.className = "win-size-pop";
    pop.innerHTML = `<div class="wsp-head"><span>窗口尺寸</span><small>可拖边缘自由缩放</small></div>
      ${WINDOW_PRESETS.map(
        ([id, label, size, w, h]) =>
          `<button class="wsp-item" data-size="${id}" data-w="${w}" data-h="${h}"><span>${label}</span><small>${size}</small></button>`
      ).join("")}`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = `${Math.round(r.bottom + 8)}px`;
    pop.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    requestAnimationFrame(() => pop.classList.add("show"));
    pop.addEventListener("click", (ev) => {
      const item = ev.target.closest("[data-size]");
      if (!item) return;
      invoke("win_resize", { width: Number(item.dataset.w), height: Number(item.dataset.h) })
        .then(() => toast(`已切换到${item.querySelector("span").textContent}尺寸`, "ok", 2200))
        .catch((err) => toast(String(err), "err"));
      closeSizeMenu();
    });
  });
  document.addEventListener("pointerdown", (e) => {
    if (!document.querySelector(".win-size-pop")) return;
    if (e.target.closest(".win-size-pop") || e.target.closest("#winSize")) return;
    closeSizeMenu();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSizeMenu();
  });
}

function bindShell() {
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
  };
  rail.addEventListener("click", onNavClick);
  dock?.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]")?.dataset.nav;
    if (nav) navigate(nav);
  });

  document.getElementById("brandMark")?.addEventListener("click", () => navigate("library"));
  document.getElementById("brandName")?.addEventListener("click", () => navigate("library"));

  document.getElementById("winMin").addEventListener("click", () => invoke("win_min").catch(() => {}));
  document.getElementById("winMax").addEventListener("click", () => invoke("win_max").catch(() => {}));
  document.getElementById("winClose").addEventListener("click", () => invoke("win_close").catch(() => {}));
  bindWindowSizeMenu();

  const titlebar = document.getElementById("titlebar");
  titlebar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button, input, select, a")) return;
    invoke("win_drag").catch(() => {});
  });
  titlebar.addEventListener("dblclick", (e) => {
    if (e.target.closest("button, input, select, a")) return;
    invoke("win_max").catch(() => {});
  });

  bus.on("nav", ({ view }) => {
    state.view = view;
    renderView(view);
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
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushReader();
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
    toast("BTND 更新结束，正在刷新", "ok", 2600);
    refreshBtndShelf();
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
  if (mod && ["1", "2", "3", "4", "5", "6", "7", "8"].includes(e.key)) {
    e.preventDefault();
    const target = ["library", "reader", "notes", "excerpts", "stats", "sync", "ai", "settings"][Number(e.key) - 1];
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

async function boot() {
  invoke("ui_ready").catch(() => {});
  const bootEl = document.getElementById("boot");
  const app = document.getElementById("app");
  try {
    const [data] = await Promise.all([invoke("bootstrap"), delay(140)]);
    state.settings = { ...DEFAULTS, ...(data.settings || {}) };
    state.library = data.library || [];
    state.stats = data.stats || { days: {}, slots: {} };
    state.fonts = data.fonts || [];
    state.version = data.version || APP_VERSION;
    state.unlocked = false;
    state.dataDir = data.dataDir || "";
    applyAppearance();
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
    <div class="boot-name" style="font-size:22px">书库没有打开</div>
    <div class="boot-sub" style="max-width:420px;text-align:center;line-height:1.9;letter-spacing:0">${String(e?.message || e)}</div>
    <button class="btn" style="margin-top:22px" onclick="location.reload()">重新尝试</button>`;
  }
}

boot();

