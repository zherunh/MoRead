import { invoke } from "./api.js";
import { icon } from "./icons.js";
import {
  applyAppearance,
  applyReaderStyle,
  activateCssPreset,
  lastReadBook,
  newCssId,
  normalizeCssLibrary,
  readerCfg,
  saveSettings,
  state,
  DEFAULTS,
} from "./store.js";
import { confirmDialog, escapeHtml, modal, promptDialog, toast } from "./ui.js";
import { applyReaderMode } from "./reader.js";
import { openDocs } from "./docs.js";

const THEMES = [
  ["paper", "纸质", "PAPER", "温热纸感 · 衬线正文"],
  ["minimal", "简约", "MINIMAL", "高对比 · 克制的秩序"],
  ["neu", "新拟态", "SOFT UI", "柔光浮雕 · 触感界面"],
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

/* 双列瀑布：把面板还原成 .settings-grid 的直接子元素，由 CSS 多栏布局
   按真实高度自动分配两列，卡片间距恒为 20px；span2 卡片跨两栏。 */
function layoutSettingsWaterfall(container) {
  const grid = container.querySelector(".settings-grid");
  if (!grid) return;
  for (const row of [...grid.children]) {
    if (!row.classList?.contains("wf-row")) continue;
    const panels = [...row.querySelectorAll(".panel")];
    row.replaceWith(...panels);
  }
  grid.dataset.wf = window.innerWidth <= 980 ? "1" : "2";
}
let wfResizeBound = false;

function themeCards() {
  return THEMES.map(
      ([id, name, en, desc]) => `<button class="theme-card ${state.settings.theme === id ? "active" : ""}" data-theme="${id}">
        <div class="theme-preview tp-${id === "paper" ? "paper" : id === "minimal" ? "min" : "neu"}">
          <i class="tp-side"></i><span class="tp-word">山月</span><i class="tp-rule"></i><i class="tp-lines"></i><i class="tp-seal"></i>
        </div>
        <div class="tc-name">${name}<span>${en}</span></div>
        <div class="tc-desc">${desc}</div>
      </button>`
    )
    .join("");
}

function cssLibMarkup(s) {
  const lib = s.cssLib || [];
  if (!lib.length) {
    return `<div class="css-lib-empty">${icon("palette")}<span>还没有导入样式。支持一次选择多份 <code>.css</code> 文件。</span></div>`;
  }
  return lib
    .map((item) => {
      const kb = Math.max(0.1, item.css.length / 1024).toFixed(1);
      const rules = (item.css.match(/\{/g) || []).length;
      const active = item.id === s.activeCssId;
      return `<div class="css-lib-item ${active ? "active" : ""}">
        <div class="css-lib-main">
          <b>${escapeHtml(item.name)}</b>
          <small>${kb} KB · ${rules} 条规则</small>
        </div>
        <div class="css-lib-ops">
          <button class="btn sm ${active ? "primary" : ""}" data-css-use="${item.id}">${active ? "使用中" : "应用"}</button>
          <button class="icon-btn" data-css-del="${item.id}" title="从 CSS 库删除" aria-label="删除 ${escapeHtml(item.name)}">${icon("trash")}</button>
        </div>
      </div>`;
    })
    .join("");
}

export function renderSettings(container) {
  normalizeCssLibrary();
  const s = state.settings;
  const customAccent = !!s.accent && !ACCENTS.some(([hex]) => hex.toLowerCase() === String(s.accent).toLowerCase());
  container.innerHTML = `<section class="view settings-view">
    <header class="view-head">
      <div>
        <p class="eyebrow">PREFERENCES · 偏好</p>
        <h1 class="display">设置</h1>
      </div>
      <div class="lede" style="max-width:300px;text-align:right">每一次翻页的触感，<br>都由这些细节决定。</div>
    </header>
    <div class="settings-grid">
      <section class="panel">
        <div class="panel-head"><h2>外观</h2><p>三套完整的设计语言，以及日间 / 夜间 / 护眼阅读色。</p></div>
        <div class="theme-cards" id="themeCards">${themeCards()}</div>
        <div class="row" style="margin-top:18px;align-items:flex-start">
          <div><div class="row-label">主题色</div><div class="row-sub">按钮、进度与阴影的柔光都跟着它重算</div></div>
          <div class="accent-row" id="accentRow">
            ${ACCENTS.map(
              ([hex, name]) =>
                `<button class="accent-dot ${(s.accent || "").toLowerCase() === hex.toLowerCase() ? "active" : ""}" style="--ac:${hex}" data-accent="${hex}" title="${name}" aria-label="${name}"></button>`
            ).join("")}
            <input class="accent-custom ${customAccent ? "active" : ""}" type="color" id="accentPick" value="${s.accent || "#6C79F0"}" title="自定义主题色" aria-label="自定义主题色">
            <button class="btn sm" id="accentReset" title="回到主题自带的颜色">跟随主题</button>
          </div>
        </div>
        <div class="row" style="margin-top:18px">
          <div><div class="row-label">阅读色</div><div class="row-sub">只改变阅读页的明暗与色温</div></div>
          <div class="seg" id="setReadMode">
            <button data-readmode="day" class="${(s.mode || "day") === "day" ? "active" : ""}">日间</button>
            <button data-readmode="night" class="${s.mode === "night" ? "active" : ""}">夜间</button>
            <button data-readmode="eye" class="${s.mode === "eye" ? "active" : ""}">护眼</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">自定义背景</div><div class="row-sub">留空跟随主题</div></div>
          <div class="size-chips">
            ${[["", "自动"], ["#F6EFE1", "纸白"], ["#EAF0E1", "豆绿"], ["#1B1F24", "墨黑"]].map(([v, n]) => `<button class="size-chip bg-chip ${(s.readBg || "") === v ? "active" : ""}" data-bg="${v}" style="${v ? `--sw:${v}` : ""}">${n}</button>`).join("")}
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">亮度</div><div class="row-sub">不改变系统亮度，只调阅读页</div></div>
          <div class="row-side" style="width:190px"><input class="range" type="range" id="setBrightness" min="55" max="115" step="1" value="${s.brightness ?? 100}"><span class="range-val" id="valBrightness">${s.brightness ?? 100}%</span></div>
        </div>
        <div class="row">
          <div><div class="row-label">蓝光调节</div><div class="row-sub">暖色滤镜，夜里更柔和</div></div>
          <div class="row-side" style="width:190px"><input class="range" type="range" id="setBlue" min="0" max="65" step="1" value="${s.blueLight || 0}"><span class="range-val" id="valBlue">${s.blueLight || 0}%</span></div>
        </div>
        <div class="row">
          <div><div class="row-label">高对比度</div><div class="row-sub">加强正文与背景的反差</div></div>
          <button class="switch ${s.highContrast ? "on" : ""}" id="swContrast"></button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>CSS 库</h2><p>导入多份样式，阅读器随用随切；引用卡另有五套内置样式。</p></div>
        <div class="css-lib-head">
          <button class="btn sm primary" id="cssImportBtn">${icon("upload")}导入 CSS</button>
          <button class="btn sm" id="cssGuide">${icon("info")}书写规范</button>
          <input type="file" id="cssFile" accept=".css,text/css" multiple hidden>
        </div>
        <div class="css-lib-list" id="cssLibList">${cssLibMarkup(s)}</div>
        <div class="css-lib-foot">${s.activeCssId ? `<button class="btn sm" id="cssClear">${icon("close")}不使用 CSS</button>` : `<span>选择一份样式后立即应用到阅读器</span>`}</div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>阅读</h2><p>正文的字号、行距与呼吸。</p></div>
        <div class="row">
          <div class="row-label">字号</div>
          <div class="row-side" style="width:190px">
            <input class="range" type="range" id="setSize" min="14" max="32" step="1" value="${s.fontSize}">
            <span class="range-val" id="valSize">${s.fontSize}px</span>
          </div>
        </div>
        <div class="row">
          <div class="row-label">行距</div>
          <div class="row-side" style="width:190px">
            <input class="range" type="range" id="setLh" min="1.4" max="2.6" step="0.05" value="${s.lineHeight}">
            <span class="range-val" id="valLh">${s.lineHeight.toFixed(1)}</span>
          </div>
        </div>
        <div class="row">
          <div class="row-label">页边距</div>
          <div class="row-side" style="width:190px">
            <input class="range" type="range" id="setMargin" min="24" max="140" step="2" value="${s.margin}">
            <span class="range-val" id="valMargin">${s.margin}px</span>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">翻页方式</div><div class="row-sub">滚动适合通勤，翻页更像纸书</div></div>
          <div class="seg" id="setMode">
            <button data-mode="scroll" class="${s.pageMode === "scroll" ? "active" : ""}">滚动</button>
            <button data-mode="paged" class="${s.pageMode === "paged" ? "active" : ""}">翻页</button>
            <button data-mode="memorial" class="${s.pageMode === "memorial" ? "active" : ""}">奏折</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">两端对齐</div><div class="row-sub">中文长文更均匀</div></div>
          <button class="switch ${s.justify ? "on" : ""}" id="swJustify"></button>
        </div>
        <div class="row">
          <div><div class="row-label">栏数</div><div class="row-sub">双栏适合平板与宽屏</div></div>
          <div class="seg" id="setCols">
            <button data-cols="1" class="${(s.columns || 1) === 1 ? "active" : ""}">单栏</button>
            <button data-cols="2" class="${(s.columns || 1) === 2 ? "active" : ""}">双栏</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">文字方向</div><div class="row-sub">竖排从右向左，适合古籍与短篇</div></div>
          <div class="seg" id="setWriting">
            <button data-writing="horizontal" class="${(s.writingMode || "horizontal") !== "vertical" ? "active" : ""}">横排</button>
            <button data-writing="vertical" class="${s.writingMode === "vertical" ? "active" : ""}">竖排</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">标题对齐</div><div class="row-sub">方正小标宋，可居中或靠左</div></div>
          <div class="seg" id="setTitleAlign">
            <button data-align="center" class="${(s.titleAlign || "center") !== "left" ? "active" : ""}">居中</button>
            <button data-align="left" class="${s.titleAlign === "left" ? "active" : ""}">左对齐</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">简繁转换</div><div class="row-sub">只影响显示，不修改原书</div></div>
          <div class="seg" id="setConvert">
            <button data-convert="none" class="${(s.convert || "none") === "none" ? "active" : ""}">原文</button>
            <button data-convert="s2t" class="${s.convert === "s2t" ? "active" : ""}">简→繁</button>
            <button data-convert="t2s" class="${s.convert === "t2s" ? "active" : ""}">繁→简</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">标点挤压</div><div class="row-sub">收紧标点周围空白，版面更紧凑</div></div>
          <button class="switch ${s.punctSqueeze !== false ? "on" : ""}" id="swPunctSet"></button>
        </div>
        <div class="row">
          <div><div class="row-label">断词规则</div><div class="row-sub">控制长英文与连续字符如何换行</div></div>
          <div class="seg" id="setBreak">
            <button data-break="normal" class="${(s.wordBreak || "normal") === "normal" ? "active" : ""}">自动</button>
            <button data-break="break-all" class="${s.wordBreak === "break-all" ? "active" : ""}">强制</button>
            <button data-break="keep-all" class="${s.wordBreak === "keep-all" ? "active" : ""}">保留</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">自动翻页</div><div class="row-sub">阅读时定时前进，手动操作会重新计时</div></div>
          <select class="sort-select" id="setAutoTurn">
            ${[[0, "关闭"], [10, "10 秒"], [20, "20 秒"], [30, "30 秒"], [60, "60 秒"]].map(([v, n]) => `<option value="${v}" ${(s.autoTurnSec || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">阅读时长提醒</div><div class="row-sub">每读一段时间提醒休息</div></div>
          <select class="sort-select" id="setReminder">
            ${[[0, "关闭"], [20, "20 分钟"], [30, "30 分钟"], [45, "45 分钟"], [60, "60 分钟"]].map(([v, n]) => `<option value="${v}" ${(s.reminderMin || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">新书翻页方式</div><div class="row-sub">新导入的书首次打开时使用</div></div>
          <div class="seg" id="setNewMode">
            <button data-newmode="scroll" class="${(s.newPageMode || "paged") === "scroll" ? "active" : ""}">滚动</button>
            <button data-newmode="paged" class="${(s.newPageMode || "paged") === "paged" ? "active" : ""}">翻页</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">新书栏数</div><div class="row-sub">宽屏默认双栏会更像摊开的书</div></div>
          <div class="seg" id="setNewColumns">
            <button data-newcolumns="1" class="${(s.newColumns || 1) === 1 ? "active" : ""}">单栏</button>
            <button data-newcolumns="2" class="${s.newColumns === 2 ? "active" : ""}">双栏</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">默认阅读色</div><div class="row-sub">新书的初始主题</div></div>
          <select class="sort-select" id="setNewTheme">
            ${[["day", "日间"], ["night", "夜间"], ["eye", "护眼"]].map(([v, n]) => `<option value="${v}" ${(s.newThemeMode || "day") === v ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">默认字体</div><div class="row-sub">新书首次打开时使用；可随时在阅读页快捷设置里改</div></div>
          <select class="sort-select" id="setNewFont">
            ${[["", "跟随当前"], ["serif", "宋体"], ["sans", "黑体"], ["kai", "楷体"], ["custom", "自定义"]].map(([v, n]) => `<option value="${v}" ${(s.newFontFamily ?? "") === v ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">分级重置</div><div class="row-sub">只影响你选择的层级，不会碰书库文件</div></div>
          <div class="size-chips">
            <button class="size-chip" id="resetLastBook">当前书</button>
            <button class="size-chip" id="resetFormats">当前格式</button>
            <button class="size-chip" id="resetAllSettings">全部设置</button>
          </div>
        </div>
      </section>

      <section class="panel span2">
        <div class="panel-head"><h2>格式默认</h2><p>EPUB、PDF 与漫画各自记住一套初始排版；打开新书时自动套用。</p></div>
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
        <div class="settings-note">当前书的临时调整只属于那本书；点阅读页「存为格式默认」可把当前排版写入对应格式。</div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>字体库</h2><p>把字体导入墨悦自管字库，不再依赖外部文件夹路径。</p></div>
        <div class="font-bar">
          <button class="btn primary" id="importFonts">${icon("upload")}<span>导入字体</span></button>
          <span class="font-count">${state.fonts.length} 个已导入</span>
        </div>
        <div class="row" style="margin-top:2px">
          <div><div class="row-label">当前正文</div><div class="row-sub">${s.fontFamily === "custom" ? (state.customFontLoaded ? "自定义字体已载入" : "加载失败，使用内置宋体") : "使用内置宋体"}</div></div>
          ${s.fontFamily === "custom" ? `<button class="btn sm" id="resetFont">恢复内置</button>` : `<span class="faint" style="font-size:10.5px">导入后可随时切换</span>`}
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
            : `<div class="note-empty" style="padding:22px">字体库为空，点击「导入字体」添加 TTF / OTF / WOFF / WOFF2。</div>`}
        </div>
        <div class="settings-note">导入时会把字体复制到应用数据目录，并校验字体结构；原文件移动或删除后仍可用。字体仅保存在本机。</div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>窗口与快捷键</h2><p>把阅读藏进工作流的缝隙里。</p></div>
        <div class="row">
          <div><div class="row-label">老板键</div><div class="row-sub">任何界面下按下，立即隐藏 / 恢复</div></div>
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
        <div class="row">
          <div><div class="row-label">启用系统托盘</div><div class="row-sub">在任务栏托盘显示图标，方便恢复窗口；关闭后不再后台驻留</div></div>
          <button class="switch ${s.trayEnabled !== false ? "on" : ""}" id="swTrayEnabled"></button>
        </div>
        <div class="row ${s.trayEnabled === false ? "row-muted" : ""}" id="trayCloseRow">
          <div><div class="row-label">关闭时后台运行</div><div class="row-sub">默认点关闭直接退出；开启后驻留托盘，继续阅读计时与同步</div></div>
          <button class="switch ${s.closeToTray ? "on" : ""}" id="swTray" ${s.trayEnabled === false ? "disabled" : ""}></button>
        </div>
        <div class="row">
          <div><div class="row-label">失焦自动隐藏</div><div class="row-sub">切到别的窗口时自动藏起墨悦</div></div>
          <button class="switch ${s.autoHideOnBlur ? "on" : ""}" id="swBlur"></button>
        </div>
        <div class="row row-stack">
          <div><div class="row-label">窗口尺寸</div><div class="row-sub">手机 / 平板 / 正方形小窗，也可拖窗口边缘自由调整</div></div>
          <div class="size-chips">
            <button class="size-chip" data-winw="390" data-winh="844">手机</button>
            <button class="size-chip" data-winw="820" data-winh="1080">平板</button>
            <button class="size-chip" data-winw="540" data-winh="540">小窗</button>
            <button class="size-chip" data-winw="460" data-winh="720">竖屏</button>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>阅读小窗</h2><p>只把正文放进一个浮动小窗，形如便签；主界面可留在原地。</p></div>
        <div class="mini-preview">
          <div class="mp-frame">
            <div class="mp-title">第 3 章 · 山月</div>
            <i class="mp-line"></i><i class="mp-line"></i><i class="mp-line"></i><i class="mp-line"></i>
          </div>
          <span class="mp-badge">${Math.round(s.mini?.width || 366)} × ${Math.round(s.mini?.height || 376)}</span>
        </div>
        <div class="row">
          <div><div class="row-label">小窗底色</div><div class="row-sub">独立于主界面的阅读色</div></div>
          <div class="size-chips">
            ${[["", "跟随"], ["#F3ECE0", "纸白"], ["#EAEFE3", "豆绿"], ["#1C2026", "墨黑"]]
              .map(
                ([v, n]) =>
                  `<button class="size-chip bg-chip ${(s.mini?.bg || "") === v ? "active" : ""}" data-mbg="${v}" style="${v ? `--sw:${v}` : ""}">${n}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">透明度</div><div class="row-sub">窗口整体的通透程度</div></div>
          <div class="row-side" style="width:180px"><input class="range" type="range" id="miniOpacity" min="45" max="100" step="1" value="${Math.round((s.mini?.opacity ?? 0.96) * 100)}"><span class="range-val" id="valMiniOpacity">${Math.round((s.mini?.opacity ?? 0.96) * 100)}%</span></div>
        </div>
        <div class="row">
          <div><div class="row-label">字号 / 行距</div><div class="row-sub">小窗自己的排版，不动主阅读器</div></div>
          <div class="row-side" style="width:210px;gap:8px">
            <input class="range" type="range" id="miniSize" min="12" max="30" step="1" value="${s.mini?.fontSize || 18}">
            <span class="range-val" id="valMiniSize">${s.mini?.fontSize || 18}px</span>
            <input class="range" type="range" id="miniLh" min="1.4" max="2.6" step="0.05" value="${s.mini?.lineHeight || 1.9}">
            <span class="range-val" id="valMiniLh">${Number(s.mini?.lineHeight || 1.9).toFixed(1)}</span>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">段间距 / 内边距</div><div class="row-sub">正文之间的呼吸与四周留白</div></div>
          <div class="row-side" style="width:210px;gap:8px">
            <input class="range" type="range" id="miniGap" min="0.4" max="2" step="0.05" value="${s.mini?.gap ?? 1}">
            <span class="range-val" id="valMiniGap">${Number(s.mini?.gap ?? 1).toFixed(2)}</span>
            <input class="range" type="range" id="miniMargin" min="10" max="60" step="1" value="${s.mini?.margin ?? 28}">
            <span class="range-val" id="valMiniMargin">${s.mini?.margin ?? 28}px</span>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">字体</div><div class="row-sub">小窗可单独用一套字体</div></div>
          <select class="sort-select" id="miniFont">
            ${[
              ["serif", "宋体"],
              ["sans", "黑体"],
              ["kai", "楷体"],
              ["fzxbs", "方正小标宋"],
            ]
              .map(([v, n]) => `<option value="${v}" ${(s.mini?.fontFamily || "serif") === v ? "selected" : ""}>${n}</option>`)
              .join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">自动翻页</div><div class="row-sub">小窗专注模式，到点前进一屏</div></div>
          <select class="sort-select" id="miniTurn">
            ${[[0, "关闭"], [10, "10 秒"], [20, "20 秒"], [30, "30 秒"], [60, "60 秒"]]
              .map(([v, n]) => `<option value="${v}" ${(s.mini?.autoTurnSec || 0) === v ? "selected" : ""}>${n}</option>`)
              .join("")}
          </select>
        </div>
        <div class="row">
          <div><div class="row-label">总在最前</div><div class="row-sub">切到别的程序也浮在上面</div></div>
          <button class="switch ${s.mini?.alwaysOnTop !== false ? "on" : ""}" id="swMiniTop"></button>
        </div>
        <div class="row">
          <div><div class="row-label">打开小窗</div><div class="row-sub">默认 366 × 376，最小 150 × 100，可拖动边缘改大小</div></div>
          <div class="size-chips">
            <button class="btn sm primary" id="openMini">${icon("window")}现在打开</button>
            <button class="btn sm" id="resetMiniSize">恢复默认尺寸</button>
          </div>
        </div>
        <div class="settings-note">小窗关闭只是隐藏；字号、透明度与自动翻页都在这里改，立刻生效。</div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>统计与隐私</h2><p>阅读记录只写本机，随时可以关掉。</p></div>
        <div class="row">
          <div><div class="row-label">阅读统计</div><div class="row-sub">记录每天时长、时段密度与连续天数</div></div>
          <button class="switch ${s.statsEnabled ? "on" : ""}" id="swStats"></button>
        </div>
        <div class="row">
          <div><div class="row-label">阅读器密码</div><div class="row-sub">${s.lockEnabled ? "已开启 · 打开阅读器需输入密码" : "未开启 · 谁拿到电脑都能直接读"}</div></div>
          <button class="switch ${s.lockEnabled ? "on" : ""}" id="swLock"></button>
        </div>
        <div class="row">
          <div><div class="row-label">设置 / 修改密码</div><div class="row-sub">至少 4 位，支持数字与字母</div></div>
          <div class="size-chips">
            <button class="btn sm" id="setLock">${icon("key")}设置密码</button>
            <button class="btn sm" id="clearLock">清除密码</button>
          </div>
        </div>
        <div class="settings-note">密码以加盐 SHA-256 存在本机配置里；忘记的话只能清空设置项，无法找回。</div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>番茄书库</h2><p>直接读 BetterTND 下载目录里的书，下载更新交给它，读交给墨悦。</p></div>
        <div class="data-path" id="btndDirText">正在定位…</div>
        <div class="row" style="margin-top:10px">
          <div><div class="row-label">安装位置</div><div class="row-sub" id="btndStateText">优先读注册表，找不到再手动指定</div></div>
          <div class="size-chips">
            <button class="btn sm" id="btndLocate">${icon("folder")}手动定位</button>
            <button class="btn sm" id="btndClear">清除</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">打开时检查更新</div><div class="row-sub">进书架时顺带问一次番茄书库有没有新章节</div></div>
          <button class="switch ${s.btndAutoRefresh !== false ? "on" : ""}" id="swBtndAuto"></button>
        </div>
        <div class="row">
          <div><div class="row-label">下载目录</div><div class="row-sub">只读不写；更新由番茄书库执行</div></div>
          <button class="btn sm" id="btndOpenDir">${icon("external")}打开</button>
        </div>
        <div class="settings-note">墨悦只在需要时拉起一个后台服务进程，用完立刻结束；你自己打开的番茄书库不会被关掉。</div>
      </section>

      <section class="panel span2">
        <div class="panel-head"><h2>存储与离线</h2><p>数据目录可整体搬到 D 盘、移动硬盘或任意文件夹；缓存放在数据根目录。</p></div>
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
        <div class="row">
          <div><div class="row-label">缓存</div><div class="row-sub">可随时清理，不影响书库与进度</div></div>
          <button class="btn sm" id="clearCache">清理缓存</button>
        </div>
        <div class="row">
          <div><div class="row-label">下载位置</div><div class="row-sub" id="downloadPath">${escapeHtml(s.downloadDir || "跟随数据目录")}</div></div>
          <button class="btn sm" id="chooseDownload">选择…</button>
        </div>
        <div class="row" style="align-items:flex-start">
          <div><div class="row-label">离线内容</div><div class="row-sub">按书籍占用排序；可清理图片资源，正文与笔记保留</div></div>
          <div class="offline-list" id="offlineList"><span class="faint">正在读取…</span></div>
        </div>
        <div class="row">
          <div><div class="row-label">TXT 分章预览</div><div class="row-sub">导入前先看看章节与卷识别得对不对</div></div>
          <button class="btn sm" id="previewTxt">${icon("doc")}选择 TXT 预览</button>
        </div>
        <div class="row">
          <div><div class="row-label">设置备份</div><div class="row-sub">导出 / 导入 JSON，换电脑或重装后恢复</div></div>
          <div class="size-chips">
            <button class="btn sm" id="exportSettings">导出 JSON</button>
            <button class="btn sm" id="importSettings">导入 JSON</button>
          </div>
        </div>
        <div class="row">
          <div><div class="row-label">版本</div><div class="row-sub">MoRead 0.17Beta · Rust + Tauri · WebView2</div></div>
          <button class="btn sm" data-docs="1">${icon("external")}访问文档</button>
        </div>
      </section>

      <section class="panel" id="aboutPanel">
        <div class="panel-head st-ph"><div><h2>关于墨悦</h2><p>一个不打扰的阅读器。</p></div><button class="btn sm" data-docs="1">${icon("doc")}文档库</button></div>
        <p class="lede" style="font-family:var(--font-serif);font-size:13px;line-height:2">
          「闭门即是深山，读书随处净土。」<br>
          墨悦不推送、不联网、不要求登录。它只做一件事：把一本书，安静地摊开在你面前。
        </p>
        <div class="about-row"><span>EPUB / TXT / Markdown / FB2 / HTML</span><span>本地解析</span></div>
        <div class="about-row"><span>三套主题 · 日间/夜间/护眼 · 本地字体</span><span>离线优先</span></div>
        <div class="about-row"><span>AI 问答 · 划词提问 · 摘录整理</span><span>0.17Beta</span></div>
        <div class="about-row"><span>单双栏 · 横竖排 · 奏折 · 简繁 · 高对比</span><span>本地优先</span></div>
        <div class="about-row"><span>文档 · 快速上手 / CSS 样式</span><button class="btn sm ghost" data-docs="1">访问文档</button></div>
      </section>
    </div>
  </section>`;

  container.querySelectorAll("[data-docs]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      openDocs();
    })
  );

  const refresh = () => {
    applyAppearance();
    const reader = document.getElementById("reader");
    if (reader) applyReaderStyle(reader);
  };

  document.querySelectorAll("#themeCards [data-theme]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.theme = btn.dataset.theme;
      document.querySelectorAll("#themeCards .theme-card").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );

  const setAccent = (hex) => {
    state.settings.accent = hex || "";
    applyAppearance();
    document
      .querySelectorAll(".accent-dot")
      .forEach((d) => d.classList.toggle("active", (d.dataset.accent || "").toLowerCase() === String(hex || "").toLowerCase()));
    document.getElementById("accentPick")?.classList.toggle("active", !!hex && !document.querySelector(".accent-dot.active"));
    saveSettings(30);
  };
  document.querySelectorAll(".accent-dot").forEach((dot) =>
    dot.addEventListener("click", () => setAccent(dot.dataset.accent))
  );
  document.getElementById("accentPick")?.addEventListener("input", (e) => setAccent(e.target.value.toUpperCase()));
  document.getElementById("accentReset")?.addEventListener("click", () => setAccent(""));

  document.querySelectorAll("#setReadMode [data-readmode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.mode = btn.dataset.readmode;
      state.settings.dark = btn.dataset.readmode === "night";
      document.querySelectorAll("#setReadMode [data-readmode]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );

  document.querySelectorAll("[data-bg]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.readBg = btn.dataset.bg || "";
      document.querySelectorAll("[data-bg]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );

  const bindRange = (id, key, fmt, label) => {
    const el = document.getElementById(id);
    el?.addEventListener("input", () => {
      state.settings[key] = parseFloat(el.value);
      const out = document.getElementById(label);
      if (out) out.textContent = fmt(state.settings[key]);
      refresh();
      saveSettings();
    });
  };
  bindRange("setSize", "fontSize", (v) => `${v}px`, "valSize");
  bindRange("setLh", "lineHeight", (v) => Number(v).toFixed(1), "valLh");
  bindRange("setMargin", "margin", (v) => `${v}px`, "valMargin");
  bindRange("setBrightness", "brightness", (v) => `${v}%`, "valBrightness");
  bindRange("setBlue", "blueLight", (v) => `${v}%`, "valBlue");

  document.getElementById("swContrast")?.addEventListener("click", (e) => {
    state.settings.highContrast = !state.settings.highContrast;
    e.currentTarget.classList.toggle("on", state.settings.highContrast);
    refresh();
    saveSettings();
  });
  const rerenderCssLib = () => {
    const top = container.scrollTop;
    renderSettings(container);
    container.scrollTop = top;
  };
  const cssFile = document.getElementById("cssFile");
  document.getElementById("cssImportBtn")?.addEventListener("click", () => cssFile?.click());
  cssFile?.addEventListener("change", async () => {
    const files = [...cssFile.files];
    cssFile.value = "";
    if (!files.length) return;
    normalizeCssLibrary();
    let added = 0;
    const errors = [];
    for (const file of files) {
      if (!/\.css$/i.test(file.name)) {
        errors.push(`${file.name} 不是 .css`);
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
        state.settings.cssLib.push({
          id: newCssId(),
          name: file.name.replace(/\.css$/i, "").trim().slice(0, 60) || "未命名 CSS",
          css,
        });
        added += 1;
      } catch {
        errors.push(`${file.name} 读取失败`);
      }
    }
    if (added) {
      saveSettings(30);
      rerenderCssLib();
      toast(`已导入 ${added} 份 CSS，点「应用」即可启用`, "ok", 2600);
    } else {
      toast(errors[0] || "没有可导入的 CSS", "err", 3600);
    }
  });
  container.querySelectorAll("[data-css-use]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (!activateCssPreset(btn.dataset.cssUse)) return;
      saveSettings(20);
      rerenderCssLib();
      toast("已应用到阅读器", "ok", 1800);
    })
  );
  container.querySelectorAll("[data-css-del]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const id = btn.dataset.cssDel;
      const wasActive = state.settings.activeCssId === id;
      state.settings.cssLib = (state.settings.cssLib || []).filter((item) => item.id !== id);
      if (wasActive) {
        state.settings.activeCssId = "";
        state.settings.customCss = "";
        applyAppearance();
      }
      saveSettings(30);
      rerenderCssLib();
      toast("已从 CSS 库移除", "ok", 1800);
    })
  );
  document.getElementById("cssClear")?.addEventListener("click", () => {
    activateCssPreset("");
    saveSettings(20);
    rerenderCssLib();
    toast("已停用附加 CSS", "ok", 1800);
  });

  document.getElementById("cssGuide")?.addEventListener("click", () => {
    modal({
      title: "自定义 CSS 书写规范",
      body: `<div style="margin-top:12px;font-size:11.5px;line-height:1.95;color:var(--ink-2);max-height:52vh;overflow:auto">
        <p><b>1. 只写覆盖，不改结构。</b>选择器以 <code>.chapter-body</code>、<code>.chapter-head</code>、<code>.reader</code> 开头；不要用 <code>body</code> 全局选择器。</p>
        <p><b>2. 优先改变量。</b>字号 <code>--read-size</code>、行距 <code>--read-lh</code>、字距 <code>--read-ls</code>、段距 <code>--read-gap</code>、页边距 <code>--read-margin</code>、字体 <code>--read-font</code>、主题色 <code>--accent</code>。改变量比逐条覆盖安全。</p>
        <p><b>3. 不要用 <code>!important</code></b>，除非覆盖第三方样式；不要写 <code>display:none</code> 藏正文。</p>
        <p><b>4. 图片与字体</b>用 https 外链或应用内资源；不要写本地绝对路径。</p>
        <p><b>5. 一行一条规则</b>，每条规则后用换行分隔；支持标准 CSS3，不支持预处理器语法。</p>
        <p><b>6. 竖排模式</b>下用 <code>.reader[data-writing="vertical"] .chapter-body</code> 限定，避免影响横排。</p>
        <p style="color:var(--faint)">完整示例与变量表已迁到仓库文档库：<code>docs/guide/custom-css.md</code>。</p>
      </div>`,
      actions: [
        { label: "取消", value: null },
        { label: "访问文档库", value: "docs", kind: "primary" },
      ],
    }).then((v) => {
      if (v === "docs") openDocs();
    });
  });

  document.querySelectorAll("#setMode [data-mode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.pageMode = btn.dataset.mode;
      document.querySelectorAll("#setMode [data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      const reader = document.getElementById("reader");
      if (reader) {
        applyReaderMode({ ...readerCfg(), pageMode: btn.dataset.mode });
      }
      saveSettings();
    })
  );

  document.querySelectorAll("#setCols [data-cols]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.columns = Number(btn.dataset.cols);
      document.querySelectorAll("#setCols [data-cols]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );
  document.querySelectorAll("#setWriting [data-writing]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.writingMode = btn.dataset.writing;
      document.querySelectorAll("#setWriting [data-writing]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );
  document.querySelectorAll("#setTitleAlign [data-align]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.titleAlign = btn.dataset.align;
      document.querySelectorAll("#setTitleAlign [data-align]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  document.querySelectorAll("#setConvert [data-convert]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.convert = btn.dataset.convert;
      document.querySelectorAll("#setConvert [data-convert]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  document.getElementById("swPunctSet")?.addEventListener("click", (e) => {
    state.settings.punctSqueeze = !(state.settings.punctSqueeze !== false);
    e.currentTarget.classList.toggle("on", state.settings.punctSqueeze);
    saveSettings();
  });
  document.querySelectorAll("#setBreak [data-break]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.wordBreak = btn.dataset.break;
      document.querySelectorAll("#setBreak [data-break]").forEach((b) => b.classList.toggle("active", b === btn));
      refresh();
      saveSettings();
    })
  );
  document.getElementById("setAutoTurn")?.addEventListener("change", (e) => {
    state.settings.autoTurnSec = Number(e.target.value);
    saveSettings();
  });
  document.getElementById("setReminder")?.addEventListener("change", (e) => {
    state.settings.reminderMin = Number(e.target.value);
    saveSettings();
  });
  document.querySelectorAll("#setNewMode [data-newmode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const value = btn.dataset.newmode;
      state.settings.newPageMode = value === "scroll" ? "scroll" : "paged";
      document.querySelectorAll("#setNewMode [data-newmode]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  document.querySelectorAll("#setNewColumns [data-newcolumns]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.settings.newColumns = Number(btn.dataset.newcolumns) === 2 ? 2 : 1;
      document.querySelectorAll("#setNewColumns [data-newcolumns]").forEach((b) => b.classList.toggle("active", b === btn));
      saveSettings();
    })
  );
  document.getElementById("setNewTheme")?.addEventListener("change", (e) => {
    state.settings.newThemeMode = e.target.value;
    saveSettings();
  });
  document.getElementById("setNewFont")?.addEventListener("change", (e) => {
    state.settings.newFontFamily = e.target.value;
    saveSettings();
  });

  document.querySelectorAll("[data-fmtrow]").forEach((row) => {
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
      toast(`已保存 ${key.toUpperCase()} 格式默认`, "ok", 1800);
    });
  });

  document.getElementById("resetLastBook")?.addEventListener("click", async () => {
    const book = state.book || lastReadBook();
    if (!book) return toast("还没有打开过书", "", 2000);
    if (!(await confirmDialog("重置当前书", `只重置《${book.title}》的排版、阅读方向与阅读色，进度和笔记保留。`, "重置", false))) return;
    const { defaultReadingFor } = await import("./store.js");
    const fresh = defaultReadingFor(book);
    await invoke("save_book_reading", { id: book.id, reading: fresh }).catch(() => {});
    book.reading = fresh;
    book.readingInitialized = true;
    toast("已重置当前书排版", "ok");
  });

  document.getElementById("resetFormats")?.addEventListener("click", async () => {
    const book = state.book || lastReadBook();
    if (!book) return toast("还没有打开过书", "", 2000);
    const raw = String(book.format || "").toLowerCase();
    const fmt = ["cbz", "cbr", "zip", "comic", "漫画"].includes(raw) ? "comic" : raw || "epub";
    const label = fmt === "comic" ? "漫画" : fmt.toUpperCase();
    if (!(await confirmDialog(`重置 ${label} 格式默认`, `只清空 ${label} 的格式默认值，其他格式与全局设置不受影响。`, "重置", false))) return;
    const next = { ...(state.settings.formatDefaults || {}) };
    delete next[fmt];
    state.settings.formatDefaults = next;
    saveSettings(20);
    toast(`${label} 格式默认已重置`, "ok");
  });

  document.getElementById("resetAllSettings")?.addEventListener("click", async () => {
    if (!(await confirmDialog("恢复全部设置", "外观、阅读、窗口与同步设置都会恢复默认；书库、进度、笔记和字体文件不会删除。", "恢复默认", true))) return;
    const keep = {
      lastBook: state.settings.lastBook,
      window: state.settings.window,
      firstRun: false,
    };
    state.settings = { ...DEFAULTS, ...keep };
    await invoke("save_settings", { settings: state.settings }).catch(() => {});
    refresh();
    renderSettings(document.getElementById("main"));
    toast("全部设置已恢复默认", "ok", 3200);
  });

  document.getElementById("swJustify").addEventListener("click", (e) => {
    state.settings.justify = !state.settings.justify;
    e.currentTarget.classList.toggle("on", state.settings.justify);
    refresh();
    saveSettings();
  });

  document.getElementById("swTrayEnabled").addEventListener("click", async (e) => {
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

  document.getElementById("swTray").addEventListener("click", (e) => {
    if (!state.settings.trayEnabled) return;
    state.settings.closeToTray = !state.settings.closeToTray;
    e.currentTarget.classList.toggle("on", state.settings.closeToTray);
    saveSettings();
  });

  document.getElementById("swBlur").addEventListener("click", (e) => {
    state.settings.autoHideOnBlur = !state.settings.autoHideOnBlur;
    e.currentTarget.classList.toggle("on", state.settings.autoHideOnBlur);
    saveSettings();
  });

  document.getElementById("bossKey").addEventListener("change", (e) => {
    state.settings.bossKey = e.target.value;
    saveSettings(10);
    toast(`老板键已设为 ${e.target.value}`, "ok", 2200);
  });

  document.querySelectorAll("[data-winw]").forEach((btn) =>
    btn.addEventListener("click", () => {
      invoke("win_resize", { width: Number(btn.dataset.winw), height: Number(btn.dataset.winh) })
        .then(() => toast(`已切换到${btn.textContent}尺寸`, "ok", 2200))
        .catch((e) => toast(String(e), "err"));
    })
  );

  document.getElementById("openData").addEventListener("click", () => {
    invoke("open_data_dir").catch((e) => toast(String(e), "err"));
  });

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
          if (!(await confirmDialog("清理图片资源？", "正文、进度、书签与笔记都会保留；这本书里的插图需要重新导入才能显示。", "清理", true))) return;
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

  document.getElementById("clearCache")?.addEventListener("click", async () => {
    await invoke("clear_cache", { scope: "all" }).catch((e) => toast(String(e), "err"));
    toast("缓存已清理", "ok");
    loadStorage();
  });

  document.getElementById("moveData")?.addEventListener("click", async () => {
    const folder = await invoke("choose_folder", { title: "选择新的墨悦数据文件夹" });
    if (!folder) return;
    const ok = await confirmDialog("迁移数据目录", `把书库、进度、笔记与字体复制到：\n${folder}\n\n原目录会保留，确认无误后可自行删除。`, "开始迁移", false);
    if (!ok) return;
    const btn = document.getElementById("moveData");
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

  document.getElementById("resetData")?.addEventListener("click", async () => {
    if (!(await confirmDialog("恢复默认目录", "把数据复制回系统默认的 AppData 目录，并切换过去？", "恢复", false))) return;
    try {
      const dir = await invoke("reset_data_dir");
      state.dataDir = dir;
      document.getElementById("dataPath").textContent = dir;
      toast("已恢复默认数据目录", "ok");
      loadStorage();
    } catch (e) {
      toast(String(e), "err");
    }
  });

  document.getElementById("chooseDownload")?.addEventListener("click", async () => {
    const dir = await invoke("choose_folder", { title: "选择下载保存位置" });
    if (!dir) return;
    state.settings.downloadDir = dir;
    saveSettings(20);
    const el = document.getElementById("downloadPath");
    if (el) el.textContent = dir;
    toast("下载位置已更新", "ok");
  });

  document.getElementById("previewTxt")?.addEventListener("click", async () => {
    try {
      const path = await invoke("choose_file", { title: "选择 TXT 预览分章" });
      if (!path) return;
      const list = await invoke("preview_txt", { path });
      const vols = list.filter((x) => x.kind === "volume").length;
      modal({
        title: "TXT 分章预览",
        body: `<div style="margin-top:10px;font-size:11px;color:var(--faint)">识别到 <b style="color:var(--ink)">${
          list.length
        }</b> 节${vols ? `，其中 <b style="color:var(--ink)">${vols}</b> 卷` : "，没有识别到卷"}。只列出前 120 条，实际导入会完整分章。</div>
        <div class="toc-list" style="max-height:52vh;overflow:auto;margin-top:10px">
          ${list
            .slice(0, 120)
            .map(
              (x, i) =>
                `<div class="toc-item ${x.kind === "volume" ? "volume" : ""}" style="cursor:default"><span class="toc-no">${
                  x.kind === "volume" ? "卷" : String(i + 1).padStart(2, "0")
                }</span><span class="toc-title">${escapeHtml(x.title)}</span>${
                  x.label && x.label !== x.title ? `<span class="toc-label">${escapeHtml(x.label)}</span>` : ""
                }</div>`
            )
            .join("")}
        </div>`,
        actions: [{ label: "知道了", value: null, kind: "primary" }],
      });
    } catch (e) {
      toast(`分章预览失败：${String(e)}`, "err", 4200);
    }
  });

  document.getElementById("exportSettings")?.addEventListener("click", async () => {
    try {
      const path = await invoke("export_settings");
      if (path) toast("设置已导出", "ok");
    } catch (e) {
      toast(String(e), "err");
    }
  });

  document.getElementById("importSettings")?.addEventListener("click", async () => {
    try {
      const settings = await invoke("import_settings");
      if (!settings) return;
      state.settings = { ...DEFAULTS, ...settings };
      refresh();
      renderSettings(document.getElementById("main"));
      toast("设置已导入", "ok");
    } catch (e) {
      toast(String(e), "err", 5200);
    }
  });

  document.getElementById("importFonts").addEventListener("click", async () => {
    const btn = document.getElementById("importFonts");
    btn.disabled = true;
    btn.classList.add("is-busy");
    try {
      const report = await invoke("pick_fonts");
      state.fonts = report?.fonts || [];
      if (report?.errors?.length) {
        toast(report.errors.slice(0, 3).join("；"), "err", 6200);
      } else {
        toast(`字体库已更新，共 ${state.fonts.length} 个字体`, "ok");
      }
      renderSettings(document.getElementById("main"));
    } catch (e) {
      toast(`导入字体失败：${e}`, "err", 5200);
    } finally {
      btn.disabled = false;
      btn.classList.remove("is-busy");
    }
  });

  document.getElementById("resetFont")?.addEventListener("click", () => {
    state.settings.fontFamily = "serif";
    state.settings.fontPath = "";
    state.customFontPath = "";
    state.customFontLoaded = false;
    applyAppearance();
    saveSettings();
    renderSettings(document.getElementById("main"));
    toast("已恢复内置宋体", "ok");
  });

  document.querySelectorAll("[data-fontpath]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      if (e.target.closest("[data-removefont]")) return;
      const { ensureCustomFont } = await import("./store.js");
      const prevFamily = state.settings.fontFamily;
      const prevPath = state.settings.fontPath;
      state.settings.fontFamily = "custom";
      state.settings.fontPath = btn.dataset.fontpath;
      try {
        await ensureCustomFont();
        saveSettings();
        renderSettings(document.getElementById("main"));
        toast(`已切换字体：${btn.querySelector(".fc-name").textContent}`, "ok");
      } catch (err) {
        state.settings.fontFamily = prevFamily;
        state.settings.fontPath = prevPath;
        state.customFontPath = "";
        state.customFontLoaded = false;
        applyAppearance();
        toast(`字体加载失败：${err}`, "err", 5200);
      }
    })
  );

  document.querySelectorAll("[data-removefont]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const path = btn.dataset.removefont;
      const name = btn.closest(".font-choice")?.querySelector(".fc-name")?.textContent || "这个字体";
      const ok = await confirmDialog("移除字体", `从字体库移除「${name}」？正在使用时会恢复内置字体。`, "移除");
      if (!ok) return;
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
        renderSettings(document.getElementById("main"));
        toast("字体已移除", "ok");
      } catch (err) {
        toast(String(err), "err");
      }
    })
  );

  /* ------------------------------- 阅读小窗 -------------------------------- */
  const miniState = () => {
    if (!state.settings.mini) state.settings.mini = { ...DEFAULTS.mini };
    return state.settings.mini;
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

  document.querySelectorAll("[data-mbg]").forEach((btn) =>
    btn.addEventListener("click", () => {
      miniState().bg = btn.dataset.mbg || "";
      document.querySelectorAll("[data-mbg]").forEach((b) => b.classList.toggle("active", b === btn));
      pushMini();
    })
  );
  document.getElementById("miniFont")?.addEventListener("change", (e) => {
    miniState().fontFamily = e.target.value;
    pushMini();
  });
  document.getElementById("miniTurn")?.addEventListener("change", (e) => {
    miniState().autoTurnSec = Number(e.target.value);
    pushMini();
  });
  document.getElementById("swMiniTop")?.addEventListener("click", (e) => {
    miniState().alwaysOnTop = !(miniState().alwaysOnTop !== false);
    e.currentTarget.classList.toggle("on", miniState().alwaysOnTop);
    pushMini();
  });
  document.getElementById("openMini")?.addEventListener("click", () => {
    const b = state.book || lastReadBook();
    if (!b) return toast("还没有打开过书，先去书架挑一本", "", 2400);
    invoke("mini_open", { id: b.id, chapter: b.progress?.chapter || 0 })
      .then(() => toast("小窗已打开", "ok", 2200))
      .catch((e) => toast(String(e), "err"));
  });
  document.getElementById("resetMiniSize")?.addEventListener("click", () => {
    miniState().width = 366;
    miniState().height = 376;
    pushMini();
    toast("小窗尺寸已恢复 366 × 376", "ok", 2400);
  });

  /* ------------------------------- 统计与密码 ------------------------------ */
  document.getElementById("swStats")?.addEventListener("click", (e) => {
    state.settings.statsEnabled = !state.settings.statsEnabled;
    e.currentTarget.classList.toggle("on", state.settings.statsEnabled);
    saveSettings(30);
    toast(state.settings.statsEnabled ? "统计已开启" : "统计已关闭，不再记录", "ok", 2400);
  });

  const applyLockState = (st) => {
    if (!st) return;
    state.settings.lockEnabled = !!st.lockEnabled;
    document.getElementById("swLock")?.classList.toggle("on", state.settings.lockEnabled);
  };

  document.getElementById("swLock")?.addEventListener("click", async (e) => {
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
    const code = await promptDialog({
      title: "设置阅读密码",
      message: "至少 4 位。开启后每次打开阅读器都要输入。",
      value: "",
      multiline: false,
      placeholder: "输入密码",
    });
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

  document.getElementById("setLock")?.addEventListener("click", async () => {
    const code = await promptDialog({
      title: state.settings.lockEnabled ? "修改阅读密码" : "设置阅读密码",
      message: "至少 4 位。密码只在本机校验。",
      value: "",
      multiline: false,
      placeholder: "输入新密码",
    });
    if (code === null) return;
    if (String(code).trim().length < 4) return toast("密码至少 4 位", "err", 3200);
    try {
      const st = await invoke("reader_lock_set", { enabled: true, code: String(code).trim() });
      applyLockState(st);
      state.unlocked = true;
      toast("密码已保存，并已开启", "ok", 2600);
    } catch (err) {
      toast(String(err), "err", 4200);
    }
  });

  document.getElementById("clearLock")?.addEventListener("click", async () => {
    if (!(await confirmDialog("清除阅读密码", "清除后打开阅读器不再需要密码。", "清除", true))) return;
    try {
      const st = await invoke("reader_lock_set", { enabled: false, code: null });
      applyLockState(st);
      toast("密码已清除", "ok", 2400);
    } catch (err) {
      toast(String(err), "err");
    }
  });

  /* -------------------------------- 番茄书库 ------------------------------- */
  const paintBtnd = (st) => {
    if (!st) return;
    const dirEl = document.getElementById("btndDirText");
    const stateEl = document.getElementById("btndStateText");
    if (dirEl) dirEl.textContent = st.located ? st.downloads || st.dir : "未定位到番茄书库";
    if (stateEl) {
      stateEl.textContent = st.located
        ? `${st.source === "manual" ? "手动指定" : "注册表定位"} · ${st.running ? "服务在运行" : "服务待命"}${st.version ? " · v" + st.version : ""}`
        : "优先读注册表，找不到再手动指定";
    }
  };
  invoke("btnd_status").then(paintBtnd).catch(() => {});
  document.getElementById("btndLocate")?.addEventListener("click", async () => {
    try {
      const st = await invoke("btnd_choose_dir");
      if (!st) return;
      paintBtnd(st);
      toast(st.located ? "已连上番茄书库" : "这个目录里没找到 TomatoDesk.exe", st.located ? "ok" : "err", 3600);
    } catch (e) {
      toast(String(e), "err");
    }
  });
  document.getElementById("btndClear")?.addEventListener("click", async () => {
    try {
      const st = await invoke("btnd_clear_dir");
      paintBtnd(st);
      toast("已清除手动指定的位置", "ok", 2200);
    } catch (e) {
      toast(String(e), "err");
    }
  });
  document.getElementById("swBtndAuto")?.addEventListener("click", (e) => {
    state.settings.btndAutoRefresh = state.settings.btndAutoRefresh === false;
    e.currentTarget.classList.toggle("on", state.settings.btndAutoRefresh !== false);
    saveSettings(30);
  });
  document.getElementById("btndOpenDir")?.addEventListener("click", () => {
    invoke("btnd_open_downloads").catch((e) => toast(String(e), "err", 3600));
  });

  layoutSettingsWaterfall(container);
  if (!wfResizeBound) {
    wfResizeBound = true;
    let timer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const main = document.getElementById("main");
        if (main && main.querySelector(".settings-grid")) layoutSettingsWaterfall(main);
      }, 180);
    });
  }
}


