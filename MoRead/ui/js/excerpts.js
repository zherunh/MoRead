// 摘录整理 · 汇总全库划线、笔记与书签，筛选后复制或回到原文。
import { docsButton, bindDocs } from "./docs.js";
import { icon } from "./icons.js";
import { openReader } from "./reader.js";
import { state } from "./store.js";
import { escapeHtml, toast } from "./ui.js";

let pageEl = null;
let rows = [];
let filtered = [];

const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

function chapterName(book, i) {
  const idx = Number(i) || 0;
  return book.chapterTitles?.[idx] || book.toc?.[idx]?.title || `第 ${idx + 1} 章`;
}

function fmtDate(at) {
  if (!at) return "";
  try {
    const d = new Date(at);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}

function collect() {
  rows = [];
  const seen = new Map();
  const books = [...(state.library || [])];
  if (state.book) {
    const i = books.findIndex((b) => b.id === state.book.id);
    if (i >= 0) books[i] = state.book;
    else books.push(state.book);
  }
  for (const book of books) {
    if (!book?.id || seen.has(book.id)) continue;
    seen.set(book.id, true);
    for (const h of book.highlights || []) {
      rows.push({
        kind: h.note ? "note" : "highlight",
        id: h.id || `${book.id}-h-${rows.length}`,
        bookId: book.id,
        bookTitle: book.title || "未命名",
        author: book.author || "",
        chapter: Number(h.chapter) || 0,
        chapterTitle: chapterName(book, h.chapter),
        text: String(h.text || "").trim(),
        note: String(h.note || "").trim(),
        at: Number(h.createdAt) || 0,
      });
    }
    for (const m of book.bookmarks || []) {
      rows.push({
        kind: "bookmark",
        id: m.id || `${book.id}-b-${rows.length}`,
        bookId: book.id,
        bookTitle: book.title || "未命名",
        author: book.author || "",
        chapter: Number(m.chapter) || 0,
        chapterTitle: chapterName(book, m.chapter),
        text: String(m.excerpt || "").trim(),
        note: String(m.note || "").trim(),
        at: Number(m.createdAt) || 0,
      });
    }
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
}

function applyFilters() {
  const book = pageEl?.querySelector("[data-ee-book]")?.value || "";
  const kind = pageEl?.querySelector("[data-ee-kind]")?.value || "";
  const q = (pageEl?.querySelector("[data-ee-q]")?.value || "").trim().toLowerCase();
  filtered = rows.filter((r) => {
    if (book && r.bookId !== book) return false;
    if (kind && r.kind !== kind) return false;
    if (q && !`${r.text} ${r.note} ${r.bookTitle} ${r.chapterTitle}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function populateBooks() {
  const sel = pageEl?.querySelector("[data-ee-book]");
  if (!sel) return;
  const cur = sel.value;
  const seen = new Map();
  for (const r of rows) if (!seen.has(r.bookId)) seen.set(r.bookId, r.bookTitle);
  sel.innerHTML =
    `<option value="">全部书籍</option>` +
    [...seen].map(([id, title]) => `<option value="${escapeHtml(id)}">${escapeHtml(title)}</option>`).join("");
  if (cur && seen.has(cur)) sel.value = cur;
}

function renderStats() {
  const el = pageEl?.querySelector("[data-ee-stats]");
  if (!el) return;
  const books = new Set(rows.map((r) => r.bookId)).size;
  const chars = rows.reduce((n, r) => n + r.text.length + r.note.length, 0);
  el.innerHTML = `<span class="ee-chip">共 <b>${rows.length}</b> 条</span>
    <span class="ee-chip">涉及 <b>${books}</b> 本</span>
    <span class="ee-chip">约 <b>${chars}</b> 字</span>`;
}

function renderList() {
  const list = pageEl?.querySelector("[data-ee-list]");
  if (!list) return;
  const count = pageEl?.querySelector("[data-ee-count]");
  if (count) count.textContent = `${filtered.length} / ${rows.length} 条`;
  if (!rows.length) {
    list.innerHTML = `<div class="ee-empty"><div class="empty-art">${icon("quote")}</div><b>还没有摘录</b><p>在阅读器里选中文字划线、写笔记或加书签，<br>它们会集中出现在这里。</p></div>`;
    return;
  }
  if (!filtered.length) {
    list.innerHTML = `<div class="ee-empty"><div class="empty-art">${icon("search")}</div><b>没有匹配的摘录</b><p>换个关键词，或把筛选改回「全部」。</p></div>`;
    return;
  }
  const shown = filtered.slice(0, 400);
  list.innerHTML =
    shown
      .map(
        (r) => `<article class="ee-row" data-ee-id="${escapeHtml(r.id)}">
      <div class="ee-main">
        <div class="ee-meta">
          <span class="ee-kind ${r.kind}">${r.kind === "note" ? "笔记" : r.kind === "bookmark" ? "书签" : "高亮"}</span>
          <span class="ee-book" title="${escapeHtml(r.bookTitle)}">${escapeHtml(r.bookTitle)}</span>
          <span>· ${escapeHtml(r.chapterTitle)}</span>
          ${r.at ? `<span>· ${fmtDate(r.at)}</span>` : ""}
        </div>
        <p class="ee-quote ${r.text ? "" : "empty"}">${r.text ? escapeHtml(r.text) : r.kind === "bookmark" ? "（无摘录的书签）" : "（空白划线）"}</p>
        ${r.note ? `<p class="ee-note">${escapeHtml(r.note)}</p>` : ""}
      </div>
      <button class="btn sm ee-goto" data-ee-goto="${escapeHtml(r.bookId)}" data-ee-chapter="${r.chapter}">回到原文</button>
    </article>`
      )
      .join("") +
    (filtered.length > shown.length
      ? `<div class="ee-foot" style="justify-content:center">仅显示前 ${shown.length} 条，复制仍包含全部 ${filtered.length} 条</div>`
      : "");
}

function rerender() {
  if (!pageEl?.querySelector(".excerpts-view")) return;
  applyFilters();
  renderStats();
  renderList();
}

function mdText() {
  const lines = [`# 摘录 · 墨悦`, "", `> 共 ${filtered.length} 条 · 导出于 ${new Date().toLocaleString("zh-CN")}`, ""];
  let lastBook = "";
  for (const r of filtered) {
    if (r.bookTitle !== lastBook) {
      lastBook = r.bookTitle;
      lines.push(`## 《${r.bookTitle}》${r.author ? ` · ${r.author}` : ""}`, "");
    }
    lines.push(`### ${r.chapterTitle}`, "");
    if (r.text) lines.push(`> ${r.text.replace(/\n/g, "\n> ")}`, "");
    if (r.note) lines.push(`笔记：${r.note}`, "");
    lines.push(`*${r.kind === "note" ? "笔记" : r.kind === "bookmark" ? "书签" : "高亮"}${r.at ? ` · ${fmtDate(r.at)}` : ""}*`, "");
  }
  return lines.join("\n");
}

function plainText() {
  return filtered
    .map((r) => `《${r.bookTitle}》 ${r.chapterTitle}\n${r.text}${r.note ? `\n笔记：${r.note}` : ""}`)
    .join("\n\n——\n\n");
}

function jsonText() {
  return JSON.stringify(
    {
      app: "MoRead",
      exportedAt: new Date().toISOString(),
      total: filtered.length,
      items: filtered.map((r) => ({
        book: r.bookTitle,
        author: r.author,
        chapter: r.chapterTitle,
        kind: r.kind,
        text: r.text,
        note: r.note,
        createdAt: r.at ? new Date(r.at).toISOString() : "",
      })),
    },
    null,
    2
  );
}

async function copyText(text, label) {
  if (!filtered.length) return toast("没有可复制的内容");
  let ok = false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = document.execCommand("copy");
    ta.remove();
  } catch {}
  if (!ok && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {}
  }
  toast(ok ? `${label}已复制 · ${filtered.length} 条` : "复制失败，请检查剪贴板权限", ok ? "ok" : "err", 2400);
}

export function renderExcerpts(container) {
  pageEl = container;
  collect();
  container.innerHTML = `<section class="view excerpts-view">
    <header class="ee-head">
      <div>
        <p class="eyebrow">EXCERPTS · 摘录</p>
        <h1 class="display">摘录整理</h1>
        <p class="ee-lede">把全库的划线、笔记和书签放到一张桌上。筛选后复制成 Markdown、纯文本或 JSON。</p>
      </div>
      <div class="ee-actions">
        <button class="btn sm" data-ee-refresh>${icon("refresh")}重新汇总</button>
        <button class="btn sm" data-ee-copy="md">复制 Markdown</button>
        <button class="btn sm" data-ee-copy="txt">复制纯文本</button>
        <button class="btn sm" data-ee-copy="json">复制 JSON</button>
        ${docsButton("文档", "btn sm ghost")}
      </div>
    </header>
    <div class="ee-stats" data-ee-stats></div>
    <div class="ee-card">
      <div class="ee-tools">
        <select data-ee-book aria-label="按书筛选"><option value="">全部书籍</option></select>
        <select data-ee-kind aria-label="按类型筛选">
          <option value="">全部类型</option>
          <option value="highlight">高亮</option>
          <option value="note">笔记</option>
          <option value="bookmark">书签</option>
        </select>
        <input type="search" data-ee-q placeholder="搜索摘录、笔记、书名或章节" aria-label="搜索摘录">
        <span class="ee-count" data-ee-count>0 条</span>
      </div>
      <div class="ee-list" data-ee-list></div>
      <div class="ee-foot"><span>复制只写入剪贴板，不联网、不落盘。</span><span>最多展示 400 条，复制不受限制。</span></div>
    </div>
  </section>`;

  bindDocs(container);
  populateBooks();
  rerender();

  let qt = 0;
  container.querySelectorAll("[data-ee-book],[data-ee-kind]").forEach((n) => n.addEventListener("change", rerender));
  container.querySelector("[data-ee-q]")?.addEventListener("input", () => {
    window.clearTimeout(qt);
    qt = window.setTimeout(rerender, 120);
  });
  container.querySelector("[data-ee-refresh]")?.addEventListener("click", () => {
    collect();
    populateBooks();
    rerender();
    toast(`已汇总 ${rows.length} 条`, "ok", 1800);
  });
  container.querySelectorAll("[data-ee-copy]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const kind = btn.dataset.eeCopy;
      copyText(kind === "md" ? mdText() : kind === "json" ? jsonText() : plainText(), kind === "md" ? "Markdown " : kind === "json" ? "JSON " : "纯文本 ");
    })
  );
  container.querySelector("[data-ee-list]")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ee-goto]");
    if (!btn) return;
    openReader(btn.dataset.eeGoto, { chapter: Number(btn.dataset.eeChapter) || 0 });
  });
}
