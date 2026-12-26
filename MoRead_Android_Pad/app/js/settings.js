window.MR = window.MR || {};

/* 设置（我的）：外观、阅读偏好、字体、AI、分类、数据备份与关于 */
MR.settings = (function () {
  const U = MR.util;
  const esc = U.esc;
  const $ = (id) => document.getElementById(id);
  const state = () => MR.store.state;
  const S = () => state().settings;

  const THEMES = [
    { k: "neu", name: "新拟态" }, { k: "paper", name: "纸质" }, { k: "minimal", name: "极简" },
  ];
  const MODES = [
    { k: "day", name: "日间", ic: "sun" }, { k: "night", name: "夜间", ic: "moon" },
    { k: "eye", name: "护眼", ic: "eye" }, { k: "nighteye", name: "夜护", ic: "eyeSlash" },
  ];
  const FONTS = [
    { k: "serif", name: "思源宋体", desc: "内置 · 思源宋体 SemiBold，适合长篇阅读" },
    { k: "canger", name: "仓耳今楷", desc: "内置 · 仓耳今楷 04，楷书风带手写温度" },
    { k: "fzxbs", name: "方正小标宋", desc: "内置 · 方正小标宋，标题感强" },
    { k: "sans", name: "系统默认", desc: "跟随系统字体，不内置字体文件" },
  ];
  const PAGE_FONTS = [
    { k: "serif", name: "思源宋体" }, { k: "canger", name: "仓耳今楷" },
    { k: "fzxbs", name: "方正小标宋" }, { k: "sans", name: "系统默认" },
  ];

  /* ============================ 子页面栈 ============================ */
  const stack = [];
  function openSubpage(title, renderFn) {
    const root = $("subpageRoot");
    const el = document.createElement("section");
    el.className = "subpage";
    el.innerHTML = '<header class="sub-header"><button class="icon-btn plain" data-suback="1" aria-label="返回">' + MR.icon("left") + "</button><h2>" + esc(title) + "</h2><span style=\"width:40px;flex:none\"></span></header><div class=\"sub-body\"></div>";
    root.appendChild(el);
    const body = el.querySelector(".sub-body");
    const rec = { el, title, renderFn, rerender: () => renderFn(body, el, rec) };
    stack.push(rec);
    el.querySelector("[data-suback]").addEventListener("click", () => back());
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("show")));
    rec.rerender();
    return rec;
  }
  function back() {
    if (!stack.length) return false;
    const rec = stack.pop();
    rec.el.classList.remove("show");
    setTimeout(() => rec.el.remove(), 330);
    if (rec.onClose) { try { rec.onClose(); } catch (e) {} }
    if (MR.main && MR.main.updateHeader) { try { MR.main.updateHeader(); } catch (e) {} }
    return true;
  }
  function isOpen() { return stack.length > 0; }
  function closeAll() { while (stack.length) { const rec = stack.pop(); rec.el.classList.remove("show"); setTimeout(() => rec.el.remove(), 330); } }

  const PAGE_LABEL = { paged: "翻页", scroll: "滚动", memorial: "奏折" };
  function pageLabel(p) { return PAGE_LABEL[p] || "翻页"; }

  /* ============================ 主页面 ============================ */
  function render(root) {
    const s = S();
    const lib = state().library;
    const themeName = (THEMES.find((t) => t.k === s.theme) || THEMES[0]).name;
    const modeName = (MODES.find((t) => t.k === s.mode) || MODES[0]).name;
    const ai = state().ai || {};
    const provName = ({ deepseek: "DeepSeek", openai: "OpenAI", moonshot: "Kimi", zhipu: "智谱", siliconflow: "硅基流动", ollama: "Ollama", custom: "自定义" }[ai.provider] || "未配置") + (ai.apiKey ? " · " + (ai.model || "") : "");
    const cats = allCategories();
    let ver = "1.17-1227";
    try { ver = MR.bridge.version() || ver; } catch (e) {}
    const davSub = s.davUrl ? "已配置 · " + String(s.davUrl).replace(/^https?:\/\//i, "").replace(/\/+$/, "").slice(0, 26) : "坚果云 / Nextcloud 等 WebDAV 服务";

    root.innerHTML =
      '<div class="profile-card">' +
        '<div class="profile-logo"><img src="./assets/logo.png" alt="墨悦"></div>' +
        '<div class="profile-info"><b>墨悦 MoRead</b><span>v' + esc(ver) + ' · Android Pad 版</span></div>' +
        '<div class="profile-quote">把每一页，<br>读成自己的风景。</div>' +
      "</div>" +

      '<div class="set-group"><div class="set-group-title">' + MR.icon("palette") + '阅读与外观</div><div class="set-card">' +
        setRow("palette", "外观主题", themeName + " · " + modeName + (s.uiAnim === false ? " · 动画关" : ""), "sub-appear", "palette") +
        setRow("type", "阅读偏好", "字号 " + s.fontSize + " · " + pageLabel(s.pageMode) + " · " + fontName(s.fontFamily), "sub-read", "type") +
        setRow("font", "字体管理", "系统默认 + 内置 " + (FONTS.length - 1) + " 款 · 已导入 " + (state().fonts || []).length + " 款", "sub-fonts", "font") +
        setRow("folder", "小说存放目录", (MR.bridge.getNovelDir && MR.bridge.getNovelDir()) ? "已指定目录 · 自动监听新书同步到书架" : "指定 SD 卡 / 任意目录，新文件自动同步到书架", "sub-novel", "folder") +
      "</div></div>" +

      '<div class="set-group"><div class="set-group-title">' + MR.icon("sparkle") + '智能与内容</div><div class="set-card">' +
        setRow("sparkle", "AI 问答", ai.apiKey || ai.provider === "ollama" ? provName : "未配置 · 点击设置", "ai", "sparkle") +
        setRow("tag", "分类管理", cats.length ? cats.length + " 个分类" : "为书籍建立分类", "sub-cats", "tag") +
      "</div></div>" +

      '<div class="set-group"><div class="set-group-title">' + MR.icon("folder") + '数据与存储</div><div class="set-card">' +
        setRow("refresh", "WebDAV 同步", davSub, "webdav", "refresh") +
        '<div class="set-row" id="setStorageRow"><div class="set-ico">' + MR.icon("info") + '</div><div class="set-text"><b>存储用量</b><small id="setStorageSub">正在估算…</small></div><div class="set-val" id="setStorageVal">—</div></div>' +
        setRow("download", "导出备份", "书架信息、设置、进度、笔记与统计", "export", "download") +
        setRow("upload", "导入备份", "从备份 JSON 恢复（覆盖当前数据）", "import", "upload") +
        setRow("shield", "恢复出厂设置", "清空所有书籍、设置与统计", "reset", "trash", true) +
      "</div></div>" +

      '<div class="set-group"><div class="set-group-title">' + MR.icon("info") + '关于</div><div class="set-card">' +
        setRow("user", "关于墨悦", "v" + esc(ver) + " · 本地优先的电子书阅读器", "sub-about2", "info") +
      "</div></div>" +
      '<div style="text-align:center;font-size:11px;color:var(--faint);padding:8px 0 4px;letter-spacing:.08em">MOREAD · MADE FOR MOBILE</div>';

    loadStorageEstimate();

    if (!root.__setBound) { root.__setBound = true; root.addEventListener("click", onRootClick); }
  }

  function fontName(f) {
    if (String(f).startsWith("custom:")) return String(f).slice(7);
    const m = FONTS.find((x) => x.k === f);
    return m ? m.name : "思源宋体";
  }
  function setRow(ico, title, sub, act, icon, danger) {
    return '<button class="set-row" data-set="' + act + '">' +
      '<div class="set-ico"' + (danger ? ' style="background:rgba(217,83,79,.13);color:#D9534F"' : "") + ">" + MR.icon(icon || ico) + "</div>" +
      '<div class="set-text"><b' + (danger ? ' style="color:#D9534F"' : "") + ">" + esc(title) + "</b><small>" + esc(sub) + "</small></div>" +
      (danger ? "" : '<span class="set-chev">' + MR.icon("right") + "</span>") +
    "</button>";
  }

  let rootBoundEl = null;
  async function onRootClick(e) {
    const row = e.target.closest("[data-set]");
    if (!row) return;
    const act = row.dataset.set;
    MR.bridge.haptic();
    if (act === "ai") { MR.ai.open(); if (!isAiConfigured()) setTimeout(() => MR.ai.openConfig(), 420); return; }
    if (act === "sub-appear") { openAppearance(); return; }
    if (act === "sub-novel") { openNovelDir(); return; }
    if (act === "sub-read") { openReading(); return; }
    if (act === "sub-fonts") { openFonts(); return; }
    if (act === "sub-cats") { openCategories(); return; }
    if (act === "sub-about" || act === "sub-about2") { openAbout(); return; }
    if (act === "webdav") { if (MR.sync) MR.sync.openSync(); return; }
    if (act === "export") { exportBackup(); return; }
    if (act === "import") { importBackup(); return; }
    if (act === "reset") { factoryReset(); return; }
  }
  function isAiConfigured() { const c = state().ai || {}; return !!(c.apiKey && c.baseUrl && c.model) || c.provider === "ollama"; }

  async function loadStorageEstimate() {
    const sub = $("setStorageSub"), val = $("setStorageVal");
    if (!sub) return;
    try {
      const est = await MR.db.estimate();
      const books = state().library.length;
      if (sub.isConnected) {
        sub.textContent = "书架 " + books + " 本" + (MR.db.isFallback() ? " · 精简存储模式" : " · IndexedDB 本地存储");
        val.textContent = est.usage ? U.fmtSize(est.usage) : "—";
      }
    } catch (e) { if (sub.isConnected) sub.textContent = "本地存储"; }
  }

  /* ============================ 外观 ============================ */
  /* ============================ 小说存放目录 ============================ */
  function openNovelDir() {
    openSubpage("小说存放目录", (body) => {
      let dir = "";
      try { dir = MR.bridge.getNovelDir ? MR.bridge.getNovelDir() : ""; } catch (e) {}
      let count = 0;
      try { count = MR.bridge.listNovelFiles ? (MR.bridge.listNovelFiles() || []).length : 0; } catch (e) {}
      body.innerHTML =
        '<div class="sub-block"><h4>当前目录</h4>' +
          '<div class="set-card" style="padding:12px 14px;font-size:13px;line-height:1.7;color:var(--ink-2);word-break:break-all">' +
            (dir ? esc(decodeURIComponent(dir)) + '<br>检测到 ' + count + ' 个可导入文件' : "尚未指定目录") +
          '</div>' +
          '<div class="sub-note">可以选择 SD 卡或任意文档目录。指定后应用会持续监听该目录（含一级子目录），新增或内容变化的 EPUB / TXT / MD / FB2 / HTML / CBZ 文件会自动读取并同步到书架，无需手动导入；删除原文件不会删除书架里已导入的书籍。</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
            '<button class="btn primary" id="novelPick" type="button">选择目录</button>' +
            '<button class="btn" id="novelScan" type="button">立即同步</button>' +
            (dir ? '<button class="btn ghost" id="novelClear" type="button">清除目录</button>' : "") +
          '</div>' +
        '</div>';
      const pick = body.querySelector("#novelPick");
      if (pick) pick.addEventListener("click", () => {
        if (MR.bridge.pickNovelDir) { MR.bridge.pickNovelDir(); MR.ui.toast("请在系统页面选择小说目录", "ok", 1600); }
      });
      const scan = body.querySelector("#novelScan");
      if (scan) scan.addEventListener("click", async () => {
        scan.disabled = true; scan.textContent = "同步中…";
        try { const r = await MR.novelwatch.scan(true); MR.ui.toast("小说目录同步：" + r.msg, "ok", 1800); } catch (e) { MR.ui.toast("同步失败", "warn"); }
        reRender(body);
      });
      const clr = body.querySelector("#novelClear");
      if (clr) clr.addEventListener("click", () => { if (MR.bridge.forgetNovelDir) MR.bridge.forgetNovelDir(); reRender(body); });
    });
  }

  function rgbText(hex) {
    const h = MR.store.normalizeHex(hex);
    if (!h) return "";
    const n = parseInt(h.slice(1), 16);
    return [255, 255, 255].map((m, i) => (n >> ((2 - i) * 8)) & 255).join(",");
  }
  function hexFromRgbText(v) {
    const m = String(v || "").match(/(-?\d+)\s*[,，\s]\s*(-?\d+)\s*[,，\s]\s*(-?\d+)/);
    if (!m) return "";
    const c = [1, 2, 3].map((i) => Math.max(0, Math.min(255, Number(m[i]))));
    return "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function colorCodeInputs(prefix, value, placeholder) {
    const hex = MR.store.normalizeHex(value) || "";
    return '<div class="color-code-row" data-cprefix="' + prefix + '">' +
      '<span class="color-dot" id="' + prefix + 'Dot" style="background:' + esc(hex || "transparent") + '"></span>' +
      '<input class="input code-hex" id="' + prefix + 'Hex" type="text" inputmode="text" autocomplete="off" spellcheck="false" maxlength="7" placeholder="' + placeholder + '" value="' + esc(hex) + '">' +
      '<input class="input code-rgb" id="' + prefix + 'Rgb" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="R,G,B" value="' + esc(rgbText(hex)) + '">' +
      '<button class="btn sm primary" id="' + prefix + 'Apply" type="button">应用</button>' +
    "</div>";
  }

  function openAppearance() {
    openSubpage("外观主题", (body) => {
      const s = S();
      const accent = s.accent || "";
      body.innerHTML =
        '<div class="sub-block"><h4>主题风格</h4>' +
          '<div class="theme-cards">' + THEMES.map((t) =>
            '<button class="theme-card' + (s.theme === t.k ? " active" : "") + '" data-th="' + t.k + '"><div class="theme-prev ' + t.k + '"></div><span>' + t.name + "</span></button>").join("") + "</div>" +
          '<div class="sub-note">新拟态沿用墨悦桌面端的冷灰底色与柔和光影；纸质与极简更接近传统阅读应用。</div>' +
        "</div>" +
        '<div class="sub-block"><h4>显示模式</h4>' +
          '<div class="mode-row">' + MODES.map((m) => '<button class="mode-pill' + (s.mode === m.k ? " active" : "") + '" data-md="' + m.k + '">' + MR.icon(m.ic) + m.name + "</button>").join("") + "</div>" +
          '<div class="sub-note">夜间与护眼会同时作用于书架和阅读器；「夜护」为深色底 + 低对比灰字，适合关灯阅读。</div>' +
        "</div>" +
        '<div class="sub-block"><h4>界面动画</h4>' +
          '<div class="opt-row"><div><label style="display:block">轻柔过渡效果</label><span style="font-size:11.5px;color:var(--faint)">页面切换、导航标签、弹层与按压缩放的轻量动画</span></div><label class="switch"><input type="checkbox" id="uiAnimSw"' + (s.uiAnim !== false ? ' checked' : '') + '><i></i></label></div>' +
          '<div class="sub-note">只使用位移与透明度合成，不用高开销动画；关闭后界面立即切换，最省电也最跟手。</div>' +
        "</div>" +
        '<div class="sub-block"><h4>强调色</h4>' +
          '<div class="swatches">' +
            '<button class="swatch' + (!accent ? " active" : "") + '" data-ac="" style="background:' + (s.theme === "paper" ? "#5C4033" : s.theme === "minimal" ? "#1F6F5C" : "#6C79F0") + '" title="主题默认"></button>' +
            MR.store.ACCENTS.map((a) => '<button class="swatch' + (accent === a.color ? " active" : "") + '" data-ac="' + a.color + '" style="background:' + a.color + '" title="' + a.name + '"></button>').join("") +
          "</div>" +
          '<div class="sub-note" style="margin-top:10px">输入 16 进制（如 #6C79F0）或 RGB（如 108,121,240）后点「应用」。</div>' +
          colorCodeInputs("ac", accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : "", "#6C79F0") +
        "</div>" +
        '<div class="sub-block"><h4>自定义背景色</h4>' +
          '<div class="swatches" style="margin-bottom:10px">' +
            '<button class="swatch' + (!s.bgColor ? " active" : "") + '" data-bg="" style="background:var(--surface);display:grid;place-items:center;font-size:10px;color:var(--faint)">默认</button>' +
            '<button class="swatch" id="bgWallpaper" title="从系统壁纸自动取色" style="width:auto;padding:0 12px;border-radius:999px;font-size:12px;color:var(--ink-2);display:flex;align-items:center;gap:6px">' + MR.icon("image") + '从壁纸取色</button>' +
          "</div>" +
          colorCodeInputs("bg", s.bgColor || "", "#E7EAF0") +
          '<div class="sub-note">填写 16 进制或 RGB 后点「应用」：会以此颜色为基底推导整套页面、卡片、输入框与文字配色，而不是覆盖一层蒙版。</div>' +
          '<div class="sub-note">「从壁纸取色」会读取系统壁纸主色，生成一套配套的背景色与强调色并同时替换。</div>' +
        "</div>";
      const animSw = body.querySelector("#uiAnimSw");
      if (animSw) animSw.addEventListener("change", () => {
        S().uiAnim = !!animSw.checked;
        MR.store.saveSettings();
        MR.store.applyAppearance();
        MR.ui.toast(S().uiAnim ? "已开启界面动画" : "已关闭界面动画", "ok", 1400);
      });
      const syncDots = () => {
        const ad = body.querySelector("#acDot"), bd = body.querySelector("#bgDot");
        if (ad) ad.style.background = MR.store.normalizeHex(S().accent) || "transparent";
        if (bd) bd.style.background = MR.store.normalizeHex(S().bgColor) || "transparent";
      };
      const applyCode = (prefix) => {
        const hexIn = body.querySelector("#" + prefix + "Hex");
        const rgbIn = body.querySelector("#" + prefix + "Rgb");
        let hex = MR.store.normalizeHex(hexIn ? hexIn.value : "");
        if (!hex) hex = hexFromRgbText(rgbIn ? rgbIn.value : "");
        if (!hex) { MR.ui.toast("请输入有效的 16 进制（#RRGGBB）或 RGB（r,g,b）", "warn", 2000); return; }
        if (prefix === "ac") S().accent = hex; else S().bgColor = hex;
        MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body);
        MR.ui.toast("已应用 " + hex, "ok", 1200);
      };
      body.onclick = (e) => {
        const th = e.target.closest("[data-th]");
        if (th) { S().theme = th.dataset.th; MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body); return; }
        const md = e.target.closest("[data-md]");
        if (md) { S().mode = md.dataset.md; MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body); return; }
        const ac = e.target.closest("[data-ac]");
        if (ac) { S().accent = ac.dataset.ac; MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body); return; }
        const bg = e.target.closest("[data-bg]");
        if (bg) { S().bgColor = ""; MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body); return; }
        if (e.target.closest("#acApply")) { applyCode("ac"); return; }
        if (e.target.closest("#bgApply")) { applyCode("bg"); return; }
      };
      body.oninput = (e) => {
        const id = e.target.id;
        if (id === "acHex" || id === "acRgb") {
          const rgbIn = body.querySelector("#acRgb");
          if (rgbIn) rgbIn.value = rgbText(e.target.value);
          syncDots();
        } else if (id === "bgHex" || id === "bgRgb") {
          const rgbIn = body.querySelector("#bgRgb");
          if (rgbIn) rgbIn.value = rgbText(e.target.value);
          syncDots();
        }
      };
      body.onchange = (e) => {
        if (e.target.id === "acRgb") { const h = hexFromRgbText(e.target.value); if (h) body.querySelector("#acHex").value = h; syncDots(); }
        else if (e.target.id === "bgRgb") { const h = hexFromRgbText(e.target.value); if (h) body.querySelector("#bgHex").value = h; syncDots(); }
      };
      const wallBtn = body.querySelector("#bgWallpaper");
      if (wallBtn) wallBtn.addEventListener("click", () => {
        const hex = MR.bridge.wallpaperColor ? MR.bridge.wallpaperColor() : "";
        if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) { MR.ui.toast("无法读取系统壁纸颜色", "warn"); return; }
        const theme = MR.store.themeFromSeed(hex);
        S().bgColor = theme.bgColor;
        S().accent = theme.accent;
        if (S().mode === "night" || S().mode === "nighteye") S().mode = "day";
        MR.store.saveSettings(); MR.store.applyAppearance(); reRender(body);
        MR.ui.toast("已从壁纸生成主题：" + theme.accent + " · " + theme.bgColor, "ok", 1800);
      });
    });
  }
  function reRender(body) {
    // 找到所属 subpage 记录并重绘
    const el = body.closest(".subpage");
    const rec = stack.find((r) => r.el === el);
    if (rec) rec.rerender();
  }

  /* ============================ 阅读偏好 ============================ */
  /* 阅读排版设置：同时写入全局设置与每本书的 reading，确保设置页修改对所有书立即生效（阅读器内单独样式仍可覆盖） */
  function applyReadingEverywhere(patch) {
    const s = S();
    Object.keys(patch).forEach((k) => { s[k] = patch[k]; });
    const lib = state().library || [];
    for (let i = 0; i < lib.length; i++) {
      const b = lib[i];
      if (b && b.reading) {
        Object.assign(b.reading, patch);
        delete b.reading.columns;
        try { MR.store.persistBookDebounced(b); } catch (e) {}
      }
    }
    MR.store.saveSettings();
  }

  function openReading() {
    openSubpage("阅读偏好", (body) => {
      const s = S();
      body.innerHTML =
        '<div class="sub-block"><h4>版式</h4><div class="set-card" style="padding:4px 15px 10px">' +
          '<div class="stepper-row"><span>字号</span><div class="stepper"><button data-rstep="-1" data-rf="fontSize">−</button><b id="rfFs">' + s.fontSize + 'px</b><button data-rstep="1" data-rf="fontSize">＋</button></div></div>' +
          '<div class="stepper-row"><span>行距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" data-rr="lineHeight" min="1.2" max="2.8" step="0.05" value="' + s.lineHeight + '"><b style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)" id="rfLh">' + Number(s.lineHeight).toFixed(2) + "</b></div></div>" +
          '<div class="stepper-row"><span>字距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" data-rr="letterSpacing" min="-0.02" max="0.2" step="0.01" value="' + s.letterSpacing + '"><b style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)" id="rfLs">' + Number(s.letterSpacing).toFixed(2) + "</b></div></div>" +
          '<div class="stepper-row"><span>段距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" data-rr="paragraphSpacing" min="0" max="2.4" step="0.1" value="' + s.paragraphSpacing + '"><b style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)" id="rfPs">' + Number(s.paragraphSpacing).toFixed(1) + "</b></div></div>" +
          '<div class="stepper-row"><span>页边距</span><div class="stepper"><button data-rstep="-4" data-rf="margin">−</button><b id="rfMg">' + s.margin + 'px</b><button data-rstep="4" data-rf="margin">＋</button></div></div>' +
          '<div class="opt-row"><label>两端对齐</label><label class="switch"><input type="checkbox" id="rfJustify"' + (s.justify !== false ? " checked" : "") + "><i></i></label></div>" +
        "</div></div>" +
        '<div class="sub-block"><h4>翻页与自动翻页</h4><div class="set-card" style="padding:10px 15px 12px">' +
          '<div class="opt-grid" style="margin-bottom:6px">' +
            '<button class="opt-pill' + (s.pageMode === "paged" ? " active" : "") + '" data-rpm="paged">左右翻页</button>' +
            '<button class="opt-pill' + (s.pageMode === "scroll" ? " active" : "") + '" data-rpm="scroll">上下滚动</button>' +
            '<button class="opt-pill' + (s.pageMode === "memorial" ? " active" : "") + '" data-rpm="memorial">奏折</button>' +
          "</div>" +
          '<div style="font-size:12.5px;color:var(--faint);margin:8px 0 4px">自动翻页</div>' +
          '<div class="opt-grid">' + [0, 10, 15, 20, 30, 60].map((n) => '<button class="opt-pill' + (Number(s.autoTurnSec) === n ? " active" : "") + '" data-rauto="' + n + '">' + (n ? n + " 秒" : "关闭") + "</button>").join("") + "</div>" +
        "</div></div>" +
        '<div class="sub-block"><h4>翻页区域</h4><div class="set-card" style="padding:10px 15px 12px">' +
          '<div class="opt-grid" style="gap:8px">' +
            '<button class="opt-pill' + ((s.tapZone || "lr") === "lr" ? " active" : "") + '" data-rtap="lr">右侧下一页 · 左侧上一页</button>' +
            '<button class="opt-pill' + (s.tapZone === "both" ? " active" : "") + '" data-rtap="both">两侧翻页（左右都翻下一页）</button>' +
            '<button class="opt-pill' + (s.tapZone === "ud" ? " active" : "") + '" data-rtap="ud">滚动时上下点击翻章</button>' +
          "</div>" +
          '<div class="sub-note" style="margin:10px 0 0">「两侧翻页」：点击屏幕左右两侧都翻到下一页，适合单手操作；「滚动时上下点击翻章」：在上下滚动 / 奏折模式下，点屏幕上方 1/4 跳上一章、下方 1/4 跳下一章，中间区域呼出菜单。</div>' +
        "</div></div>" +
        '<div class="sub-block"><h4>简繁转换（只影响显示，不修改原书）</h4><div class="set-card" style="padding:10px 15px 12px">' +
          '<div class="opt-grid">' +
            '<button class="opt-pill' + ((s.convert || "none") === "none" ? " active" : "") + '" data-rconv="none">原文</button>' +
            '<button class="opt-pill' + (s.convert === "s2t" ? " active" : "") + '" data-rconv="s2t">简→繁</button>' +
            '<button class="opt-pill' + (s.convert === "t2s" ? " active" : "") + '" data-rconv="t2s">繁→简</button>' +
          "</div>" +
        "</div></div>" +
        '<div class="sub-block"><h4>阅读记录</h4><div class="set-card" style="padding:2px 15px">' +
          '<div class="opt-row"><div><label style="display:block">统计阅读时长与字数</label><span style="font-size:11.5px;color:var(--faint)">关闭后不再记录新的阅读统计</span></div><label class="switch"><input type="checkbox" id="rfStats"' + (s.statsEnabled !== false ? " checked" : "") + "><i></i></label></div>" +
          '<div class="opt-row"><div><label style="display:block">书末阅读卡片</label><span style="font-size:11.5px;color:var(--faint)">全书最后一章末尾显示「读毕」卡片</span></div><label class="switch"><input type="checkbox" id="rfEndCard"' + (s.showEndCard !== false ? " checked" : "") + "><i></i></label></div>" +
        "</div></div>" +
        '<div class="sub-note">这里修改的是全局默认样式；在阅读器内调整过的样式会单独保存在那本书上。点击「外观 → 阅读样式 → 应用到全部书籍」可统一覆盖。</div>';
      body.onclick = (e) => {
        const st = e.target.closest("[data-rstep]");
        if (st) {
          const f = st.dataset.rf, d = Number(st.dataset.rstep);
          if (f === "fontSize") applyReadingEverywhere({ fontSize: Math.min(34, Math.max(13, (Number(S().fontSize) || 19) + d)) });
          else if (f === "margin") applyReadingEverywhere({ margin: Math.min(44, Math.max(8, (Number(S().margin) || 22) + d)) });
          const el = body.querySelector("#" + ({ fontSize: "rfFs", margin: "rfMg" }[f]));
          if (el) el.textContent = S()[f] + "px";
          return;
        }
        const pm = e.target.closest("[data-rpm]");
        if (pm) { applyReadingEverywhere({ pageMode: pm.dataset.rpm }); reRender(body); return; }
        const cv = e.target.closest("[data-rconv]");
        if (cv) { applyReadingEverywhere({ convert: cv.dataset.rconv }); reRender(body); return; }
        const au = e.target.closest("[data-rauto]");
        if (au) { applyReadingEverywhere({ autoTurnSec: Number(au.dataset.rauto) }); reRender(body); return; }
        const tz = e.target.closest("[data-rtap]");
        if (tz) { S().tapZone = tz.dataset.rtap; MR.store.saveSettings(); reRender(body); MR.ui.toast("翻页区域已更新", "ok", 1200); return; }
      };
      body.oninput = (e) => {
        const r = e.target.closest("[data-rr]");
        if (r) {
          const f = r.dataset.rr, v = Number(r.value);
          applyReadingEverywhere((function () { const o = {}; o[f] = v; return o; })());
          const lab = body.querySelector("#" + ({ lineHeight: "rfLh", letterSpacing: "rfLs", paragraphSpacing: "rfPs" }[f]));
          if (lab) lab.textContent = f === "paragraphSpacing" ? v.toFixed(1) : v.toFixed(2);
        }
      };
      body.onchange = (e) => {
        if (e.target.id === "rfJustify") { applyReadingEverywhere({ justify: e.target.checked }); }
        else if (e.target.id === "rfStats") { S().statsEnabled = e.target.checked; MR.store.saveSettings(); }
        else if (e.target.id === "rfEndCard") { S().showEndCard = e.target.checked; MR.store.saveSettings(); }
      };
    });
  }

  /* ============================ 字体管理 ============================ */
  function openFonts() {
    openSubpage("字体管理", (body) => {
      const s = S();
      const fonts = state().fonts || [];
      const cur = s.fontFamily || "serif";
      body.innerHTML =
        '<div class="sub-block"><h4>选择正文字体</h4><div class="set-card" style="padding:2px 15px">' +
          FONTS.map((f) => '<button class="font-item" data-pick="' + f.k + '" style="width:100%;text-align:left">' +
            '<div class="font-prev" style="font-family:' + MR.store.fontStack(f.k) + '">墨</div>' +
            '<div class="font-info"><b>' + f.name + "</b><small>" + f.desc + "</small></div>" +
            '<span class="rd-check">' + (cur === f.k ? MR.icon("check") : "") + "</span></button>").join("") +
        "</div></div>" +
        '<div class="sub-block"><h4>已导入字体</h4>' +
          (fonts.length ? '<div class="set-card" style="padding:2px 15px">' + fonts.map((f) => {
            const key = "custom:" + f.name;
            return '<div class="font-item"><button data-pick="' + esc(key) + '" style="display:flex;align-items:center;gap:11px;flex:1;min-width:0;text-align:left">' +
              '<div class="font-prev" style="font-family:\'' + esc(f.name) + '\',serif">墨</div>' +
              '<div class="font-info"><b>' + esc(f.name) + "</b><small>已导入 · " + U.fmtSize(f.size || 0) + "</small></div>" +
              '<span class="rd-check">' + (cur === key ? MR.icon("check") : "") + "</span></button>" +
              '<button class="icon-btn sm plain" data-fdel="' + esc(f.name) + '" aria-label="删除字体">' + MR.icon("trash") + "</button></div>";
          }).join("") + "</div>" : '<div class="sub-note" style="margin-top:0">还没有导入字体。支持 TTF / OTF / WOFF2，导入后仅保存在本机。</div>') +
        "</div>" +
        '<button class="btn block" id="setFontImport">' + MR.icon("upload") + "导入字体文件</button>" +
        '<div class="sub-note">导入的字体文件较大时会占用一定存储空间；若字体无法加载，会自动回退到思源宋体。</div>';
      body.onclick = async (e) => {
        const pick = e.target.closest("[data-pick]");
        if (pick) { applyReadingEverywhere({ fontFamily: pick.dataset.pick }); reRender(body); MR.ui.toast("正文字体已切换", "ok", 1200); return; }
        const del = e.target.closest("[data-fdel]");
        if (del) deleteFont(del.dataset.fdel, body);
        if (e.target.closest("#setFontImport")) importFont(body);
      };
    });
  }

  function importFont(body) {
    const input = $("fontPick");
    input.value = "";
    input.onchange = async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        if (buf.byteLength > 20 * 1024 * 1024) throw new Error("字体文件超过 20MB");
        const rawName = file.name.replace(/\.[^.]+$/, "");
        const family = await MR.reader.registerFontBuffer(rawName, buf);
        const meta = { id: U.uid("ft"), name: family, size: buf.byteLength, addedAt: Date.now() };
        state().fonts = (state().fonts || []).concat([meta]);
        await MR.db.put("fonts", { id: meta.id, name: family, data: buf, addedAt: meta.addedAt });
        MR.ui.toast("字体已导入：" + family, "ok");
        reRender(body);
      } catch (err) { MR.ui.toast("字体导入失败：" + (err && err.message || err), "err", 2600); }
    };
    input.click();
  }
  async function deleteFont(name, body) {
    const ok = await MR.ui.confirm("移除字体？", "将移除已导入的字体「" + name + "」，使用它的书籍会回退到思源宋体。", { okText: "移除", danger: true });
    if (!ok) return;
    state().fonts = (state().fonts || []).filter((f) => f.name !== name);
    try {
      const all = await MR.db.getAll("fonts");
      for (const f of all || []) { if (f.name === name) await MR.db.del("fonts", f.id); }
    } catch (e) {}
    if (state().settings.fontFamily === "custom:" + name) { applyReadingEverywhere({ fontFamily: "serif" }); }
    if (body) reRender(body);
    MR.ui.toast("已移除字体");
  }

  /* ============================ 分类管理 ============================ */
  function allCategories() {
    const set = new Set(S().categories || []);
    state().library.forEach((b) => { if (b.category) set.add(b.category); });
    return Array.from(set);
  }
  function openCategories() {
    openSubpage("分类管理", (body) => {
      const cats = allCategories();
      const lib = state().library;
      body.innerHTML =
        '<div class="set-card" style="padding:2px 15px;margin-bottom:12px">' +
          (cats.length ? cats.map((c) => {
            const n = lib.filter((b) => b.category === c).length;
            return '<div class="feed-row"><div class="fr-main"><b>' + esc(c) + "</b><small>" + n + " 本书</small></div>" +
              '<button class="icon-btn sm plain" data-cedit="' + esc(c) + '" aria-label="重命名">' + MR.icon("edit") + "</button>" +
              '<button class="icon-btn sm plain" data-cdel="' + esc(c) + '" aria-label="删除">' + MR.icon("trash") + "</button></div>";
          }).join("") : '<div class="sub-note" style="padding:12px 0;margin:0">还没有分类。添加分类后，可以在书架长按或点击「⋯」为书籍设置分类。</div>') +
        "</div>" +
        '<button class="btn primary block" id="catAddBtn">' + MR.icon("plus") + "新建分类</button>" +
        '<div class="sub-note">删除分类只会移除分类名称，不会删除书籍；书籍会变为「未分类」。</div>';
      body.onclick = async (e) => {
        if (e.target.closest("#catAddBtn")) {
          const name = await MR.ui.prompt("新建分类", "", { placeholder: "分类名称", okText: "创建" });
          if (name === null) return;
          const c = String(name).trim();
          if (!c) { MR.ui.toast("分类名不能为空"); return; }
          const list = S().categories || (S().categories = []);
          if (!list.includes(c)) list.push(c);
          MR.store.saveSettings(); reRender(body);
          return;
        }
        const del = e.target.closest("[data-cdel]");
        if (del) {
          const c = del.dataset.cdel;
          const ok = await MR.ui.confirm("删除分类「" + c + "」？", "该分类下的书籍会变为未分类，书籍本身不会被删除。", { okText: "删除", danger: true });
          if (!ok) return;
          S().categories = (S().categories || []).filter((x) => x !== c);
          for (const b of state().library) { if (b.category === c) { b.category = ""; await MR.store.persistBook(b); } }
          MR.store.saveSettings(); reRender(body); MR.ui.toast("已删除分类");
          return;
        }
        const edit = e.target.closest("[data-cedit]");
        if (edit) {
          const c = edit.dataset.cedit;
          const name = await MR.ui.prompt("重命名分类", c, { okText: "保存" });
          if (name === null) return;
          const nc = String(name).trim();
          if (!nc || nc === c) return;
          S().categories = Array.from(new Set((S().categories || []).map((x) => (x === c ? nc : x))));
          for (const b of state().library) { if (b.category === c) { b.category = nc; await MR.store.persistBook(b); } }
          MR.store.saveSettings(); reRender(body);
        }
      };
    });
  }

  /* ============================ 备份 / 恢复 ============================ */
  async function exportBackup() {
    try {
      const s = S();
      const data = {
        app: "MoRead", platform: "android", version: "1.17-1227", exportedAt: new Date().toISOString(),
        settings: s, ai: state().ai, stats: state().stats,
        books: state().library.map((b) => { const c = Object.assign({}, b); delete c.__saveTimer; return c; }),
        chat: (function () { try { return JSON.parse(localStorage.getItem("moread.chat.v1") || "[]"); } catch (e) { return []; } })(),
      };
      const json = JSON.stringify(data);
      const kb = Math.round(json.length / 1024);
      await U.copyText(json);
      MR.ui.alert("备份已复制", "已生成备份 JSON（约 " + kb + " KB，含书架信息、阅读进度、书签划线、设置、统计与 AI 对话），并复制到剪贴板。\n\n请粘贴到备忘录或任意文本文件中妥善保存；正文文件不包含在备份内，恢复后需重新导入原书。");
    } catch (e) { MR.ui.toast("导出失败：" + (e && e.message || e), "err", 2600); }
  }

  function importBackup() {
    const input = $("filePick");
    input.value = "";
    input.setAttribute("accept", ".json,application/json,text/plain");
    input.onchange = async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || data.app !== "MoRead" || !Array.isArray(data.books)) throw new Error("不是有效的墨悦备份文件");
        const ok = await MR.ui.confirm("恢复备份？", "将用备份中的 " + data.books.length + " 本书架信息、设置与统计覆盖当前数据。\n\n注意：正文文件不在备份中，恢复后书籍需要重新导入同名文件才能阅读；当前书架、进度与笔记会被覆盖。", { okText: "覆盖恢复", danger: true });
        if (!ok) return;
        const settings = Object.assign({}, MR.store.DEFAULTS, data.settings || {});
        const stats = MR.store.normalizeStats(data.stats || {});
        const ai = Object.assign({}, MR.store.AI_DEFAULTS, data.ai || {});
        await MR.db.kvSet("settings", settings);
        await MR.db.kvSet("stats", stats);
        await MR.db.kvSet("ai", ai);
        try { localStorage.setItem("moread.ai", JSON.stringify(ai)); } catch (e) {}
        if (Array.isArray(data.chat)) { try { localStorage.setItem("moread.chat.v1", JSON.stringify(data.chat.slice(-40))); } catch (e) {} }
        // 覆盖书籍元数据（保留本地已有正文的仅更新元数据）
        const existing = await MR.db.getAll("books");
        for (const b of existing || []) { await MR.db.del("books", b.id); }
        for (const b of data.books) {
          if (!b || !b.id) continue;
          const nb = MR.store.normBook(b);
          await MR.db.put("books", nb);
        }
        await MR.ui.alert("恢复完成", "备份已恢复。应用将重新载入以应用设置。");
        location.reload();
      } catch (err) { MR.ui.toast("恢复失败：" + (err && err.message || err), "err", 3000); }
    };
    input.click();
  }

  async function factoryReset() {
    const ok = await MR.ui.countdownConfirm("恢复出厂设置", "将永久删除本机上的全部书籍、阅读进度、书签划线、字体、RSS 缓存、设置与统计，且无法恢复。", "确认清除", 3);
    if (!ok) return;
    try {
      for (const st of ["kv", "books", "content", "covers", "fonts"]) { try { await MR.db.clear(st); } catch (e) {} }
      try { localStorage.removeItem("moread.ai"); localStorage.removeItem("moread.chat.v1"); localStorage.removeItem("mr_fb_kv"); localStorage.removeItem("mr_fb_books"); localStorage.removeItem("mr_fb_content"); localStorage.removeItem("mr_fb_covers"); localStorage.removeItem("mr_fb_fonts"); } catch (e) {}
    } catch (e) {}
    MR.ui.toast("已清除，正在重新载入…", "ok");
    setTimeout(() => { try { location.reload(); } catch (e) {} }, 700);
  }

  /* ============================ 关于 ============================ */
  function openAbout() {
    let ver = "1.17-1227";
    try { if (typeof MR.bridge.version === "function") ver = MR.bridge.version() || ver; else if (MR.bridge.version) ver = MR.bridge.version; } catch (e) {}
    openSubpage("关于墨悦", (body) => {
      body.innerHTML =
        '<div class="profile-card" style="flex-direction:column;text-align:center;gap:10px;padding:26px 16px">' +
          '<div class="profile-logo" style="width:72px;height:72px;border-radius:24px"><img src="./assets/logo.png" alt="" style="width:46px;height:46px"></div>' +
          '<div><b style="font-family:var(--font-display);font-size:24px;letter-spacing:.12em">墨悦 MoRead</b>' +
          '<span style="display:block;margin-top:6px;font-size:12.5px;letter-spacing:.06em">v' + esc(ver) + ' · Android Pad</span></div>' +
          '<div style="font-size:13px;line-height:1.8;color:var(--ink-2);max-width:280px">本地优先的电子书阅读器。书籍、进度与笔记只保存在本机。</div>' +
        "</div>" +
        '<div class="set-card" style="padding:4px 15px">' +
          '<div class="opt-row"><span>版本</span><span style="font-size:12.5px;color:var(--ink-2)">' + esc(ver) + ' · Windows / Android / Web</span></div>' +
          '<div class="opt-row"><span>开源协议</span><span style="font-size:12.5px;color:var(--ink-2)">Apache-2.0 License</span></div>' +
          '<div class="opt-row"><span>项目地址</span><span style="font-size:12.5px;color:var(--ink-2)">github.com/zherunh/MoRead</span></div>' +
          '<div class="opt-row" style="border-bottom:none"><span>作者</span><span style="font-size:12.5px;color:var(--ink-2)">Forye</span></div>' +
        "</div>" +
        '<div class="sub-note" style="text-align:center">愿你在这里读到的每一页，都算数。</div>';
    });
  }
  MR.settings = { render, openSubpage, back, isOpen, closeAll };
  return MR.settings;
})();
