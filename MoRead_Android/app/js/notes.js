window.MR = window.MR || {};

/* 笔记：聚合全库书签与划线笔记 */
MR.notes = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;

  const ui = { tab: "all", query: "", bookId: "", root: null, bound: false };
  const TABS = [{ k: "all", name: "全部" }, { k: "bookmark", name: "书签" }, { k: "highlight", name: "划线笔记" }];

  function collect() {
    const items = [];
    state().library.forEach((book) => {
      if (ui.bookId && book.id !== ui.bookId) return;
      (book.bookmarks || []).forEach((b) => items.push({ type: "bookmark", book, data: b, ts: b.createdAt || 0 }));
      (book.highlights || []).forEach((h) => items.push({ type: "highlight", book, data: h, ts: h.createdAt || 0 }));
    });
    items.sort((a, b) => b.ts - a.ts);
    return items;
  }
  function filtered(items) {
    const q = ui.query.trim().toLowerCase();
    return items.filter((it) => {
      if (ui.tab !== "all" && it.type !== ui.tab) return false;
      if (it.type === "bookmark" && ui.tab === "highlight") return false;
      if (!q) return true;
      const hay = [it.book.title, it.book.author, it.data.text, it.data.excerpt, it.data.note].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }

  function chapterName(book, ch) {
    if (book.progress && book.progress.chapter === ch && book.progress.chapterTitle) return book.progress.chapterTitle;
    return "第 " + ((Number(ch) || 0) + 1) + " 章";
  }

  function cardHtml(it) {
    const book = it.book, d = it.data;
    const isBm = it.type === "bookmark";
    const quote = isBm ? (d.excerpt || "书签") : (d.text || "");
    const colorTag = isBm ? "" : '<span class="tag">' + ({ yellow: "琥珀", green: "青绿", blue: "天蓝", pink: "樱粉", purple: "藤紫" }[d.color] || "琥珀") + "</span>";
    return '<div class="note-card" data-bid="' + esc(book.id) + '" data-nid="' + esc(d.id) + '" data-ntype="' + (isBm ? "bookmark" : "highlight") + '">' +
      '<div class="nc-top">' +
        '<span class="nc-type ' + (isBm ? "bookmark" : "note") + '">' + MR.icon(isBm ? "bookmark" : "edit") + (isBm ? "书签" : (d.note ? "笔记" : "划线")) + "</span>" +
        '<span class="nc-book">《' + esc(book.title) + "》</span>" +
      "</div>" +
      '<div class="nc-quote">' + esc(quote) + "</div>" +
      (d.note ? '<div class="nc-note">' + esc(d.note) + "</div>" : "") +
      '<div class="nc-chapter">' + esc(chapterName(book, d.chapter)) + (isBm && d.percent ? " · " + Math.round(d.percent) + "%" : "") + "</div>" +
      '<div class="nc-foot">' +
        '<span class="nc-date">' + U.fmtDate(it.ts, false) + "</span>" +
        '<div class="nc-acts">' +
          '<button class="icon-btn plain" data-nact="copy" aria-label="复制">' + MR.icon("copy") + "</button>" +
          '<button class="icon-btn plain" data-nact="del" aria-label="删除">' + MR.icon("trash") + "</button>" +
        "</div>" +
      "</div>" +
    "</div>";
  }

  function render(root) {
    ui.root = root;
    const all = collect();
    const counts = { all: all.length, bookmark: all.filter((x) => x.type === "bookmark").length, highlight: all.filter((x) => x.type === "highlight").length };
    const book = ui.bookId ? state().library.find((b) => b.id === ui.bookId) : null;
    root.innerHTML =
      '<div class="seg" id="notesSeg">' + TABS.map((t) => '<button data-ntab="' + t.k + '" class="' + (ui.tab === t.k ? "active" : "") + '">' + t.name + "<b style=\"font-weight:400;font-size:11px;opacity:.65\">" + counts[t.k] + "</b></button>").join("") + "</div>" +
      '<div class="search-box" style="margin-bottom:12px">' + MR.icon("search") +
        '<input id="notesSearch" type="search" placeholder="搜索摘录、笔记或书名" value="' + esc(ui.query) + '" autocomplete="off"></div>' +
      (book ? '<div class="chip-row" style="margin-bottom:10px"><button class="chip active" id="notesBookChip">《' + esc(book.title) + "》" + MR.icon("close") + "</button></div>" : "") +
      '<div id="notesList"></div>';

    renderList();

    root.querySelectorAll("[data-ntab]").forEach((b) => b.addEventListener("click", () => {
      ui.tab = b.dataset.ntab; MR.bridge.haptic();
      root.querySelectorAll("[data-ntab]").forEach((x) => x.classList.toggle("active", x === b));
      renderList();
    }));
    const search = root.querySelector("#notesSearch");
    search.addEventListener("input", () => { ui.query = search.value || ""; renderList(); });
    const chip = root.querySelector("#notesBookChip");
    if (chip) chip.addEventListener("click", () => { ui.bookId = ""; render(root); });

    if (!ui.bound) {
      ui.bound = true;
      root.addEventListener("click", onListClick);
    }
  }

  function renderList() {
    const list = ui.root && ui.root.querySelector("#notesList");
    if (!list) return;
    const items = filtered(collect());
    if (!items.length) {
      const emptyMsg = ui.query ? "没有找到匹配的笔记" : (ui.tab === "bookmark" ? "还没有书签" : ui.tab === "highlight" ? "还没有划线或笔记" : "阅读时添加的书签与划线会汇总在这里");
      list.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("notes") + "</div><h3>" + emptyMsg + "</h3><p>在阅读器里长按选字即可划线或写笔记，点击右上角书签按钮可标记当前页。</p></div>";
      return;
    }
    list.innerHTML = '<div class="list-stack">' + items.map(cardHtml).join("") + "</div>";
  }

  async function onListClick(e) {
    const card = e.target.closest(".note-card");
    if (!card) return;
    const bookId = card.dataset.bid, nid = card.dataset.nid, type = card.dataset.ntype;
    const book = state().library.find((b) => b.id === bookId);
    if (!book) return;
    const actBtn = e.target.closest("[data-nact]");
    if (actBtn) {
      const act = actBtn.dataset.nact;
      if (act === "copy") {
        let txt = "";
        if (type === "bookmark") {
          const b = (book.bookmarks || []).find((x) => x.id === nid);
          if (b) txt = "「" + (b.excerpt || "") + "」\n—— 《" + book.title + "》" + (b.note ? "\n笔记：" + b.note : "");
        } else {
          const h = (book.highlights || []).find((x) => x.id === nid);
          if (h) txt = "「" + (h.text || "") + "」\n—— 《" + book.title + "》" + (h.note ? "\n笔记：" + h.note : "");
        }
        await U.copyText(txt);
        MR.ui.toast("已复制摘录");
      } else if (act === "del") {
        const ok = await MR.ui.confirm("删除这条" + (type === "bookmark" ? "书签" : "划线") + "？", "删除后无法恢复。", { okText: "删除", danger: true });
        if (!ok) return;
        if (type === "bookmark") book.bookmarks = (book.bookmarks || []).filter((x) => x.id !== nid);
        else book.highlights = (book.highlights || []).filter((x) => x.id !== nid);
        await MR.store.persistBook(book);
        render(ui.root);
        MR.ui.toast("已删除");
      }
      return;
    }
    // 跳转阅读
    if (type === "bookmark") {
      const b = (book.bookmarks || []).find((x) => x.id === nid);
      if (!b) return;
      MR.reader.open(bookId, { chapter: b.chapter || 0, page: b.page || 0, scroll: b.scroll || 0 });
    } else {
      const h = (book.highlights || []).find((x) => x.id === nid);
      if (!h) return;
      MR.reader.open(bookId, { chapter: h.chapter || 0, page: 0, scroll: 0, term: h.text && h.text.length <= 40 ? h.text.slice(0, 20) : "" });
    }
  }

  function openForBook(bookId) {
    ui.bookId = bookId || "";
    ui.tab = "all"; ui.query = "";
    if (MR.main && MR.main.switchTab) MR.main.switchTab("notes");
    else if (ui.root) render(ui.root);
  }
  function clearBookFilter() { ui.bookId = ""; }

  MR.notes = { render, openForBook, clearBookFilter };
  return MR.notes;
})();