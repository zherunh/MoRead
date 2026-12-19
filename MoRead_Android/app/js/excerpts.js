window.MR = window.MR || {};

/* 摘录整理：按书 / 类型 / 关键词筛选，多选后复制、分享、导出 JSON 或删除 */
MR.excerpts = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;

  const ui = { bookId: "", type: "all", query: "", sel: new Set(), root: null, bound: false };

  function allItems() {
    const items = [];
    state().library.forEach((book) => {
      (book.highlights || []).forEach((h) => items.push({ key: "h:" + h.id, type: "highlight", book, d: h, ts: h.createdAt || 0 }));
      (book.bookmarks || []).forEach((b) => items.push({ key: "b:" + b.id, type: "bookmark", book, d: b, ts: b.createdAt || 0 }));
    });
    items.sort((a, b) => b.ts - a.ts);
    return items;
  }
  function filtered(items) {
    const q = ui.query.trim().toLowerCase();
    return items.filter((it) => {
      if (ui.bookId && it.book.id !== ui.bookId) return false;
      if (ui.type === "highlight" && it.type !== "highlight") return false;
      if (ui.type === "bookmark" && it.type !== "bookmark") return false;
      if (ui.type === "noted" && !(it.d.note && it.d.note.trim())) return false;
      if (q) {
        const hay = [it.book.title, it.book.author, it.d.text, it.d.excerpt, it.d.note].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function textOf(it) { return it.type === "bookmark" ? (it.d.excerpt || "") : (it.d.text || ""); }
  function chapterName(book, ch) {
    if (book.progress && book.progress.chapter === ch && book.progress.chapterTitle) return book.progress.chapterTitle;
    return "第 " + ((Number(ch) || 0) + 1) + " 章";
  }

  function itemHtml(it) {
    const book = it.book, d = it.d;
    const checked = ui.sel.has(it.key);
    const tags = [];
    tags.push('<span class="tag">' + (it.type === "bookmark" ? "书签" : "划线") + "</span>");
    if (it.type === "highlight" && d.note) tags.push('<span class="tag">笔记</span>');
    return '<div class="ex-item' + (checked ? " selected" : "") + '" data-key="' + esc(it.key) + '">' +
      '<span class="ex-check">' + MR.icon("check") + "</span>" +
      '<div class="ex-main">' +
        '<div class="ex-quote">' + esc(textOf(it) || "（无内容）") + "</div>" +
        (d.note ? '<div class="ex-note">' + esc(d.note) + "</div>" : "") +
        '<div class="ex-meta"><span>《' + esc(book.title) + "》</span><span>· " + esc(chapterName(book, d.chapter)) + "</span><span>· " + U.fmtDate(it.ts, false) + "</span>" + tags.join("") + "</div>" +
      "</div>" +
    "</div>";
  }

  function render(root) {
    ui.root = root;
    const all = allItems();
    const books = state().library.filter((b) => (b.highlights || []).length || (b.bookmarks || []).length);
    if (ui.bookId && !books.some((b) => b.id === ui.bookId)) ui.bookId = "";
    root.innerHTML =
      '<div class="ex-filter">' +
        '<span class="pill-select"><span id="exBookLabel">' + esc(ui.bookId ? ("《" + ((books.find((b) => b.id === ui.bookId) || {}).title || "") + "》") : "全部书籍") + "</span>" + MR.icon("down") +
          '<select id="exBook" aria-label="按书筛选"><option value="">全部书籍</option>' + books.map((b) => '<option value="' + esc(b.id) + '"' + (ui.bookId === b.id ? " selected" : "") + ">《" + esc(b.title) + "》</option>").join("") + "</select></span>" +
        '<span class="pill-select"><span id="exTypeLabel">' + ({ all: "全部类型", highlight: "划线", bookmark: "书签", noted: "有笔记" }[ui.type] || "全部类型") + "</span>" + MR.icon("down") +
          '<select id="exType" aria-label="按类型筛选">' +
            '<option value="all"' + (ui.type === "all" ? " selected" : "") + ">全部类型</option>" +
            '<option value="highlight"' + (ui.type === "highlight" ? " selected" : "") + ">划线</option>" +
            '<option value="bookmark"' + (ui.type === "bookmark" ? " selected" : "") + ">书签</option>" +
            '<option value="noted"' + (ui.type === "noted" ? " selected" : "") + ">有笔记</option>" +
          "</select></span>" +
      "</div>" +
      '<div class="search-box" style="margin-bottom:10px">' + MR.icon("search") + '<input id="exSearch" type="search" placeholder="搜索摘录内容或笔记" value="' + esc(ui.query) + '"></div>' +
      '<div class="ex-tools"><button class="check-all" id="exCheckAll">' + '<span class="ex-check" style="display:inline-grid">' + MR.icon("check") + "</span>全选</button>" +
        '<span class="lib-count" id="exCount"></span></div>' +
      '<div id="exList"></div>' +
      '<div class="ex-bar" id="exBar"><span class="ex-n" id="exSelN">已选 0 条</span>' +
        '<button class="btn sm" data-ex="md">Markdown</button>' +
        '<button class="btn sm" data-ex="txt">纯文本</button>' +
        '<button class="btn sm" data-ex="json">JSON</button>' +
        '<button class="btn sm" data-ex="share">' + MR.icon("share") + "</button>" +
        '<button class="btn sm danger" data-ex="del">' + MR.icon("trash") + "</button>" +
      "</div>";

    renderList();

    root.querySelector("#exBook").addEventListener("change", (e) => { ui.bookId = e.target.value; ui.sel.clear(); render(root); });
    root.querySelector("#exType").addEventListener("change", (e) => { ui.type = e.target.value; ui.sel.clear(); render(root); });
    root.querySelector("#exSearch").addEventListener("input", (e) => { ui.query = e.target.value || ""; renderList(); });
    root.querySelector("#exCheckAll").addEventListener("click", () => {
      const list = filtered(allItems());
      const allSel = list.length > 0 && list.every((it) => ui.sel.has(it.key));
      if (allSel) list.forEach((it) => ui.sel.delete(it.key));
      else list.forEach((it) => ui.sel.add(it.key));
      renderList();
    });
    if (!ui.bound) {
      ui.bound = true;
      root.addEventListener("click", onClick);
    }
  }

  function renderList() {
    const root = ui.root;
    if (!root) return;
    const listEl = root.querySelector("#exList");
    if (!listEl) return;
    const items = filtered(allItems());
    // 清理已不存在的选中项
    const keys = new Set(items.map((i) => i.key));
    Array.from(ui.sel).forEach((k) => { if (!keys.has(k)) ui.sel.delete(k); });
    if (!items.length) {
      listEl.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("quote") + "</div><h3>暂无摘录</h3><p>阅读时划线、写笔记或添加书签，就能在这里统一整理、复制与分享。</p></div>";
    } else {
      listEl.innerHTML = '<div class="list-stack">' + items.map(itemHtml).join("") + "</div>";
    }
    const cnt = root.querySelector("#exCount");
    if (cnt) cnt.textContent = "共 " + items.length + " 条摘录";
    updateBar(items);
  }

  function updateBar(items) {
    const root = ui.root;
    if (!root) return;
    const bar = root.querySelector("#exBar");
    if (!bar) return;
    const n = ui.sel.size;
    bar.classList.toggle("show", n > 0);
    const nEl = root.querySelector("#exSelN");
    if (nEl) nEl.textContent = "已选 " + n + " 条";
    const all = root.querySelector("#exCheckAll");
    if (all) {
      const allSel = items.length > 0 && items.every((it) => ui.sel.has(it.key));
      all.classList.toggle("selected", allSel);
      all.style.color = allSel ? "var(--accent)" : "";
      const box = all.querySelector(".ex-check");
      if (box) { box.style.background = allSel ? "var(--accent)" : ""; box.style.color = allSel ? "#fff" : "transparent"; box.style.boxShadow = allSel ? "none" : ""; }
    }
  }

  function onClick(e) {
    const item = e.target.closest(".ex-item");
    if (item) {
      const k = item.dataset.key;
      if (ui.sel.has(k)) ui.sel.delete(k); else ui.sel.add(k);
      item.classList.toggle("selected", ui.sel.has(k));
      MR.bridge.haptic();
      updateBar(filtered(allItems()));
      return;
    }
    const btn = e.target.closest("[data-ex]");
    if (!btn) return;
    handleAction(btn.dataset.ex);
  }

  function selectedItems() {
    const sel = ui.sel;
    return allItems().filter((it) => sel.has(it.key));
  }
  function toMarkdown(items) {
    return items.map((it) => {
      const lines = ["> " + textOf(it).replace(/\n/g, "\n> ")];
      if (it.d.note) lines.push("", "**笔记：** " + it.d.note);
      lines.push("", "—— 《" + it.book.title + "》" + (it.d.chapterTitle || chapterName(it.book, it.d.chapter)) + " · " + U.fmtDate(it.ts, false));
      return lines.join("\n");
    }).join("\n\n---\n\n");
  }
  function toPlain(items) {
    return items.map((it) => {
      let s = "「" + textOf(it) + "」\n——《" + it.book.title + "》" + chapterName(it.book, it.d.chapter);
      if (it.d.note) s += "\n笔记：" + it.d.note;
      return s;
    }).join("\n\n");
  }
  function toJson(items) {
    return JSON.stringify(items.map((it) => ({
      type: it.type, book: it.book.title, author: it.book.author || "", chapter: Number(it.d.chapter) || 0,
      chapterTitle: chapterName(it.book, it.d.chapter), text: textOf(it), note: it.d.note || "",
      color: it.d.color || "", percent: it.d.percent != null ? it.d.percent : undefined, date: new Date(it.ts).toISOString(),
    })), null, 2);
  }

  async function handleAction(act) {
    const items = selectedItems();
    if (!items.length) return;
    if (act === "md") { await U.copyText(toMarkdown(items)); MR.ui.toast("已复制 Markdown（" + items.length + " 条）", "ok"); return; }
    if (act === "txt") { await U.copyText(toPlain(items)); MR.ui.toast("已复制纯文本（" + items.length + " 条）", "ok"); return; }
    if (act === "json") { await U.copyText(toJson(items)); MR.ui.toast("已复制 JSON（" + items.length + " 条）", "ok"); return; }
    if (act === "share") {
      const text = toPlain(items);
      if (text.length > 10000) { await U.copyText(text); MR.ui.toast("内容较长，已复制到剪贴板"); return; }
      MR.bridge.shareText(text, "墨悦摘录");
      return;
    }
    if (act === "del") {
      const ok = await MR.ui.confirm("删除选中的摘录？", "将删除 " + items.length + " 条" + "书签 / 划线，操作无法撤销。", { okText: "删除", danger: true });
      if (!ok) return;
      const byBook = new Map();
      items.forEach((it) => { if (!byBook.has(it.book.id)) byBook.set(it.book.id, { book: it.book, hs: new Set(), bs: new Set() }); const g = byBook.get(it.book.id); if (it.type === "highlight") g.hs.add(it.d.id); else g.bs.add(it.d.id); });
      for (const g of byBook.values()) {
        g.book.highlights = (g.book.highlights || []).filter((h) => !g.hs.has(h.id));
        g.book.bookmarks = (g.book.bookmarks || []).filter((b) => !g.bs.has(b.id));
        await MR.store.persistBook(g.book);
      }
      ui.sel.clear();
      MR.ui.toast("已删除 " + items.length + " 条摘录");
      render(ui.root);
    }
  }

  MR.excerpts = { render };
  return MR.excerpts;
})();