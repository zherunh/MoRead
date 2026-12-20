window.MR = window.MR || {};

/* 书架：搜索、继续阅读、RSS 报纸横条、筛选、排序、网格/列表、封面卡片、导入、长按操作 */
MR.library = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;

  const ui = { filter: "all", query: "", root: null };

  const FILTERS = [
    { k: "all", name: "全部" }, { k: "reading", name: "在读" }, { k: "unread", name: "未读" },
    { k: "finished", name: "读完" }, { k: "favorite", name: "收藏" },
  ];
  const SORTS = [
    { k: "recent", name: "最近阅读" }, { k: "added", name: "添加时间" }, { k: "title", name: "书名" },
    { k: "progress", name: "阅读进度" }, { k: "author", name: "作者" },
  ];

  function progressOf(b) { return Math.min(100, Math.max(0, Number(b.progress && b.progress.percent) || 0)); }
  function isUnread(b) { return !b.lastReadAt && progressOf(b) <= 0; }
  function matchesFilter(b, f) {
    if (f === "reading") return !isUnread(b) && !b.finished && progressOf(b) < 100;
    if (f === "unread") return isUnread(b);
    if (f === "finished") return !!b.finished || progressOf(b) >= 100;
    if (f === "favorite") return !!b.favorite;
    return true;
  }
  function sortList(list) {
    const sort = state().settings.libSort || "recent";
    const arr = list.slice();
    if (sort === "added") arr.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    else if (sort === "title") arr.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "zh-CN"));
    else if (sort === "author") arr.sort((a, b) => String(a.author || "").localeCompare(String(b.author || ""), "zh-CN"));
    else if (sort === "progress") arr.sort((a, b) => progressOf(b) - progressOf(a));
    else arr.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
    return arr;
  }
  function filtered() {
    const q = ui.query.trim().toLowerCase();
    return state().library.filter((b) => {
      if (!matchesFilter(b, ui.filter)) return false;
      if (!q) return true;
      return String(b.title || "").toLowerCase().includes(q) || String(b.author || "").toLowerCase().includes(q) || (b.category || "").toLowerCase().includes(q);
    });
  }

  /* ---------------- 封面 ---------------- */
  function coverHtml(book) {
    const url = state().coverUrls[book.id];
    if (url) return '<img src="' + url + '" alt="" draggable="false">';
    const p = U.coverPalette(book);
    return '<div class="cv" style="--cv1:' + p.c1 + ';--cv2:' + p.c2 + ';--cv-ink:' + p.ink + '">' +
      '<div class="cv-top"><span>MOREAD</span><span>' + esc(book.format || "") + "</span></div>" +
      '<div class="cv-line"></div><div class="cv-orn"></div>' +
      '<div class="cv-title"><span>' + esc(book.title || "未命名") + "</span></div>" +
      '<div class="cv-author">' + esc(book.author || "佚名") + "</div>" +
      "</div>";
  }

  function bookCardHtml(book, view) {
    const pct = progressOf(book);
    const showPct = book.lastReadAt || pct > 0 || book.finished;
    const badges =
      (book.finished || pct >= 100 ? '<span class="cv-done">读毕</span>' : (book.favorite ? '<span class="cv-fav">' + MR.icon("starFill") + "</span>" : "")) +
      (pct > 0 && !book.finished && pct < 100 ? '<div class="cv-prog"><i style="width:' + pct + '%"></i></div>' : "");
    return '<div class="book-card" data-bid="' + esc(book.id) + '">' +
      '<div class="book-cover">' + coverHtml(book) + badges + "</div>" +
      '<div class="book-info">' +
        '<div class="book-title">' + esc(book.title || "未命名") + "</div>" +
        '<div class="book-author">' + esc(book.author || "佚名") + "</div>" +
        (view === "list" ? '<div class="book-pct">' + (showPct ? "已读 " + Math.round(pct) + "%" : (book.format || "") + " · " + (book.chapterCount || 0) + " 章") + "</div>" : "") +
      "</div>" +
      '<button class="book-more-btn" data-more="' + esc(book.id) + '" aria-label="更多操作">' + MR.icon("more") + "</button>" +
    "</div>";
  }

  /* ---------------- 主渲染 ---------------- */
  function render(root) {
    ui.root = root;
    const s = state();
    const view = s.settings.libView === "list" ? "list" : "grid";
    const books = sortList(filtered());
    const total = s.library.length;
    const cont = continueBook();

    let html = "";
    // 搜索行
    html += '<div class="lib-search-row">' +
      '<div class="search-box">' + MR.icon("search") +
        '<input id="libSearch" type="search" placeholder="搜索书名、作者、分类" value="' + esc(ui.query) + '" autocomplete="off">' +
        (ui.query ? '<button class="clear" id="libSearchClear" aria-label="清空">' + MR.icon("close") + "</button>" : "") +
      "</div>" +
      '<button class="icon-btn" id="libRssBtn" aria-label="RSS 报纸">' + MR.icon("rss") + "</button>" +
    "</div>";

    // 继续阅读
    if (cont) {
      const pct = progressOf(cont);
      const chTitle = (cont.progress && cont.progress.chapterTitle) || "";
      html += '<div class="cont-card" id="libContinue" data-bid="' + esc(cont.id) + '">' +
        '<div class="cont-cover">' + coverHtml(cont) + "</div>" +
        '<div class="cont-info">' +
          '<div class="cont-eyebrow">继续阅读 · CONTINUE</div>' +
          '<div class="cont-title">' + esc(cont.title) + "</div>" +
          '<div class="cont-meta">' + esc(cont.author || "佚名") + (chTitle ? " · " + esc(chTitle) : "") + "</div>" +
          '<div class="cont-bar"><i style="width:' + Math.max(3, pct) + '%"></i></div>' +
          '<div class="cont-foot">' +
            '<div class="cont-pct"><b>' + Math.round(pct) + "</b>% · " + (U.fmtAgo(cont.lastReadAt) || "上次阅读") + "</div>" +
            '<span class="cont-go">继续' + MR.icon("right") + "</span>" +
          "</div>" +
        "</div>" +
      "</div>";
    }

    // 作者推荐（异步填充，books/ 下的 EPUB 兜底书源）
    html += '<div id="libRecMount"></div>';

    // RSS 报纸
    const feeds = s.settings.rssFeeds || [];
    if (feeds.length) {
      html += '<div class="lib-section-head"><h3>' + MR.icon("rss") + "我的报纸</h3>" +
        '<button class="btn sm ghost" id="libRssManage">管理</button></div>' +
        '<div class="rss-strip" id="libRssStrip">' + feeds.map((f) => {
          let unread = 0;
          try { unread = MR.rss ? MR.rss.unreadCount(f.id) : 0; } catch (e) {}
          return '<button class="rss-card" data-feed="' + esc(f.id) + '">' +
            '<span class="rss-badge">' + MR.icon("rss") + "</span>" +
            "<b>" + esc(f.title || "未命名订阅") + "</b>" +
            "<small>" + esc((MR.rss && MR.rss.statusText(f.id)) || "点击查看最新文章") + "</small>" +
            (unread > 0 ? '<span class="rss-dot">' + (unread > 99 ? "99+" : unread) + "</span>" : "") +
          "</button>";
        }).join("") + "</div>";
    } else {
      html += '<button class="card" id="libRssEmpty" style="width:100%;display:flex;align-items:center;gap:12px;padding:13px 15px;margin-bottom:14px;text-align:left">' +
        '<span class="rss-badge" style="width:36px;height:36px;border-radius:12px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;flex:none">' + MR.icon("rss") + "</span>" +
        '<span style="flex:1;min-width:0"><b style="display:block;font-size:13.5px;font-weight:500;color:var(--ink)">RSS 报纸</b><small style="display:block;font-size:11.5px;color:var(--faint);margin-top:2px">订阅你喜欢的网站与博客，像翻报纸一样阅读</small></span>' +
        MR.icon("right") + "</button>";
    }

    // 筛选 chips + 列表区域
    html += '<div id="libListArea"></div>';

    // FAB
    html += '<button class="fab" id="libFab" aria-label="导入书籍">' + MR.icon("plus") + "</button>";

    root.innerHTML = html;

    // 筛选与书籍列表独立渲染，输入时不闪烁
    renderListArea();

    // 作者推荐挂载
    if (MR.recommend && MR.recommend.mount) MR.recommend.mount(root);

    // 事件
    const q = root.querySelector("#libSearch");
    let composing = false;
    q.addEventListener("compositionstart", () => { composing = true; });
    q.addEventListener("compositionend", () => { composing = false; onQuery(); });
    q.addEventListener("input", () => { if (!composing) onQuery(); });
    function onQuery() {
      ui.query = q.value || "";
      const clearBtn = root.querySelector("#libSearchClear");
      if (ui.query && !clearBtn) {
        const b = document.createElement("button");
        b.className = "clear"; b.id = "libSearchClear"; b.innerHTML = MR.icon("close");
        q.parentNode.appendChild(b);
      } else if (!ui.query && clearBtn) clearBtn.remove();
      renderListArea();
    }
    if (!root.__libBound) {
      root.__libBound = true;
      root.addEventListener("click", onClick);
      bindLongPress(root);
    }
    root.querySelector("#libRssBtn").addEventListener("click", () => { if (MR.rss) MR.rss.openManager(); });
    const rm = root.querySelector("#libRssManage");
    if (rm) rm.addEventListener("click", () => { if (MR.rss) MR.rss.openManager(); });
    const re = root.querySelector("#libRssEmpty");
    if (re) re.addEventListener("click", () => { if (MR.rss) MR.rss.openManager(); });
    root.querySelector("#libFab").addEventListener("click", openImport);
    const contEl = root.querySelector("#libContinue");
    if (contEl) contEl.addEventListener("click", () => { MR.bridge.haptic(); MR.reader.open(contEl.dataset.bid); });
  }

  function renderListArea() {
    const root = ui.root;
    if (!root || !document.body.contains(root)) return;
    const area = root.querySelector("#libListArea");
    if (!area) return;
    const s = state();
    const view = s.settings.libView === "list" ? "list" : "grid";
    const all = s.library;
    // 计数
    const counts = {};
    FILTERS.forEach((f) => { counts[f.k] = all.filter((b) => matchesFilter(b, f.k)).length; });
    const books = sortList(filtered());
    let html = "";
    html += '<div class="chip-row" id="libChips">' + FILTERS.map((f) =>
      '<button class="chip' + (ui.filter === f.k ? " active" : "") + '" data-filter="' + f.k + '">' + f.name + "<b>" + counts[f.k] + "</b></button>").join("") + "</div>";
    html += '<div class="lib-bar">' +
      '<span class="lib-count">' + (ui.query ? "找到 " + books.length + " 本" : "共 " + all.length + " 本") + "</span>" +
      '<div class="lib-bar-r">' +
        '<span class="pill-select"><span id="libSortLabel">' + (SORTS.find((x) => x.k === (s.settings.libSort || "recent")) || SORTS[0]).name + "</span>" + MR.icon("down") +
          '<select id="libSort" aria-label="排序">' + SORTS.map((x) => '<option value="' + x.k + '"' + ((s.settings.libSort || "recent") === x.k ? " selected" : "") + ">" + x.name + "</option>").join("") + "</select></span>" +
        '<button class="icon-btn sm' + (view === "grid" ? " active" : "") + '" data-lview="grid" aria-label="网格视图">' + MR.icon("list") + "</button>" +
        '<button class="icon-btn sm' + (view === "list" ? " active" : "") + '" data-lview="list" aria-label="列表视图">' + MR.icon("more") + "</button>" +
      "</div>" +
    "</div>";

    if (!all.length) {
      html += '<div class="empty"><div class="empty-ico">' + MR.icon("library") + "</div>" +
        "<h3>书架还是空的</h3><p>把你手上的 EPUB、TXT、Markdown、FB2、HTML 或漫画 CBZ 导入进来，随时随地开始阅读。</p>" +
        '<button class="btn primary" id="libEmptyImport">' + MR.icon("upload") + "导入书籍</button></div>";
    } else if (!books.length && ui.query) {
      html += '<div class="empty"><div class="empty-ico">' + MR.icon("search") + "</div><h3>没有找到匹配的书</h3><p>换个关键词试试，或者清空搜索。</p></div>";
    } else if (!books.length) {
      html += '<div class="empty"><div class="empty-ico">' + MR.icon("bookSmall") + "</div><h3>这里暂时没有书</h3><p>试试切换到其他分类，或导入新书。</p></div>";
    } else {
      html += '<div class="books ' + view + '" id="libBooks">' + books.map((b) => bookCardHtml(b, view)).join("") + "</div>";
    }
    area.innerHTML = html;

    const sortSel = area.querySelector("#libSort");
    if (sortSel) sortSel.addEventListener("change", () => {
      const s2 = state();
      s2.settings.libSort = sortSel.value;
      MR.store.saveSettings();
      renderListArea();
    });
    area.querySelectorAll("[data-lview]").forEach((b) => b.addEventListener("click", () => {
      const s2 = state();
      if (s2.settings.libView === b.dataset.lview) return;
      s2.settings.libView = b.dataset.lview;
      MR.store.saveSettings();
      renderListArea();
    }));
    area.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => {
      ui.filter = b.dataset.filter;
      MR.bridge.haptic();
      renderListArea();
    }));
    const ei = area.querySelector("#libEmptyImport");
    if (ei) ei.addEventListener("click", openImport);
    bindLongPress(area.querySelector("#libBooks") || area);
  }

  function continueBook() {
    const list = state().library.filter((b) => b.lastReadAt > 0 && !b.finished && progressOf(b) < 100);
    if (!list.length) return null;
    list.sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
    return list[0];
  }

  /* ---------------- 事件 ---------------- */
  function findBook(id) { return state().library.find((b) => b.id === id); }

  function onClick(e) {
    const more = e.target.closest("[data-more]");
    if (more) { e.stopPropagation(); MR.bridge.haptic(); openBookActions(more.dataset.more); return; }
    if (e.target.closest("#libContinue, #libFab, .chip, .pill-select, [data-lview], #libSearchClear, #libEmptyImport")) return;
    const feed = e.target.closest("[data-feed]");
    if (feed) { MR.bridge.haptic(); if (MR.rss) MR.rss.openFeed(feed.dataset.feed); return; }
    const card = e.target.closest(".book-card");
    if (card) {
      if (suppressClick) { suppressClick = false; return; }
      MR.bridge.haptic();
      MR.reader.open(card.dataset.bid);
      return;
    }
  }

  let suppressClick = false;
  function bindLongPress(scope) {
    if (!scope) return;
    scope.addEventListener("touchstart", (e) => {
      const card = e.target.closest(".book-card, .cont-card");
      if (!card || e.target.closest(".book-more-btn")) return;
      const sx = e.touches[0].clientX, sy = e.touches[0].clientY;
      longTimer = setTimeout(() => {
        longTimer = null;
        suppressClick = true;
        MR.bridge.haptic();
        if (card.classList.contains("cont-card")) MR.reader.open(card.dataset.bid);
        else openBookActions(card.dataset.bid);
        setTimeout(() => { suppressClick = false; }, 900);
      }, 460);
      const cancel = (ev) => {
        if (ev.type === "touchmove" && ev.touches && (Math.abs(ev.touches[0].clientX - sx) > 10 || Math.abs(ev.touches[0].clientY - sy) > 10)) clearLong();
      };
      const clearLong = () => { if (longTimer) { clearTimeout(longTimer); longTimer = null; } scope.removeEventListener("touchmove", cancel); scope.removeEventListener("touchend", clearLong); scope.removeEventListener("touchcancel", clearLong); };
      scope.addEventListener("touchmove", cancel, { passive: true });
      scope.addEventListener("touchend", clearLong);
      scope.addEventListener("touchcancel", clearLong);
    }, { passive: true });
    scope.addEventListener("contextmenu", (e) => {
      const card = e.target.closest(".book-card");
      if (card) { e.preventDefault(); openBookActions(card.dataset.bid); }
    });
  }
  let longTimer = null;

  /* ---------------- 导入 ---------------- */
  function openImport() {
    const input = document.getElementById("filePick");
    if (!input) return;
    // iOS / iPadOS Safari 不会为 display:none 的 file input 弹出文件选择器：
    // 保持 input 在视口内存在（用 .file-pick 透明隐藏），并同步触发 click。
    input.removeAttribute("hidden");
    input.classList.add("file-pick");
    input.setAttribute("aria-hidden", "true");
    input.tabIndex = -1;
    if (!input.parentNode) document.body.appendChild(input);
    try { input.value = ""; } catch (e) {}
    input.setAttribute("accept", ".epub,.txt,.md,.markdown,.fb2,.html,.htm,.xhtml,.cbz,.zip,application/epub+zip,text/plain,application/zip");
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      try { input.value = ""; } catch (e) {}
      if (!files.length) return;
      await MR.importer.importFiles(files, {
        onDone: async () => {
          await ensureCoverUrls();
          refresh();
        },
      });
    };
    input.click();
  }

  async function ensureCoverUrls() {
    const s = state();
    try {
      const covers = await MR.db.getAll("covers");
      (covers || []).forEach((c) => {
        if (!c || !c.id || !c.blob) return;
        if (!s.coverUrls[c.id]) {
          try { s.coverUrls[c.id] = URL.createObjectURL(c.blob); } catch (e) {}
        }
      });
    } catch (e) {}
  }

  /* ---------------- 操作表 ---------------- */
  function openBookActions(id) {
    const book = findBook(id);
    if (!book) return;
    const pct = progressOf(book);
    const hasProgress = pct > 0 || book.lastReadAt;
    MR.ui.actionSheet(book.title || "书籍操作", [
      { label: hasProgress ? "继续阅读" : "开始阅读", icon: "read", value: "open" },
      { label: book.favorite ? "取消收藏" : "收藏", icon: book.favorite ? "starFill" : "star", value: "fav" },
      { label: book.finished ? "标为未读完" : "标为已读完", icon: "check", value: "finish" },
      { label: "设置分类", icon: "tag", hint: book.category || "未分类", value: "cat" },
      { label: "书籍详情", icon: "info", value: "info" },
      { label: "删除书籍", icon: "trash", danger: true, value: "del" },
    ]).then(async (act) => {
      if (!act) return;
      if (act === "open") { MR.reader.open(book.id); return; }
      if (act === "fav") {
        book.favorite = !book.favorite; book.updatedAt = Date.now();
        MR.store.persistBook(book); MR.ui.toast(book.favorite ? "已收藏" : "已取消收藏", "ok", 1200); refresh();
      } else if (act === "finish") {
        book.finished = !book.finished;
        if (book.finished) book.progress.percent = 100;
        else if (pct >= 100) book.progress.percent = 99;
        MR.store.persistBook(book); MR.ui.toast(book.finished ? "已标为读完" : "已标为未读完", "ok", 1200); refresh();
      } else if (act === "cat") {
        const cur = book.category || "";
        const cats = MR.store.state.settings.categories || [];
        const val = await MR.ui.prompt("设置分类", cur, { message: "输入分类名，留空表示未分类" + (cats.length ? "。已有：" + cats.slice(0, 6).join("、") : ""), placeholder: "例如：小说、技术、收藏", okText: "保存" });
        if (val === null) return;
        const c = String(val).trim();
        book.category = c;
        if (c && !cats.includes(c)) { cats.push(c); MR.store.state.settings.categories = cats; MR.store.saveSettings(); }
        MR.store.persistBook(book); MR.ui.toast(c ? "已归入「" + c + "」" : "已清除分类", "ok", 1200); refresh();
      } else if (act === "info") {
        openBookDetail(book);
      } else if (act === "del") {
        const ok = await MR.ui.confirm("删除这本书？", "《" + book.title + "》的正文、书签与划线笔记将一并删除，无法恢复。", { okText: "删除", danger: true });
        if (!ok) return;
        await deleteBook(book);
      }
    });
  }

  function openBookDetail(book) {
    const rows = [
      ["书名", book.title || "未命名"],
      ["作者", book.author || "佚名"],
      ["格式", book.format || "—"],
      ["章节", (book.chapterCount || 0) + " 章"],
      ["字数", U.fmtWords(book.wordCount || 0)],
      ["阅读进度", Math.round(progressOf(book)) + "%" + (book.progress && book.progress.chapterTitle ? " · " + book.progress.chapterTitle : "")],
      ["书签", (book.bookmarks || []).length + " 个"],
      ["划线笔记", (book.highlights || []).length + " 条"],
      ["分类", book.category || "未分类"],
      ["收藏", book.favorite ? "是" : "否"],
      ["导入时间", U.fmtDate(book.addedAt, true)],
      ["最近阅读", book.lastReadAt ? U.fmtDate(book.lastReadAt, true) : "尚未阅读"],
      ["文件大小", U.fmtSize(book.size || 0)],
      ["源文件", book.sourceName || "—"],
    ];
    const html = '<div class="set-card" style="box-shadow:none;background:transparent;padding:0">' + rows.map(([k, v]) =>
      '<div class="set-row" style="padding:10px 2px"><div class="set-text"><b style="font-weight:400;color:var(--ink-2);font-size:13px">' + esc(k) + "</b></div><div class=\"set-val\" style=\"font-size:13px;max-width:62%;overflow-wrap:anywhere\">" + esc(String(v)) + "</div></div>").join("") + "</div>";
    MR.ui.openSheet({ title: "书籍详情", html });
  }

  async function deleteBook(book) {
    const s = state();
    try { await MR.db.delBook(book.id); } catch (e) {}
    if (s.coverUrls[book.id]) { try { URL.revokeObjectURL(s.coverUrls[book.id]); } catch (e) {} delete s.coverUrls[book.id]; }
    s.library = s.library.filter((b) => b.id !== book.id);
    if (s.stats && s.stats.books) { delete s.stats.books[book.id]; MR.store.persistStats(); }
    if (s.settings.lastBook === book.id) { s.settings.lastBook = ""; MR.store.saveSettings(); }
    MR.ui.toast("已删除《" + book.title + "》");
    refresh();
  }

  function refresh() {
    const view = document.getElementById("view");
    if (view && ui.root === view && state().view === "library") render(view);
  }

  function openForBook(bookId) {
    const book = findBook(bookId);
    if (book) openBookActions(bookId);
  }

  MR.library = { render, refresh, openImport, openBookActions, ensureCoverUrls, coverHtml, progressOf, openForBook };
  return MR.library;
})();