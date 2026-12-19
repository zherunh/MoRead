import { invoke } from "./api.js";
import { go, bus } from "./bus.js";
import { bindDocs, docsButton } from "./docs.js";
import { icon } from "./icons.js";
import { openReader } from "./reader.js";
import {
  coverPalette,
  coverUrl,
  estimateRemaining,
  findBook,
  fmtMinutes,
  fmtRelative,
  lastReadBook,
  percent,
  saveSettings,
  state,
  upsertBook,
  removeBookLocal,
} from "./store.js";
import {
  confirmDialog,
  contextMenu,
  escapeHtml,
  modal,
  promptDialog,
  toast,
} from "./ui.js";

const FILTERS = [
  { id: "all", label: "全部" },
  { id: "reading", label: "在读" },
  { id: "unread", label: "未读" },
  { id: "finished", label: "读完" },
  { id: "favorite", label: "收藏" },
];

let rssFeeds = [];
let rssFeedsLoaded = false;

function hostOf(url = "") {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function newspaperList() {
  if (state.filter !== "all") return [];
  const q = state.query.trim().toLowerCase();
  let list = rssFeeds.slice();
  if (q) list = list.filter((f) => (f.title || "").toLowerCase().includes(q) || (f.url || "").toLowerCase().includes(q));
  return list;
}

function newsCardMarkup(feed) {
  const title = feed.title || hostOf(feed.url) || "未命名报纸";
  const host = hostOf(feed.url);
  const pal = coverPalette({ title, author: "RSS" });
  const meta = feed.error ? "更新失败" : feed.lastFetched ? fmtRelative(feed.lastFetched) : "尚未更新";
  return `<article class="book-card rss-paper-card" data-rss-feed="${escapeHtml(feed.id)}" title="${escapeHtml(feed.url || "")}">
    <div class="book-cover">
      <div class="gen-cover" style="--gc-1:${pal.c1};--gc-2:${pal.c2};--gc-3:${pal.c3};--gc-ink:${pal.ink}">
        <div class="gc-kicker">RSS · 报纸</div>
        <div class="gc-rule"></div>
        <div class="gc-title">${escapeHtml(title)}</div>
        <div class="gc-author">${escapeHtml(host || "订阅源")}</div>
        <div class="gc-mark">墨悦报刊</div>
      </div>
      <span class="book-badge rss-badge">报纸</span>
      <div class="card-resume">${icon("read")}<span>打开阅读</span></div>
    </div>
    <div class="book-info">
      <h3 title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
      <p><span class="fmt">RSS</span><i class="dotsep"></i><span>${escapeHtml(meta)}</span></p>
    </div>
  </article>`;
}

bus.on("rss:changed", ({ feeds: list } = {}) => {
  rssFeeds = Array.isArray(list) ? list : [];
  rssFeedsLoaded = true;
  if (state.view === "library" && state.source !== "btnd" && document.getElementById("bookGrid")) {
    renderLibrary(document.getElementById("main"));
  }
});

const SORTS = [
  ["recent", "最近阅读"],
  ["added", "添加时间"],
  ["title", "书名"],
  ["progress", "阅读进度"],
];

function coverMarkup(book, cls = "") {
  const pal = coverPalette(book);
  const img = coverUrl(book);
  return `<div class="gen-cover ${cls}${img ? " has-cover" : ""}" style="--gc-1:${pal.c1};--gc-2:${pal.c2};--gc-3:${pal.c3};--gc-ink:${pal.ink}">
    <div class="gc-kicker">MOREAD · ${escapeHtml(book.format || "BOOK")}</div>
    <div class="gc-rule"></div>
    <div class="gc-title">${escapeHtml(book.title)}</div>
    <div class="gc-author">${escapeHtml(book.author || "佚名")}</div>
    <div class="gc-mark">墨悦藏书</div>
    ${img ? `<img src="${img}" alt="" loading="lazy" decoding="async" onerror="this.closest('.gen-cover').classList.remove('has-cover');this.remove()">` : ""}
  </div>`;
}

function cardMarkup(book) {
  const pct = percent(book);
  const finished = pct >= 99.5 || book.finished;
  const badge = finished ? `<span class="book-badge finished">已读完</span>` : pct > 0 ? `<span class="book-badge">在读</span>` : "";
  return `<article class="book-card" data-id="${book.id}">
    <div class="book-cover">
      ${coverMarkup(book)}
      <div class="shine"></div>
      ${badge}
      <button class="card-more" data-more="${book.id}" title="更多">${icon("more")}</button>
      <div class="book-prog"><i style="width:${pct}%"></i></div>
      <div class="card-resume">${icon("play")}<span>${pct > 0 ? "继续阅读" : "开始阅读"}</span></div>
    </div>
    <div class="book-info">
      <h3 title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</h3>
      <p><span class="fmt">${escapeHtml(book.format || "")}</span><i class="dotsep"></i><span>${escapeHtml(book.author || "佚名")}</span></p>
    </div>
  </article>`;
}

function listCardMarkup(book) {
  const pct = percent(book);
  return `<article class="book-card" data-id="${book.id}">
    <div class="book-cover">${coverMarkup(book)}</div>
    <div class="book-info">
      <h3>${escapeHtml(book.title)}</h3>
      <p><span class="fmt">${escapeHtml(book.format || "")}</span><i class="dotsep"></i><span>${escapeHtml(book.author || "佚名")}</span><i class="dotsep"></i><span>${book.chapterCount || 0} 章</span></p>
    </div>
    <div class="book-list-side">
      <div class="book-prog"><i style="width:${pct}%"></i></div>
      <span class="faint tnum" style="font-size:10px;width:38px;text-align:right">${pct.toFixed(0)}%</span>
      <button class="icon-btn sm" data-more="${book.id}">${icon("more")}</button>
    </div>
  </article>`;
}

function categories() {
  const custom = Array.isArray(state.settings?.categories) ? state.settings.categories : [];
  const used = state.library.map((b) => (b.category || "").trim()).filter(Boolean);
  return [...new Set([...custom, ...used].map((c) => String(c).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function allTags() {
  return [...new Set(state.library.flatMap((b) => b.tags || []))].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function smartFilters() {
  return [
    { id: "smart:recent", label: "七日新读" },
    { id: "smart:long", label: "长篇" },
    { id: "smart:short", label: "短篇" },
    { id: "smart:epub", label: "EPUB" },
  ];
}

function filtered() {
  const q = state.query.trim().toLowerCase();
  let list = state.library.slice();
  if (q) {
    list = list.filter(
      (b) =>
        (b.title || "").toLowerCase().includes(q) ||
        (b.author || "").toLowerCase().includes(q) ||
        (b.category || "").toLowerCase().includes(q) ||
        (b.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }
  const f = state.filter;
  if (f === "reading") list = list.filter((b) => percent(b) > 0 && percent(b) < 99.5 && !b.finished);
  if (f === "unread") list = list.filter((b) => percent(b) <= 0);
  if (f === "finished") list = list.filter((b) => percent(b) >= 99.5 || b.finished);
  if (f === "favorite") list = list.filter((b) => b.favorite);
  if (f.startsWith("cat:")) list = list.filter((b) => (b.category || "") === f.slice(4));
  if (f.startsWith("tag:")) list = list.filter((b) => (b.tags || []).includes(f.slice(4)));
  if (f === "smart:recent") list = list.filter((b) => b.lastReadAt && Date.now() - b.lastReadAt < 7 * 86400000);
  if (f === "smart:long") list = list.filter((b) => (b.wordCount || 0) >= 300000);
  if (f === "smart:short") list = list.filter((b) => (b.wordCount || 0) > 0 && (b.wordCount || 0) < 80000);
  if (f === "smart:epub") list = list.filter((b) => String(b.format || "").toUpperCase() === "EPUB");
  const s = state.sort;
  list.sort((a, b) => {
    if (s === "title") return (a.title || "").localeCompare(b.title || "", "zh-CN");
    if (s === "added") return (b.addedAt || 0) - (a.addedAt || 0);
    if (s === "progress") return percent(b) - percent(a);
    return (b.lastReadAt || 0) - (a.lastReadAt || 0) || (b.addedAt || 0) - (a.addedAt || 0);
  });
  return list;
}

function filterCount(id) {
  if (id === "all") return state.library.length;
  if (id === "reading") return state.library.filter((b) => percent(b) > 0 && percent(b) < 99.5 && !b.finished).length;
  if (id === "unread") return state.library.filter((b) => percent(b) <= 0).length;
  if (id === "finished") return state.library.filter((b) => percent(b) >= 99.5 || b.finished).length;
  if (id === "favorite") return state.library.filter((b) => b.favorite).length;
  if (id.startsWith("cat:")) return state.library.filter((b) => (b.category || "") === id.slice(4)).length;
  if (id.startsWith("tag:")) return state.library.filter((b) => (b.tags || []).includes(id.slice(4))).length;
  if (id === "smart:recent") return state.library.filter((b) => b.lastReadAt && Date.now() - b.lastReadAt < 7 * 86400000).length;
  if (id === "smart:long") return state.library.filter((b) => (b.wordCount || 0) >= 300000).length;
  if (id === "smart:short") return state.library.filter((b) => (b.wordCount || 0) > 0 && (b.wordCount || 0) < 80000).length;
  if (id === "smart:epub") return state.library.filter((b) => String(b.format || "").toUpperCase() === "EPUB").length;
  return 0;
}

function shelfBar() {
  const cats = categories();
  const tags = allTags();
  const smart = smartFilters();
  const chip = (id, label, extra = "") =>
    `<button class="chip shelf-chip ${state.filter === id ? "active" : ""} ${extra}" data-filter="${escapeHtml(id)}">${escapeHtml(label)}<span class="num">${filterCount(id)}</span></button>`;
  return `<div class="shelf-bar">
    <div class="shelf-row"><span class="shelf-label">智能</span>${smart.map((s) => chip(s.id, s.label)).join("")}</div>
    <div class="shelf-row"><span class="shelf-label">分类</span>${cats.map((c) => chip(`cat:${c}`, c)).join("")}<button class="chip shelf-chip shelf-add" data-newcat="1">${icon("plus")}新建分类</button></div>
    ${tags.length ? `<div class="shelf-row"><span class="shelf-label">标签</span>${tags.map((t) => chip(`tag:${t}`, `#${t}`)).join("")}</div>` : ""}
  </div>`;
}

function heroMarkup() {
  const book = lastReadBook();
  if (!book) {
    return `<div class="hero" id="heroCard" style="cursor:default">
      <div class="hero-cover empty-cover">
        <span class="empty-glyph">墨</span>
        <span class="empty-hint">EMPTY SHELF</span>
      </div>
      <div class="hero-copy">
        <p class="eyebrow">书架为空</p>
        <h2>还没有导入书籍</h2>
        <div class="hero-sub"><span>支持 EPUB、TXT、Markdown、FB2、HTML</span></div>
        <div class="hero-meta"><span>书籍保存在本机</span><span>·</span><span>无需联网</span></div>
        <button class="btn primary hero-cta" id="heroImport">${icon("plus")}导入书籍</button>
      </div>
      <div class="hero-side">
        <div class="hero-quote">导入一本书开始阅读。</div>
      </div>
    </div>`;
  }
  const pct = percent(book);
  const remain = estimateRemaining(book);
  const rawExcerpt = book.bookmarks?.[book.bookmarks.length - 1]?.excerpt || "闭门即是深山，读书随处净土。";
  // 引号交给 CSS 的 ::before / ::after 统一补，这里先剥掉原文自带的成对引号，避免出现三只引号。
  const excerpt = String(rawExcerpt).trim().replace(/^[“”"'「」『』]+/, "").replace(/[“”"'「」『』]+$/, "");
  const quoted = `“${excerpt}”`;
  const quoteTail = quoted.slice(-2);
  return `<div class="hero" id="heroCard" data-id="${book.id}">
    <div class="hero-cover">${coverMarkup(book)}</div>
    <div class="hero-copy">
      <p class="eyebrow">继续阅读</p>
      <h2>${escapeHtml(book.title)}</h2>
      <div class="hero-sub">
        <span>${escapeHtml(book.author || "佚名")}</span><i class="dotsep"></i>
        <span>${escapeHtml(book.format || "")}</span><i class="dotsep"></i>
        <span>第 ${(book.progress?.chapter || 0) + 1} / ${book.chapterCount || 0} 章</span>
      </div>
      <div class="hero-progress"><i style="width:${pct}%"></i></div>
      <div class="hero-meta">
        <span>已读 ${pct.toFixed(1)}%</span>
        <span>${remain > 0 ? `约剩 ${fmtMinutes(remain)}` : "即将读完"}</span>
        <span>${fmtRelative(book.lastReadAt)}</span>
      </div>
      <button class="btn primary hero-cta" id="heroResume">${icon("play")}继续阅读</button>
    </div>
    <div class="hero-side">
      <div class="hero-read">${Math.round(pct)}<small>%</small></div>
      <div class="hero-quote">${escapeHtml(quoted.slice(0, -2))}<span class="nowrap">${escapeHtml(quoteTail)}</span></div>
    </div>
  </div>`;
}

function emptyMarkup(hasQuery) {
  if (hasQuery) {
    return `<div class="empty">
      <div class="empty-art"><svg viewBox="0 0 120 120"><circle cx="52" cy="52" r="30"/><path d="m74 74 20 20"/><path d="M42 52h20"/></svg></div>
      <h2>没有匹配的书籍</h2>
      <p>请更换书名或作者关键词。</p>
    </div>`;
  }
  return `<div class="empty">
    <div class="empty-art"><svg viewBox="0 0 120 120"><path d="M22 30c14-4 26-1 38 8v52c-12-9-24-12-38-8V30Z"/><path d="M98 30c-14-4-26-1-38 8v52c12-9 24-12 38-8V30Z"/><path d="M22 30v52M98 30v52"/><path d="M52 32v50M68 32v50"/></svg></div>
    <h2>书架为空</h2>
    <p>将 EPUB、TXT 或 Markdown 文件拖入窗口，<br>或点击下方按钮选择文件。</p>
    <button class="btn primary" id="emptyImport">${icon("plus")}导入书籍</button>
  </div>`;
}

function paintList() {
  const wrap = document.getElementById("libList");
  if (!wrap) return;
  const isBtnd = state.source === "btnd";
  const list = isBtnd ? btndFiltered() : filtered();
  const news = isBtnd ? [] : newspaperList();
  const countEl = document.getElementById("libCount");
  if (countEl) countEl.textContent = String(list.length + news.length).padStart(2, "0");
  const grid = document.getElementById("bookGrid");
  if (!grid) return;
  if (!list.length && !news.length) {
    grid.className = "book-grid";
    grid.innerHTML = isBtnd
      ? btndCache.loading
        ? `<div class="empty"><div class="empty-art">${icon("refresh", "spin")}</div><h2>正在读取番茄书库</h2><p>请稍候。</p></div>`
        : btndEmpty()
      : state.library.length
        ? emptyMarkup(Boolean(state.query.trim()) || state.filter !== "all")
        : "";
    grid.querySelector("#emptyImport")?.addEventListener("click", () => importFiles());
    return;
  }
  grid.className = `book-grid ${state.layout === "list" ? "list" : ""}`;
  grid.innerHTML =
    list.map((b) => (isBtnd ? btndCard(b) : state.layout === "list" ? listCardMarkup(b) : cardMarkup(b))).join("") +
    news.map(newsCardMarkup).join("");
}

function bookMenu(book, x, y) {
  const pct = percent(book);
  contextMenu(x, y, [
    {
      label: pct > 0 ? "继续阅读" : "开始阅读",
      icon: "read",
      onClick: () => openReader(book.id),
    },
    {
      label: book.favorite ? "取消收藏" : "加入收藏",
      icon: "star",
      onClick: async () => {
        try {
          const updated = await invoke("toggle_favorite", { id: book.id });
          upsertBook(updated);
          renderLibrary(document.getElementById("main"));
          toast(updated.favorite ? "已加入收藏" : "已取消收藏", "ok");
        } catch (e) {
          toast(String(e), "err");
        }
      },
    },
    {
      label: "分类与标签",
      icon: "edit",
      onClick: async () => {
        const category = await promptDialog({
          title: "分类",
          message: "例如：文学、技术、漫画。留空则移出分类。",
          value: book.category || "",
          multiline: false,
        });
        if (category === null) return;
        const tagsRaw = await promptDialog({
          title: "标签",
          message: "用逗号或空格分隔，例如：长篇 科幻 待读。",
          value: (book.tags || []).join(" "),
          multiline: false,
        });
        if (tagsRaw === null) return;
        const tags = tagsRaw.split(/[,，\s]+/).map((t) => t.trim()).filter(Boolean);
        try {
          const updated = await invoke("update_book_meta", { id: book.id, category, tags });
          upsertBook(updated);
          renderLibrary(document.getElementById("main"));
          toast("分类与标签已更新", "ok");
        } catch (e) {
          toast(String(e), "err");
        }
      },
    },
    {
      label: "书籍信息",
      icon: "info",
      onClick: () => {
        modal({
          title: book.title,
          body: `<div style="margin-top:14px;font-size:12px;line-height:2;color:var(--muted)">
            <div>作者 · ${escapeHtml(book.author || "佚名")}</div>
            <div>格式 · ${escapeHtml(book.format || "")}　${book.chapterCount} 章　${(book.wordCount / 10000).toFixed(1)} 万字</div>
            <div>进度 · ${pct.toFixed(1)}%　${fmtRelative(book.lastReadAt)}</div>
            <div>分类 · ${escapeHtml(book.category || "未分类")}　标签 · ${(book.tags || []).length ? book.tags.map((t) => `#${escapeHtml(t)}`).join(" ") : "无"}</div>
            <div style="word-break:break-all;font-family:var(--font-mono);font-size:10px;margin-top:8px">${escapeHtml(book.sourcePath || "")}</div>
          </div>`,
          actions: [{ label: "关闭", value: null, kind: "primary" }],
        });
      },
    },
    { sep: true },
    {
      label: "从书架移除",
      icon: "trash",
      danger: true,
      onClick: async () => {
        if (!(await confirmDialog("移除这本书？", "仅从书架移除，原始书籍文件不会被删除。", "移除", true))) return;
        await invoke("remove_book", { id: book.id, deleteFiles: false });
        removeBookLocal(book.id);
        renderLibrary(document.getElementById("main"));
        toast("已移出书架", "ok");
      },
    },
    {
      label: "删除书籍与缓存",
      icon: "trash",
      danger: true,
      onClick: async () => {
        if (!(await confirmDialog("永久删除？", "书籍缓存、阅读进度、书签与笔记都会一并删除，且无法恢复。", "删除", true))) return;
        await invoke("remove_book", { id: book.id, deleteFiles: true });
        removeBookLocal(book.id);
        renderLibrary(document.getElementById("main"));
        toast("已删除", "ok");
      },
    },
  ]);
}

/* ------------------------------ 番茄书库（BTND） ------------------------------ */

const btndCache = { books: [], updates: [], status: null, loaded: false, loading: false, busy: false, progress: null };

const SRC_TABS = [
  ["local", "本机书架", "books"],
  ["btnd", "番茄书库", "tomato"],
];

function srcTabs() {
  return `<div class="src-tabs">${SRC_TABS.map(
    ([id, label, ico]) =>
      `<button class="src-tab ${state.source === id ? "active" : ""}" data-src="${id}">${icon(ico)}<span>${label}</span>${
        id === "btnd" && btndCache.books.length ? `<span class="num">${btndCache.books.length}</span>` : ""
      }</button>`
  ).join("")}</div>`;
}

function fmtSize(bytes = 0) {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function btndFiltered() {
  const q = state.query.trim().toLowerCase();
  let list = btndCache.books.slice();
  if (q) list = list.filter((b) => (b.name || "").toLowerCase().includes(q) || (b.folder || "").toLowerCase().includes(q));
  return list;
}

function btndBody() {
  const st = btndCache.status || {};
  const updates = btndCache.updates.filter((u) => (u.newCount || 0) > 0);
  if (!st.located) {
    return `<div class="panel btnd-bar">
      <div class="btnd-info">
        <span class="btnd-tag">TND</span>
        <div>
          <strong>未找到番茄书库</strong>
          <p class="settings-note">墨悦会自动查找本机安装的番茄书库（BetterTND）；便携版可手动指定安装目录。书籍仍由番茄书库下载。</p>
        </div>
      </div>
      <div class="btnd-acts">
        <button class="btn sm" data-btnd="locate">${icon("folder")}手动定位</button>
        <button class="btn sm" data-btnd="rescan">${icon("refresh")}再找一次</button>
      </div>
    </div>`;
  }
  return `<div class="panel btnd-bar">
    <div class="btnd-info">
      <span class="btnd-tag">TND</span>
      <div>
        <strong>${st.running ? "番茄书库运行中" : "已找到番茄书库"}</strong>
        <p class="settings-note" title="${escapeHtml(st.downloads || st.dir)}">${escapeHtml(st.downloads || st.dir)}</p>
      </div>
      <span class="btnd-state ${st.running ? "on" : ""}">${st.running ? "在线" : "待命"}</span>
      <span class="btnd-state ${updates.length ? "hot" : ""}">${updates.length ? `${updates.length} 本可更新` : "已是最新"}</span>
    </div>
    <div class="btnd-acts">
      <button class="btn sm" data-btnd="open">${icon("folder")}下载目录</button>
      <button class="btn sm" data-btnd="locate">${icon("folder")}手动定位</button>
      <button class="btn sm" data-btnd="settings">${icon("settings")}设置</button>
    </div>
    <div class="btnd-progress" id="btndProg" data-on="${btndCache.progress ? "1" : "0"}">
      <i id="btndProgBar" style="width:${Math.round(btndCache.progress?.percent || 0)}%"></i>
      <span id="btndProgText">${escapeHtml(btndProgressText())}</span>
    </div>
  </div>`;
}

function btndProgressText() {
  const p = btndCache.progress;
  if (!p) return "空闲";
  const stage = p.stage ? `${p.stage}` : "更新中";
  return `${p.bookName || "书籍"} · ${stage} · ${Math.round(p.percent || 0)}%`;
}

function btndCard(book) {
  const up = btndCache.updates.find(
    (u) => (u.folder && book.folder && u.folder === book.folder) || (u.bookName && u.bookName === book.name)
  );
  const pal = coverPalette({ title: book.name, author: book.folder || "" });
  const hot = up && (up.newCount || 0) > 0;
  return `<article class="book-card btnd-card" data-path="${escapeHtml(book.path)}">
    <div class="book-cover">
      <div class="gen-cover" style="--gc-1:${pal.c1};--gc-2:${pal.c2};--gc-3:${pal.c3};--gc-ink:${pal.ink}">
        <div class="gc-kicker">BTND · ${escapeHtml(book.format || "BOOK")}</div>
        <div class="gc-rule"></div>
        <div class="gc-title">${escapeHtml(book.name)}</div>
        <div class="gc-author">${escapeHtml(book.folder || "下载目录")}</div>
        <div class="gc-mark">番茄书库</div>
      </div>
      <span class="btnd-tag float">TND</span>
      ${book.importedId ? `<span class="book-badge">已入库</span>` : ""}
      <div class="card-resume">${icon("play")}<span>直接阅读</span></div>
    </div>
    <div class="book-info">
      <h3 title="${escapeHtml(book.name)}">${escapeHtml(book.name)}</h3>
      <p><span class="fmt">${escapeHtml(book.format || "")}</span><i class="dotsep"></i><span>${fmtSize(book.size)}</span></p>
      <div class="btnd-actions">
        ${hot ? `<button class="btn sm" data-update="${escapeHtml(book.path)}" data-name="${escapeHtml(book.name)}">${icon("refresh")}更新 +${up.newCount}</button>` : ""}
        <button class="btn sm primary" data-open="${escapeHtml(book.path)}">${icon("read")}阅读</button>
      </div>
    </div>
  </article>`;
}

function btndEmpty() {
  return `<div class="empty">
    <div class="empty-art"><svg viewBox="0 0 120 120"><circle cx="60" cy="62" r="34"/><path d="M60 28v-8M60 28c-8-4-14-9-16-13M60 28c8-4 14-9 16-13"/><path d="M46 62h28M46 74h20"/></svg></div>
    <h2>番茄书库中没有书籍</h2>
    <p>请在番茄书库中下载书籍，返回此页会自动显示。</p>
    <button class="btn primary" data-btnd="open">${icon("folder")}打开下载目录</button>
  </div>`;
}

export async function refreshBtndShelf(force = false) {
  if (btndCache.loading) return;
  btndCache.loading = true;
  const repaint = () => {
    if (state.view === "library" && state.source === "btnd" && document.getElementById("bookGrid")) {
      renderLibrary(document.getElementById("main"));
    }
  };
  try {
    const st = await invoke("btnd_status");
    btndCache.status = st;
    state.btnd.status = st;
    if (st.located) {
      btndCache.books = await invoke("btnd_books");
      const byPath = new Map(state.library.filter((b) => b.sourcePath).map((b) => [b.sourcePath, b.id]));
      btndCache.books.forEach((b) => {
        b.importedId = byPath.get(b.path) || "";
      });
      btndCache.loaded = true;
      state.btnd.books = btndCache.books;
      // 先显示书籍列表，再在后台检查更新。
      repaint();
      if (state.settings.btndAutoRefresh !== false || force) {
        try {
          btndCache.updates = await invoke("btnd_updates");
          // 检查更新会按需拉起番茄书库，重新取一次状态。
          btndCache.status = await invoke("btnd_status");
          state.btnd.status = btndCache.status;
        } catch {
          btndCache.updates = [];
        }
      }
    } else {
      btndCache.books = [];
      btndCache.loaded = true;
    }
    state.btnd.books = btndCache.books;
  } catch (e) {
    btndCache.loaded = false;
    toast(String(e?.message || e), "err", 5200);
  } finally {
    btndCache.loading = false;
  }
  repaint();
}

export function btndProgressUpdate(p) {
  btndCache.progress = p;
  const wrap = document.getElementById("btndProg");
  const bar = document.getElementById("btndProgBar");
  const txt = document.getElementById("btndProgText");
  if (wrap) wrap.dataset.on = "1";
  if (bar) bar.style.width = `${Math.max(2, Math.round(p?.percent || 0))}%`;
  if (txt) txt.textContent = btndProgressText();
}

async function runBtndUpdate(path, name) {
  if (btndCache.busy) return toast("正在更新，稍等它跑完", "", 2400);
  btndCache.busy = true;
  btndCache.progress = { bookName: name, stage: "准备中", percent: 0 };
  btndProgressUpdate(btndCache.progress);
  try {
    const job = await invoke("btnd_update", { path });
    if (job.state === "done") toast(`${name || job.bookName || "书籍"} 更新完成`, "ok", 3200);
    else toast(`更新结束：${job.state}`, job.state === "failed" ? "err" : "", 4200);
  } catch (e) {
    toast(String(e?.message || e), "err", 6000);
  } finally {
    btndCache.busy = false;
    btndCache.progress = null;
    await refreshBtndShelf(true);
    const book = state.library.find((b) => b.sourcePath === path);
    if (book) {
      try {
        const fresh = await invoke("refresh_book", { id: book.id });
        upsertBook(fresh);
      } catch {}
    }
  }
}

async function checkBtndUpdates() {
  try {
    const list = await invoke("btnd_updates");
    btndCache.updates = list || [];
    const hot = btndCache.updates.filter((u) => (u.newCount || 0) > 0);
    if (!hot.length) {
      toast("没有发现可更新的章节", "ok", 2800);
      if (state.source === "btnd") paintList();
      return;
    }
    const body = `<div class="btnd-upd-list" style="margin-top:12px;display:grid;gap:8px;max-height:320px;overflow:auto">
      ${hot
        .map(
          (u) => `<div class="row" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div><strong>${escapeHtml(u.bookName || u.folder)}</strong>
              <div class="settings-note">新增 ${u.newCount} 章 · 本地 ${u.localTotal} / 远端 ${u.remoteTotal}</div></div>
            <button class="btn sm primary" data-upd="${escapeHtml(u.matchedPath || "")}" data-name="${escapeHtml(u.bookName || u.folder)}">更新</button>
          </div>`
        )
        .join("")}
    </div>`;
    modal({
      title: `番茄书库有 ${hot.length} 本可更新`,
      message: "更新由番茄书库下载，完成后墨悦会自动刷新书籍。",
      body,
      actions: [{ label: "关闭", value: null }],
    });
    setTimeout(() => {
      document.querySelectorAll("[data-upd]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const path = btn.dataset.upd;
          if (!path) return toast("这本书还没有本地文件，先在番茄书库里下载一次", "err", 4200);
          document.getElementById("overlayRoot").innerHTML = "";
          runBtndUpdate(path, btn.dataset.name);
        })
      );
    }, 0);
  } catch (e) {
    toast(String(e?.message || e), "err", 5200);
  }
}

async function locateBtnd() {
  try {
    const st = await invoke("btnd_choose_dir");
    if (!st) return;
    btndCache.status = st;
    btndCache.loaded = false;
    await refreshBtndShelf(true);
    toast(st.located ? "已连上番茄书库" : "这个目录里没找到 TomatoDesk.exe", st.located ? "ok" : "err", 3600);
  } catch (e) {
    toast(String(e?.message || e), "err", 5200);
  }
}

async function openBtndBook(path) {
  try {
    toast("正在从番茄书库取书…", "", 2600);
    const book = await invoke("btnd_open_book", { path });
    upsertBook(book);
    await openReader(book.id);
  } catch (e) {
    toast(String(e?.message || e), "err", 6000);
  }
}


export function renderLibrary(container) {
  const books = state.library;
  const isBtnd = state.source === "btnd";
  container.innerHTML = `<section class="view library-view">
    <header class="lib-head">
      <div>
        <p class="eyebrow">${isBtnd ? `共 ${btndFiltered().length} 本` : `共 ${books.length} 本`}</p>
        <h1 class="display">${isBtnd ? "番茄书库" : "我的书架"}<span class="count" id="libCount">${String(isBtnd ? btndFiltered().length : filtered().length).padStart(2, "0")}</span></h1>
      </div>
      <div class="lib-actions">
        <label class="search-pill">${icon("search")}
          <input id="libSearch" placeholder="${isBtnd ? "搜索书名或文件夹" : "搜索书名、作者"}" value="${escapeHtml(state.query)}" spellcheck="false">
        </label>
        ${docsButton("访问文档", "btn ghost lib-docs")}
        ${
          isBtnd
            ? `<button class="btn" id="btndScanBtn">${icon("refresh")}<span class="btn-label">重新扫描</span></button>
               <button class="btn primary" id="btndUpdateBtn">${icon("download")}<span class="btn-label">检查更新</span></button>`
            : `<button class="btn primary" id="importBtn">${icon("plus")}<span class="btn-label">导入书籍</span></button>`
        }
      </div>
    </header>
    ${srcTabs()}
    ${isBtnd ? btndBody() : `${heroMarkup()}${shelfBar()}${localToolbar()}`}
    <div id="libList"><div class="book-grid ${state.layout === "list" ? "list" : ""}" id="bookGrid"></div></div>
  </section>`;

  paintList();
  bindDocs(container);
  bindLibraryEvents(isBtnd);
  if (!isBtnd && !rssFeedsLoaded) {
    rssFeedsLoaded = true;
    invoke("rss_feeds")
      .then((list) => {
        rssFeeds = Array.isArray(list) ? list : [];
        if (state.view === "library" && state.source !== "btnd" && document.getElementById("bookGrid")) {
          renderLibrary(container);
        }
      })
      .catch(() => {});
  }
}

function localToolbar() {
  return `<div class="lib-toolbar">
      <div class="filters" id="filters">
        ${FILTERS.map(
          (f) =>
            `<button class="chip ${state.filter === f.id ? "active" : ""}" data-filter="${f.id}">${f.label}<span class="num">${filterCount(f.id)}</span></button>`
        ).join("")}
      </div>
      <div class="toolbar-right">
        <select class="sort-select" id="sortSel">
          ${SORTS.map(([v, l]) => `<option value="${v}" ${state.sort === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <div class="view-toggle">
          <button data-layout="grid" class="${state.layout === "grid" ? "active" : ""}" title="网格">${icon("library")}</button>
          <button data-layout="list" class="${state.layout === "list" ? "active" : ""}" title="列表">${icon("list")}</button>
        </div>
      </div>
    </div>`;
}

function bindLibraryEvents(isBtnd) {
  const grid = document.getElementById("bookGrid");
  if (!grid) return;

  grid.addEventListener("click", (e) => {
    const paper = e.target.closest("[data-rss-feed]");
    if (paper) {
      const feed = rssFeeds.find((f) => f.id === paper.dataset.rssFeed);
      return go("rss", { feedId: paper.dataset.rssFeed, feedTitle: feed?.title || "" });
    }
    const openBtn = e.target.closest("[data-open]");
    if (openBtn) {
      e.stopPropagation();
      return openBtndBook(openBtn.dataset.open);
    }
    const updBtn = e.target.closest("[data-update]");
    if (updBtn) {
      e.stopPropagation();
      return runBtndUpdate(updBtn.dataset.update, updBtn.dataset.name || "");
    }
    const more = e.target.closest("[data-more]");
    if (more) {
      e.stopPropagation();
      const book = findBook(more.dataset.more);
      if (book) {
        const r = more.getBoundingClientRect();
        bookMenu(book, r.left - 120, r.bottom + 6);
      }
      return;
    }
    const card = e.target.closest(".book-card");
    if (!card) return;
    if (card.dataset.path) openBtndBook(card.dataset.path);
    else if (card.dataset.id) openReader(card.dataset.id);
  });

  grid.addEventListener("contextmenu", (e) => {
    const card = e.target.closest(".book-card");
    if (!card || !card.dataset.id) return;
    e.preventDefault();
    const book = findBook(card.dataset.id);
    if (book) bookMenu(book, e.clientX, e.clientY);
  });

  const onFilter = (e) => {
    const newCat = e.target.closest("[data-newcat]");
    if (newCat) return createCategory();
    const btn = e.target.closest("[data-filter]");
    if (!btn) return;
    state.filter = btn.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((c) => c.classList.toggle("active", c.dataset.filter === state.filter));
    paintList();
  };
  document.getElementById("filters")?.addEventListener("click", onFilter);
  document.querySelector(".shelf-bar")?.addEventListener("click", onFilter);

  const search = document.getElementById("libSearch");
  search?.addEventListener("input", () => {
    state.query = search.value;
    paintList();
  });

  document.getElementById("sortSel")?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    paintList();
  });

  document.querySelectorAll("[data-layout]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.layout = btn.dataset.layout;
      document.querySelectorAll("[data-layout]").forEach((b) => b.classList.toggle("active", b === btn));
      paintList();
    })
  );

  document.querySelectorAll("[data-src]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const next = btn.dataset.src;
      if (next === state.source) return;
      if (state.source === "btnd" && next !== "btnd") invoke("btnd_stop").catch(() => {});
      state.source = next;
      state.query = "";
      renderLibrary(document.getElementById("main"));
      if (next === "btnd") refreshBtndShelf(true);
    })
  );

  document.getElementById("importBtn")?.addEventListener("click", () => importFiles());
  document.getElementById("btndScanBtn")?.addEventListener("click", () => refreshBtndShelf(true));
  document.getElementById("btndUpdateBtn")?.addEventListener("click", () => checkBtndUpdates());
  document.querySelectorAll("[data-btnd]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const act = btn.dataset.btnd;
      if (act === "locate") return locateBtnd();
      if (act === "open") return invoke("btnd_open_downloads").catch((e) => toast(String(e), "err"));
      if (act === "settings") return goSettings();
      if (act === "rescan") return refreshBtndShelf(true);
    })
  );
  document.getElementById("heroResume")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const book = lastReadBook();
    if (book) openReader(book.id);
  });
  document.getElementById("heroImport")?.addEventListener("click", (e) => {
    e.stopPropagation();
    importFiles();
  });
  document.getElementById("heroCard")?.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    const id = e.currentTarget.dataset.id;
    if (id) openReader(id);
  });
  if (state.source === "btnd" && !btndCache.loaded && !btndCache.loading) refreshBtndShelf(true);
}

async function createCategory() {
  const name = await promptDialog({
    title: "新建分类",
    message: "输入分类名称。之后可在书籍的「分类与标签」里归入该分类。",
    value: "",
    placeholder: "例如：历史、科幻、待读",
    multiline: false,
  });
  const clean = String(name || "").trim().slice(0, 40);
  if (!clean) return;
  const list = Array.isArray(state.settings.categories) ? state.settings.categories.slice() : [];
  if (!list.some((c) => c === clean)) list.push(clean);
  state.settings.categories = list;
  saveSettings(30);
  renderLibrary(document.getElementById("main"));
  toast(`已新建分类「${clean}」`, "ok", 1800);
}

function goSettings() {
  go("settings");
}

export async function importFiles(paths) {
  try {
    let list = paths;
    if (!list) list = await invoke("pick_files");
    if (!list || !list.length) return;
    toast(`正在解析 ${list.length} 本书…`, "", 8000);
    const report = await invoke("import_paths", { paths: list });
    (report.books || []).forEach(upsertBook);
    renderLibrary(document.getElementById("main"));
    if (report.errors?.length) {
      toast(`有 ${report.errors.length} 个文件失败：${report.errors[0]}`, "err", 6500);
    }
    toast(`已导入 ${report.books?.length || 0} 本书`, "ok");
  } catch (e) {
    toast(String(e?.message || e), "err", 5500);
  }
}
