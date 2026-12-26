import { emit, invoke, ROLE } from "./api.js";
import { go } from "./bus.js";
import { icon } from "./icons.js";
import {
  DEFAULTS,
  activateCssPreset,
  applyAppearance,
  applyReaderStyle,
  cancelPendingSave,
  decodeFontChoice,
  defaultReadingFor,
  ensureCustomFont,
  fontChoiceValue,
  fontOptionsHtml,
  lastReadBook,
  newCssId,
  normalizeCssLibrary,
  readerCfg,
  saveSettings,
  setGlobalMode,
  state,
} from "./store.js";
import { closeLayers, confirmDialog, escapeHtml, modal, openLayer, promptDialog, toast } from "./ui.js";
import { applyReaderMode, leaveReader } from "./reader.js";
import { renderAiSettings } from "./ai.js";
import { openDocs } from "./docs.js";
import { renderSyncPanel } from "./sync.js";

const THEMES = [
  ["paper", "纸质", "自然有机", "暖白纸面、陶土与鼠尾草色"],
  ["minimal", "简约", "极简", "黑白高对比，克制清爽"],
  ["neu", "新拟态", "Soft UI", "柔和浮雕与投影"],
];

const ACCENTS = [
  ["#6C79F0", "靛蓝"],
  ["#D67A5A", "砖橙"],
  ["#C98A6B", "陶土"],
  ["#7C9A6D", "苔绿"],
  ["#6C8AB0", "雾蓝"],
  ["#A97BA8", "藕紫"],
  ["#C2A15B", "秋黄"],
  ["#8C8C93", "铅灰"],
];

const UI_BG_PRESETS = [
  ["", "默认"],
  ["#E8ECF2", "霜蓝"],
  ["#EEF1F6", "浅灰"],
  ["#F1EDE6", "米白"],
  ["#E8F0E8", "淡绿"],
  ["#EEEAF4", "淡紫"],
  ["#F5ECEA", "浅粉"],
  ["#F6EFE1", "纸白"],
  ["#1B1F24", "墨夜"],
];

const UI_SCALES = [
  [0.9, "90%"],
  [1, "100%"],
  [1.1, "110%"],
  [1.25, "125%"],
  [1.4, "140%"],
];

const TABS = [
  { id: "appearance", label: "外观", icon: "palette", title: "外观", sub: "主题、配色与整体风格" },
  { id: "reading", label: "阅读", icon: "read", title: "阅读", sub: "正文排版与翻页方式" },
  { id: "fonts", label: "字体", icon: "type", title: "字体", sub: "内置字体、已导入字体与系统字体" },
  { id: "mini", label: "阅读小窗", icon: "window", title: "阅读小窗", sub: "浮动小窗的样式与行为" },
  { id: "window", label: "窗口与快捷键", icon: "settings", title: "窗口与快捷键", sub: "老板键、托盘与窗口行为" },
  { id: "sync", label: "同步", icon: "sync", title: "同步", sub: "WebDAV 云端同步" },
  { id: "storage", label: "存储", icon: "folder", title: "存储", sub: "数据目录、缓存与备份" },
  { id: "btnd", label: "番茄书库", icon: "tomato", title: "番茄书库", sub: "BetterTND 联动" },
  { id: "ai", label: "AI", icon: "sparkle", title: "AI 设置", sub: "服务商、密钥、称呼与上下文" },
  { id: "privacy", label: "统计与隐私", icon: "lock", title: "统计与隐私", sub: "阅读统计与阅读密码" },
  { id: "reset", label: "恢复出厂设置", icon: "power", title: "恢复出厂设置", sub: "清除全部个人数据", danger: true },
  { id: "about", label: "关于", icon: "info", title: "关于墨悦", sub: "版本与文档" },
];

let activeTab = "appearance";
let winEl = null;
let factoryTimer = 0;

function q(sel) {
  return winEl ? winEl.querySelector(sel) : null;
}
function qa(sel) {
  return winEl ? [...winEl.querySelectorAll(sel)] : [];
}

function refresh() {
  applyAppearance();
  const reader = document.getElementById("reader");
  if (reader) applyReaderStyle(reader);
}

/* ------------------------------- 外观 ------------------------------- */
function themeCards() {
  return THEMES.map(
    ([id, name, en, desc]) => `<button class="theme-card ${state.settings.theme === id ? "active" : ""}" data-theme="${id}">
        <div class="theme-preview tp-${id === "paper" ? "paper" : id === "minimal" ? "min" : "neu"}">
          <i class="tp-side"></i><span class="tp-word">山月</span><i class="tp-rule"></i><i class="tp-lines"></i><i class="tp-seal"></i>
        </div>
        <div class="tc-name">${name}<span>${en}</span></div>
        <div class="tc-desc">${desc}</div>
      </button>`
  ).join("");
}

function tabAppearance() {
  const s = state.settings;
  const customAccent = !!s.accent && !ACCENTS.some(([hex]) => hex.toLowerCase() === String(s.accent).toLowerCase());
  const neuBg = s.bgColor || "";
  const customBg = !!neuBg && !UI_BG_PRESETS.some(([v]) => v && v.toLowerCase() === neuBg.toLowerCase());
  return `<section class="panel">
    <div class="panel-head"><h2>主题</h2><p>三套界面风格，可随时切换。</p></div>
    <div class="theme-cards" id="themeCards">${themeCards()}</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>颜色</h2><p>主题色与界面背景色。</p></div>
    ${
      (s.theme || "neu") === "paper"
        ? `<div class="row"><div><div class="row-label">主题色</div><div class="row-sub">纸质主题使用固定配色：树皮棕、鼠尾草绿与陶土色</div></div></div>`
        : `<div class="row" style="align-items:flex-start">
      <div><div class="row-label">主题色</div><div class="row-sub">按钮、进度条与高亮颜色</div></div>
      <div class="accent-row" id="accentRow">
        ${ACCENTS.map(
          ([hex, name]) =>
            `<button class="accent-dot ${(s.accent || "").toLowerCase() === hex.toLowerCase() ? "active" : ""}" style="--ac:${hex}" data-accent="${hex}" title="${name}" aria-label="${name}"></button>`
        ).join("")}
        <input class="accent-custom ${customAccent ? "active" : ""}" type="color" id="accentPick" value="${s.accent || "#6C79F0"}" title="自定义主题色" aria-label="自定义主题色">
        <button class="btn sm" id="accentReset">跟随主题</button>
      </div>
    </div>`
    }
    ${
      (s.theme || "neu") === "neu"
        ? ""
        : ""
    }
    <div class="row" id="neuBgRow" style="align-items:flex-start">
      <div><div class="row-label">背景色</div><div class="row-sub">统一应用于软件界面与阅读页</div></div>
      <div class="size-chips" id="uiBgRow">
        ${UI_BG_PRESETS.map(
          ([v, n]) =>
            `<button class="size-chip bg-chip ${(neuBg || "").toLowerCase() === v.toLowerCase() ? "active" : ""}" data-uibg="${v}" style="${v ? `--sw:${v}` : ""}">${n}</button>`
        ).join("")}
        <input class="accent-custom ${customBg ? "active" : ""}" type="color" id="uiBgPick" value="${/^#[0-9a-fA-F]{6}$/.test(neuBg) ? neuBg : "#E8ECF2"}" title="自定义背景色" aria-label="自定义背景色">
        <button class="btn sm" id="uiBgWallpaper" title="从系统壁纸自动取色作为背景色">从系统壁纸取色</button>
      </div>
    </div>
    <div class="row" id="uiRadiusRow" style="align-items:center">
      <div><div class="row-label">圆角大小</div><div class="row-sub">卡片、按钮与输入框的圆角，可拖动调节</div></div>
      <div class="size-chips" style="align-items:center;gap:10px">
        <input type="range" id="uiRadiusRange" min="0.5" max="1.6" step="0.05" value="${Math.min(1.6, Math.max(0.5, Number(s.uiRadius) || 1))}" style="width:150px">
        <span id="uiRadiusVal" style="font-variant-numeric:tabular-nums;min-width:44px;text-align:center">${Math.round((Number(s.uiRadius) || 1) * 100)}%</span>
        <button class="btn sm" id="uiRadiusReset">默认</button>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>整体风格</h2><p>软件界面与阅读页使用同一套风格和明暗。</p></div>
    <div class="row">
      <div><div class="row-label">风格</div><div class="row-sub">日间、夜间、护眼或夜晚护眼</div></div>
      <div class="seg" id="setReadMode">
        <button data-readmode="day" class="${(s.mode || "day") === "day" ? "active" : ""}">日间</button>
        <button data-readmode="night" class="${s.mode === "night" ? "active" : ""}">夜间</button>
        <button data-readmode="eye" class="${s.mode === "eye" ? "active" : ""}">护眼</button>
        <button data-readmode="nighteye" class="${s.mode === "nighteye" ? "active" : ""}">夜晚护眼</button>
      </div>
    </div>
    <div class="row">
      <div><div class="row-label">高对比度</div><div class="row-sub">增强正文与背景反差</div></div>
      <button class="switch ${s.highContrast ? "on" : ""}" id="swContrast"></button>
    </div>
    <div class="settings-note">选择「夜晚护眼」会自动把字号调到 22px、页边距调到 22px，并将正文改为偏灰的柔和文字色。</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>界面大小</h2><p>整体缩放软件界面，适配不同尺寸窗口与高分屏；设置窗口与主窗口同步生效。</p></div>
    <div class="row">
      <div><div class="row-label">界面缩放</div><div class="row-sub">缩放会同时改变字号、间距与控件大小</div></div>
      <div class="size-chips" id="uiScaleRow">
        ${UI_SCALES.map(
          ([v, n]) => `<button class="size-chip ${Math.abs((Number(s.uiScale) || 1) - v) < 0.01 ? "active" : ""}" data-uiscale="${v}">${n}</button>`
        ).join("")}
      </div>
    </div>
  </section>`;
}

function bindAppearance() {
  qa("#themeCards [data-theme]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.theme = btn.dataset.theme;
      refresh();
      saveSettings();
      rerender();
    })
  );

  const setAccent = (hex) => {
    state.settings.accent = hex || "";
    applyAppearance();
    qa(".accent-dot").forEach((d) => d.classList.toggle("active", (d.dataset.accent || "").toLowerCase() === String(hex || "").toLowerCase()));
    q("#accentPick")?.classList.toggle("active", !!hex && !q(".accent-dot.active"));
    saveSettings(30);
  };
  qa(".accent-dot").forEach((dot) => dot.addEventListener("click", () => setAccent(dot.dataset.accent)));
  q("#accentPick")?.addEventListener("input", (e) => setAccent(e.target.value.toUpperCase()));
  q("#accentReset")?.addEventListener("click", () => setAccent(""));

  const setUiBg = (hex) => {
    const v = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : "";
    state.settings.bgColor = v;
    applyAppearance();
    qa("#uiBgRow [data-uibg]").forEach((b) => b.classList.toggle("active", (b.dataset.uibg || "").toLowerCase() === v.toLowerCase()));
    q("#uiBgPick")?.classList.toggle("active", !!v && !q("#uiBgRow .bg-chip.active"));
    saveSettings(30);
  };
  qa("#uiBgRow [data-uibg]").forEach((btn) => btn.addEventListener("click", () => setUiBg(btn.dataset.uibg || "")));
  q("#uiBgPick")?.addEventListener("input", (e) => setUiBg(e.target.value));
  q("#uiBgWallpaper")?.addEventListener("click", async () => {
    try {
      const hex = await invoke("wallpaper_color");
      if (!/^#[0-9a-fA-F]{6}$/.test(hex || "")) throw new Error("未取到有效颜色");
      state.settings.bgColor = hex.toUpperCase();
      applyAppearance();
      qa("#uiBgRow [data-uibg]").forEach((b) => b.classList.toggle("active", (b.dataset.uibg || "").toLowerCase() === hex.toLowerCase()));
      q("#uiBgPick")?.classList.toggle("active", true);
      const pick = q("#uiBgPick");
      if (pick) pick.value = hex;
      saveSettings(30);
      toast(`已从系统壁纸取色：${hex.toUpperCase()}`, "ok", 2200);
    } catch (e) {
      toast(`壁纸取色失败：${e?.message || e}`, "err", 3200);
    }
  });

  const setRadius = (k, persist = true) => {
    const v = Math.min(1.6, Math.max(0.5, Number(k) || 1));
    state.settings.uiRadius = Math.round(v * 100) / 100;
    applyAppearance();
    const range = q("#uiRadiusRange");
    if (range) range.value = String(v);
    const val = q("#uiRadiusVal");
    if (val) val.textContent = `${Math.round(v * 100)}%`;
    if (persist) saveSettings(30);
  };
  q("#uiRadiusRange")?.addEventListener("input", (e) => setRadius(e.target.value, false));
  q("#uiRadiusRange")?.addEventListener("change", (e) => setRadius(e.target.value, true));
  q("#uiRadiusReset")?.addEventListener("click", () => setRadius(1));

  qa("#setReadMode [data-readmode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const mode = setGlobalMode(btn.dataset.readmode);
      qa("#setReadMode [data-readmode]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
      if (mode === "nighteye") toast("夜晚护眼：字号 22px · 边距 22px · 灰色文字", "", 2600);
    })
  );

  q("#swContrast")?.addEventListener("click", (e) => {
    state.settings.highContrast = !state.settings.highContrast;
    e.currentTarget.classList.toggle("on", state.settings.highContrast);
    refresh();
    saveSettings();
  });

  qa("#uiScaleRow [data-uiscale]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const v = parseFloat(btn.dataset.uiscale) || 1;
      state.settings.uiScale = v;
      qa("#uiScaleRow [data-uiscale]").forEach((b) =>
        b.classList.toggle("active", Math.abs(v - (parseFloat(b.dataset.uiscale) || 1)) < 0.01)
      );
      saveSettings(30);
      toast(`界面缩放：${Math.round(v * 100)}%`, "", 1500);
    })
  );
}

function bindRange(id, key, fmt, label) {
  const el = document.getElementById(id);
  el?.addEventListener("input", () => {
    state.settings[key] = parseFloat(el.value);
    const out = document.getElementById(label);
    if (out) out.textContent = fmt(state.settings[key]);
    refresh();
    saveSettings();
  });
}

/* ------------------------------- 阅读 ------------------------------- */
function tabReading() {
  const s = state.settings;
  return `<section class="panel">
    <div class="panel-head"><h2>正文</h2><p>字号、行距与页边距。</p></div>
    <div class="row"><div class="row-label">字号</div><div class="row-side" style="width:190px"><input class="range" type="range" id="setSize" min="14" max="32" step="1" value="${s.fontSize}"><span class="range-val" id="valSize">${s.fontSize}px</span></div></div>
    <div class="row"><div class="row-label">行距</div><div class="row-side" style="width:190px"><input class="range" type="range" id="setLh" min="1.4" max="2.6" step="0.05" value="${s.lineHeight}"><span class="range-val" id="valLh">${s.lineHeight.toFixed(1)}</span></div></div>
    <div class="row"><div class="row-label">页边距</div><div class="row-side" style="width:190px"><input class="range" type="range" id="setMargin" min="24" max="140" step="2" value="${s.margin}"><span class="range-val" id="valMargin">${s.margin}px</span></div></div>
    <div class="row"><div><div class="row-label">翻页方式</div><div class="row-sub">滚动、翻页或奏折</div></div>
      <div class="seg" id="setMode">
        <button data-mode="scroll" class="${s.pageMode === "scroll" ? "active" : ""}">滚动</button>
        <button data-mode="paged" class="${s.pageMode === "paged" ? "active" : ""}">翻页</button>
        <button data-mode="memorial" class="${s.pageMode === "memorial" ? "active" : ""}">奏折</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">两端对齐</div><div class="row-sub">中文长文排版更整齐</div></div><button class="switch ${s.justify ? "on" : ""}" id="swJustify"></button></div>
    <div class="row"><div><div class="row-label">栏数</div><div class="row-sub">双栏适合平板与宽屏</div></div>
      <div class="seg" id="setCols">
        <button data-cols="1" class="${(s.columns || 1) === 1 ? "active" : ""}">单栏</button>
        <button data-cols="2" class="${(s.columns || 1) === 2 ? "active" : ""}">双栏</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">标题对齐</div><div class="row-sub">章节标题居中或靠左</div></div>
      <div class="seg" id="setTitleAlign">
        <button data-align="center" class="${(s.titleAlign || "center") !== "left" ? "active" : ""}">居中</button>
        <button data-align="left" class="${s.titleAlign === "left" ? "active" : ""}">左对齐</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">简繁转换</div><div class="row-sub">只影响显示，不修改原书</div></div>
      <div class="seg" id="setConvert">
        <button data-convert="none" class="${(s.convert || "none") === "none" ? "active" : ""}">原文</button>
        <button data-convert="s2t" class="${s.convert === "s2t" ? "active" : ""}">简→繁</button>
        <button data-convert="t2s" class="${s.convert === "t2s" ? "active" : ""}">繁→简</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">标点挤压</div><div class="row-sub">收紧标点周围空白</div></div><button class="switch ${s.punctSqueeze !== false ? "on" : ""}" id="swPunctSet"></button></div>
    <div class="row"><div><div class="row-label">断词规则</div><div class="row-sub">长英文与连续字符的换行方式</div></div>
      <div class="seg" id="setBreak">
        <button data-break="normal" class="${(s.wordBreak || "normal") === "normal" ? "active" : ""}">自动</button>
        <button data-break="break-all" class="${s.wordBreak === "break-all" ? "active" : ""}">强制</button>
        <button data-break="keep-all" class="${s.wordBreak === "keep-all" ? "active" : ""}">保留</button>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>阅读辅助</h2><p>自动翻页与休息提醒。</p></div>
    <div class="row"><div><div class="row-label">自动翻页</div><div class="row-sub">阅读时定时前进</div></div>
      <select class="sort-select" id="setAutoTurn">
        ${[[0, "关闭"], [10, "10 秒"], [20, "20 秒"], [30, "30 秒"], [60, "60 秒"]].map(([v, n]) => `<option value="${v}" ${(s.autoTurnSec || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
      </select>
    </div>
    <div class="row"><div><div class="row-label">阅读时长提醒</div><div class="row-sub">每读一段时间提醒休息</div></div>
      <select class="sort-select" id="setReminder">
        ${[[0, "关闭"], [20, "20 分钟"], [30, "30 分钟"], [45, "45 分钟"], [60, "60 分钟"]].map(([v, n]) => `<option value="${v}" ${(s.reminderMin || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
      </select>
    </div>
    <div class="row"><div><div class="row-label">全书阅读卡片</div><div class="row-sub">在最后一章末尾显示阅读卡片，记录时长与起止时间，可分享</div></div><button class="switch ${s.showEndCard !== false ? "on" : ""}" id="swEndCard"></button></div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>新书默认</h2><p>新导入的书首次打开时使用。</p></div>
    <div class="row"><div><div class="row-label">翻页方式</div></div>
      <div class="seg" id="setNewMode">
        <button data-newmode="scroll" class="${(s.newPageMode || "paged") === "scroll" ? "active" : ""}">滚动</button>
        <button data-newmode="paged" class="${(s.newPageMode || "paged") === "paged" ? "active" : ""}">翻页</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">栏数</div></div>
      <div class="seg" id="setNewColumns">
        <button data-newcolumns="1" class="${(s.newColumns || 1) === 1 ? "active" : ""}">单栏</button>
        <button data-newcolumns="2" class="${s.newColumns === 2 ? "active" : ""}">双栏</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">字体</div><div class="row-sub">可选内置、已导入或系统字体</div></div>
      <select class="sort-select font-select" id="setNewFont" style="max-width:240px">
        ${fontOptionsHtml(s.newFontFamily || "", { allowFollow: true })}
      </select>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>格式默认</h2><p>不同格式各自保存一套初始排版。</p></div>
    <div class="format-defaults">
      ${[["epub", "EPUB"], ["pdf", "PDF"], ["comic", "漫画 / CBZ"]].map(([key, label]) => {
        const f = (s.formatDefaults || {})[key] || {};
        return `<div class="format-row" data-fmtrow="${key}">
          <b>${label}</b>
          <select class="sort-select" data-fmt="pageMode"><option value="paged" ${(f.pageMode || "paged") === "paged" ? "selected" : ""}>翻页</option><option value="scroll" ${f.pageMode === "scroll" ? "selected" : ""}>滚动</option></select>
          <select class="sort-select" data-fmt="columns"><option value="1" ${(f.columns || 1) === 1 ? "selected" : ""}>单栏</option><option value="2" ${f.columns === 2 ? "selected" : ""}>双栏</option></select>
          <label class="fmt-size">字号 <input type="number" min="14" max="34" value="${f.fontSize || s.fontSize}" data-fmt="fontSize"></label>
        </div>`;
      }).join("")}
    </div>
    <div class="settings-note">在阅读页「存为格式默认」可把当前排版写入对应格式。</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>重置</h2><p>按范围重置排版，不影响书库文件。</p></div>
    <div class="row"><div><div class="row-label">分级重置</div><div class="row-sub">只重置所选层级</div></div>
      <div class="size-chips">
        <button class="size-chip" id="resetLastBook">当前书</button>
        <button class="size-chip" id="resetFormats">当前格式</button>
        <button class="size-chip" id="resetAllSettings">全部设置</button>
      </div>
    </div>
  </section>`;
}

function bindReading() {
  bindRange("setSize", "fontSize", (v) => `${v}px`, "valSize");
  bindRange("setLh", "lineHeight", (v) => Number(v).toFixed(1), "valLh");
  bindRange("setMargin", "margin", (v) => `${v}px`, "valMargin");

  qa("#setMode [data-mode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.pageMode = btn.dataset.mode;
      qa("#setMode [data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      const reader = document.getElementById("reader");
      if (reader) applyReaderMode({ ...readerCfg(), pageMode: btn.dataset.mode });
      saveSettings();
    })
  );
  q("#swJustify")?.addEventListener("click", (e) => {
    state.settings.justify = !state.settings.justify;
    e.currentTarget.classList.toggle("on", state.settings.justify);
    refresh();
    saveSettings();
  });
  qa("#setCols [data-cols]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.columns = Number(btn.dataset.cols);
      qa("#setCols [data-cols]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );
  qa("#setTitleAlign [data-align]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.titleAlign = btn.dataset.align;
      qa("#setTitleAlign [data-align]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  qa("#setConvert [data-convert]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.convert = btn.dataset.convert;
      qa("#setConvert [data-convert]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  q("#swPunctSet")?.addEventListener("click", (e) => {
    state.settings.punctSqueeze = !(state.settings.punctSqueeze !== false);
    e.currentTarget.classList.toggle("on", state.settings.punctSqueeze);
    saveSettings();
  });
  qa("#setBreak [data-break]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.wordBreak = btn.dataset.break;
      qa("#setBreak [data-break]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );
  q("#setAutoTurn")?.addEventListener("change", (e) => {
    state.settings.autoTurnSec = Number(e.target.value);
    saveSettings();
  });
  q("#setReminder")?.addEventListener("change", (e) => {
    state.settings.reminderMin = Number(e.target.value);
    saveSettings();
  });
  qa("#setNewMode [data-newmode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.newPageMode = btn.dataset.newmode === "scroll" ? "scroll" : "paged";
      qa("#setNewMode [data-newmode]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  qa("#setNewColumns [data-newcolumns]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.newColumns = Number(btn.dataset.newcolumns) === 2 ? 2 : 1;
      qa("#setNewColumns [data-newcolumns]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  q("#setNewTheme")?.addEventListener("change", (e) => {
    state.settings.newThemeMode = e.target.value;
    saveSettings();
  });
  q("#swEndCard")?.addEventListener("click", (e) => {
    state.settings.showEndCard = !(state.settings.showEndCard !== false);
    e.currentTarget.classList.toggle("on", state.settings.showEndCard);
    saveSettings(30);
  });
  q("#setNewFont")?.addEventListener("change", (e) => {
    const v = e.target.value;
    state.settings.newFontFamily = v;
    saveSettings();
  });

  qa("[data-fmtrow]").forEach((row) => {
    const key = row.dataset.fmtrow;
    row.addEventListener("change", () => {
      const base = {
        ...(state.settings.formatDefaults?.[key] || {}),
        pageMode: row.querySelector('[data-fmt="pageMode"]').value,
        columns: Number(row.querySelector('[data-fmt="columns"]').value),
        fontSize: Number(row.querySelector('[data-fmt="fontSize"]').value),
      };
      state.settings.formatDefaults = { ...(state.settings.formatDefaults || {}), [key]: base };
      saveSettings(20);
      toast(`已保存 ${key === "comic" ? "漫画" : key.toUpperCase()} 格式默认`, "ok", 1800);
    });
  });

  q("#resetLastBook")?.addEventListener("click", async () => {
    const book = state.book || lastReadBook();
    if (!book) return toast("还没有打开过书", "", 2000);
    if (!(await confirmDialog("重置当前书", `将重置《${book.title}》的排版与阅读配色，进度和笔记保留。`, "重置"))) return;
    const fresh = defaultReadingFor(book);
    await invoke("save_book_reading", { id: book.id, reading: fresh }).catch(() => {});
    book.reading = fresh;
    book.readingInitialized = true;
    toast("已重置当前书排版", "ok");
  });

  q("#resetFormats")?.addEventListener("click", async () => {
    const book = state.book || lastReadBook();
    if (!book) return toast("还没有打开过书", "", 2000);
    const raw = String(book.format || "").toLowerCase();
    const fmt = ["cbz", "cbr", "zip", "comic", "漫画"].includes(raw) ? "comic" : raw || "epub";
    const label = fmt === "comic" ? "漫画" : fmt.toUpperCase();
    if (!(await confirmDialog(`重置 ${label} 格式默认`, `将清空 ${label} 的格式默认值。`, "重置"))) return;
    const next = { ...(state.settings.formatDefaults || {}) };
    delete next[fmt];
    state.settings.formatDefaults = next;
    saveSettings(20);
    toast(`${label} 格式默认已重置`, "ok");
  });

  q("#resetAllSettings")?.addEventListener("click", async () => {
    if (!(await confirmDialog("恢复全部设置", "外观、阅读、窗口与同步等设置将恢复默认。书库、进度、笔记和字体文件不会删除。", "恢复默认", true))) return;
    const keep = { lastBook: state.settings.lastBook, window: state.settings.window, firstRun: false };
    state.settings = { ...DEFAULTS, ...keep };
    await invoke("save_settings", { settings: state.settings }).catch(() => {});
    refresh();
    rerender();
    toast("全部设置已恢复默认", "ok", 3200);
  });
}

/* ------------------------------- 字体 ------------------------------- */
function tabFonts() {
  const s = state.settings;
  const cur = fontChoiceValue(s.fontFamily, s.fontPath);
  const sysCount = (state.systemFonts || []).length;
  return `<section class="panel">
    <div class="panel-head"><h2>当前正文字体</h2><p>可直接使用电脑已安装的字体，无需导入。</p></div>
    <div class="row" style="align-items:flex-start">
      <div><div class="row-label">选择字体</div><div class="row-sub">内置 ${4} 个 · 已导入 ${state.fonts.length} 个 · 系统字体 ${sysCount} 个</div></div>
      <select class="sort-select font-select" id="mainFontSel" style="max-width:280px">${fontOptionsHtml(cur)}</select>
    </div>
    <div class="type-sample" style="font-family:var(--font-serif);padding:14px 16px;border-radius:12px;background:var(--sunken);margin-top:6px">字体预览：山月不知心里事，水风空落眼前花。</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>已导入字体</h2><p>导入后复制到墨悦数据目录，原文件移动或删除后仍可使用。</p></div>
    <div class="font-bar">
      <button class="btn primary" id="importFonts">${icon("upload")}<span>导入字体</span></button>
      <span class="font-count">${state.fonts.length} 个已导入</span>
    </div>
    <div class="font-scroll">
      ${state.fonts.length
        ? state.fonts
            .map(
              (f) => `<div class="font-choice ${s.fontFamily === "custom" && s.fontPath === f.path ? "active" : ""}" data-fontpath="${escapeHtml(f.path)}">
                <span class="fc-name">${escapeHtml(f.family)}</span>
                <span class="fc-meta">${f.format.toUpperCase()} · ${(f.size / 1024 / 1024).toFixed(1)} MB</span>
                <button class="fc-remove" data-removefont="${escapeHtml(f.path)}" title="移除字体" aria-label="移除字体">${icon("close")}</button>
              </div>`
            )
            .join("")
        : `<div class="note-empty" style="padding:22px">还没有导入字体。支持 TTF、OTF、WOFF、WOFF2。</div>`}
    </div>
  </section>`;
}

function bindFonts() {
  const s = state.settings;
  q("#mainFontSel")?.addEventListener("change", async (e) => {
    const { fontFamily, fontPath } = decodeFontChoice(e.target.value);
    const prev = { family: s.fontFamily, path: s.fontPath };
    s.fontFamily = fontFamily;
    s.fontPath = fontPath;
    if (fontFamily === "custom" && fontPath) {
      try {
        await ensureCustomFont();
      } catch (err) {
        s.fontFamily = prev.family;
        s.fontPath = prev.path;
        state.customFontPath = "";
        state.customFontLoaded = false;
        applyAppearance();
        toast(`字体加载失败：${err?.message || err}`, "err", 5200);
        return;
      }
    }
    applyAppearance();
    saveSettings();
    rerender();
    toast("正文字体已更新", "ok", 1800);
  });

  q("#importFonts")?.addEventListener("click", async () => {
    const btn = q("#importFonts");
    btn.disabled = true;
    btn.classList.add("is-busy");
    try {
      const report = await invoke("pick_fonts");
      state.fonts = report?.fonts || [];
      if (report?.errors?.length) toast(report.errors.slice(0, 3).join("；"), "err", 6200);
      else toast(`已导入字体，当前共 ${state.fonts.length} 个`, "ok");
      rerender();
    } catch (e) {
      toast(`导入字体失败：${e}`, "err", 5200);
    }
  });

  qa("[data-fontpath]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      if (e.target.closest("[data-removefont]")) return;
      const prevFamily = s.fontFamily;
      const prevPath = s.fontPath;
      s.fontFamily = "custom";
      s.fontPath = btn.dataset.fontpath;
      try {
        await ensureCustomFont();
        saveSettings();
        rerender();
        toast("正文字体已更新", "ok", 1800);
      } catch (err) {
        s.fontFamily = prevFamily;
        s.fontPath = prevPath;
        state.customFontPath = "";
        state.customFontLoaded = false;
        applyAppearance();
        toast(`字体加载失败：${err?.message || err}`, "err", 5200);
      }
    })
  );

  qa("[data-removefont]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const path = btn.dataset.removefont;
      const name = btn.closest(".font-choice")?.querySelector(".fc-name")?.textContent || "该字体";
      if (!(await confirmDialog("移除字体", `从字体库移除「${name}」？若正在使用会恢复为内置宋体。`, "移除"))) return;
      try {
        const report = await invoke("remove_font", { path });
        state.fonts = report?.fonts || [];
        if (state.settings.fontFamily === "custom" && state.settings.fontPath === path) {
          state.settings.fontFamily = "serif";
          state.settings.fontPath = "";
          state.customFontPath = "";
          state.customFontLoaded = false;
          applyAppearance();
          saveSettings();
        }
        rerender();
        toast("字体已移除", "ok");
      } catch (err) {
        toast(String(err), "err");
      }
    })
  );
}

/* ---------------------------- CSS 库（外观/阅读） ---------------------------- */
function cssLibMarkup(s) {
  const lib = s.cssLib || [];
  if (!lib.length) {
    return `<div class="css-lib-empty">${icon("palette")}<span>还没有导入样式，可一次选择多份 .css 文件。</span></div>`;
  }
  return lib
    .map((item) => {
      const kb = Math.max(0.1, item.css.length / 1024).toFixed(1);
      const rules = (item.css.match(/\{/g) || []).length;
      const active = item.id === s.activeCssId;
      return `<div class="css-lib-item ${active ? "active" : ""}">
        <div class="css-lib-main"><b>${escapeHtml(item.name)}</b><small>${kb} KB · ${rules} 条规则</small></div>
        <div class="css-lib-ops">
          <button class="btn sm ${active ? "primary" : ""}" data-css-use="${item.id}">${active ? "使用中" : "应用"}</button>
          <button class="icon-btn" data-css-del="${item.id}" title="删除" aria-label="删除 ${escapeHtml(item.name)}">${icon("trash")}</button>
        </div>
      </div>`;
    })
    .join("");
}

/* ----------------------------- 阅读小窗 ----------------------------- */
function tabMini() {
  const s = state.settings;
  const m = s.mini || {};
  const miniFont = m.fontFamily || "serif";
  return `<section class="panel">
    <div class="panel-head"><h2>阅读小窗</h2><p>把正文放进一个浮动小窗，主界面可以留在原地。</p></div>
    <div class="mini-preview">
      <div class="mp-frame">
        <div class="mp-title">第 3 章 · 山月</div>
        <i class="mp-line"></i><i class="mp-line"></i><i class="mp-line"></i><i class="mp-line"></i>
      </div>
      <span class="mp-badge">${Math.round(m.width || 366)} × ${Math.round(m.height || 376)}</span>
    </div>
    <div class="row"><div><div class="row-label">小窗底色</div><div class="row-sub">独立于主界面的阅读色</div></div>
      <div class="size-chips">
        ${[["", "跟随"], ["#F3ECE0", "纸白"], ["#EAEFE3", "豆绿"], ["#1C2026", "墨黑"]].map(([v, n]) => `<button class="size-chip bg-chip ${(m.bg || "") === v ? "active" : ""}" data-mbg="${v}" style="${v ? `--sw:${v}` : ""}">${n}</button>`).join("")}
      </div>
    </div>
    <div class="row"><div><div class="row-label">透明度</div></div>
      <div class="row-side" style="width:180px"><input class="range" type="range" id="miniOpacity" min="45" max="100" step="1" value="${Math.round((m.opacity ?? 0.96) * 100)}"><span class="range-val" id="valMiniOpacity">${Math.round((m.opacity ?? 0.96) * 100)}%</span></div>
    </div>
    <div class="row"><div><div class="row-label">字号 / 行距</div></div>
      <div class="row-side" style="width:210px;gap:8px">
        <input class="range" type="range" id="miniSize" min="12" max="30" step="1" value="${m.fontSize || 18}"><span class="range-val" id="valMiniSize">${m.fontSize || 18}px</span>
        <input class="range" type="range" id="miniLh" min="1.4" max="2.6" step="0.05" value="${m.lineHeight || 1.9}"><span class="range-val" id="valMiniLh">${Number(m.lineHeight || 1.9).toFixed(1)}</span>
      </div>
    </div>
    <div class="row"><div><div class="row-label">段间距 / 内边距</div></div>
      <div class="row-side" style="width:210px;gap:8px">
        <input class="range" type="range" id="miniGap" min="0.4" max="2" step="0.05" value="${m.gap ?? 1}"><span class="range-val" id="valMiniGap">${Number(m.gap ?? 1).toFixed(2)}</span>
        <input class="range" type="range" id="miniMargin" min="10" max="60" step="1" value="${m.margin ?? 28}"><span class="range-val" id="valMiniMargin">${m.margin ?? 28}px</span>
      </div>
    </div>
    <div class="row"><div><div class="row-label">字体</div><div class="row-sub">可用内置字体与系统字体</div></div>
      <select class="sort-select font-select" id="miniFont" style="max-width:240px">${miniFontOptions(miniFont)}</select>
    </div>
    <div class="row"><div><div class="row-label">自动翻页</div><div class="row-sub">到点前进一屏</div></div>
      <select class="sort-select" id="miniTurn">
        ${[[0, "关闭"], [10, "10 秒"], [20, "20 秒"], [30, "30 秒"], [60, "60 秒"]].map(([v, n]) => `<option value="${v}" ${(m.autoTurnSec || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
      </select>
    </div>
    <div class="row"><div><div class="row-label">总在最前</div><div class="row-sub">切换程序时仍然置顶</div></div><button class="switch ${m.alwaysOnTop !== false ? "on" : ""}" id="swMiniTop"></button></div>
    <div class="row"><div><div class="row-label">打开小窗</div><div class="row-sub">默认 366 × 376，最小 150 × 100，可拖动边缘调整</div></div>
      <div class="size-chips">
        <button class="btn sm primary" id="openMini">${icon("window")}立即打开</button>
        <button class="btn sm" id="resetMiniSize">恢复默认尺寸</button>
      </div>
    </div>
    <div class="settings-note">关闭小窗只是隐藏；这里的修改会立即生效。</div>
  </section>`;
}

function escapeAttr(v = "") {
  return String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function miniFontOptions(selected = "serif") {
  let html = `<optgroup label="内置字体">
    <option value="serif"${selected === "serif" ? " selected" : ""}>宋体</option>
    <option value="sans"${selected === "sans" ? " selected" : ""}>黑体</option>
    <option value="kai"${selected === "kai" ? " selected" : ""}>楷体</option>
    <option value="fzxbs"${selected === "fzxbs" ? " selected" : ""}>仿宋</option>
  </optgroup>`;
  const sys = state.systemFonts || [];
  if (sys.length) {
    html += `<optgroup label="系统字体">`;
    for (const name of sys) {
      const v = `sys:${name}`;
      html += `<option value="${escapeAttr(v)}"${selected === v ? " selected" : ""}>${escapeHtml(name)}</option>`;
    }
    html += `</optgroup>`;
  }
  return html;
}

function bindMini() {
  const s = state.settings;
  const miniState = () => {
    if (!s.mini) s.mini = { ...DEFAULTS.mini };
    return s.mini;
  };
  const pushMini = () => {
    saveSettings(40);
    invoke("mini_apply", { mini: miniState() }).catch(() => {});
  };
  const bindMiniRange = (id, key, fmt, label, scale = 1) => {
    const el = document.getElementById(id);
    el?.addEventListener("input", () => {
      const raw = parseFloat(el.value);
      miniState()[key] = scale === 1 ? raw : raw / scale;
      const out = document.getElementById(label);
      if (out) out.textContent = fmt(raw);
      pushMini();
    });
  };
  bindMiniRange("miniOpacity", "opacity", (v) => `${Math.round(v)}%`, "valMiniOpacity", 100);
  bindMiniRange("miniSize", "fontSize", (v) => `${v}px`, "valMiniSize");
  bindMiniRange("miniLh", "lineHeight", (v) => Number(v).toFixed(1), "valMiniLh");
  bindMiniRange("miniGap", "gap", (v) => Number(v).toFixed(2), "valMiniGap");
  bindMiniRange("miniMargin", "margin", (v) => `${v}px`, "valMiniMargin");

  qa("[data-mbg]").forEach((btn) =>
    btn.addEventListener("click", () => {
      miniState().bg = btn.dataset.mbg || "";
      qa("[data-mbg]").forEach((b) => b.classList.toggle("active", b === btn));
      pushMini();
    })
  );
  q("#miniFont")?.addEventListener("change", (e) => {
    miniState().fontFamily = e.target.value;
    pushMini();
  });
  q("#miniTurn")?.addEventListener("change", (e) => {
    miniState().autoTurnSec = Number(e.target.value);
    pushMini();
  });
  q("#swMiniTop")?.addEventListener("click", (e) => {
    miniState().alwaysOnTop = !(miniState().alwaysOnTop !== false);
    e.currentTarget.classList.toggle("on", miniState().alwaysOnTop);
    pushMini();
  });
  q("#openMini")?.addEventListener("click", () => {
    const b = state.book || lastReadBook();
    if (!b) return toast("还没有打开过书，请先在书架选择一本", "", 2400);
    invoke("mini_open", { id: b.id, chapter: b.progress?.chapter || 0 })
      .then(() => toast("小窗已打开", "ok", 2200))
      .catch((e) => toast(String(e), "err"));
  });
  q("#resetMiniSize")?.addEventListener("click", () => {
    miniState().width = 366;
    miniState().height = 376;
    pushMini();
    toast("小窗尺寸已恢复 366 × 376", "ok", 2400);
  });
}

/* ---------------------------- 窗口与快捷键 ---------------------------- */
function tabWindow() {
  const s = state.settings;
  return `<section class="panel">
    <div class="panel-head"><h2>窗口</h2><p>老板键、系统托盘与自动隐藏。</p></div>
    <div class="row"><div><div class="row-label">老板键</div><div class="row-sub">按下后立即隐藏或恢复窗口</div></div>
      <select class="sort-select" id="bossKey">
        ${[
          ["Alt+`", "Alt + 反引号"],
          ["Ctrl+Shift+B", "Ctrl + Shift + B"],
          ["Ctrl+Alt+H", "Ctrl + Alt + H"],
          ["Ctrl+Shift+`", "Ctrl + Shift + 反引号"],
        ]
          .map(([v, label]) => `<option value="${v}" ${s.bossKey === v ? "selected" : ""}>${label}</option>`)
          .join("")}
      </select>
    </div>
    <div class="row"><div><div class="row-label">系统托盘图标</div><div class="row-sub">在任务栏托盘显示图标</div></div><button class="switch ${s.trayEnabled !== false ? "on" : ""}" id="swTrayEnabled"></button></div>
    <div class="row ${s.trayEnabled === false ? "row-muted" : ""}" id="trayCloseRow">
      <div><div class="row-label">关闭时最小化到托盘</div><div class="row-sub">关闭后继续在后台运行</div></div>
      <button class="switch ${s.closeToTray ? "on" : ""}" id="swTray" ${s.trayEnabled === false ? "disabled" : ""}></button>
    </div>
    <div class="row"><div><div class="row-label">失焦自动隐藏</div><div class="row-sub">切换到其他窗口时自动隐藏墨悦</div></div><button class="switch ${s.autoHideOnBlur ? "on" : ""}" id="swBlur"></button></div>
    <div class="row row-stack"><div><div class="row-label">窗口尺寸</div><div class="row-sub">也可拖动窗口边缘自由调整</div></div>
      <div class="size-chips">
        <button class="size-chip" data-winw="390" data-winh="844">手机</button>
        <button class="size-chip" data-winw="820" data-winh="1080">平板</button>
        <button class="size-chip" data-winw="540" data-winh="540">小窗</button>
        <button class="size-chip" data-winw="460" data-winh="720">竖屏</button>
      </div>
    </div>
    </section>`;
}

function bindWindow() {
  q("#swTrayEnabled")?.addEventListener("click", async (e) => {
    const enabled = !(state.settings.trayEnabled !== false);
    state.settings.trayEnabled = enabled;
    e.currentTarget.classList.toggle("on", enabled);
    const closeSwitch = document.getElementById("swTray");
    if (closeSwitch) closeSwitch.disabled = !enabled;
    document.getElementById("trayCloseRow")?.classList.toggle("row-muted", !enabled);
    saveSettings();
    try {
      await invoke("tray_set_enabled", { enabled });
      toast(enabled ? "系统托盘已启用" : "系统托盘已关闭，关闭窗口将直接退出", "ok", 2600);
    } catch (err) {
      toast(`托盘设置失败：${String(err)}`, "err", 3600);
    }
  });
  q("#swTray")?.addEventListener("click", (e) => {
    if (!state.settings.trayEnabled) return;
    state.settings.closeToTray = !state.settings.closeToTray;
    e.currentTarget.classList.toggle("on", state.settings.closeToTray);
    saveSettings();
  });
  q("#swBlur")?.addEventListener("click", (e) => {
    state.settings.autoHideOnBlur = !state.settings.autoHideOnBlur;
    e.currentTarget.classList.toggle("on", state.settings.autoHideOnBlur);
    saveSettings();
  });
  q("#bossKey")?.addEventListener("change", (e) => {
    state.settings.bossKey = e.target.value;
    saveSettings(10);
    toast(`老板键已设为 ${e.target.value}`, "ok", 2200);
  });
  qa("[data-winw]").forEach((btn) =>
    btn.addEventListener("click", () => {
      invoke("win_resize", { width: Number(btn.dataset.winw), height: Number(btn.dataset.winh) })
        .then(() => toast(`已切换到${btn.textContent}尺寸`, "ok", 2200))
        .catch((e) => toast(String(e), "err"));
    })
  );
}

/* ------------------------------- 存储 ------------------------------- */
function tabStorage() {
  return `<section class="panel">
    <div class="panel-head"><h2>数据目录</h2><p>书籍、进度、字体与配置保存在此目录；缓存放在程序目录的 temp 文件夹。</p></div>
    <div class="data-path" id="dataPath">${escapeHtml(state.dataDir || "—")}</div>
    <div class="row" style="margin-top:10px">
      <div><div class="row-label">当前数据目录</div><div class="row-sub" id="storageSummary">正在统计占用…</div></div>
      <div class="size-chips">
        <button class="btn sm" id="openData">打开</button>
        <button class="btn sm" id="moveData">迁移到…</button>
        <button class="btn sm" id="resetData">恢复默认</button>
      </div>
    </div>
    <div class="storage-bars" id="storageBars"></div>
    <div class="row"><div><div class="row-label">缓存</div><div class="row-sub">可随时清理，不影响书库与进度</div></div><button class="btn sm" id="clearCache">清理缓存</button></div>
    <div class="row"><div><div class="row-label">下载位置</div><div class="row-sub" id="downloadPath">${escapeHtml(state.settings.downloadDir || "跟随数据目录")}</div></div><button class="btn sm" id="chooseDownload">选择…</button></div>
    <div class="row"><div><div class="row-label">小说存放目录</div><div class="row-sub" id="novelDirPath">${escapeHtml(state.settings.novelDir || "未启用 · 指定后目录里的新书会自动同步到书架，无需手动导入")}</div></div>
      <div class="size-chips">
        <button class="btn sm" id="chooseNovelDir">选择目录…</button>
        <button class="btn sm" id="scanNovelDir">立即同步</button>
        <button class="btn sm" id="clearNovelDir">关闭</button>
      </div>
    </div>
    <div class="row" style="align-items:flex-start"><div><div class="row-label">离线内容</div><div class="row-sub">可清理单本书的图片资源，正文与笔记保留</div></div>
      <div class="offline-list" id="offlineList"><span class="faint">正在读取…</span></div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>工具</h2><p>分章预览与设置备份。</p></div>
    <div class="row"><div><div class="row-label">TXT 分章预览</div><div class="row-sub">导入前检查章节与卷的识别结果</div></div><button class="btn sm" id="previewTxt">${icon("doc")}选择 TXT</button></div>
    <div class="row"><div><div class="row-label">设置备份</div><div class="row-sub">导出或导入 JSON 配置文件</div></div>
      <div class="size-chips">
        <button class="btn sm" id="exportSettings">导出 JSON</button>
        <button class="btn sm" id="importSettings">导入 JSON</button>
      </div>
    </div>
  </section>`;
}

function bindStorage() {
  q("#openData")?.addEventListener("click", () => invoke("open_data_dir").catch((e) => toast(String(e), "err")));
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;
  const loadStorage = async () => {
    try {
      const info = await invoke("storage_info");
      state.storage = info;
      const sum = document.getElementById("storageSummary");
      if (sum) sum.textContent = `总计 ${mb(info.totalBytes)} · 书 ${mb(info.booksBytes)} · 缓存 ${mb(info.cacheBytes)} · 字体 ${mb(info.fontsBytes)}`;
      const bars = document.getElementById("storageBars");
      if (bars) {
        const total = Math.max(1, info.totalBytes);
        bars.innerHTML = `<div class="storage-bar"><i style="width:${(info.booksBytes / total) * 100}%"></i><i style="width:${(info.cacheBytes / total) * 100}%"></i><i style="width:${(info.fontsBytes / total) * 100}%"></i></div>
          <div class="storage-legend"><span><i class="s-books"></i>书籍</span><span><i class="s-cache"></i>缓存</span><span><i class="s-fonts"></i>字体</span><span><i class="s-other"></i>其他</span></div>`;
      }
      const list = document.getElementById("offlineList");
      if (list) list.innerHTML = info.books.length
        ? info.books.slice(0, 6).map((b) => `<div class="offline-row"><span title="${escapeHtml(b.title)}">${escapeHtml(b.title)}</span><em>${mb(b.bytes)}</em><button class="mini-link" data-clearres="${b.id}" title="清理图片资源">清理</button></div>`).join("")
        : `<span class="faint">还没有书</span>`;
      list?.querySelectorAll("[data-clearres]").forEach((btn) =>
        btn.addEventListener("click", async () => {
          if (!(await confirmDialog("清理图片资源？", "正文、进度、书签与笔记都会保留；插图需要重新导入后才会显示。", "清理", true))) return;
          await invoke("clear_cache", { scope: "book", id: btn.dataset.clearres });
          toast("已清理本书图片资源", "ok");
          loadStorage();
        })
      );
    } catch (e) {
      console.warn(e);
    }
  };
  loadStorage();

  const showNovelDir = (dir) => {
    const el = q("#novelDirPath");
    if (el) el.textContent = dir || "未启用 · 指定后目录里的新书会自动同步到书架，无需手动导入";
  };
  q("#chooseNovelDir")?.addEventListener("click", async () => {
    const folder = await invoke("choose_folder", { title: "选择小说存放目录" });
    if (!folder) return;
    try {
      const r = await invoke("novel_dir_set", { dir: folder });
      state.settings.novelDir = folder;
      showNovelDir(folder);
      emit("settings-changed", { from: ROLE });
      toast(`小说目录已设置：${r.message || "已同步"}`, "ok", 3600);
    } catch (e) {
      toast(String(e), "err", 3600);
    }
  });
  q("#scanNovelDir")?.addEventListener("click", async () => {
    if (!state.settings.novelDir) return toast("请先选择小说存放目录", "", 2400);
    try {
      const r = await invoke("novel_dir_scan");
      emit("settings-changed", { from: ROLE });
      toast(`目录同步：${r.message || "已是最新"}`, "ok", 3000);
    } catch (e) {
      toast(String(e), "err", 3600);
    }
  });
  q("#clearNovelDir")?.addEventListener("click", async () => {
    try {
      await invoke("novel_dir_set", { dir: null });
      state.settings.novelDir = "";
      showNovelDir("");
      emit("settings-changed", { from: ROLE });
      toast("已关闭小说目录监听（书架里的书保留）", "", 2600);
    } catch (e) {
      toast(String(e), "err", 3000);
    }
  });

  q("#clearCache")?.addEventListener("click", async () => {
    await invoke("clear_cache", { scope: "all" }).catch((e) => toast(String(e), "err"));
    toast("缓存已清理", "ok");
    loadStorage();
  });

  q("#moveData")?.addEventListener("click", async () => {
    const folder = await invoke("choose_folder", { title: "选择新的墨悦数据文件夹" });
    if (!folder) return;
    const ok = await confirmDialog("迁移数据目录", `将把书库、进度、笔记与字体复制到：\n${folder}\n\n原目录会保留，确认无误后可自行删除。`, "开始迁移");
    if (!ok) return;
    const btn = q("#moveData");
    btn.disabled = true;
    btn.textContent = "迁移中…";
    try {
      const dir = await invoke("move_data_dir", { target: folder });
      state.dataDir = dir;
      const el = document.getElementById("dataPath");
      if (el) el.textContent = dir;
      toast("数据目录已迁移", "ok", 3200);
      loadStorage();
    } catch (e) {
      toast(String(e), "err", 5200);
    } finally {
      btn.disabled = false;
      btn.textContent = "迁移到…";
    }
  });

  q("#resetData")?.addEventListener("click", async () => {
    if (!(await confirmDialog("恢复默认目录", "将把数据复制回程序目录下的 user 文件夹，并切换过去。", "恢复"))) return;
    try {
      const dir = await invoke("reset_data_dir");
      state.dataDir = dir;
      const el = document.getElementById("dataPath");
      if (el) el.textContent = dir;
      toast("已恢复默认数据目录", "ok");
      loadStorage();
    } catch (e) {
      toast(String(e), "err");
    }
  });

  q("#chooseDownload")?.addEventListener("click", async () => {
    const dir = await invoke("choose_folder", { title: "选择下载保存位置" });
    if (!dir) return;
    state.settings.downloadDir = dir;
    saveSettings(20);
    const el = document.getElementById("downloadPath");
    if (el) el.textContent = dir;
    toast("下载位置已更新", "ok");
  });

  q("#previewTxt")?.addEventListener("click", async () => {
    try {
      const path = await invoke("choose_file", { title: "选择 TXT 预览分章" });
      if (!path) return;
      const list = await invoke("preview_txt", { path });
      const vols = list.filter((x) => x.kind === "volume").length;
      modal({
        title: "TXT 分章预览",
        body: `<div style="margin-top:10px;font-size:11px;color:var(--faint)">识别到 <b style="color:var(--ink)">${list.length}</b> 节${vols ? `，其中 <b style="color:var(--ink)">${vols}</b> 卷` : "，未识别到卷"}。仅显示前 120 条，导入时会完整分章。</div>
        <div class="toc-list" style="max-height:52vh;overflow:auto;margin-top:10px">
          ${list
            .slice(0, 120)
            .map(
              (x, i) =>
                `<div class="toc-item ${x.kind === "volume" ? "volume" : ""}" style="cursor:default"><span class="toc-no">${x.kind === "volume" ? "卷" : String(i + 1).padStart(2, "0")}</span><span class="toc-title">${escapeHtml(x.title)}</span>${x.label && x.label !== x.title ? `<span class="toc-label">${escapeHtml(x.label)}</span>` : ""}</div>`
            )
            .join("")}
        </div>`,
        actions: [{ label: "关闭", value: null, kind: "primary" }],
      });
    } catch (e) {
      toast(`分章预览失败：${String(e)}`, "err", 4200);
    }
  });

  q("#exportSettings")?.addEventListener("click", async () => {
    try {
      const path = await invoke("export_settings");
      if (path) toast("设置已导出", "ok");
    } catch (e) {
      toast(String(e), "err");
    }
  });

  q("#importSettings")?.addEventListener("click", async () => {
    try {
      const settings = await invoke("import_settings");
      if (!settings) return;
      state.settings = { ...DEFAULTS, ...settings, writingMode: "horizontal" };
      refresh();
      rerender();
      toast("设置已导入", "ok");
    } catch (e) {
      toast(String(e), "err", 5200);
    }
  });
}

/* ------------------------------ 番茄书库 ------------------------------ */
function tabBtnd() {
  const s = state.settings;
  return `<section class="panel">
    <div class="panel-head"><h2>番茄书库</h2><p>直接读取 BetterTND 下载目录中的书籍，更新由番茄书库执行。</p></div>
    <div class="data-path" id="btndDirText">正在定位…</div>
    <div class="row" style="margin-top:10px">
      <div><div class="row-label">安装位置</div><div class="row-sub" id="btndStateText">优先读取注册表，找不到时可手动指定</div></div>
      <div class="size-chips">
        <button class="btn sm" id="btndLocate">${icon("folder")}手动定位</button>
        <button class="btn sm" id="btndClear">清除</button>
      </div>
    </div>
    <div class="row"><div><div class="row-label">打开时检查更新</div><div class="row-sub">进入番茄书库时自动检查新章节</div></div><button class="switch ${s.btndAutoRefresh !== false ? "on" : ""}" id="swBtndAuto"></button></div>
    <div class="row"><div><div class="row-label">下载目录</div><div class="row-sub">只读，不修改文件</div></div><button class="btn sm" id="btndOpenDir">${icon("external")}打开</button></div>
    <div class="settings-note">墨悦只在需要时于后台启动番茄书库服务，用完后自动结束，不会关闭你手动打开的番茄书库。</div>
  </section>`;
}

function bindBtnd() {
  const paintBtnd = (st) => {
    if (!st) return;
    const dirEl = document.getElementById("btndDirText");
    const stateEl = document.getElementById("btndStateText");
    if (dirEl) dirEl.textContent = st.located ? st.downloads || st.dir : "未定位到番茄书库";
    if (stateEl) {
      stateEl.textContent = st.located
        ? `${st.source === "manual" ? "手动指定" : "注册表定位"} · ${st.running ? "服务运行中" : "服务未启动"}${st.version ? " · v" + st.version : ""}`
        : "优先读取注册表，找不到时可手动指定";
    }
  };
  invoke("btnd_status").then(paintBtnd).catch(() => {});
  q("#btndLocate")?.addEventListener("click", async () => {
    try {
      const st = await invoke("btnd_choose_dir");
      if (!st) return;
      paintBtnd(st);
      toast(st.located ? "已关联番茄书库" : "该目录中没有找到 TomatoDesk.exe", st.located ? "ok" : "err", 3600);
    } catch (e) {
      toast(String(e), "err");
    }
  });
  q("#btndClear")?.addEventListener("click", async () => {
    try {
      const st = await invoke("btnd_clear_dir");
      paintBtnd(st);
      toast("已清除手动指定的位置", "ok", 2200);
    } catch (e) {
      toast(String(e), "err");
    }
  });
  q("#swBtndAuto")?.addEventListener("click", (e) => {
    state.settings.btndAutoRefresh = state.settings.btndAutoRefresh === false;
    e.currentTarget.classList.toggle("on", state.settings.btndAutoRefresh !== false);
    saveSettings(30);
  });
  q("#btndOpenDir")?.addEventListener("click", () => {
    invoke("btnd_open_downloads").catch((e) => toast(String(e), "err", 3600));
  });
}

/* ---------------------------- 统计与隐私 ---------------------------- */
function tabPrivacy() {
  const s = state.settings;
  return `<section class="panel">
    <div class="panel-head"><h2>统计与隐私</h2><p>阅读记录只保存在本机。</p></div>
    <div class="row"><div><div class="row-label">阅读统计</div><div class="row-sub">记录每日阅读时长、时段分布与连续天数</div></div><button class="switch ${s.statsEnabled ? "on" : ""}" id="swStats"></button></div>
    <div class="row"><div><div class="row-label">阅读器密码</div><div class="row-sub">${s.lockEnabled ? "已开启，打开阅读器需输入密码" : "未开启"}</div></div><button class="switch ${s.lockEnabled ? "on" : ""}" id="swLock"></button></div>
    <div class="row"><div><div class="row-label">设置 / 修改密码</div><div class="row-sub">至少 4 位，支持数字与字母</div></div>
      <div class="size-chips">
        <button class="btn sm" id="setLock">${icon("key")}设置密码</button>
        <button class="btn sm" id="clearLock">清除密码</button>
      </div>
    </div>
    <div class="settings-note">密码以加盐哈希保存在本机配置中；忘记后无法找回，只能清除密码。</div>
    <div class="row"><div><div class="row-label">CSS 样式</div><div class="row-sub">导入多份样式，在阅读器快捷设置中切换</div></div>
      <div class="size-chips">
        <button class="btn sm primary" id="cssImportBtn">${icon("upload")}导入 CSS</button>
        <button class="btn sm" id="cssGuide">${icon("info")}书写规范</button>
        <input type="file" id="cssFile" accept=".css,text/css" multiple hidden>
      </div>
    </div>
    <div class="css-lib-list" id="cssLibList">${cssLibMarkup(s)}</div>
    <div class="css-lib-foot">${s.activeCssId ? `<button class="btn sm" id="cssClear">${icon("close")}不使用 CSS</button>` : `<span>选择样式后立即应用到阅读器</span>`}</div>
  </section>`;
}

function bindPrivacy() {
  q("#swStats")?.addEventListener("click", (e) => {
    state.settings.statsEnabled = !state.settings.statsEnabled;
    e.currentTarget.classList.toggle("on", state.settings.statsEnabled);
    saveSettings(30);
    toast(state.settings.statsEnabled ? "统计已开启" : "统计已关闭", "ok", 2400);
  });

  const applyLockState = (st) => {
    if (!st) return;
    state.settings.lockEnabled = !!st.lockEnabled;
    q("#swLock")?.classList.toggle("on", state.settings.lockEnabled);
  };

  q("#swLock")?.addEventListener("click", async () => {
    const next = !state.settings.lockEnabled;
    if (!next) {
      try {
        const st = await invoke("reader_lock_set", { enabled: false, code: null });
        applyLockState(st);
        toast("已关闭阅读密码", "ok", 2400);
      } catch (err) {
        toast(String(err), "err");
      }
      return;
    }
    const code = await promptDialog({ title: "设置阅读密码", message: "至少 4 位。开启后每次打开阅读器都需要输入。", value: "", multiline: false, placeholder: "输入密码" });
    if (code === null) return;
    if (String(code).trim().length < 4) return toast("密码至少 4 位", "err", 3200);
    try {
      const st = await invoke("reader_lock_set", { enabled: true, code: String(code).trim() });
      applyLockState(st);
      state.unlocked = true;
      toast("阅读密码已开启", "ok", 2600);
    } catch (err) {
      toast(String(err), "err", 4200);
    }
  });

  q("#setLock")?.addEventListener("click", async () => {
    const code = await promptDialog({ title: state.settings.lockEnabled ? "修改阅读密码" : "设置阅读密码", message: "至少 4 位。密码只在本机校验。", value: "", multiline: false, placeholder: "输入新密码" });
    if (code === null) return;
    if (String(code).trim().length < 4) return toast("密码至少 4 位", "err", 3200);
    try {
      const st = await invoke("reader_lock_set", { enabled: true, code: String(code).trim() });
      applyLockState(st);
      state.unlocked = true;
      toast("密码已保存并开启", "ok", 2600);
    } catch (err) {
      toast(String(err), "err", 4200);
    }
  });

  q("#clearLock")?.addEventListener("click", async () => {
    if (!(await confirmDialog("清除阅读密码", "清除后打开阅读器不再需要密码。", "清除", true))) return;
    try {
      const st = await invoke("reader_lock_set", { enabled: false, code: null });
      applyLockState(st);
      toast("密码已清除", "ok", 2400);
    } catch (err) {
      toast(String(err), "err");
    }
  });

  /* CSS 库 */
  const cssFile = q("#cssFile");
  q("#cssImportBtn")?.addEventListener("click", () => cssFile?.click());
  cssFile?.addEventListener("change", async () => {
    const files = [...cssFile.files];
    cssFile.value = "";
    if (!files.length) return;
    normalizeCssLibrary();
    let added = 0;
    const errors = [];
    for (const file of files) {
      if (!/\.css$/i.test(file.name)) {
        errors.push(`${file.name} 不是 .css 文件`);
        continue;
      }
      if (file.size > 1024 * 1024) {
        errors.push(`${file.name} 超过 1 MB`);
        continue;
      }
      try {
        const css = await file.text();
        if (!css.trim()) {
          errors.push(`${file.name} 是空文件`);
          continue;
        }
        state.settings.cssLib.push({ id: newCssId(), name: file.name.replace(/\.css$/i, "").trim().slice(0, 60) || "未命名 CSS", css });
        added += 1;
      } catch {
        errors.push(`${file.name} 读取失败`);
      }
    }
    if (added) {
      saveSettings(30);
      rerender();
      toast(`已导入 ${added} 份 CSS`, "ok", 2600);
    } else {
      toast(errors[0] || "没有可导入的 CSS", "err", 3600);
    }
  });
  qa("[data-css-use]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (!activateCssPreset(btn.dataset.cssUse)) return;
      saveSettings(20);
      rerender();
      toast("已应用到阅读器", "ok", 1800);
    })
  );
  qa("[data-css-del]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const id = btn.dataset.cssDel;
      if (state.settings.activeCssId === id) {
        state.settings.activeCssId = "";
        state.settings.customCss = "";
        applyAppearance();
      }
      state.settings.cssLib = (state.settings.cssLib || []).filter((item) => item.id !== id);
      saveSettings(30);
      rerender();
      toast("已从 CSS 库移除", "ok", 1800);
    })
  );
  q("#cssClear")?.addEventListener("click", () => {
    activateCssPreset("");
    saveSettings(20);
    rerender();
    toast("已停用附加 CSS", "ok", 1800);
  });
  q("#cssGuide")?.addEventListener("click", () => {
    modal({
      title: "自定义 CSS 书写规范",
      body: `<div style="margin-top:12px;font-size:11.5px;line-height:1.95;color:var(--ink-2);max-height:52vh;overflow:auto">
        <p><b>1. 只覆盖样式，不改结构。</b>选择器以 <code>.chapter-body</code>、<code>.chapter-head</code>、<code>.reader</code> 开头，不要使用 <code>body</code> 全局选择器。</p>
        <p><b>2. 优先修改变量。</b>字号 <code>--read-size</code>、行距 <code>--read-lh</code>、字距 <code>--read-ls</code>、段距 <code>--read-gap</code>、页边距 <code>--read-margin</code>、字体 <code>--read-font</code>、主题色 <code>--accent</code>。</p>
        <p><b>3. 不要使用 <code>!important</code></b>，不要用 <code>display:none</code> 隐藏正文。</p>
        <p><b>4. 图片与字体</b>使用 https 外链或应用内资源，不要写本地绝对路径。</p>
        <p><b>5. 仅支持标准 CSS3</b>，不支持预处理器语法。</p>
        <p style="color:var(--faint)">完整示例与变量表见仓库文档：<code>docs/guide/custom-css.md</code>。</p>
      </div>`,
      actions: [
        { label: "取消", value: null },
        { label: "访问文档库", value: "docs", kind: "primary" },
      ],
    }).then((v) => {
      if (v === "docs") openDocs();
    });
  });
}

/* ---------------------------- 恢复出厂设置 ---------------------------- */
function tabReset() {
  return `<section class="panel danger-panel">
    <div class="panel-head"><h2>恢复出厂设置</h2><p>删除本机全部个人数据，恢复到首次安装时的状态。</p></div>
    <div class="reset-list">
      <b>将删除以下内容：</b>
      <span>书架与导入的书籍文件、阅读进度、书签与笔记、摘录、阅读统计、已导入字体、阅读密码、同步配置、AI 配置、全部偏好设置与缓存。</span>
    </div>
    <div class="settings-note">此操作不可撤销。云端同步中的数据不会被删除；如需同步请先关闭同步或备份。程序文件本身不受影响。</div>
    <div style="margin-top:16px">
      <button class="btn danger" id="btnFactoryReset">${icon("power")}恢复出厂设置</button>
    </div>
    <div class="factory-mask" id="factoryMask" hidden>
      <div class="factory-box" role="alertdialog" aria-modal="true" aria-label="确认恢复出厂设置">
        <h3>确认恢复出厂设置？</h3>
        <p>全部个人数据将被永久删除，且无法恢复。</p>
        <div class="factory-actions">
          <button class="btn" id="factoryCancel">取消</button>
          <button class="btn danger" id="factoryGo" disabled>请等待 3 秒</button>
        </div>
      </div>
    </div>
  </section>`;
}

function bindReset() {
  const mask = q("#factoryMask");
  const goBtn = q("#factoryGo");
  const cancelBtn = q("#factoryCancel");
  const clearTimer = () => {
    clearInterval(factoryTimer);
    factoryTimer = 0;
  };
  q("#btnFactoryReset")?.addEventListener("click", () => {
    if (!mask || !goBtn) return;
    mask.hidden = false;
    let left = 3;
    goBtn.disabled = true;
    goBtn.textContent = `请等待 3 秒（${left}）`;
    clearTimer();
    factoryTimer = setInterval(() => {
      if (!document.getElementById("settingsWindow")) {
        clearTimer();
        return;
      }
      left -= 1;
      if (left > 0) {
        goBtn.textContent = `请等待 3 秒（${left}）`;
        return;
      }
      clearTimer();
      goBtn.disabled = false;
      goBtn.textContent = "确认恢复出厂设置";
    }, 1000);
  });
  cancelBtn?.addEventListener("click", () => {
    clearTimer();
    if (mask) mask.hidden = true;
  });
  goBtn?.addEventListener("click", async () => {
    if (goBtn.disabled) return;
    clearTimer();
    goBtn.disabled = true;
    goBtn.textContent = "正在清除…";
    try {
      cancelPendingSave();
      if (state.view === "reader") leaveReader();
      const boot = await invoke("factory_reset");
      state.settings = { ...DEFAULTS, ...(boot.settings || {}), writingMode: "horizontal" };
      state.library = boot.library || [];
      state.stats = boot.stats || { days: {}, slots: {} };
      state.fonts = boot.fonts || [];
      state.systemFonts = boot.systemFonts || [];
      state.dataDir = boot.dataDir || state.dataDir;
      state.book = null;
      state.chapter = null;
      state.customFontLoaded = false;
      state.unlocked = false;
      applyAppearance();
      if (ROLE === "settings") {
        openSettings("appearance");
        emit("settings-changed", { from: ROLE });
        invoke("settings_close").catch(() => {});
      } else {
        closeLayers();
        go("library");
      }
      toast("已恢复出厂设置", "ok", 3000);
    } catch (e) {
      goBtn.disabled = false;
      goBtn.textContent = "确认恢复出厂设置";
      toast(`恢复失败：${e?.message || e}`, "err", 5200);
    }
  });
}

/* -------------------------------- 关于 -------------------------------- */
function tabAbout() {
  const v = state.version || "1.17-1227";
  return `<section class="panel" id="aboutPanel">
    <div class="panel-head"><h2>关于墨悦</h2><p>本地优先的电子书阅读器。</p></div>
    <div class="about-row"><span>版本</span><span>v${escapeHtml(v)}<span style="opacity:.55;margin-left:6px">大版本 1.17 · 编号 1227</span></span></div>
    <div class="about-row"><span>作者</span><span>Forye</span></div>
    <div class="about-row"><span>开源协议</span><span>Apache-2.0 License</span></div>
    <div class="about-row"><span>项目地址</span><span>github.com/zherunh/MoRead</span></div>
    <div class="about-row"><span>文档</span><button class="btn sm ghost" data-docs="1">访问文档</button></div>
  </section>`;
}

function bindAbout() {
  qa("[data-docs]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      openDocs();
    })
  );
}

/* ------------------------------- 弹窗框架 ------------------------------- */
function tabHtml(id) {
  if (id === "appearance") return tabAppearance();
  if (id === "reading") return tabReading();
  if (id === "fonts") return tabFonts();
  if (id === "mini") return tabMini();
  if (id === "window") return tabWindow();
  if (id === "sync") return `<div class="sync-panel"></div>`;
  if (id === "storage") return tabStorage();
  if (id === "btnd") return tabBtnd();
  if (id === "ai") return `<div class="ai-settings-panel" id="aiSettingsPanel"></div>`;
  if (id === "privacy") return tabPrivacy();
  if (id === "reset") return tabReset();
  return tabAbout();
}

function bindTab(id) {
  if (id === "appearance") bindAppearance();
  else if (id === "reading") bindReading();
  else if (id === "fonts") bindFonts();
  else if (id === "mini") bindMini();
  else if (id === "window") bindWindow();
  else if (id === "sync") renderSyncPanel(q("#settingsContent .sync-panel") || q(".sync-panel"));
  else if (id === "storage") bindStorage();
  else if (id === "btnd") bindBtnd();
  else if (id === "ai") renderAiSettings(q("#aiSettingsPanel"));
  else if (id === "privacy") bindPrivacy();
  else if (id === "reset") bindReset();
  else bindAbout();
}

function renderSettingsTab() {
  const meta = TABS.find((t) => t.id === activeTab) || TABS[0];
  normalizeCssLibrary();
  const title = q("#settingsTitle");
  const sub = q("#settingsSub");
  const content = q("#settingsContent");
  if (!content) return;
  if (title) title.textContent = meta.title;
  if (sub) sub.textContent = meta.sub;
  qa("#settingsNav [data-stab]").forEach((b) => b.classList.toggle("active", b.dataset.stab === activeTab));
  content.innerHTML = tabHtml(activeTab);
  content.scrollTop = 0;
  bindTab(activeTab);
}

function rerender() {
  const content = q("#settingsContent");
  const top = content ? content.scrollTop : 0;
  renderSettingsTab();
  if (content) content.scrollTop = top;
}

function switchTab(id) {
  if (id === activeTab) return;
  clearInterval(factoryTimer);
  activeTab = id;
  renderSettingsTab();
}

function settingsInnerHtml() {
  return `<aside class="settings-side">
        <div class="ss-brand"><b>设置</b><small>v${escapeHtml(state.version || "1.17-1227")}</small></div>
        <nav class="settings-nav" id="settingsNav">
          ${TABS.map(
            (t) => `<button class="settings-tab ${t.danger ? "danger" : ""} ${t.id === activeTab ? "active" : ""}" data-stab="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`
          ).join("")}
        </nav>
      </aside>
      <div class="settings-main">
        <header class="settings-top">
          <div><h2 id="settingsTitle"></h2><p id="settingsSub"></p></div>
        </header>
        <div class="settings-content" id="settingsContent"></div>
      </div>`;
}

export function openSettings(tab = "") {
  if (tab && TABS.some((t) => t.id === tab)) activeTab = tab;
  if (!TABS.some((t) => t.id === activeTab)) activeTab = "appearance";
  clearInterval(factoryTimer);
  const isWin = ROLE === "settings";
  if (isWin) {
    // 独立设置窗口：设置页铺满整个窗口，不再套遮罩层。
    // 用独立宿主节点，避免 ui.js 的 modal/openLayer/closeLayers 清空 #overlayRoot 时把设置页一起销毁。
    let host = document.getElementById("settingsWindowHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "settingsWindowHost";
      document.body.appendChild(host);
    }
    host.innerHTML = `<section class="settings-window in-window" id="settingsWindow" role="dialog" aria-label="设置">${settingsInnerHtml()}</section>`;
  } else {
    closeLayers();
    openLayer(`<div class="scrim settings-scrim"></div>
      <section class="settings-window" id="settingsWindow" role="dialog" aria-label="设置">${settingsInnerHtml()}</section>`);
  }
  winEl = document.getElementById("settingsWindow");
  document.getElementById("settingsClose")?.addEventListener("click", () => {
    clearInterval(factoryTimer);
    if (isWin) invoke("settings_close").catch(() => {});
    else closeLayers();
  });
  document.getElementById("settingsNav")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-stab]");
    if (btn) switchTab(btn.dataset.stab);
  });
  renderSettingsTab();
}

/** 兼容旧调用：渲染到容器时直接打开设置弹窗。 */
export function renderSettings(_container) {
  openSettings();
}