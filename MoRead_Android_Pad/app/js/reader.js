window.MR = window.MR || {};

/* 阅读器：翻页 / 滚动、主题排版、目录、进度、搜索、书签、划线、选词菜单、文末卡片、阅读计时 */
MR.reader = (function () {
  const U = MR.util;
  const esc = U.esc;
  const $ = (id) => document.getElementById(id);
  const HL_COLORS = [
    { c: "yellow", name: "琥珀" }, { c: "green", name: "青绿" }, { c: "blue", name: "天蓝" },
    { c: "pink", name: "樱粉" }, { c: "purple", name: "藤紫" },
  ];
  const MODES = [
    { k: "day", name: "日间", ic: "sun" }, { k: "night", name: "夜间", ic: "moon" },
    { k: "eye", name: "护眼", ic: "eye" }, { k: "nighteye", name: "夜护", ic: "eyeSlash" },
  ];
  const FONTS = [
    { k: "serif", name: "思源宋体" }, { k: "canger", name: "仓耳今楷" },
    { k: "fzxbs", name: "方正小标宋" }, { k: "sans", name: "系统默认" },
  ];
  const AUTO_TURNS = [0, 10, 15, 20, 30, 60];

  const R = {
    book: null, content: null, cfg: null, pal: null,
    chapter: 0, page: 0, pageCount: 1, scroll: 0, cw: 320,
    open: false, ui: false, side: "paged",
    imgUrls: {}, charCounts: [], prefix: [], totalChars: 1,
    accSec: 0, lastTick: 0, pendingWords: 0, lastChars: 0, needSession: true,
    timer: null, autoTimer: null, autoLeft: 0,
    sel: null, selInfo: null, lastRange: null, lastInfo: null, _keepSel: false,
    pendingTerm: "", pendingPos: 0,
    bound: false, loadingTimer: null, measureRaf: 0, lastSave: 0,
  };

  /* ============================ 初始化绑定 ============================ */
  function bindOnce() {
    if (R.bound) return;
    R.bound = true;
    const rd = $("reader"), stage = $("readerStage");

    // 顶部 / 底部按钮
    $("rdTop").addEventListener("click", (e) => {
      const b = e.target.closest("[data-ract]");
      if (!b) return;
      if (b.dataset.ract === "back") close();
      else if (b.dataset.ract === "bookmark") toggleBookmark();
      MR.bridge.haptic();
    });
    $("rdBottom").addEventListener("click", (e) => {
      const b = e.target.closest("[data-ract]");
      if (!b) return;
      MR.bridge.haptic();
      const act = b.dataset.ract;
      if (act === "prev-ch") prevChapter();
      else if (act === "next-ch") nextChapter();
      else if (act === "toc") openToc();
      else if (act === "style") openStyleSheet();
      else if (act === "search") openSearch();
      else if (act === "progress") openProgress();
      else if (act === "more") openMore();
    });

    // 进度滑块
    const slider = $("rdSlider");
    slider.addEventListener("input", () => {
      const v = Number(slider.value);
      $("rdPercent").textContent = Math.round(v / 10) + "%";
    });
    slider.addEventListener("change", () => {
      const v = Number(slider.value);
      const ci = Math.min(R.content.chapters.length - 1, Math.max(0, Math.round((v / 1000) * (R.content.chapters.length - 1))));
      jumpToChapter(ci);
    });

    // 选词菜单点击
    $("rdSelBar").addEventListener("click", onSelBarClick);

    // 内容区点击（高亮笔记 / 文末分享卡片）
    stage.addEventListener("click", (e) => {
      const share = e.target.closest(".ec-share");
      if (share) { shareEndCard(); return; }
      const mk = e.target.closest("mark.hl");
      if (mk && !R.dragMoved) { openHighlightSheet(mk.dataset.hid); return; }
      const a = e.target.closest("a[href]");
      if (a) {
        e.preventDefault();
        const href = a.getAttribute("href");
        if (/^https?:/i.test(href)) MR.bridge.openExternal(href);
      }
    });

    // 触摸手势
    let ts = null;
    stage.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) { ts = null; return; }
      if (window.getSelection && String(window.getSelection()).length) {
        // 存在选区时轻触：收起选区，不翻页
      }
      const t = e.touches[0];
      ts = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, dy: 0, moved: false, h: false, hadSel: !!(R.sel || R.lastInfo), scrollTop: elsScroll().scrollTop };
      R.dragMoved = false;
      clearTimeout(R.selTimer);
    }, { passive: true });
    stage.addEventListener("touchmove", (e) => {
      if (!ts || e.touches.length !== 1) return;
      const t = e.touches[0];
      ts.dx = t.clientX - ts.x; ts.dy = t.clientY - ts.y;
      if (Math.abs(ts.dx) > 10 || Math.abs(ts.dy) > 10) ts.moved = true;
      if (Math.abs(ts.dx) > 16 && Math.abs(ts.dx) > Math.abs(ts.dy) * 1.25 && R.side === "paged") {
        ts.h = true;
        R.dragMoved = true;
        if (!R.ui) {
          const c = $("readerContent");
          c.classList.remove("anim");
          c.style.transform = "translate3d(" + (-R.page * R.cw + ts.dx * 0.55) + "px,0,0)";
        }
      }
    }, { passive: true });
    stage.addEventListener("touchend", (e) => {
      if (!ts) return;
      const s = ts; ts = null;
      const dt = Date.now() - s.t;
      const sel = window.getSelection ? String(window.getSelection()) : "";
      if (s.h && R.side === "paged") {
        // 跨页选段：即使当前有选区，滑动翻页也不清除选区（DOM 是连续列布局，选区可跨越页面）
        const c = $("readerContent");
        c.classList.add("anim");
        if (s.dx < -52 && dt < 700) { snapBack(); nextPage(); }
        else if (s.dx > 52 && dt < 700) { snapBack(); prevPage(); }
        else { snapBack(); showPage(true); }
        setTimeout(() => { R.dragMoved = false; }, 60);
        return;
      }
      if (s.moved || dt > 380) return;
      if (R.side === "scroll" && e.changedTouches && e.changedTouches[0]) {
        // 滚动模式下纵向移动了就不算点击
        const t = e.changedTouches[0];
        if (Math.abs(t.clientY - s.y) > 8) return;
      }
      // 点击分区（有选区时允许继续翻页，翻页不会清除选区；中间区域让选区菜单保持显示）
      if (R.ui) { setUI(false); return; }
      const W = window.innerWidth, H = window.innerHeight;
      const x = s.x, y = s.y;
      const zone = MR.store.state.settings.tapZone || "lr";
      if (sel && sel.length) {
        // 选中文字时：左右两侧仍可翻页，中间点击直接返回不取消选区
        if (R.side === "paged") {
          if (x < W * 0.28) { if (zone === "both") nextPage(); else prevPage(); return; }
          if (x > W * 0.72) { nextPage(); return; }
        }
        return;
      }
      if (s.hadSel && R.side === "paged" && R.lastInfo && R.lastRange) {
        // Android WebView 在轻触时会自动收起选区：翻页后恢复选区与选词菜单（跨页选段）
        if (x < W * 0.28) { if (zone === "both") nextPage(); else prevPage(); restoreSelection(); return; }
        if (x > W * 0.72) { nextPage(); restoreSelection(); return; }
        return;
      }
      if (zone === "ud" && (R.side === "scroll" || R.side === "memorial")) {
        if (y < H * 0.25) { prevChapter(); return; }
        if (y > H * 0.75) { nextChapter(); return; }
        setUI(true); return;
      }
      if (R.side === "paged") {
        if (zone === "both") {
          if (x < W * 0.28 || x > W * 0.72) nextPage(); else setUI(true);
        } else {
          if (x < W * 0.28) prevPage(); else if (x > W * 0.72) nextPage(); else setUI(true);
        }
        return;
      }
      if (R.side === "memorial") {
        if (x < W * 0.28) nextChapter(); else if (x > W * 0.72) prevChapter(); else setUI(true);
        return;
      }
      if (x < W * 0.28) prevChapter(); else if (x > W * 0.72) nextChapter(); else setUI(true);
    });
    stage.addEventListener("touchcancel", () => { if (ts) { ts = null; snapBack(); showPage(true); } });

    // 鼠标（桌面调试）
    stage.addEventListener("click", (e) => {
      if (R._touchMode) return;
      if (e.target.closest(".ec-share") || e.target.closest("mark.hl") || e.target.closest("a")) return;
      if (R.ui) { setUI(false); return; }
      const W = window.innerWidth, H = window.innerHeight, x = e.clientX, y = e.clientY;
      const zone = MR.store.state.settings.tapZone || "lr";
      if (zone === "ud" && (R.side === "scroll" || R.side === "memorial")) {
        if (y < H * 0.25) { prevChapter(); return; }
        if (y > H * 0.75) { nextChapter(); return; }
        setUI(true); return;
      }
      if (R.side === "paged") {
        if (zone === "both") { if (x < W * 0.28 || x > W * 0.72) nextPage(); else setUI(true); }
        else { if (x < W * 0.28) prevPage(); else if (x > W * 0.72) nextPage(); else setUI(true); }
        return;
      }
      if (x < W * 0.28) { if (R.side === "memorial") nextChapter(); else prevChapter(); }
      else if (x > W * 0.72) { if (R.side === "memorial") prevChapter(); else nextChapter(); }
      else setUI(true);
    });
    stage.addEventListener("touchstart", () => { R._touchMode = true; }, { passive: true, once: true });

    // 滚轮翻页（桌面调试）
    stage.addEventListener("wheel", (e) => {
      if (R.side !== "paged" || R.ui) return;
      if (Math.abs(e.deltaY) < 20) return;
      e.preventDefault();
      if (e.deltaY > 0) nextPage(); else prevPage();
    }, { passive: false });

    // 选区变化
    document.addEventListener("selectionchange", U.debounce(() => {
      if (!R.open || R._keepSel) return;
      if (Date.now() < (R._selQuietUntil || 0)) return;
      // v1.17-1227：默认把选区扩成所在的整段（原生选区一起扩，句柄覆盖整段）
      if (autoExpandSelectionToParagraph()) {
        R._selQuietUntil = Date.now() + 260;
      }
      const info = getSelectionInfo();
      if (info) {
        R.selInfo = info;
        try {
          const ws = window.getSelection();
          if (ws && ws.rangeCount) R.lastRange = ws.getRangeAt(0).cloneRange();
        } catch (e) {}
        showSelBar();
      } else if (R.sel) {
        R.sel = null;
        hideSelBar();
      }
    }, 110));
    stage.addEventListener("contextmenu", () => { setTimeout(() => { const info = getSelectionInfo(); if (info) { R.selInfo = info; showSelBar(); } }, 60); });

    // 尺寸变化
    window.addEventListener("resize", U.debounce(() => { if (R.open) { relayout(); scheduleLayoutHeal(); } }, 180));
    window.addEventListener("orientationchange", () => { setTimeout(() => { if (R.open) { relayout(); scheduleLayoutHeal(); } }, 350); });

    // 滚动模式进度记录（上下滚动 / 奏折横向滚动）
    let scrollTick = 0;
    elsScroll().addEventListener("scroll", () => {
      if (!R.open || (R.side !== "scroll" && R.side !== "memorial")) return;
      const now = Date.now();
      if (now - scrollTick < 200) return;
      scrollTick = now;
      onScrollProgress();
    }, { passive: true });
  }

  const elsScroll = () => $("readerScroll");

  /* ============================ 打开 / 关闭 ============================ */
  async function open(bookId, opts) {
    opts = opts || {};
    bindOnce();
    const store = MR.store, state = store.state;
    const book = state.library.find((b) => b.id === bookId);
    if (!book) { MR.ui.toast("没有找到这本书"); return; }
    if (R.open) await close(true);
    showLoading(true);
    try {
      const content = await MR.db.get("content", bookId);
      if (!content || !content.chapters || !content.chapters.length) throw new Error("书籍内容缺失");
      R.book = book; R.content = content;
      R.cfg = store.readingCfgFor(book);
      R.side = MR.store.normPageMode(R.cfg.pageMode);
      R.chapter = Math.min(content.chapters.length - 1, Math.max(0, Number(book.progress.chapter) || 0));
      R.page = Math.max(0, Number(book.progress.page) || 0);
      R.scroll = Math.max(0, Number(book.progress.scroll) || 0);
      if (opts.chapter != null) {
        R.chapter = Math.min(content.chapters.length - 1, Math.max(0, Number(opts.chapter) || 0));
        R.page = Math.max(0, Number(opts.page) || 0);
        R.scroll = Math.max(0, Number(opts.scroll) || 0);
      }
      R.open = true; state.readerOpen = true;
      R.imgUrls = {};
      if (content.images) {
        Object.keys(content.images).forEach((key) => {
          const im = content.images[key];
          if (!im) return;
          try { R.imgUrls[key] = URL.createObjectURL(new Blob([im.data], { type: im.type || "image/jpeg" })); } catch (e) {}
        });
      }
      // 字数前缀
      R.charCounts = content.chapters.map((c) => MR.text.stripHtml(c.html || "").replace(/\s/g, "").length);
      R.prefix = [0];
      R.charCounts.forEach((n) => R.prefix.push(R.prefix[R.prefix.length - 1] + n));
      R.totalChars = Math.max(1, R.prefix[R.prefix.length - 1]);

      const rd = $("reader");
      rd.hidden = false;
      rd.setAttribute("aria-hidden", "false");
      rd.classList.remove("ui");
      R.ui = false;
      $("rdBookTitle").textContent = book.title;
      $("rdSelBar").hidden = true; R.sel = null; R.selInfo = null; R.lastRange = null; R.lastInfo = null; R._keepSel = false;
      R.pendingTerm = "";
      clearMarks();

      applyPalette();
      R.pendingTerm = opts.term || "";
      await renderChapter(R.chapter, { page: R.page, scroll: R.scroll, memRatio: Math.min(1, Math.max(0, Number(book.progress.mem) || 0)), initial: true, term: R.pendingTerm || undefined });
      R.pendingTerm = "";

      // 计时
      R.accSec = 0; R.pendingWords = 0; R.needSession = true; R.lastTick = Date.now();
      R.lastChars = currentChars();
      clearInterval(R.timer);
      R.timer = setInterval(tick, 5000);
      MR.bridge.keepScreenOn(true);
      startAutoTurn();
      // 记住最近在读
      book.lastReadAt = Date.now();
      state.settings.lastBook = book.id;
      store.saveSettings();
      store.persistBookDebounced(book);
      updateBookmarkBtn();
    } catch (err) {
      console.error("open book", err);
      MR.ui.toast("打开失败：" + (err && err.message || err), "err", 3000);
      R.open = false; state.readerOpen = false; $("reader").hidden = true;
    } finally {
      showLoading(false);
    }
  }

  async function close(silent) {
    if (!R.open) return;
    flushStats(true);
    clearInterval(R.timer); R.timer = null;
    stopAutoTurn();
    clearTimeout(R.autoTimer);
    saveProgress(true);
    const book = R.book;
    if (book) {
      try { await MR.store.persistBook(JSON.parse(JSON.stringify(book, (k, v) => (k === "__saveTimer" ? undefined : v)))); } catch (e) {}
      try { await MR.store.persistStats(); } catch (e) {}
    }
    Object.values(R.imgUrls).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} });
    R.imgUrls = {}; R.open = false; R.book = null; R.content = null; R.sel = null; R.selInfo = null; R.lastRange = null; R.lastInfo = null;
    MR.store.state.readerOpen = false;
    const rd = $("reader");
    rd.classList.remove("ui"); rd.hidden = true; rd.setAttribute("aria-hidden", "true");
    $("rdContent") && 0;
    $("readerContent").innerHTML = ""; $("readerScrollContent").innerHTML = "";
    $("rdSelBar").hidden = true;
    R.ui = false;
    MR.bridge.keepScreenOn(false);
    MR.store.applyAppearance();
    hideJumpBack();
    // 退出阅读器后立即刷新书架/进度显示
    try { if (MR.library && MR.library.refresh) MR.library.refresh(); } catch (e) {}
    if (!silent && MR.reader.onClose) { try { MR.reader.onClose(book); } catch (e) {} }
  }

  /* ============================ 外观与版式 ============================ */
  function isReaderDark() { return U.isDarkColor((R.pal && R.pal.bg) || "#E7EAF0"); }

  function applyPalette() {
    const store = MR.store;
    R.pal = store.readPalette();
    const rd = $("reader"), rv = $("readerView");
    const c = R.cfg;
    const s = store.state.settings;
    rd.style.setProperty("--r-bg", R.pal.bg);
    rd.style.setProperty("--r-ink", R.pal.ink);
    rd.style.setProperty("--r-fs", c.fontSize + "px");
    rd.style.setProperty("--r-lh", String(c.lineHeight));
    rd.style.setProperty("--r-ls", c.letterSpacing + "em");
    rd.style.setProperty("--r-ps", c.paragraphSpacing + "em");
    rd.style.setProperty("--r-ff", store.fontStack(c.fontFamily));
    rd.style.setProperty("--r-imgh", R.content && R.content.format === "CBZ" ? "84vh" : "60vh");
    const W = rv.clientWidth || window.innerWidth;
    const H = rv.clientHeight || window.innerHeight;
    R.cw = Math.max(120, W - c.margin * 2);
    // 安卓版固定单栏排版（已移除双栏功能）
    R.cols = 1;
    rv.style.setProperty("--r-colgap", "0px");
    rv.style.setProperty("--r-colw", R.cw + "px");
    rv.style.setProperty("--r-fullw", R.cw + "px");
    rv.style.setProperty("--r-mx", c.margin + "px");
    rv.style.setProperty("--r-mt", "54px");
    rv.style.setProperty("--r-mb", "46px");
    rv.style.setProperty("--r-imgh", R.content && R.content.format === "CBZ" ? Math.round(H * 0.8) + "px" : Math.round(H * 0.6) + "px");
    const sDim = $("rdDim"), sWarm = $("rdWarm");
    sDim.style.opacity = String(Math.max(0, (1 - (Number(s.brightness) || 1)) * 0.72));
    sWarm.style.opacity = String(Math.max(0, Math.min(0.6, (Number(s.blueLight) || 0) * 0.28)));
    const dark = isReaderDark();
    MR.bridge.setSystemBars(R.pal.bg, R.pal.bg, !dark, !dark);
    const d = $("readerScroll");
    if (d) d.style.background = "transparent";
  }

  function applyCfgToState() {
    const s = MR.store.state.settings;
    Object.assign(s, {
      fontFamily: R.cfg.fontFamily, fontSize: R.cfg.fontSize, lineHeight: R.cfg.lineHeight,
      letterSpacing: R.cfg.letterSpacing, margin: R.cfg.margin, paragraphSpacing: R.cfg.paragraphSpacing,
      justify: R.cfg.justify, pageMode: R.cfg.pageMode, convert: R.cfg.convert, autoTurnSec: R.cfg.autoTurnSec,
    });
    s.brightness = R.cfg.brightness != null ? R.cfg.brightness : s.brightness;
    s.blueLight = R.cfg.blueLight != null ? R.cfg.blueLight : s.blueLight;
    MR.store.saveSettings();
  }

  /* 修改配置：patch 立即生效 */
  function updateCfg(patch, opts) {
    opts = opts || {};
    const prevSide = R.side;
    const prevConvert = R.cfg.convert;
    const ratio = R.open && R.content ? withinRatio() : 0;
    Object.assign(R.cfg, patch);
    R.cfg.pageMode = MR.store.normPageMode(R.cfg.pageMode);
    R.cfg.convert = MR.store.normConvert(R.cfg.convert);
    R.side = R.cfg.pageMode;
    // 把亮度 / 蓝光写回设置对象，供 readPalette 使用
    const s = MR.store.state.settings;
    if (patch.brightness != null) s.brightness = patch.brightness;
    if (patch.blueLight != null) s.blueLight = patch.blueLight;
    if (R.book) { R.book.reading = Object.assign({}, R.cfg); delete R.book.reading.columns; MR.store.persistBookDebounced(R.book); }
    applyCfgToState();
    applyPalette();
    if (opts.noRelayout) return;
    const sideChanged = prevSide !== R.side;
    const convertChanged = patch.convert !== undefined && prevConvert !== R.cfg.convert;
    if (sideChanged || convertChanged) {
      renderChapter(R.chapter, { pageRatio: ratio, scrollRatio: ratio, memRatio: ratio, ratio: ratio, initial: true });
    } else {
      relayout();
    }
  }

  function setMode(mode) {
    MR.store.state.settings.mode = mode;
    MR.store.applyAppearance();
    applyCfgToState();
    applyPalette();
    relayout();
  }
  function setTheme(theme) {
    MR.store.state.settings.theme = theme;
    MR.store.applyAppearance();
    applyPalette();
  }

  /* ============================ 渲染章节 ============================ */
  function endCardHtml() {
    const book = R.book;
    const s = MR.store.state.stats;
    const bs = (s.books && s.books[book.id]) || { seconds: 0 };
    const days = Object.keys(s.days || {}).length;
    const now = new Date();
    const dateStr = now.getFullYear() + "." + String(now.getMonth() + 1).padStart(2, "0") + "." + String(now.getDate()).padStart(2, "0");
    return '<div class="end-card">' +
      '<div class="ec-mark">MOREAD · 读毕</div>' +
      '<div class="ec-title">' + esc(book.title) + '</div>' +
      '<div class="ec-author">' + esc(book.author || "佚名") + '</div>' +
      '<div class="ec-stats">' +
        '<div><b>' + U.fmtShortDuration(bs.seconds || 0) + '</b><small>累计时长</small></div>' +
        '<div><b>' + U.fmtWords(book.wordCount || R.totalChars) + '</b><small>全书字数</small></div>' +
        '<div><b>' + (days || 1) + ' 天</b><small>阅读天数</small></div>' +
      '</div>' +
      '<div class="ec-foot">' + dateStr + ' · 于墨悦读毕</div>' +
      '<button class="ec-share">' + MR.icon("share") + '分享阅读卡片</button>' +
    '</div>';
  }

  function shareEndCard() {
    const book = R.book;
    if (!book) return;
    const now = new Date();
    const txt = "📖 我在墨悦读完了《" + book.title + "》" + (book.author ? "（" + book.author + "）" : "") +
      "\n全书 " + U.fmtWords(book.wordCount || R.totalChars) + " · " + now.getFullYear() + "." + (now.getMonth() + 1) + "." + now.getDate() + "\n—— 墨悦 MoRead";
    MR.bridge.shareText(txt, "阅读卡片");
  }

  function chapterInnerHtml(ch, idx, isLast) {
    let html = "";
    const tnorm = (s) => String(s || "").replace(/[\s　·、:：.\-—_]/g, "").toLowerCase();
    if (ch.kind !== "comic") {
      const title = String(ch.title || "").trim();
      const label = String(ch.label || "").trim();
      // 标题本身已带“第X章 / 卷X”时不再重复显示抬头，避免章节名下方还有一个章节名
      const showLabel = !!label && !tnorm(title).startsWith(tnorm(label)) && !(label === "卷" && /^第?[0-9一二三四五六七八九十百千]+卷/.test(title));
      const head = '<div class="ch-head">' +
        (showLabel ? '<div class="ch-label">' + esc(label) + "</div>" : "") +
        "<h1>" + esc(title) + "</h1>" +
        '<div class="ch-orn"><i></i></div></div>';
      html += head;
    }
    let body = ch.html || "";
    if (ch.kind !== "comic" && body) {
      // 正文开头若还有一条与章节名相同的标题（常见于 TXT 分章残留），同样去重（正则直判，避免整章二次解析）
      try {
        const m0 = body.match(/^\s*<(h[1-6]|p)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/i);
        if (m0) {
          const txt0 = m0[2].replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
          if (tnorm(txt0) && tnorm(txt0) === tnorm(ch.title)) body = body.slice(0, m0.index) + body.slice(m0.index + m0[0].length);
        }
      } catch (e) {}
    }
    html += body;
    if (isLast && MR.store.state.settings.showEndCard && ch.kind !== "comic") html += endCardHtml();
    else if (isLast && ch.kind === "comic") html += endCardHtml();
    return html;
  }

  function fillContent(container, chapterIdx) {
    const chapters = R.content.chapters;
    const ch = chapters[chapterIdx];
    const isLast = chapterIdx === chapters.length - 1;
    container.innerHTML = chapterInnerHtml(ch, chapterIdx, isLast);
    container.classList.toggle("justify", !!R.cfg.justify);
    // 图片地址替换
    container.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      if (src.startsWith("mrimg:")) {
        const key = src.slice(6);
        if (R.imgUrls[key]) img.src = R.imgUrls[key];
        else img.removeAttribute("src");
      }
      img.draggable = false;
      img.addEventListener("draggablestart", (e) => e.preventDefault());
    });
    // 简繁转换：只影响显示文本（等长字符替换，划线偏移保持不变）
    if (R.cfg.convert && R.cfg.convert !== "none" && MR.hanzi) {
      try { MR.hanzi.node(container, R.cfg.convert); } catch (e) {}
    }
    applyHighlights(container, chapterIdx);
  }

  function waitImages(container, maxMs) {
    return new Promise((resolve) => {
      const imgs = Array.from(container.querySelectorAll("img")).filter((i) => i.getAttribute("src") && !(i.complete && i.naturalWidth));
      if (!imgs.length) { resolve(); return; }
      let left = imgs.length, done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(to); resolve(); };
      const to = setTimeout(finish, maxMs || 1200);
      imgs.forEach((im) => {
        const one = () => { if (--left <= 0) finish(); };
        im.addEventListener("load", one, { once: true });
        im.addEventListener("error", one, { once: true });
      });
    });
  }
  const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  async function renderChapter(idx, opts) {
    opts = opts || {};
    const chapters = R.content.chapters;
    idx = Math.min(chapters.length - 1, Math.max(0, idx));
    R.chapter = idx;
    const ch = chapters[idx];
    const pCont = $("readerContent"), sCont = $("readerScrollContent");
    const pWrap = $("readerPage"), sWrap = $("readerScroll");
    const activeSide = (ch.kind === "comic") ? "scroll" : R.side;
    const target = activeSide === "paged" ? pCont : sCont;
    if (activeSide === "paged") {
      sWrap.hidden = true; pWrap.style.display = "";
      sCont.innerHTML = "";
    } else {
      pWrap.style.display = "none"; sWrap.hidden = false;
      pCont.innerHTML = "";
    }
    sWrap.classList.toggle("memorial", activeSide === "memorial");
    fillContent(target, idx);
    // v1.17：切章方向动效（上一章从左侧淡入，下一章从右侧淡入）
    if (opts.turn) {
      try {
        const animEl = activeSide === "paged" ? ($("readerClip") || target) : target;
        const cls = opts.turn > 0 ? "mr-turn-next" : "mr-turn-prev";
        animEl.classList.remove("mr-turn-next", "mr-turn-prev");
        void animEl.offsetWidth;
        animEl.classList.add(cls);
        setTimeout(() => animEl.classList.remove(cls), 420);
      } catch (e) {}
    }
    $("rdChapterTitle").textContent = ch.title || "";
    $("rdBookTitle").textContent = R.book.title;
    R._searchMarks = [];

    // 等图片（首屏或切章时）
    if (opts.initial) await waitImages(target, 1400);
    await nextPaint();

    if (activeSide === "paged") {
      measurePages();
      let page = 0;
      if (opts.page != null) page = Math.min(R.pageCount - 1, Math.max(0, opts.page));
      else if (opts.pageRatio != null) page = Math.round(opts.pageRatio * (R.pageCount - 1));
      if (opts.term) page = 0;
      R.page = page;
      showPage(false);
      if (opts.term) locateTerm(opts.term);
    } else if (activeSide === "memorial") {
      let ratio = 0;
      if (opts.memRatio != null) ratio = opts.memRatio;
      else if (opts.ratio != null) ratio = opts.ratio;
      else if (opts.scrollRatio != null) ratio = opts.scrollRatio;
      if (opts.term) ratio = 0;
      layoutMemorial(sWrap, target, ratio);
      if (opts.term) locateTermScroll(opts.term, target);
    } else {
      const el = sWrap;
      let top = 0;
      if (opts.scroll != null) top = opts.scroll;
      else if (opts.scrollRatio != null) top = Math.round(opts.scrollRatio * Math.max(0, el.scrollHeight - el.clientHeight));
      if (opts.ratio != null) top = Math.round(opts.ratio * Math.max(0, el.scrollHeight - el.clientHeight));
      if (opts.term) top = 0;
      el.scrollTop = top;
      R.scroll = el.scrollTop;
      if (opts.term) locateTermScroll(opts.term, target);
    }
    $("rdProgress") && 0;
    updateSlider();
    saveProgress(false);
    updateBookmarkBtn();
    if (opts.initial) scheduleLayoutHeal();
    if (R.autoTimer || R.cfg.autoTurnSec > 0) startAutoTurn();
  }

  function measurePages() {
    const c = $("readerContent"), page = $("readerPage"), clip = $("readerClip");
    // 以裁剪层实际宽度为准：Pad 版会在两侧留白使版心居中，此时不能直接用页面宽度减页边距
    const cw = Math.max(120, (clip && clip.clientWidth) || ((page.clientWidth || window.innerWidth) - R.cfg.margin * 2));
    const oldCw = R.cw, oldCount = R.pageCount;
    R.cw = cw;
    $("readerView").style.setProperty("--r-fullw", cw + "px");
    c.classList.remove("anim");
    c.style.transform = "translate3d(0,0,0)";
    // 等待一次回流后重新读取真实排版宽度；列宽被压缩 / 字体尚未就绪时自动校正分页
    const total = c.scrollWidth;
    R.pageCount = Math.max(1, Math.round(total / cw));
    if (R.page >= R.pageCount) R.page = Math.min(R.pageCount - 1, Math.max(0, R.page));
    return oldCw !== cw || oldCount !== R.pageCount;
  }

  /** 进入阅读器或横竖屏切换后，排版引擎可能还没稳定：少量几次自检，发现文字错位自动重排（不再每次翻章都重排）。 */
  function scheduleLayoutHeal() {
    if (R._healTimers) R._healTimers.forEach((t) => clearTimeout(t));
    R._healTimers = [];
    const heal = () => {
      if (!R.open || !R.content) return;
      const ch = R.content.chapters[R.chapter];
      if (!ch || ch.kind === "comic") return;
      try {
        if (R.side === "paged") {
          const ratio = R.pageCount > 1 ? R.page / Math.max(1, R.pageCount - 1) : 0;
          const changed = measurePages();
          if (changed) R.page = Math.min(R.pageCount - 1, Math.max(0, Math.round(ratio * (R.pageCount - 1))));
          showPage(false);
        } else if (R.side === "memorial") {
          const ratio = withinRatio();
          renderChapter(R.chapter, { memRatio: ratio, ratio: ratio, initial: false });
        }
      } catch (e) {}
    };
    R._healTimers.push(setTimeout(heal, 140), setTimeout(heal, 520));
    if (document.fonts && document.fonts.ready && !R._fontHealed) {
      R._fontHealed = true;
      try { document.fonts.ready.then(() => { if (R.open) heal(); }); } catch (e) {}
    }
  }

  function showPage(animate) {
    const c = $("readerContent");
    if (animate === false) c.classList.remove("anim");
    else c.classList.add("anim");
    c.style.transform = "translate3d(" + (-R.page * R.cw) + "px,0,0)";
    updateSlider();
  }
  function snapBack() { /* 拖动后先归位再由调用方翻页 */ const c = $("readerContent"); c.classList.add("anim"); c.style.transform = "translate3d(" + (-R.page * R.cw) + "px,0,0)"; }

  /* 奏折模式：把正文按“段”拆成一张张竖排的纸，行首在最右，向左依次排开（古籍方向）。
     复用上下滚动容器 #readerScroll，改为横向滚动；进度 ratio 0 在最右，ratio 1 在最左。 */
  function layoutMemorial(el, cont, ratio) {
    if (!el || !cont) return;
    const vpW = el.clientWidth || window.innerWidth;
    const vpH = el.clientHeight || window.innerHeight;
    // EPUB 常把整章包在单层 section / div 里，先把这层壳拆掉，让每段成为纸卷的直接子项
    const isSheet = (n) => n.nodeType === 1 && n.matches("p, blockquote, h1, h2, h3, h4, h5, h6, figure, pre, .ch-head, .end-card");
    Array.from(cont.children).forEach((c) => {
      if (isSheet(c)) return;
      if (c.querySelector("p, blockquote, h1, h2, h3, h4, h5, h6, figure, pre")) {
        while (c.firstChild) cont.insertBefore(c.firstChild, c);
        c.remove();
      }
    });
    const ecs = getComputedStyle(el);
    const padT = parseFloat(ecs.paddingTop) || 0, padB = parseFloat(ecs.paddingBottom) || 0;
    const pageH = Math.max(220, Math.round(vpH - padT - padB));
    const sheet = Math.max(220, Math.min(560, Math.round(vpW * 0.8)));
    el.style.setProperty("--sheet-w", sheet + "px");
    cont.style.height = pageH + "px";
    const cs = getComputedStyle(cont);
    const fs = parseFloat(cs.fontSize) || 19;
    const lh = parseFloat(cs.lineHeight) || fs * 1.85;
    const perCol = Math.max(4, Math.floor(Math.max(100, pageH - 44) / Math.max(1, lh)) - 1);
    Array.from(cont.children).forEach((p) => {
      if (!p.textContent.trim() && !p.querySelector("img")) { p.style.display = "none"; return; }
      p.style.display = "";
      p.style.flex = "0 0 auto";
      p.style.height = "100%";
      p.style.boxSizing = "border-box";
      p.style.writingMode = "vertical-rl";
      p.style.textOrientation = "mixed";
      if (p.classList.contains("ch-head")) { p.style.width = "auto"; p.style.minWidth = Math.round(Math.min(sheet, vpW * 0.46)) + "px"; return; }
      if (p.querySelector("img") && !p.textContent.trim()) {
        p.style.width = Math.min(520, Math.round(vpW * 0.7)) + "px";
      } else {
        const chars = p.textContent.replace(/\s+/g, "").length + 2;
        const cols = Math.max(1, Math.min(90, Math.ceil(chars / perCol)));
        p.style.width = Math.ceil(cols * Math.max(1, lh) + 36) + "px";
      }
    });
    const total = Math.max(cont.scrollWidth, el.clientWidth);
    let max = Math.max(0, total - el.clientWidth);
    // 以浏览器实际 clamp 后的最大滚动距离为准（避免子像素 / 边框带来的偏差）
    el.scrollLeft = 1000000;
    const realMax = el.scrollLeft;
    if (realMax > 0) max = realMax;
    R.memMax = max;
    R.memPages = Math.max(1, Math.ceil(total / Math.max(1, sheet)));
    const r = Math.min(1, Math.max(0, Number(ratio) || 0));
    el.scrollLeft = Math.max(0, max * (1 - r));
    R.scroll = el.scrollLeft;
  }

  function relayout() {
    if (!R.open || !R.content) return;
    applyPalette();
    const ch = R.content.chapters[R.chapter];
    if (R.side === "paged" && ch.kind !== "comic") {
      const ratio = R.pageCount > 1 ? R.page / R.pageCount : 0;
      measurePages();
      R.page = Math.min(R.pageCount - 1, Math.max(0, Math.round(ratio * (R.pageCount - 1))));
      showPage(false);
    } else if (R.side === "memorial" && ch.kind !== "comic") {
      // 奏折每张纸的宽度依赖视口，尺寸变化后按当前比例重排
      const ratio = withinRatio();
      renderChapter(R.chapter, { memRatio: ratio, ratio: ratio, initial: false });
      return;
    } else {
      const el = elsScroll();
      const ratio = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0;
      R.scroll = Math.round(ratio * Math.max(0, el.scrollHeight - el.clientHeight));
      el.scrollTop = R.scroll;
    }
    updateSlider(); saveProgress(false);
  }

  /* ============================ 翻页 / 章节切换 ============================ */
  function atBookEnd() { return R.chapter >= R.content.chapters.length - 1; }

  function nextPage() {
    if (R.chapter >= R.content.chapters.length - 1) {
      if (R.page >= R.pageCount - 1) { finishBook(); return; }
    }
    if (R.page < R.pageCount - 1) { R.page++; showPage(true); afterMove(); }
    else nextChapter();
  }
  function prevPage() {
    if (R.page > 0) { R.page--; showPage(true); afterMove(); }
    else prevChapter(true);
  }
  function afterMove() { saveProgress(false); updateBookmarkBtn(); }

  function nextChapter() {
    if (R.chapter >= R.content.chapters.length - 1) { finishBook(); return; }
    renderChapter(R.chapter + 1, { page: 0, scroll: 0, turn: 1 });
  }
  function prevChapter(lastPage) {
    if (R.chapter <= 0) { if (R.page > 0) { R.page = 0; showPage(true); } else rdToast("已经是第一页"); return; }
    renderChapter(R.chapter - 1, Object.assign({ turn: -1 }, lastPage ? { lastPage: true } : { page: 0, scroll: 0 })).then(() => {
      if (lastPage && R.side === "paged") { R.page = R.pageCount - 1; showPage(false); }
      else if (lastPage && R.side === "scroll") { const el = elsScroll(); el.scrollTop = el.scrollHeight; R.scroll = el.scrollTop; }
      else if (lastPage && R.side === "memorial") { const el = elsScroll(); el.scrollLeft = 0; R.scroll = 0; updateSlider(); saveProgress(false); }
      afterMove();
    });
  }
  async function jumpToChapter(idx, opts) {
    opts = opts || {};
    idx = Math.min(R.content.chapters.length - 1, Math.max(0, idx));
    const prev = { chapter: R.chapter, page: R.page, scroll: R.scroll, ratio: withinRatio() };
    const turn = idx === R.chapter ? 0 : (idx > R.chapter ? 1 : -1);
    setUI(false);
    await renderChapter(idx, Object.assign({ page: 0, scroll: 0, turn }, opts));
    afterMove();
    // 一次性移动 2 章及以上：底部弹出小窗询问是否回到原阅读位置，5 秒后自动消失
    if (!opts.noJumpBack && Math.abs(idx - prev.chapter) >= 2) showJumpBack(prev);
  }

  let jumpBackTimer = null;
  function hideJumpBack() {
    clearTimeout(jumpBackTimer); jumpBackTimer = null;
    const el = $("rdJumpBack");
    if (el) el.remove();
  }
  function showJumpBack(prev) {
    hideJumpBack();
    const rd = $("reader");
    if (!rd) return;
    const el = document.createElement("div");
    el.id = "rdJumpBack";
    el.className = "rd-jumpback";
    el.innerHTML = '<span>已跳转 ' + Math.abs(R.chapter - prev.chapter) + ' 章</span><button type="button" data-jb="back">回到之前的阅读位置</button><button type="button" class="jb-x" data-jb="close" aria-label="关闭">' + MR.icon("close") + "</button>";
    rd.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    jumpBackTimer = setTimeout(() => { hideJumpBack(); }, 5000);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-jb]");
      if (!b) return;
      const act = b.dataset.jb;
      hideJumpBack();
      if (act === "back") {
        const back = prev.chapter;
        const opts = { turn: -1, noJumpBack: true };
        if (R.side === "paged") opts.pageRatio = prev.ratio;
        else if (R.side === "memorial") { opts.memRatio = prev.ratio; opts.ratio = prev.ratio; }
        else { opts.scrollRatio = prev.ratio; }
        renderChapter(back, opts).then(() => { afterMove(); rdToast("已回到之前的阅读位置"); });
      }
    });
  }

  let finishedOnce = false;
  function finishBook() {
    if (!finishedOnce) {
      finishedOnce = true;
      rdToast("已读完全书");
      setTimeout(() => { finishedOnce = false; }, 2500);
    }
    if (!R.book.finished) {
      R.book.finished = true;
      R.book.progress.percent = 100;
      MR.store.persistBookDebounced(R.book);
    }
  }

  /* ============================ 进度 ============================ */
  function withinRatio() {
    if (!R.content) return 0;
    const ch = R.content.chapters[R.chapter];
    if (R.side === "paged" && ch.kind !== "comic") return R.pageCount > 1 ? R.page / (R.pageCount - 1 || 1) : 0;
    const el = elsScroll();
    if (!el) return 0;
    if (R.side === "memorial") {
      const max = Math.max(0, el.scrollWidth - el.clientWidth);
      return max > 0 ? Math.min(1, Math.max(0, 1 - el.scrollLeft / max)) : 0;
    }
    return el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0;
  }
  function progressFraction() {
    const n = R.content.chapters.length;
    const within = Math.min(1, Math.max(0, withinRatio()));
    return (R.chapter + within) / Math.max(1, n);
  }
  function scrollRatio() {
    return withinRatio();
  }
  function onScrollProgress() {
    const el = elsScroll();
    R.scroll = R.side === "memorial" ? el.scrollLeft : el.scrollTop;
    updateSlider(); saveProgress(false);
  }
  function updateSlider() {
    if (!R.content) return;
    const frac = progressFraction();
    const v = Math.round(frac * 1000);
    const sl = $("rdSlider");
    if (document.activeElement !== sl) sl.value = String(v);
    $("rdPercent").textContent = Math.round(frac * 100) + "%";
  }
  function currentChars() {
    if (!R.content) return 0;
    const ch = R.content.chapters[R.chapter];
    const chars = R.charCounts[R.chapter] || 0;
    let within = 0;
    if (R.side === "paged" && ch.kind !== "comic") within = R.pageCount > 1 ? (R.page + 0.5) / R.pageCount : 0.5;
    else if (R.side === "memorial" && ch.kind !== "comic") within = withinRatio();
    else { const el = elsScroll(); within = el.scrollHeight > el.clientHeight ? Math.min(1, (el.scrollTop + el.clientHeight) / el.scrollHeight) : 1; }
    return R.prefix[R.chapter] + Math.round(within * chars);
  }
  function saveProgress(commit) {
    if (!R.book || !R.content) return;
    const now = Date.now();
    if (!commit && now - R.lastSave < 700) return;
    R.lastSave = now;
    const p = R.book.progress;
    p.chapter = R.chapter;
    p.page = R.page;
    const el = elsScroll();
    if (R.side === "scroll") p.scroll = Math.round((el || {}).scrollTop || 0);
    else if (R.side === "memorial") {
      p.scroll = Math.round((el || {}).scrollLeft || 0);
      p.mem = Math.round(withinRatio() * 1000) / 1000;
    } else p.scroll = 0;
    p.percent = Math.min(100, Math.round(progressFraction() * 1000) / 10);
    p.chapterTitle = (R.content.chapters[R.chapter] && R.content.chapters[R.chapter].title) || "";
    p.updatedAt = now;
    R.book.lastReadAt = now;
    // 字数增量
    const cur = currentChars();
    if (cur > R.lastChars) { R.pendingWords += cur - R.lastChars; R.lastChars = cur; }
    MR.store.persistBookDebounced(R.book);
  }
  function tick() {
    const now = Date.now();
    const d = Math.min(6, (now - R.lastTick) / 1000);
    R.lastTick = now;
    if (!R.open || !MR.store.state.appVisible) return;
    R.accSec += d;
    if (R.accSec >= 12) flushStats(false);
  }
  function flushStats(final) {
    if (!R.book) return;
    if (R.accSec >= 1) {
      MR.store.commitReading(R.book, R.accSec, R.pendingWords, R.needSession);
      R.needSession = false;
      R.accSec = 0; R.pendingWords = 0;
      if (final) MR.store.persistStats();
    }
  }

  /* ============================ 顶栏 / UI 显隐 ============================ */
  function setUI(v) {
    R.ui = !!v;
    $("reader").classList.toggle("ui", R.ui);
    if (R.ui && R.sel) hideSelBar();
  }
  function toggleUI() { setUI(!R.ui); }

  function updateBookmarkBtn() {
    const btn = $("rdBookmarkBtn");
    if (!btn || !R.book) return;
    const has = findBookmarkAtCurrent();
    btn.querySelector("use").setAttribute("href", has ? "#i-bookmarkFill" : "#i-bookmark");
    btn.style.color = has ? "var(--accent)" : "";
  }
  function findBookmarkAtCurrent() {
    if (!R.book) return null;
    return (R.book.bookmarks || []).find((b) => {
      if (b.chapter !== R.chapter) return false;
      if (R.side === "scroll") return Math.abs((b.scroll || 0) - (elsScroll().scrollTop || 0)) < 120;
      if (R.side === "memorial") return Math.abs((b.scroll || 0) - (elsScroll().scrollLeft || 0)) < 120;
      return (b.page || 0) === R.page;
    }) || null;
  }
  function chapterExcerpt(idx, len) {
    const ch = R.content.chapters[idx];
    const txt = MR.text.stripHtml(ch.html || "").replace(/\s+/g, " ").trim();
    return txt.slice(0, len || 90);
  }
  function toggleBookmark() {
    const exist = findBookmarkAtCurrent();
    if (exist) {
      R.book.bookmarks = R.book.bookmarks.filter((b) => b.id !== exist.id);
      MR.ui.toast("已移除书签");
    } else {
      const bm = {
        id: U.uid("bm"), chapter: R.chapter, page: R.page,
        scroll: R.side === "scroll" ? Math.round(elsScroll().scrollTop) : (R.side === "memorial" ? Math.round(elsScroll().scrollLeft) : 0),
        percent: Math.round(progressFraction() * 1000) / 10,
        excerpt: chapterExcerpt(R.chapter, 90), note: "", createdAt: Date.now(),
      };
      R.book.bookmarks.push(bm);
      MR.ui.toast("已添加书签", "ok");
    }
    MR.store.persistBookDebounced(R.book);
    updateBookmarkBtn();
  }

  let rdToastTimer = null;
  function rdToast(msg) {
    const el = $("rdToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(rdToastTimer);
    rdToastTimer = setTimeout(() => el.classList.remove("show"), 1600);
  }
  function showLoading(v) {
    const el = $("rdLoading");
    if (!el) return;
    el.hidden = !v;
  }

  /* ============================ 自动翻页 ============================ */
  function startAutoTurn() {
    stopAutoTurn(false);
    const sec = Number(R.cfg && R.cfg.autoTurnSec) || 0;
    if (!R.open || sec <= 0) return;
    R.autoLeft = sec;
    R.autoTimer = setInterval(() => {
      if (!R.open || !MR.store.state.appVisible || R.ui) return;
      if (MR.ui && MR.ui.anySheetOpen && MR.ui.anySheetOpen()) return;
      R.autoLeft--;
      if (R.autoLeft <= 0) {
        R.autoLeft = Number(R.cfg.autoTurnSec) || 0;
        if (R.side === "paged") nextPage();
        else if (R.side === "memorial") {
          const el = elsScroll();
          if (el.scrollLeft <= 8) nextChapter();
          else el.scrollBy({ left: -Math.max(200, el.clientWidth * 0.82), behavior: "smooth" });
        } else {
          const el = elsScroll();
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) nextChapter();
          else el.scrollBy({ top: el.clientHeight * 0.82, behavior: "smooth" });
        }
      }
    }, 1000);
  }
  function stopAutoTurn(clearFlag) {
    if (R.autoTimer) { clearInterval(R.autoTimer); R.autoTimer = null; }
    if (clearFlag && R.cfg) R.cfg.autoTurnSec = 0;
  }

  /* ============================ 高亮 / 划线 ============================ */
  function applyHighlights(container, chapterIdx) {
    if (!R.book) return;
    const hls = (R.book.highlights || []).filter((h) => h.chapter === chapterIdx).sort((a, b) => a.start - b.start);
    hls.forEach((h) => wrapRange(container, h.start, h.end, "hl", { color: h.color || "yellow", hid: h.id, note: h.note }));
  }

  function textNodesOf(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const arr = []; let n;
    while ((n = w.nextNode())) arr.push(n);
    return arr;
  }

  function wrapRange(root, start, end, cls, data) {
    if (end <= start) return null;
    // 以纯文本偏移定位：递归切分文本节点
    const nodes = textNodesOf(root);
    let pos = 0, firstMark = null;
    const jobs = [];
    nodes.forEach((node) => {
      const len = node.nodeValue.length;
      const ns = pos, ne = pos + len;
      pos = ne;
      if (ne <= start || ns >= end) return;
      // 完全位于范围外
      const ls = Math.max(0, start - ns), le = Math.min(len, end - ns);
      if (le > ls) jobs.push({ node, ls, le });
    });
    jobs.forEach(({ node, ls, le }) => {
      let target = node;
      if (ls > 0) target = target.splitText(ls);
      if (le - ls < target.nodeValue.length) target.splitText(le - ls);
      if (!target.nodeValue) return;
      // 如果父节点已经是同类 mark，跳过
      if (target.parentNode && target.parentNode.classList && target.parentNode.classList.contains(cls)) return;
      const mk = document.createElement("mark");
      mk.className = cls + (data.note ? " has-note" : "");
      if (cls === "hl") {
        mk.dataset.color = data.color || "yellow";
        mk.dataset.hid = data.hid || "";
      }
      target.parentNode.insertBefore(mk, target);
      mk.appendChild(target);
      if (!firstMark) firstMark = mk;
    });
    return firstMark;
  }

  /* 把当前原生选区扩展到所在段落的完整范围；若选区已跨段或已覆盖整段则不处理 */
  function autoExpandSelectionToParagraph() {
    try {
      const sel = window.getSelection ? window.getSelection() : null;
      if (!sel || !sel.rangeCount || sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      const pCont = $("readerContent"), sCont = $("readerScrollContent");
      const container = pCont && pCont.contains(range.commonAncestorContainer) ? pCont : (sCont && sCont.contains(range.commonAncestorContainer) ? sCont : null);
      if (!container) return false;
      const nodeEl = (n) => (n && n.nodeType === 1 ? n : (n && n.parentElement));
      const BLK = "p,blockquote,li,h2,h3,h4,h5,h6";
      const sb = nodeEl(range.startContainer) && nodeEl(range.startContainer).closest(BLK);
      const eb = nodeEl(range.endContainer) && nodeEl(range.endContainer).closest(BLK);
      if (!sb || !eb || sb !== eb || !sb.isConnected || !container.contains(sb)) return false;
      if (sb.classList.contains("ch-head") || sb.classList.contains("end-card")) return false;
      const blockText = (sb.textContent || "").replace(/\s+/g, " ").trim();
      if (!blockText || blockText.length > 4000) return false;
      const curText = range.toString().replace(/\s+/g, " ").trim();
      if (curText === blockText) return false; // 已经是整段
      const nr = document.createRange();
      nr.selectNodeContents(sb);
      sel.removeAllRanges();
      sel.addRange(nr);
      return true;
    } catch (e) { return false; }
  }

  function getSelectionInfo() {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    const pCont = $("readerContent"), sCont = $("readerScrollContent");
    const container = (pCont.contains(range.commonAncestorContainer)) ? pCont : (sCont.contains(range.commonAncestorContainer) ? sCont : null);
    if (!container) return null;
    const text = range.toString();
    if (!text || !text.trim()) return null;
    try {
      const pre = document.createRange();
      pre.selectNodeContents(container);
      pre.setEnd(range.startContainer, range.startOffset);
      let start = pre.toString().length;
      let end = start + text.length;
      // v1.17-1227：选中文字后自动扩展到所在整段（含跨段时首段开头到末段结尾）
      const BLOCK = "p,blockquote,li,h2,h3,h4,h5,h6";
      const blockOf = (node) => {
        let el = node && node.nodeType === 1 ? node : (node && node.parentElement);
        while (el && el !== container) {
          if (el.matches && el.matches(BLOCK)) {
            if (el.classList && (el.classList.contains("ch-head") || el.classList.contains("end-card"))) return null;
            return el;
          }
          el = el.parentElement;
        }
        return null;
      };
      const blockStart = (el) => {
        try { const r = document.createRange(); r.selectNodeContents(container); r.setEndBefore(el); return r.toString().length; } catch (e) { return -1; }
      };
      const sb = blockOf(range.startContainer);
      const eb = blockOf(range.endContainer);
      if (sb) {
        const s0 = blockStart(sb);
        if (s0 >= 0 && s0 <= start) start = s0;
      }
      if (eb) {
        const full = container.textContent || "";
        const len = (eb.textContent || "").length;
        const e0 = blockStart(eb);
        if (e0 >= 0) { const cand = e0 + len; if (cand >= end && cand <= full.length) end = cand; }
      }
      if (end <= start) return null;
      const fullText = (container.textContent || "").slice(start, end);
      return { chapter: R.chapter, start: start, end: end, text: fullText.replace(/\s+/g, " ").trim().slice(0, 2000) };
    } catch (e) { return null; }
  }

  function showSelBar() {
    const bar = $("rdSelBar");
    const info = R.selInfo;
    if (!info) return;
    R.sel = info;
    setUI(false);
    let html = '<div class="colors">' + HL_COLORS.map((c) => '<i data-c="' + c.c + '" title="' + c.name + '"></i>').join("") + "</div>";
    html += '<button data-sact="note">' + MR.icon("note") + "<span>笔记</span></button>";
    html += '<button data-sact="copy">' + MR.icon("copy") + "<span>复制</span></button>";
    html += '<button data-sact="search">' + MR.icon("search") + "<span>搜书</span></button>";
    html += '<button data-sact="ai">' + MR.icon("sparkle") + "<span>问AI</span></button>";
    html += '<button data-sact="close">' + MR.icon("close") + "<span>取消</span></button>";
    bar.innerHTML = html;
    bar.hidden = false;
  }
  function hideSelBar() {
    const bar = $("rdSelBar");
    if (bar) bar.hidden = true;
  }
  function clearSelection() {
    R.lastRange = null; R.lastInfo = null;
    try { window.getSelection().removeAllRanges(); } catch (e) {}
  }
  /* 翻页后恢复被 WebView 自动收起的选区，实现跨页选段 */
  function restoreSelection() {
    const range = R.lastRange, info = R.lastInfo;
    if (!range || !info) return;
    R._keepSel = true;
    requestAnimationFrame(() => {
      try {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        R.selInfo = info; R.sel = info;
        showSelBar();
      } catch (e) {}
      setTimeout(() => { R._keepSel = false; }, 120);
    });
  }

  async function onSelBarClick(e) {
    if (!R.sel) return;
    const colorI = e.target.closest(".colors i");
    const btn = e.target.closest("[data-sact]");
    if (!colorI && !btn) return;
    const info = R.sel;
    if (colorI) {
      addHighlight(info, colorI.dataset.c, "");
      return;
    }
    const act = btn.dataset.sact;
    if (act === "close") { clearSelection(); R.sel = null; R.selInfo = null; hideSelBar(); return; }
    if (act === "copy") { await U.copyText(info.text); MR.ui.toast("已复制"); clearSelection(); hideSelBar(); R.sel = null; R.selInfo = null; return; }
    if (act === "note") {
      const note = await MR.ui.prompt("添加笔记", "", { message: "“" + info.text.slice(0, 40) + (info.text.length > 40 ? "…" : "") + "”", placeholder: "写下你的想法…", okText: "保存" });
      if (note === null) return;
      addHighlight(info, "yellow", String(note || "").trim());
      return;
    }
    if (act === "search") {
      const term = info.text.length > 30 ? info.text.slice(0, 24) : info.text;
      clearSelection(); hideSelBar(); R.sel = null; R.selInfo = null;
      openSearch(term);
      return;
    }
    if (act === "ai") {
      const q = "请结合上下文解释这段话：\n> " + info.text + "\n\n（出自《" + R.book.title + "》" + (R.content.chapters[R.chapter].title || "") + "）";
      clearSelection(); hideSelBar(); R.sel = null; R.selInfo = null;
      setUI(false);
      MR.ai.openWith({ text: info.text, chapter: R.content.chapters[R.chapter].title || "", bookTitle: R.book.title, question: q });
      return;
    }
  }

  function addHighlight(info, color, note) {
    clearSelection(); hideSelBar(); R.sel = null; R.selInfo = null;
    if (!R.book || !info) return;
    onSelBarClick._busy = false;
    mapHighlights();
    const h = {
      id: U.uid("hl"), chapter: info.chapter, start: info.start, end: info.end,
      text: info.text, color: color || "yellow", note: note || "", createdAt: Date.now(),
    };
    R.book.highlights.push(h);
    MR.store.persistBookDebounced(R.book);
    const pCont = $("readerContent");
    if (R.side === "paged" && R.content.chapters[R.chapter].kind !== "comic") {
      // 重新渲染保留当前页（偏移可能改变）
      const ratio = R.pageCount > 1 ? R.page / R.pageCount : 0;
      renderChapter(R.chapter, { pageRatio: ratio });
    } else {
      wrapRange($("readerScrollContent"), h.start, h.end, "hl", { color: h.color, hid: h.id, note: h.note });
    }
    MR.bridge.haptic();
    MR.ui.toast(note !== undefined && note ? "已划线并记笔记" : "已划线", "ok", 1300);
    function mapHighlights() { if (!R.book.highlights) R.book.highlights = []; }
  }

  function openHighlightSheet(hid) {
    const h = (R.book.highlights || []).find((x) => x.id === hid);
    if (!h) return;
    setUI(false);
    const html =
      '<div class="sunken" style="padding:12px 14px;border-radius:16px;font-family:var(--font-serif);font-size:14.5px;line-height:1.75;margin-bottom:12px">' + esc(h.text) + "</div>" +
      '<div class="opt-row"><div class="opt-val">划线颜色</div><div class="sunken" style="padding:8px 12px;border-radius:99px;display:flex;gap:12px;box-shadow:var(--sh-in-sm)">' +
      HL_COLORS.map((c) => '<button data-hlc="' + c.c + '" style="width:24px;height:24px;border-radius:50%;background:' + hlColorHex(c.c) + ';outline:' + (c.c === (h.color || "yellow") ? "2px solid var(--accent)" : "none") + ';outline-offset:2px"></button>').join("") +
      "</div></div>" +
      '<div style="margin:12px 0 4px;font-size:12.5px;color:var(--faint)">笔记</div>' +
      '<textarea class="input" id="hlNote" rows="3" placeholder="写下你的想法…" style="width:100%;margin-bottom:12px">' + esc(h.note || "") + "</textarea>" +
      '<div style="display:flex;gap:8px">' +
      '<button class="btn danger" id="hlDel" style="flex:1">' + MR.icon("trash") + "删除</button>" +
      '<button class="btn primary" id="hlSave" style="flex:2">保存</button></div>';
    let color = h.color || "yellow";
    const sheet = MR.ui.openSheet({
      title: "划线与笔记", sub: "第 " + (h.chapter + 1) + " 章", html,
      onMount: (body) => {
        body.addEventListener("click", async (e) => {
          const cb = e.target.closest("[data-hlc]");
          if (cb) {
            color = cb.dataset.hlc;
            body.querySelectorAll("[data-hlc]").forEach((b) => { b.style.outline = "none"; });
            cb.style.outline = "2px solid var(--accent)"; cb.style.outlineOffset = "2px";
            return;
          }
          if (e.target.closest("#hlSave")) {
            h.color = color;
            h.note = (body.querySelector("#hlNote").value || "").trim();
            MR.store.persistBookDebounced(R.book);
            sheet.close();
            refreshAfterHighlightChange();
            MR.ui.toast("已保存", "ok", 1200);
          } else if (e.target.closest("#hlDel")) {
            R.book.highlights = R.book.highlights.filter((x) => x.id !== h.id);
            MR.store.persistBookDebounced(R.book);
            sheet.close();
            refreshAfterHighlightChange();
            MR.ui.toast("已删除划线");
          }
        });
      },
    });
  }

  function hlColorHex(c) {
    return { yellow: "rgba(255,205,70,.85)", green: "rgba(96,196,140,.8)", blue: "rgba(100,156,240,.78)", pink: "rgba(240,130,176,.78)", purple: "rgba(168,130,240,.78)" }[c] || "rgba(255,205,70,.85)";
  }

  function refreshAfterHighlightChange() {
    if (!R.open) return;
    if (R.side === "paged" && R.content.chapters[R.chapter].kind !== "comic") {
      const ratio = R.pageCount > 1 ? R.page / R.pageCount : 0;
      renderChapter(R.chapter, { pageRatio: ratio });
    } else if (R.side === "memorial" && R.content.chapters[R.chapter].kind !== "comic") {
      const ratio = withinRatio();
      renderChapter(R.chapter, { memRatio: ratio, ratio: ratio, initial: false });
    } else {
      const el = elsScroll(); const top = el.scrollTop;
      fillContent(el.querySelector(".reader-content"), R.chapter);
      el.scrollTop = top;
    }
  }

  /* ============================ 目录 ============================ */
  function openToc() {
    if (!R.open) return;
    setUI(false);
    const chapters = R.content.chapters;
    const html = '<div class="toc-list">' + chapters.map((ch, i) =>
      '<button class="toc-item' + (ch.kind === "volume" ? " volume" : "") + (i === R.chapter ? " active" : "") + '" data-toc="' + i + '">' +
      '<span class="toc-no">' + (ch.kind === "volume" ? "" : String(i + 1).padStart(2, "0")) + "</span>" +
      '<span class="toc-t">' + esc(ch.title || ("第 " + (i + 1) + " 章")) + "</span>" +
      (i === R.chapter ? '<span class="toc-cur">当前</span>' : "") +
      "</button>").join("") + "</div>";
    const sheet = MR.ui.openSheet({
      title: "目录", sub: "共 " + chapters.length + " 章", flush: true, html,
      onMount: (body) => {
        body.addEventListener("click", (e) => {
          const item = e.target.closest("[data-toc]");
          if (!item) return;
          const idx = Number(item.dataset.toc);
          sheet.close();
          jumpToChapter(idx);
        });
        setTimeout(() => { const a = body.querySelector(".toc-item.active"); if (a && a.scrollIntoView) a.scrollIntoView({ block: "center" }); }, 60);
      },
    });
  }

  /* ============================ 进度面板 ============================ */
  function openProgress() {
    if (!R.open) return;
    setUI(false);
    const chapters = R.content.chapters;
    const frac = progressFraction();
    const remainChars = Math.max(0, R.totalChars - Math.round(frac * R.totalChars));
    const s = MR.store.state.stats;
    const bstat = (s.books && s.books[R.book.id]) || { seconds: 0 };
    const speed = bstat.seconds > 60 && bstat.words > 0 ? (bstat.words / bstat.seconds) : (460 / 60 * 0.6); // 字/秒
    const remainMin = Math.max(1, Math.round(remainChars / Math.max(1.2, speed) / 60));
    const html =
      '<div class="prog-big">' + Math.round(frac * 100) + "<small>%</small></div>" +
      '<div class="prog-sub">第 ' + (R.chapter + 1) + " / " + chapters.length + " 章 · 剩余约 " + remainMin + " 分钟</div>" +
      '<input type="range" class="prog-slider rng" id="progSlider" min="0" max="1000" value="' + Math.round(frac * 1000) + '">' +
      '<div class="srch-meta" id="progLabel" style="text-align:center;margin-bottom:12px">' + esc(chapters[R.chapter].title || "") + "</div>" +
      '<div class="prog-btns">' +
        '<button class="btn" data-pact="prev-ch">' + MR.icon("prev-ch") + "上一章</button>" +
        '<button class="btn" data-pact="next-ch">' + MR.icon("next-ch") + "下一章</button>" +
        '<button class="btn" data-pact="bookmark">' + MR.icon("bookmark") + "书签</button>" +
        '<button class="btn" data-pact="toc">' + MR.icon("list") + "目录</button>" +
      "</div>";
    const sheet = MR.ui.openSheet({
      title: "阅读进度", html,
      onMount: (body) => {
        const sl = body.querySelector("#progSlider"), lab = body.querySelector("#progLabel");
        sl.addEventListener("input", () => {
          const ci = Math.min(chapters.length - 1, Math.round((sl.value / 1000) * (chapters.length - 1)));
          lab.textContent = (ci + 1) + " · " + (chapters[ci].title || "");
        });
        sl.addEventListener("change", () => {
          const ci = Math.min(chapters.length - 1, Math.round((Number(sl.value) / 1000) * (chapters.length - 1)));
          sheet.close(); jumpToChapter(ci);
        });
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-pact]");
          if (!b) return;
          const act = b.dataset.pact;
          if (act === "prev-ch") { sheet.close(); prevChapter(); }
          else if (act === "next-ch") { sheet.close(); nextChapter(); }
          else if (act === "bookmark") { sheet.close(); toggleBookmark(); }
          else if (act === "toc") { sheet.close(); openToc(); }
        });
      },
    });
  }

  /* ============================ 搜索 ============================ */
  function openSearch(initialTerm) {
    if (!R.open) return;
    setUI(false);
    const html =
      '<div class="srch-input-row"><div class="search-box">' + MR.icon("search") +
      '<input id="rdSearchInput" type="search" placeholder="搜索全书内容…" value="' + esc(initialTerm || "") + '"></div></div>' +
      '<div class="srch-meta" id="rdSearchMeta">输入关键词，搜索全书</div><div id="rdSearchResults"></div>';
    let reqId = 0;
    const sheet = MR.ui.openSheet({
      title: "全书搜索", html,
      onMount: (body) => {
        const input = body.querySelector("#rdSearchInput"), meta = body.querySelector("#rdSearchMeta"), list = body.querySelector("#rdSearchResults");
        let timer = null;
        const run = () => {
          clearTimeout(timer);
          timer = setTimeout(() => doSearch(), 260);
        };
        const doSearch = () => {
          const term = (input.value || "").trim();
          const my = ++reqId;
          if (!term) { meta.textContent = "输入关键词，搜索全书"; list.innerHTML = ""; return; }
          if (term.length < 1) return;
          meta.textContent = "搜索中…";
          const hits = [];
          const lower = term.toLowerCase();
          const chapters = R.content.chapters;
          for (let i = 0; i < chapters.length && hits.length < 80; i++) {
            const text = MR.text.stripHtml(chapters[i].html || "").replace(/\s+/g, " ");
            const lt = text.toLowerCase();
            let from = 0;
            while (hits.length < 80) {
              const pos = lt.indexOf(lower, from);
              if (pos < 0) break;
              hits.push({ ci: i, pos, title: chapters[i].title || ("第 " + (i + 1) + " 章"), before: text.slice(Math.max(0, pos - 26), pos), match: text.slice(pos, pos + term.length), after: text.slice(pos + term.length, pos + term.length + 34) });
              from = pos + Math.max(1, term.length);
            }
          }
          if (my !== reqId) return;
          if (!hits.length) { meta.textContent = "没有找到「" + term + "」"; list.innerHTML = ""; return; }
          meta.textContent = "找到 " + hits.length + (hits.length >= 80 ? "+" : "") + " 处匹配";
          list.innerHTML = hits.map((h, k) =>
            '<button class="srch-hit" data-hit="' + k + '"><b>' + esc(h.title) + "</b><span>" + esc(h.before) + "<em>" + esc(h.match) + "</em>" + esc(h.after) + "</span></button>").join("");
          list._hits = hits;
        };
        input.addEventListener("input", run);
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(timer); doSearch(); } });
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-hit]");
          if (!b) return;
          const h = (list._hits || [])[Number(b.dataset.hit)];
          if (!h) return;
          sheet.close();
          setTimeout(() => jumpToChapter(h.ci, { term: (input.value || "").trim() }), 120);
        });
        if (initialTerm) setTimeout(() => { doSearch(); }, 60);
      },
    });
  }

  function wrapSearchMarks(container, term, occurrence) {
    if (!term) return null;
    const lower = term.toLowerCase();
    const full = container.textContent || "";
    const lt = full.toLowerCase();
    let pos = -1, idx = 0;
    let from = 0;
    const targetIndex = occurrence || 0;
    while (idx <= targetIndex) {
      pos = lt.indexOf(lower, from);
      if (pos < 0) return null;
      if (idx === targetIndex) break;
      idx++; from = pos + Math.max(1, term.length);
    }
    const mk = wrapRange(container, pos, pos + term.length, "srch", {});
    if (mk) {
      mk.dataset.srch = "1";
      R._searchMarks = (R._searchMarks || []).concat([mk]);
    }
    return mk;
  }
  function clearMarks() {
    (R._searchMarks || []).forEach((m) => { try { const p = m.parentNode; if (p && p.classList && p.classList.contains("reader-content")) p.removeChild(m); else if (p && p.classList && (p.classList.contains("ch-head") || p.classList.contains("reader-content"))) p.removeChild(m); } catch (e) {} });
    R._searchMarks = [];
  }
  function locateTerm(term) {
    const c = $("readerContent");
    const mk = wrapSearchMarks(c, term, 0);
    if (!mk) return;
    const r = mk.getClientRects()[0] || mk.getBoundingClientRect();
    const pageRect = $("readerPage").getBoundingClientRect();
    const left = pageRect.left + R.cfg.margin;
    let pg = Math.floor((r.left - left + 4) / R.cw);
    pg = Math.min(R.pageCount - 1, Math.max(0, pg));
    R.page = pg;
    showPage(false);
    setTimeout(() => { MK_cleanup(); }, 2600);
    function MK_cleanup() { /* 保留高亮直到下次渲染 */ }
  }
  function locateTermScroll(term, container) {
    const mk = wrapSearchMarks(container, term, 0);
    if (!mk) return;
    const el = elsScroll();
    if (R.side === "memorial") {
      const max = Math.max(0, el.scrollWidth - el.clientWidth);
      const er = el.getBoundingClientRect(), r = mk.getBoundingClientRect();
      const x = r.left - er.left + el.scrollLeft;
      el.scrollLeft = Math.max(0, Math.min(max, x - el.clientWidth * 0.4));
      R.scroll = el.scrollLeft;
      return;
    }
    const top = mk.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - el.clientHeight * 0.3;
    el.scrollTop = Math.max(0, top);
    R.scroll = el.scrollTop;
  }

  /* ============================ 更多操作 ============================ */
  async function openMore() {
    setUI(false);
    const auto = (Number(R.cfg.autoTurnSec) || 0) > 0;
    const picked = await MR.ui.actionSheet("更多", [
      { label: auto ? "关闭自动翻页" : "自动翻页", icon: "clock", hint: auto ? "当前每 " + R.cfg.autoTurnSec + " 秒" : "定时自动往后翻", value: "auto" },
      { label: "本书笔记", icon: "notes", hint: "书签与划线", value: "notes" },
      { label: "跳到开头", icon: "up", value: "top" },
      { label: "退出阅读", icon: "back", value: "exit" },
    ]);
    if (!picked) return;
    if (picked === "auto") {
      const sec = auto ? 0 : 20;
      updateCfg({ autoTurnSec: sec }, { noRelayout: true });
      startAutoTurn(); applyCfgToState();
      rdToast(sec ? "自动翻页：每 " + sec + " 秒" : "已关闭自动翻页");
    }
    else if (picked === "notes") { const bid = R.book ? R.book.id : ""; close(true).then(() => { if (MR.notes) MR.notes.openForBook(bid); }); }
    else if (picked === "top") { jumpToChapter(0, { noJumpBack: true }); }
    else if (picked === "exit") close();
  }

  /* ============================ 样式弹层 ============================ */
  function openStyleSheet(tab) {
    if (!R.open) return;
    setUI(false);
    let curTab = tab || "look";
    const html = '<div class="rd-style-tabs"><button data-stab="look">外观</button><button data-stab="type">版式</button><button data-stab="font">字体</button></div><div id="rdStyleBody"></div>' +
      '<div style="display:flex;gap:8px;margin-top:14px"><button class="btn" id="rdApplyAll" style="flex:1">应用到全部书籍</button><button class="btn primary" id="rdStyleDone" style="flex:1">完成</button></div>';
    const sheet = MR.ui.openSheet({
      title: "阅读样式", html,
      onMount: (body) => {
        const inner = body.querySelector("#rdStyleBody");
        const render = () => {
          body.querySelectorAll("[data-stab]").forEach((b) => b.classList.toggle("active", b.dataset.stab === curTab));
          if (curTab === "look") inner.innerHTML = lookHtml();
          else if (curTab === "type") inner.innerHTML = typeHtml();
          else inner.innerHTML = fontHtml();
          syncControls();
        };
        let applying = false;
        const syncControls = () => {
          const c = R.cfg, s = MR.store.state.settings;
          const setPill = (sel, isOn) => { const el = inner.querySelector(sel); if (el) el.classList.toggle("active", !!isOn); };
          inner.querySelectorAll(".mode-pill").forEach((p) => p.classList.toggle("active", p.dataset.mode === s.mode));
          inner.querySelectorAll(".theme-card").forEach((p) => p.classList.toggle("active", p.dataset.theme === s.theme));
          inner.querySelectorAll("[data-pmode]").forEach((p) => p.classList.toggle("active", p.dataset.pmode === c.pageMode));
                    inner.querySelectorAll("[data-convert]").forEach((p) => p.classList.toggle("active", (c.convert || "none") === p.dataset.convert));
          inner.querySelectorAll("[data-auto]").forEach((p) => p.classList.toggle("active", Number(p.dataset.auto) === Number(c.autoTurnSec)));
          inner.querySelectorAll("[data-font]").forEach((p) => p.classList.toggle("active", p.dataset.font === c.fontFamily));
          const setVal = (id, v) => { const el = inner.querySelector("#" + id); if (el) el.textContent = v; };
          const setRange = (id, v) => { const el = inner.querySelector("#" + id); if (el) el.value = String(v); };
          setVal("svFs", c.fontSize + "px"); setRange("rgFs", c.fontSize);
          setVal("svLh", Number(c.lineHeight).toFixed(2)); setRange("rgLh", c.lineHeight);
          setVal("svLs", Number(c.letterSpacing).toFixed(2) + "em"); setRange("rgLs", c.letterSpacing);
          setVal("svPs", Number(c.paragraphSpacing).toFixed(1) + "em"); setRange("rgPs", c.paragraphSpacing);
          setVal("svMg", c.margin + "px"); setRange("rgMg", c.margin);
          setVal("svBr", Math.round((c.brightness != null ? c.brightness : s.brightness) * 100) + "%"); setRange("rgBr", (c.brightness != null ? c.brightness : s.brightness));
          setVal("svBl", Math.round((c.blueLight != null ? c.blueLight : s.blueLight) * 100) + "%"); setRange("rgBl", (c.blueLight != null ? c.blueLight : s.blueLight));
          const jq = inner.querySelector("#swJustify"); if (jq) jq.checked = !!c.justify;
        };
        // 载入亮度、蓝光到 cfg（后续一起保存到书本 reading）
        R.cfg.brightness = Number(MR.store.state.settings.brightness);
        R.cfg.blueLight = Number(MR.store.state.settings.blueLight);
        render();

        body.addEventListener("click", (e) => {
          const tabBtn = e.target.closest("[data-stab]");
          if (tabBtn) { curTab = tabBtn.dataset.stab; render(); return; }
          if (e.target.closest("#rdStyleDone")) { sheet.close(); return; }
          if (e.target.closest("#rdApplyAll")) { applyAllBooks(); return; }
          const mp = e.target.closest(".mode-pill");
          if (mp) { setMode(mp.dataset.mode); syncControls(); return; }
          const tc = e.target.closest(".theme-card");
          if (tc) { setTheme(tc.dataset.theme); syncControls(); return; }
          const pm = e.target.closest("[data-pmode]");
          if (pm) { updateCfg({ pageMode: pm.dataset.pmode }); syncControls(); return; }
          const cv = e.target.closest("[data-convert]");
          if (cv) { updateCfg({ convert: cv.dataset.convert }); syncControls(); return; }
          const au = e.target.closest("[data-auto]");
          if (au) { updateCfg({ autoTurnSec: Number(au.dataset.auto) }, { noRelayout: true }); startAutoTurn(); syncControls(); return; }
          const ft = e.target.closest("[data-font]");
          if (ft) { updateCfg({ fontFamily: ft.dataset.font }); syncControls(); return; }
          const stp = e.target.closest("[data-step]");
          if (stp) {
            const dir = Number(stp.dataset.step);
            if (stp.dataset.for === "fs") updateCfg({ fontSize: clamp(R.cfg.fontSize + dir, 13, 34) });
            else if (stp.dataset.for === "lh") updateCfg({ lineHeight: clamp(round2(R.cfg.lineHeight + dir * 0.1), 1.2, 2.8) });
            else if (stp.dataset.for === "ls") updateCfg({ letterSpacing: clamp(round2(R.cfg.letterSpacing + dir * 0.02), -0.02, 0.2) });
            else if (stp.dataset.for === "ps") updateCfg({ paragraphSpacing: clamp(round1(R.cfg.paragraphSpacing + dir * 0.2), 0, 2.4) });
            else if (stp.dataset.for === "mg") updateCfg({ margin: clamp(R.cfg.margin + dir * 4, 8, 44) });
            syncControls(); return;
          }
          if (e.target.closest("#rdFontImport")) { importFont(); return; }
          const del = e.target.closest("[data-delfont]");
          if (del) { deleteFont(del.dataset.delfont); syncControls(); return; }
        });
        body.addEventListener("input", (e) => {
          const el = e.target;
          if (!el.id) return;
          const v = Number(el.value);
          if (el.id === "rgFs") { updateCfg({ fontSize: clamp(Math.round(v * 2) / 2, 13, 34) }); }
          else if (el.id === "rgLh") updateCfg({ lineHeight: round2(v) });
          else if (el.id === "rgLs") updateCfg({ letterSpacing: round2(v) });
          else if (el.id === "rgPs") updateCfg({ paragraphSpacing: round1(v) });
          else if (el.id === "rgMg") updateCfg({ margin: Math.round(v) });
          else if (el.id === "rgBr") updateCfg({ brightness: round2(v) }, { noRelayout: true });
          else if (el.id === "rgBl") updateCfg({ blueLight: round2(v) }, { noRelayout: true });
          syncControls();
        });
        body.addEventListener("change", (e) => {
          const el = e.target;
          if (el.id === "swJustify") { updateCfg({ justify: el.checked }); syncControls(); }
        });
      },
    });
  }

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }

  function lookHtml() {
    const s = MR.store.state.settings;
    return '<div class="mode-row">' + MODES.map((m) => '<button class="mode-pill" data-mode="' + m.k + '">' + MR.icon(m.ic) + m.name + "</button>").join("") + "</div>" +
      '<div class="theme-cards">' +
        '<button class="theme-card" data-theme="neu"><div class="theme-prev neu"><i></i><i></i><i></i></div><span>新拟态</span></button>' +
        '<button class="theme-card" data-theme="paper"><div class="theme-prev paper"><i></i><i></i><i></i></div><span>纸质</span></button>' +
        '<button class="theme-card" data-theme="minimal"><div class="theme-prev minimal"><i></i><i></i><i></i></div><span>极简</span></button>' +
      "</div>" +
      '<div class="stepper-row"><span>亮度</span><div class="bright-row" style="flex:1"><span id="svBr">100%</span><input type="range" class="rng" id="rgBr" min="0.3" max="1" step="0.02"></div></div>' +
      '<div class="stepper-row"><span>蓝光过滤</span><div class="bright-row" style="flex:1"><span id="svBl">0%</span><input type="range" class="rng" id="rgBl" min="0" max="1" step="0.02"></div></div>' +
      '<div class="sub-note" style="margin-top:6px">夜间与护眼模式只改变配色，不改变 App 布局。</div>';
  }

  function typeHtml() {
    return '<div class="sub-block" style="padding:0;margin:0;box-shadow:none;background:transparent">' +
      '<div style="font-size:12.5px;color:var(--faint);margin:2px 0 8px">翻页方式</div>' +
      '<div class="opt-grid" style="margin-bottom:10px">' +
        '<button class="opt-pill" data-pmode="paged">' + "左右翻页" + '</button>' +
        '<button class="opt-pill" data-pmode="scroll">上下滚动</button>' +
        '<button class="opt-pill" data-pmode="memorial">奏折</button>' +
      "</div>" +
      '<div style="font-size:12.5px;color:var(--faint);margin:2px 0 8px">简繁转换（只影响显示，不改原书）</div>' +
      '<div class="opt-grid" style="margin-bottom:10px">' +
        '<button class="opt-pill" data-convert="none">原文</button>' +
        '<button class="opt-pill" data-convert="s2t">简→繁</button>' +
        '<button class="opt-pill" data-convert="t2s">繁→简</button>' +
      "</div>" +
      '<div class="stepper-row"><span>字号</span><div class="stepper"><button data-step="-1" data-for="fs">−</button><b id="svFs">19px</b><button data-step="1" data-for="fs">＋</button></div></div>' +
      '<div class="stepper-row"><span>行距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" id="rgLh" min="1.2" max="2.8" step="0.05"><b id="svLh" style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)">1.85</b></div></div>' +
      '<div class="stepper-row"><span>字距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" id="rgLs" min="-0.02" max="0.2" step="0.01"><b id="svLs" style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)">.02</b></div></div>' +
      '<div class="stepper-row"><span>段距</span><div class="bright-row" style="flex:1"><input type="range" class="rng" id="rgPs" min="0" max="2.4" step="0.1"><b id="svPs" style="width:44px;text-align:right;font-size:12.5px;color:var(--ink-2)">1.0</b></div></div>' +
      '<div class="stepper-row"><span>页边距</span><div class="stepper"><button data-step="-1" data-for="mg">−</button><b id="svMg">22px</b><button data-step="1" data-for="mg">＋</button></div></div>' +
      '<div class="opt-row"><span>两端对齐</span><label class="switch"><input type="checkbox" id="swJustify"><i></i></label></div>' +
      '<div style="font-size:12.5px;color:var(--faint);margin:12px 0 8px">自动翻页（离线自动往后翻）</div>' +
      '<div class="opt-grid">' + AUTO_TURNS.map((n) => '<button class="opt-pill" data-auto="' + n + '">' + (n ? n + " 秒" : "关闭") + "</button>").join("") + "</div>" +
      "</div>";
  }

  function fontHtml() {
    const fonts = MR.store.state.fonts || [];
    const cur = R.cfg.fontFamily || "serif";
    return '<div class="font-list">' +
      FONTS.map((f) => '<button class="font-item' + (cur === f.k ? " active" : "") + '" data-font="' + f.k + '"><div class="font-prev" style="font-family:' + MR.store.fontStack(f.k) + '">文墨悦读</div><div class="font-info"><b>' + f.name + "</b><small>" + (f.k === "serif" ? "内置 · 思源宋体 SemiBold" : f.k === "canger" ? "内置 · 仓耳今楷 04" : f.k === "fzxbs" ? "内置 · 方正小标宋" : "内置 · MiSans") + '</small></div><span class="rd-check">' + MR.icon("check") + "</span></button>").join("") +
      fonts.map((f) => '<div class="font-item' + (cur === "custom:" + f.name ? " active" : "") + '" data-font="custom:' + esc(f.name) + '"><div class="font-prev" style="font-family:' + esc(f.name) + ',serif">文墨悦读</div><div class="font-info"><b>' + esc(f.name) + "</b><small>已导入 · " + U.fmtSize(f.size || 0) + '</small></div><span class="rd-check">' + MR.icon("check") + '</span><button class="icon-btn sm plain" data-delfont="' + esc(f.name) + '" aria-label="删除字体">' + MR.icon("trash") + "</button></div>").join("") +
      "</div>" +
      '<button class="btn block" id="rdFontImport" style="margin-top:10px">' + MR.icon("upload") + "导入字体文件（TTF / OTF / WOFF2）</button>";
  }

  async function importFont() {
    const input = $("fontPick");
    input.value = "";
    const picked = await new Promise((resolve) => {
      const onChange = () => { input.removeEventListener("change", onChange); resolve(input.files && input.files[0] || null); };
      input.addEventListener("change", onChange);
      input.click();
      setTimeout(() => { input.removeEventListener("change", onChange); resolve(input.files && input.files[0] || null); }, 120000);
    });
    if (!picked) return;
    try {
      const buf = await picked.arrayBuffer();
      const name = picked.name.replace(/\.[^.]+$/, "");
      if (buf.byteLength > 20 * 1024 * 1024) throw new Error("字体文件过大（>20MB）");
      const familyName = await registerFontBuffer(name, buf);
      const meta = { id: U.uid("ft"), name: familyName, family: "custom:" + familyName, size: buf.byteLength, addedAt: Date.now() };
      MR.store.state.fonts.push(meta);
      await MR.db.put("fonts", { id: meta.id, name: familyName, data: buf, addedAt: meta.addedAt });
      MR.ui.toast("字体已导入：" + familyName, "ok");
      // 刷新字体列表
      const body = document.querySelector("#sheetRoot .sheet.show .sheet-body");
      if (body) { const cur = body.querySelector("[data-stab].active"); if (cur) cur.click(); }
    } catch (err) {
      console.error(err);
      MR.ui.toast("字体导入失败：" + (err && err.message || err), "err");
    }
  }

  async function registerFontBuffer(name, buf) {
    let family = name;
    try {
      const ff = new FontFace(family, buf);
      const loaded = await ff.load();
      document.fonts.add(loaded);
      if (!document.fonts.check('16px "' + family + '"')) {
        family = name + "_" + Math.random().toString(36).slice(2, 6);
        const ff2 = new FontFace(family, buf); document.fonts.add(await ff2.load());
      }
    } catch (e) {
      family = name;
      try { const ff = new FontFace(family, buf); document.fonts.add(await ff.load()); } catch (e2) {}
    }
    if (!MR.store.state.fontBlobs) MR.store.state.fontBlobs = {};
    MR.store.state.fontBlobs[family] = buf;
    return family;
  }

  function deleteFont(name) {
    const state = MR.store.state;
    state.fonts = state.fonts.filter((f) => f.name !== name);
    const meta = state.fonts.find((f) => f.name === name);
    MR.db.getAll("fonts").then((all) => { (all || []).forEach((f) => { if (f.name === name) MR.db.del("fonts", f.id); }); }).catch(() => {});
    if (R.cfg && R.cfg.fontFamily === "custom:" + name) updateCfg({ fontFamily: "serif" });
    MR.ui.toast("已移除字体");
    const body = document.querySelector("#sheetRoot .sheet.show .sheet-body");
    if (body) { const cur = body.querySelector("[data-stab].active"); if (cur) cur.click(); }
  }

  function applyAllBooks() {
    const state = MR.store.state;
    const s = state.settings;
    Object.assign(s, {
      fontFamily: R.cfg.fontFamily, fontSize: R.cfg.fontSize, lineHeight: R.cfg.lineHeight, letterSpacing: R.cfg.letterSpacing,
      margin: R.cfg.margin, paragraphSpacing: R.cfg.paragraphSpacing, justify: R.cfg.justify, pageMode: R.cfg.pageMode,
      convert: R.cfg.convert,
      autoTurnSec: R.cfg.autoTurnSec, brightness: R.cfg.brightness, blueLight: R.cfg.blueLight,
    });
    MR.store.saveSettings();
    state.library.forEach((b) => {
      if (b.id === R.book.id) return;
      b.reading = Object.assign({}, b.reading, {
        fontFamily: s.fontFamily, fontSize: s.fontSize, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing,
        margin: s.margin, paragraphSpacing: s.paragraphSpacing, justify: s.justify, pageMode: s.pageMode, convert: s.convert, autoTurnSec: s.autoTurnSec,
      });
      MR.store.persistBookDebounced(b);
    });
    MR.ui.toast("已应用到全部书籍", "ok");
  }

  /* ============================ 生命周期钩子 ============================ */
  function onPause() { flushStats(true); saveProgress(true); }
  function onResume() { R.lastTick = Date.now(); applyPalette(); }

  function back() {
    if (!R.open) return false;
    if (!$("rdSelBar").hidden) { clearSelection(); R.sel = null; R.selInfo = null; hideSelBar(); return true; }
    if (MR.ui.anySheetOpen()) { MR.ui.closeAllSheets(); return true; }
    if (R.ui) { setUI(false); return true; }
    close();
    return true;
  }

  MR.reader = {
    open, close, back, toggleUI, setUI, onPause, onResume, relayout, openToc, openStyleSheet, openSearch, openProgress,
    isOpen: () => R.open,
    current: () => ({ book: R.book, chapter: R.chapter }),
    registerFontBuffer,
    _R: R,
  };
  return MR.reader;
})();