import { invoke } from "./api.js";
import { bus, go } from "./bus.js";
import { icon } from "./icons.js";
import { confirmDialog, escapeHtml, toast } from "./ui.js";

let feeds = [];
let readerEl = null;
let settingsEl = null;
let activeFeedId = "";
let activeArticleId = "";
const articlesByFeed = new Map();
const refreshingFeeds = new Set();

function fmtDate(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const md = `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return sameYear ? `${md} ${hm}` : `${d.getFullYear()} 年 ${md}`;
}

function hostOf(url = "") {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function sanitize(html, baseUrl) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  doc.querySelectorAll("script,style,iframe,object,embed,form,input,button,link,meta,noscript").forEach((n) => n.remove());
  let base = "";
  try {
    base = new URL(baseUrl || "").href;
  } catch {}
  doc.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") el.removeAttribute(attr.name);
    });
    for (const attrName of ["href", "src", "poster"]) {
      const val = el.getAttribute(attrName);
      if (!val) continue;
      if (/^\s*javascript:/i.test(val)) {
        el.removeAttribute(attrName);
        continue;
      }
      if (base && !/^(https?:|mailto:|data:image\/)/i.test(val)) {
        try {
          el.setAttribute(attrName, new URL(val, base).href);
        } catch {}
      }
    }
    if (el.tagName === "A") {
      el.setAttribute("data-rss-link", "1");
      el.removeAttribute("target");
    }
  });
  return doc.body.innerHTML || `<p>${escapeHtml(String(html || ""))}</p>`;
}

async function loadFeeds() {
  try {
    feeds = await invoke("rss_feeds");
    if (!Array.isArray(feeds)) feeds = [];
  } catch {
    feeds = [];
  }
  bus.emit("rss:changed", { feeds });
  return feeds;
}

async function fetchArticles(feedId) {
  if (refreshingFeeds.has(feedId)) return articlesByFeed.get(feedId) || [];
  refreshingFeeds.add(feedId);
  try {
    const list = await invoke("rss_fetch", { feedId });
    const arr = Array.isArray(list) ? list : [];
    articlesByFeed.set(feedId, arr);
    return arr;
  } finally {
    refreshingFeeds.delete(feedId);
  }
}

/* ------------------------------ 设置 → RSS ------------------------------ */

export async function renderRssSettings(container) {
  settingsEl = container;
  readerEl = null;
  container.innerHTML = `<section class="panel rss-settings-panel"><div class="rss-empty">正在读取订阅…</div></section>`;
  await loadFeeds();
  if (!document.body.contains(container)) return;
  paintSettings();
}

function paintSettings() {
  const el = settingsEl;
  if (!el || !document.body.contains(el)) return;
  el.innerHTML = `<section class="panel rss-settings-panel">
    <div class="panel-head">
      <h2>RSS 订阅</h2>
      <p>每个订阅地址作为一份独立“报纸”存放在书架中，点击报纸即可阅读。</p>
    </div>
    <div class="rss-add rss-set-add">
      <input class="input" id="rssSetUrl" placeholder="https://example.com/feed.xml" spellcheck="false">
      <button class="btn primary" id="rssSetAdd">${icon("plus")}添加订阅</button>
    </div>
    <div class="rss-set-list">
      ${
        feeds.length
          ? feeds
              .map((f) => {
                const title = f.title || hostOf(f.url) || "未命名报纸";
                const stateText = f.error
                  ? `更新失败：${f.error}`
                  : f.lastFetched
                    ? `上次更新 ${fmtDate(f.lastFetched)}`
                    : "尚未更新";
                const busy = refreshingFeeds.has(f.id);
                return `<div class="rss-set-row">
                  <div class="rss-set-main">
                    <b>${escapeHtml(title)}</b>
                    <small>${escapeHtml(f.url)} · ${escapeHtml(stateText)}</small>
                  </div>
                  <div class="rss-set-acts">
                    <button class="btn sm" data-rss-refresh="${escapeHtml(f.id)}" ${busy ? "disabled" : ""}>${icon("sync")}${busy ? "刷新中…" : "刷新"}</button>
                    <button class="icon-btn sm" data-rss-del="${escapeHtml(f.id)}" title="删除订阅">${icon("trash")}</button>
                  </div>
                </div>`;
              })
              .join("")
          : `<div class="rss-empty">还没有订阅。输入 RSS 或 Atom 地址后点击「添加订阅」。</div>`
      }
    </div>
    <div class="settings-note">删除订阅会同时从书架移除对应的报纸。</div>
  </section>`;

  const add = async () => {
    const input = el.querySelector("#rssSetUrl");
    const url = input?.value.trim() || "";
    if (!url) return toast("请输入订阅地址", "", 1800);
    const btn = el.querySelector("#rssSetAdd");
    if (btn) btn.disabled = true;
    try {
      const feed = await invoke("rss_add_feed", { url });
      await loadFeeds();
      paintSettings();
      toast(`已添加「${feed.title || hostOf(feed.url) || "订阅"}」到书架`, "ok", 2200);
      fetchArticles(feed.id)
        .then(() => {
          if (settingsEl === el && document.body.contains(el)) paintSettings();
        })
        .catch(() => {});
    } catch (e) {
      if (btn) btn.disabled = false;
      toast(String(e?.message || e), "err", 3600);
    }
  };

  el.querySelector("#rssSetAdd")?.addEventListener("click", add);
  el.querySelector("#rssSetUrl")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") add();
  });
  el.querySelectorAll("[data-rss-refresh]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = btn.dataset.rssRefresh;
      const feed = feeds.find((f) => f.id === id);
      if (!feed) return;
      btn.disabled = true;
      btn.innerHTML = `${icon("sync", "spin")}刷新中…`;
      try {
        const list = await fetchArticles(id);
        await loadFeeds();
        toast(`「${feed.title || "订阅"}」已更新，共 ${list.length} 篇文章`, "ok", 2000);
      } catch (e) {
        toast(String(e?.message || e), "err", 3600);
      }
      if (settingsEl === el && document.body.contains(el)) paintSettings();
    })
  );
  el.querySelectorAll("[data-rss-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = btn.dataset.rssDel;
      const feed = feeds.find((f) => f.id === id);
      if (!feed) return;
      if (!(await confirmDialog("删除订阅", `确定删除「${feed.title || feed.url}」？书架中的这份报纸也会移除。`, "删除", true))) return;
      try {
        const rest = await invoke("rss_remove_feed", { id });
        feeds = Array.isArray(rest) ? rest : feeds.filter((f) => f.id !== id);
        articlesByFeed.delete(id);
        bus.emit("rss:changed", { feeds });
        paintSettings();
        toast("订阅已删除", "ok", 1800);
      } catch (e) {
        toast(String(e?.message || e), "err", 3200);
      }
    })
  );
}

/* ------------------------------ 报纸阅读页 ------------------------------ */

export async function renderRss(container, detail = {}) {
  readerEl = container;
  settingsEl = null;
  container.innerHTML = `<section class="view rss-view rss-single"><div class="rss-panel rss-empty">正在打开报纸…</div></section>`;
  await loadFeeds();
  if (!document.body.contains(container)) return;
  const wanted = detail?.feedId || activeFeedId;
  const feed = feeds.find((f) => f.id === wanted) || feeds[0];
  if (!feed) {
    container.innerHTML = `<section class="view rss-single-page">
      <div class="rss-empty">
        <div>
          <p>还没有 RSS 订阅。请先在「设置 → RSS」添加订阅。</p>
          <button class="btn primary" id="rssGoSettings">${icon("settings")}打开 RSS 设置</button>
        </div>
      </div>
    </section>`;
    container.querySelector("#rssGoSettings")?.addEventListener("click", () => {
      go("settings");
      setTimeout(() => document.querySelector('#settingsNav [data-stab="rss"]')?.click(), 100);
    });
    return;
  }
  activeFeedId = feed.id;
  activeArticleId = "";
  paintReader(feed);
  if (!articlesByFeed.has(feed.id)) {
    try {
      await fetchArticles(feed.id);
    } catch (e) {
      toast(String(e?.message || e), "err", 3600);
    }
    if (readerEl && document.body.contains(readerEl)) paintReader(feed);
  }
}

function paintReader(feed) {
  const el = readerEl;
  if (!el || !document.body.contains(el)) return;
  const list = articlesByFeed.get(feed.id) || [];
  if (!activeArticleId || !list.some((a) => a.id === activeArticleId)) activeArticleId = list[0]?.id || "";
  const current = list.find((a) => a.id === activeArticleId) || null;
  const refreshing = refreshingFeeds.has(feed.id);
  const title = feed.title || hostOf(feed.url) || "未命名报纸";

  el.innerHTML = `<section class="view rss-view rss-single">
    <header class="rss-paper-head">
      <button class="btn sm ghost" id="rssBack">${icon("left")}返回书架</button>
      <div class="rss-paper-title">
        <b>${escapeHtml(title)}</b>
        <small>${escapeHtml(hostOf(feed.url))}${feed.lastFetched ? ` · 更新于 ${fmtDate(feed.lastFetched)}` : ""}</small>
      </div>
      <button class="btn sm" id="rssRefresh" ${refreshing ? "disabled" : ""}>${icon("sync", refreshing ? "spin" : "")}${refreshing ? "刷新中…" : "刷新报纸"}</button>
    </header>
    ${feed.error ? `<div class="rss-error-note">上次抓取失败：${escapeHtml(feed.error)}</div>` : ""}
    <div class="rss-paper-grid">
      <section class="rss-panel">
        <h2>本期文章</h2>
        <p class="rss-sub">${refreshing ? "正在获取更新…" : list.length ? `共 ${list.length} 篇` : "暂无文章"}</p>
        <div class="rss-list" id="rssArticles">
          ${
            list.length
              ? list
                  .map(
                    (a) => `<button class="rss-art-item ${a.id === activeArticleId ? "active" : ""}" data-art="${escapeHtml(a.id)}">
                      <b>${escapeHtml(a.title)}</b>
                      <small>${a.published ? fmtDate(a.published) : ""}${a.author ? ` · ${escapeHtml(a.author)}` : ""}</small>
                    </button>`
                  )
                  .join("")
              : `<div class="rss-empty">${refreshing ? "正在刷新…" : "暂无文章，点击「刷新报纸」获取更新。"}</div>`
          }
        </div>
      </section>
      <section class="rss-panel rss-reader-panel">
        ${
          current
            ? `<div class="rss-reader" id="rssReader">
                <div class="rss-reader-head">
                  <div class="rss-reader-meta">
                    <span>${escapeHtml(title)}</span>
                    ${current.author ? `<span>· ${escapeHtml(current.author)}</span>` : ""}
                    ${current.published ? `<span>· ${fmtDate(current.published)}</span>` : ""}
                    ${current.link ? `<button class="btn sm ghost" id="rssOpenOrigin">打开原文</button>` : ""}
                  </div>
                  <h1>${escapeHtml(current.title)}</h1>
                </div>
                <div class="rss-content" id="rssContent">${sanitize(current.content || current.summary, current.link || feed.siteUrl || "")}</div>
              </div>`
            : `<div class="rss-empty">${refreshing ? "正在获取文章…" : "刷新后选择一篇文章开始阅读。"}</div>`
        }
      </section>
    </div>
  </section>`;

  el.querySelector("#rssBack")?.addEventListener("click", () => go("library"));
  el.querySelector("#rssRefresh")?.addEventListener("click", async () => {
    paintReader(feed);
    try {
      const articles = await fetchArticles(feed.id);
      await loadFeeds();
      const fresh = feeds.find((f) => f.id === feed.id) || feed;
      if (readerEl === el && document.body.contains(el)) {
        paintReader(fresh);
        toast(`已更新，共 ${articles.length} 篇文章`, "ok", 1800);
      }
    } catch (e) {
      toast(String(e?.message || e), "err", 3600);
      if (readerEl === el && document.body.contains(el)) paintReader(feed);
    }
  });
  el.querySelectorAll("[data-art]").forEach((btn) =>
    btn.addEventListener("click", () => {
      activeArticleId = btn.dataset.art;
      paintReader(feed);
      el.querySelector("#rssReader")?.scrollTo(0, 0);
    })
  );
  el.querySelector("#rssOpenOrigin")?.addEventListener("click", () => {
    if (current?.link) invoke("open_external", { url: current.link }).catch(() => {});
  });
  el.querySelector("#rssContent")?.addEventListener("click", (e) => {
    const a = e.target.closest("[data-rss-link]");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href");
    if (href && /^https?:/i.test(href)) invoke("open_external", { url: href }).catch(() => {});
  });
}