import { bindDocs } from "./docs.js";
import { icon } from "./icons.js";
import { openReader } from "./reader.js";
import { fmtRelative, state } from "./store.js";
import { escapeHtml as esc, toast } from "./ui.js";

let filter = "all";
let bookFilter = "";
let query = "";
let limit = 120;

function chapterName(book, i) {
  return book.chapterTitles?.[i] || book.toc?.[i]?.title || `第 ${Number(i || 0) + 1} 章`;
}

function collect() {
  const rows = [];
  for (const book of state.library) {
    for (const m of book.bookmarks || []) {
      rows.push({
        kind: "bookmark",
        id: m.id,
        book,
        chapter: m.chapter || 0,
        text: m.excerpt || "",
        note: m.note || "",
        at: m.createdAt || 0,
        color: "",
        percent: m.percent || 0,
      });
    }
    for (const h of book.highlights || []) {
      rows.push({
        kind: h.note ? "note" : "highlight",
        id: h.id,
        book,
        chapter: h.chapter || 0,
        text: h.text || "",
        note: h.note || "",
        at: h.createdAt || 0,
        color: h.color || "#F4D58B",
        percent: book.progress?.percent || 0,
      });
    }
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  return rows;
}

function matches(row, q) {
  if (!q) return true;
  const k = q.toLowerCase();
  return (
    row.book.title.toLowerCase().includes(k) ||
    row.text.toLowerCase().includes(k) ||
    row.note.toLowerCase().includes(k) ||
    chapterName(row.book, row.chapter).toLowerCase().includes(k)
  );
}

function kindLabel(kind) {
  return kind === "bookmark" ? "书签" : kind === "note" ? "笔记" : "划线";
}

function itemHtml(row) {
  const chapter = chapterName(row.book, row.chapter);
  const color = row.kind === "bookmark" ? "" : row.color || "#F4D58B";
  return `<article class="nt-item" data-kind="${row.kind}">
    <div class="nt-mark" style="${color ? `--hl:${esc(color)}` : ""}">${icon(row.kind === "bookmark" ? "bookmarkFill" : "quote")}</div>
    <div class="nt-main">
      <div class="nt-meta">
        <span class="nt-kind">${kindLabel(row.kind)}</span>
        <span class="nt-book">${esc(row.book.title)}</span>
        <span class="nt-ch">${esc(chapter)}</span>
        <span class="nt-time">${fmtRelative(row.at)}</span>
      </div>
      <blockquote class="nt-text">${esc(row.text || "（没有摘录，只记了位置）")}</blockquote>
      ${row.note ? `<div class="nt-note"><b>笔记</b>${esc(row.note)}</div>` : ""}
      <div class="nt-actions">
        <button class="btn sm" data-nt-go="${row.kind}:${row.id}">${icon("read")}回到原文</button>
        <button class="icon-btn" data-nt-del="${row.kind}:${row.id}" title="删除">${icon("trash")}</button>
      </div>
    </div>
  </article>`;
}

export function renderNotes(container) {
  if (!container) return;
  const all = collect();
  const books = [...new Map(all.map((r) => [r.book.id, r.book])).values()];
  const countByBook = new Map();
  for (const r of all) countByBook.set(r.book.id, (countByBook.get(r.book.id) || 0) + 1);
  const counts = {
    all: all.length,
    highlight: all.filter((r) => r.kind === "highlight").length,
    note: all.filter((r) => r.kind === "note").length,
    bookmark: all.filter((r) => r.kind === "bookmark").length,
  };
  let rows = all
    .filter((r) => filter === "all" || r.kind === filter)
    .filter((r) => !bookFilter || r.book.id === bookFilter)
    .filter((r) => matches(r, query.trim()));
  const total = rows.length;
  const shown = rows.slice(0, limit);

  container.innerHTML = `<section class="view notes-view">
    <header class="view-head">
      <div>
        <p class="eyebrow">MARGINALIA · 页边</p>
        <h1 class="display">书签与笔记</h1>
      </div>
      <div class="lede" style="max-width:330px;text-align:right">所有书里的划线、书签与笔记，<br>都在这一页里。</div>
    </header>

    <div class="nt-stats">
      <div><b>${counts.highlight}</b><span>划线</span></div>
      <div><b>${counts.note}</b><span>带笔记</span></div>
      <div><b>${counts.bookmark}</b><span>书签</span></div>
      <div><b>${books.length}</b><span>本书</span></div>
    </div>

    <div class="nt-toolbar">
      <div class="seg nt-tabs">
        ${[
          ["all", `全部 ${counts.all}`],
          ["highlight", `划线 ${counts.highlight}`],
          ["note", `笔记 ${counts.note}`],
          ["bookmark", `书签 ${counts.bookmark}`],
        ]
          .map(([k, label]) => `<button data-nt-filter="${k}" class="${filter === k ? "active" : ""}">${label}</button>`)
          .join("")}
      </div>
      <div class="nt-side">
        <select class="sort-select" id="ntBook">
          <option value="">全部书籍</option>
          ${books
            .map(
              (b) =>
                `<option value="${b.id}" ${bookFilter === b.id ? "selected" : ""}>${esc(b.title)}（${
                  countByBook.get(b.id) || 0
                }）</option>`
            )
            .join("")}
        </select>
        <div class="nt-search">${icon("search")}<input id="ntQuery" value="${esc(query)}" placeholder="搜摘录、笔记或书名" spellcheck="false"></div>
        <button class="btn sm" data-docs="1">${icon("external")}访问文档</button>
      </div>
    </div>

    ${
      shown.length
        ? `<div class="nt-list">${shown.map(itemHtml).join("")}</div>
           <div class="nt-foot">${total > shown.length ? `<button class="btn sm" data-nt-more="1">再显示 ${Math.min(120, total - shown.length)} 条（共 ${total}）</button>` : `<span>共 ${total} 条 · 全部数据保存在本机</span>`}</div>`
        : `<div class="empty"><div class="empty-art">${icon("note")}</div><h2>${all.length ? "没有匹配的记录" : "还没有页边"}</h2><p>${
            all.length
              ? "换个关键词，或切回「全部」。"
              : "读书时选中文字可以划线、写笔记，按 B 可以插书签。<br>它们会汇总到这里，不必逐本翻找。"
          }</p>${all.length ? `<button class="btn" data-nt-reset="1">清除筛选</button>` : `<button class="btn primary" data-nt-library="1">去书架挑一本</button>`}</div>`
    }
  </section>`;

  const rerender = () => renderNotes(container);
  bindDocs(container);
  container.querySelectorAll("[data-nt-filter]").forEach((btn) =>
    btn.addEventListener("click", () => {
      filter = btn.dataset.ntFilter;
      limit = 120;
      rerender();
    })
  );
  container.querySelector("#ntBook")?.addEventListener("change", (e) => {
    bookFilter = e.target.value;
    limit = 120;
    rerender();
  });
  const input = container.querySelector("#ntQuery");
  let queryTimer = 0;
  input?.addEventListener("input", () => {
    query = input.value;
    limit = 120;
    const pos = input.selectionStart;
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => {
      if (!container.querySelector(".notes-view")) return;
      rerender();
      const next = document.getElementById("ntQuery");
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    }, 120);
  });
  container.querySelector("[data-nt-more]")?.addEventListener("click", () => {
    limit += 120;
    rerender();
  });
  container.querySelector("[data-nt-reset]")?.addEventListener("click", () => {
    filter = "all";
    bookFilter = "";
    query = "";
    rerender();
  });
  container.querySelector("[data-nt-library]")?.addEventListener("click", () => {
    import("./bus.js").then(({ go }) => go("library"));
  });
  container.querySelectorAll("[data-nt-go]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [kind, id] = btn.dataset.ntGo.split(":");
      const row = all.find((r) => r.kind === kind && r.id === id);
      if (!row) return;
      openReader(row.book.id, {
        chapter: row.chapter,
        scroll: 0,
        query: (row.text || row.note || "").replace(/[\n\r]+/g, " ").slice(0, 30),
      });
    })
  );
  container.querySelectorAll("[data-nt-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const [kind, id] = btn.dataset.ntDel.split(":");
      const row = all.find((r) => r.kind === kind && r.id === id);
      if (!row) return;
      const { modal } = await import("./ui.js");
      const ok = await modal({
        title: `删除这条${kindLabel(kind === "note" ? "highlight" : kind)}？`,
        message: "删除后不会影响书籍文件，但无法恢复。",
        actions: [
          { label: "取消", value: false },
          { label: "删除", value: true, kind: "danger" },
        ],
      });
      if (ok !== true) return;
      try {
        const { invoke } = await import("./api.js");
        const book =
          kind === "bookmark"
            ? await invoke("remove_bookmark", { id: row.book.id, bookmarkId: id })
            : await invoke("remove_highlight", { id: row.book.id, highlightId: id });
        const i = state.library.findIndex((b) => b.id === book.id);
        if (i >= 0) state.library[i] = book;
        toast("已删除", "ok", 1600);
        rerender();
      } catch (e) {
        toast(String(e?.message || e), "err", 3200);
      }
    })
  );
}
