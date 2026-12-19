import { invoke, listen } from "./api.js";

const $ = (sel) => document.querySelector(sel);
const el = {
  mini: $("#mini"),
  body: $("#mBody"),
  content: $("#mContent"),
  title: $("#mTitle"),
  label: $("#mLabel"),
  bar: $("#mBar"),
  pct: $("#mPct"),
  settings: $("#mSettings"),
};

let payload = null;
let autoTimer = 0;
let saveTimer = 0;
let lastSent = 0;

const FONTS = {
  serif: `"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, serif`,
  sans: `"Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif`,
  kai: `"KaiTi", "STKaiti", "Kaiti SC", "楷体", serif`,
  fzxbs: `"FZXBS", "Source Han Serif SC", "Songti SC", SimSun, serif`,
};

function miniFontStack(family = "serif") {
  const fam = String(family || "serif");
  if (fam.startsWith("sys:")) {
    const name = fam.slice(4).replace(/["\\<>]/g, "").trim();
    if (name) return `"${name}", "Source Han Serif SC", "Songti SC", SimSun, serif`;
  }
  return FONTS[fam] || FONTS.serif;
}

function escapeHtml(s = "") {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function hexToRgba(hex, alpha) {
  const m = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(m)) return `rgba(246, 240, 228, ${alpha})`;
  const n = parseInt(m, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function applySkin(p) {
  const s = p.settings || {};
  const dark = !!p.dark || isDarkHex(s.bg);
  document.body.classList.toggle("dark", dark);
  const bg = s.bg || (dark ? "#1C2026" : "#E7EAF0");
  const alpha = Math.min(1, Math.max(0.45, Number(s.opacity ?? 0.96)));
  el.mini.style.background = hexToRgba(bg, alpha);
  el.mini.style.setProperty("--m-bg", bg);
  el.mini.style.setProperty("--m-size", `${Number(s.fontSize || 18)}px`);
  el.mini.style.setProperty("--m-lh", String(s.lineHeight || 1.9));
  el.mini.style.setProperty("--m-gap", `${Number(s.gap ?? 1)}em`);
  el.mini.style.setProperty("--m-margin", `${Number(s.margin || 28)}px`);
  el.mini.style.setProperty("--m-font", miniFontStack(s.fontFamily));
  if (p.accent) el.mini.style.setProperty("--m-accent", p.accent);
  document.querySelectorAll("#msBg [data-mbg]").forEach((b) => b.classList.toggle("active", (b.dataset.mbg || "") === (s.bg || "")));
  el.settings.classList.toggle("dark", dark);
}

function isDarkHex(hex) {
  const m = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(m)) return false;
  const n = parseInt(m, 16);
  const luma = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return luma < 0.45;
}

function render(p) {
  payload = p;
  applySkin(p);
  el.title.textContent = `${p.title}${p.author ? " · " + p.author : ""}`;
  el.label.textContent = `${p.chapterLabel || "第 " + (p.chapterIndex + 1) + " 章"} · ${p.chapterIndex + 1}/${p.chapterCount}`;
  const body = document.createElement("div");
  body.innerHTML = p.html || "";
  // 小窗自己已经有一行章节标题，正文里再带一份 chapter-head 会重复。
  body.querySelectorAll(".chapter-head, .ch-vol, .ch-kicker").forEach((n) => n.remove());
  const firstHeading = body.querySelector("h1, h2");
  if (firstHeading && (firstHeading.textContent || "").trim() === (p.chapterTitle || "").trim()) {
    firstHeading.remove();
  }
  el.content.innerHTML = `<h1 class="m-ch-title">${escapeHtml(p.chapterTitle || "")}</h1>${body.innerHTML}`;
  el.body.scrollTop = 0;
  paintProgress(p.percent || 0);
  syncControls();
  scheduleAuto();
}

function paintProgress(pct) {
  const v = Math.max(0, Math.min(100, pct));
  el.bar.style.width = `${v}%`;
  el.pct.textContent = `${Math.round(v)}%`;
}

function localPercent() {
  if (!payload) return 0;
  const max = el.body.scrollHeight - el.body.clientHeight;
  const within = max > 4 ? el.body.scrollTop / max : 1;
  const per = 100 / Math.max(1, payload.chapterCount);
  return Math.min(100, payload.chapterIndex * per + within * per);
}

function syncControls() {
  const s = payload?.settings || {};
  $("#msOpacity").value = Math.round((s.opacity ?? 0.96) * 100);
  $("#msOpacityVal").textContent = `${Math.round((s.opacity ?? 0.96) * 100)}%`;
  $("#msSize").value = s.fontSize || 18;
  $("#msSizeVal").textContent = `${s.fontSize || 18}px`;
  $("#msLh").value = s.lineHeight || 1.9;
  $("#msLhVal").textContent = Number(s.lineHeight || 1.9).toFixed(1);
  $("#msGap").value = s.gap ?? 1;
  $("#msGapVal").textContent = Number(s.gap ?? 1).toFixed(2);
  $("#msMargin").value = s.margin ?? 28;
  $("#msMarginVal").textContent = `${s.margin ?? 28}px`;
  $("#msFont").value = s.fontFamily || "serif";
  $("#msTurn").value = String(s.autoTurnSec || 0);
  $("#msTop").classList.toggle("on", s.alwaysOnTop !== false);
  $("#mPin")?.classList.toggle("on", s.alwaysOnTop !== false);
}

function pushSettings() {
  if (!payload) return;
  applySkin(payload);
  invoke("mini_apply", { mini: payload.settings }).catch(() => {});
}

/* ------------------------------- 进度回写 ------------------------------- */
function reportProgress(force = false) {
  if (!payload) return;
  const now = Date.now();
  if (!force && now - lastSent < 1400) return;
  lastSent = now;
  const pct = localPercent();
  paintProgress(pct);
  invoke("mini_progress", {
    id: payload.bookId,
    chapter: payload.chapterIndex,
    scroll: el.body.scrollTop,
    percent: pct,
  }).catch(() => {});
}

function flushOnExit() {
  if (!payload) return;
  try {
    invoke("mini_progress", {
      id: payload.bookId,
      chapter: payload.chapterIndex,
      scroll: el.body.scrollTop,
      percent: localPercent(),
    });
  } catch {}
}

/* -------------------------------- 自动翻页 ------------------------------- */
function scheduleAuto() {
  clearInterval(autoTimer);
  const sec = Number(payload?.settings?.autoTurnSec || 0);
  if (!sec) return;
  autoTimer = setInterval(() => {
    const max = el.body.scrollHeight - el.body.clientHeight;
    if (max > 8 && el.body.scrollTop < max - 8) {
      el.body.scrollTop = Math.min(max, el.body.scrollTop + el.body.clientHeight * 0.92);
      reportProgress(true);
    } else {
      turn(1);
    }
  }, sec * 1000);
}

/* --------------------------------- 翻页 --------------------------------- */
async function turn(dir) {
  if (!payload) return;
  try {
    reportProgress(true);
    const next = await invoke("mini_turn", { dir });
    if (next) render(next);
  } catch (e) {
    /* 章节到头时静默 */
  }
}

async function openChapter(index) {
  try {
    const p = await invoke("mini_chapter", { index });
    if (p) render(p);
  } catch {}
}

/* ------------------------------- 交互绑定 ------------------------------- */
function bind() {
  $("#mDrag").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button")) return;
    invoke("mini_drag").catch(() => {});
  });

  $("#mPrev").addEventListener("click", () => turn(-1));
  $("#mNext").addEventListener("click", () => turn(1));
  $("#mClose").addEventListener("click", () => {
    flushOnExit();
    invoke("mini_close").catch(() => {});
  });
  $("#mSet").addEventListener("click", (e) => {
    e.stopPropagation();
    el.settings.hidden = !el.settings.hidden;
  });
  document.addEventListener("pointerdown", (e) => {
    if (el.settings.hidden) return;
    if (el.settings.contains(e.target) || e.target.closest("#mSet")) return;
    el.settings.hidden = true;
  });

  el.body.addEventListener("scroll", () => reportProgress(false), { passive: true });
  window.addEventListener("pagehide", flushOnExit);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnExit();
  });

  document.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    if (["input", "select", "textarea"].includes(tag)) return;
    if (e.key === "Escape") {
      if (!el.settings.hidden) {
        el.settings.hidden = true;
        return;
      }
      flushOnExit();
      invoke("mini_close").catch(() => {});
      return;
    }
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      const max = el.body.scrollHeight - el.body.clientHeight;
      if (max > 8 && el.body.scrollTop < max - 8) el.body.scrollTop = Math.min(max, el.body.scrollTop + el.body.clientHeight * 0.92);
      else turn(1);
    }
    if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      if (el.body.scrollTop > 4) el.body.scrollTop = Math.max(0, el.body.scrollTop - el.body.clientHeight * 0.92);
      else turn(-1);
    }
    if (e.key === "ArrowDown" || e.key === " ") {
      e.preventDefault();
      const max = el.body.scrollHeight - el.body.clientHeight;
      if (max > 8 && el.body.scrollTop < max - 8) el.body.scrollTop = Math.min(max, el.body.scrollTop + el.body.clientHeight * 0.82);
      else turn(1);
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (el.body.scrollTop > 4) el.body.scrollTop = Math.max(0, el.body.scrollTop - el.body.clientHeight * 0.82);
      else turn(-1);
    }
  });

  el.body.addEventListener("dblclick", () => {
    el.settings.hidden = true;
  });

  /* --- 设置控件 --- */
  const s = () => payload.settings;
  document.querySelectorAll("#msBg [data-mbg]").forEach((b) =>
    b.addEventListener("click", () => {
      s().bg = b.dataset.mbg || "";
      pushSettings();
    })
  );

  const bindRange = (id, valId, key, scale, fmt) => {
    const input = $(id);
    input.addEventListener("input", () => {
      const raw = parseFloat(input.value);
      s()[key] = scale === 1 ? raw : raw / scale;
      $(valId).textContent = fmt(raw);
      pushSettings();
    });
  };
  bindRange("#msOpacity", "#msOpacityVal", "opacity", 100, (v) => `${Math.round(v)}%`);
  bindRange("#msSize", "#msSizeVal", "fontSize", 1, (v) => `${v}px`);
  bindRange("#msLh", "#msLhVal", "lineHeight", 1, (v) => Number(v).toFixed(1));
  bindRange("#msGap", "#msGapVal", "gap", 1, (v) => Number(v).toFixed(2));
  bindRange("#msMargin", "#msMarginVal", "margin", 1, (v) => `${v}px`);

  $("#msFont").addEventListener("change", (e) => {
    s().fontFamily = e.target.value;
    pushSettings();
  });
  $("#msTurn").addEventListener("change", (e) => {
    s().autoTurnSec = Number(e.target.value);
    pushSettings();
    scheduleAuto();
  });
  $("#msTop").addEventListener("click", () => {
    s().alwaysOnTop = !(s().alwaysOnTop !== false);
    $("#msTop").classList.toggle("on", s().alwaysOnTop);
    $("#mPin")?.classList.toggle("on", s().alwaysOnTop !== false);
    inviteTop();
  });
  $("#mPin")?.addEventListener("click", () => {
    s().alwaysOnTop = !(s().alwaysOnTop !== false);
    $("#mPin").classList.toggle("on", s().alwaysOnTop !== false);
    $("#msTop").classList.toggle("on", s().alwaysOnTop !== false);
    inviteTop();
  });

  function inviteTop() {
    invoke("mini_apply", { mini: s() })
      .then(() => toastTop())
      .catch(() => {});
  }
  let topToast = 0;
  function toastTop() {
    el.settings.style.boxShadow = `0 0 0 2px var(--m-accent) inset, 0 22px 46px -22px rgba(20,18,16,.6)`;
    clearTimeout(topToast);
    topToast = setTimeout(() => (el.settings.style.boxShadow = ""), 420);
  }
}

async function loadMiniFonts() {
  const sel = $("#msFont");
  if (!sel) return;
  const keep = sel.value;
  sel.innerHTML = `<option value="serif">宋体</option><option value="sans">黑体</option><option value="kai">楷体</option><option value="fzxbs">仿宋</option>`;
  try {
    const sys = await invoke("list_system_fonts");
    if (Array.isArray(sys) && sys.length) {
      const g = document.createElement("optgroup");
      g.label = "系统字体";
      for (const name of sys) {
        const o = document.createElement("option");
        o.value = `sys:${name}`;
        o.textContent = name;
        g.appendChild(o);
      }
      sel.appendChild(g);
    }
  } catch {}
  if (keep) sel.value = keep;
}

/* --------------------------------- 启动 --------------------------------- */
async function boot() {
  bind();
  await loadMiniFonts();
  try {
    const p = await invoke("mini_payload");
    if (p) render(p);
  } catch (e) {
    el.content.innerHTML = `<p style="color:var(--m-faint)">小窗还没有要读的书。<br>在墨悦里打开一本书，再点阅读页顶部的小窗按钮。</p>`;
  }
  listen("mini-reload", async () => {
    try {
      const p = await invoke("mini_payload");
      if (p) render(p);
    } catch {}
  });
  const reloadIfEmpty = async () => {
    if (payload) return;
    try {
      const p = await invoke("mini_payload");
      if (p) render(p);
    } catch {}
  };
  window.addEventListener("focus", reloadIfEmpty);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reloadIfEmpty();
  });
  listen("mini-settings", (ev) => {
    if (!payload || !ev?.payload) return;
    payload.settings = { ...payload.settings, ...ev.payload };
    applySkin(payload);
    syncControls();
    scheduleAuto();
  });
  setTimeout(() => reportProgress(true), 1200);
}

boot();
