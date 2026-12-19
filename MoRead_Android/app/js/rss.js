window.MR = window.MR || {};

/* RSS 报纸：订阅管理、抓取解析（RSS 2.0 / Atom / RDF）、报纸列表页、文章阅读 */
MR.rss = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;

  const cacheMem = {};   // feedId -> {title, items, fetchedAt}
  let readMap = null;    // itemId -> 1
  const pages = [];      // 打开的报纸页面栈 {el, feedId}
  const article = { open: false, itemId: "", feedId: "" };
  let initialized = false;

  function feeds() { return state().settings.rssFeeds || []; }
  function findFeed(id) { return feeds().find((f) => f.id === id); }
  function saveFeeds() { MR.store.saveSettings(); MR.store.persistSettingsNow(); }

  async function init() {
    if (initialized) return;
    initialized = true;
    readMap = (await MR.db.kvGet("rss_read", null)) || {};
    for (const f of feeds()) {
      try {
        const c = await MR.db.kvGet("rss_cache_" + f.id, null);
        if (c && Array.isArray(c.items)) cacheMem[f.id] = c;
      } catch (e) {}
    }
  }
  function saveReadMap() { try { MR.db.kvSet("rss_read", readMap || {}); } catch (e) {} }
  async function ensureReadMap() { if (!readMap) readMap = (await MR.db.kvGet("rss_read", null)) || {}; return readMap; }

  function statusText(feedId) {
    const c = cacheMem[feedId];
    if (!c || !c.fetchedAt) return "尚未刷新 · 点击抓取";
    return c.items.length + " 篇 · " + U.fmtAgo(c.fetchedAt) + "更新";
  }
  function unreadCount(feedId) {
    const c = cacheMem[feedId];
    if (!c) return 0;
    return c.items.filter((it) => !(readMap && readMap[it.id])).length;
  }

  /* ============================ 解析 ============================ */
  function localName(el) { return (el.localName || el.nodeName || "").toLowerCase().replace(/^.*:/, ""); }
  function firstText(parent, names) {
    for (const n of names) {
      const list = parent.getElementsByTagNameNS ? parent.getElementsByTagNameNS("*", n) : [];
      for (let i = 0; i < list.length; i++) {
        if (list[i].parentNode === parent || true) {
          const v = (list[i].textContent || "").trim();
          if (v) return v;
        }
      }
    }
    return "";
  }
  function directText(parent, name) {
    for (let i = 0; i < parent.children.length; i++) {
      if (localName(parent.children[i]) === name) return (parent.children[i].textContent || "").trim();
    }
    return "";
  }
  function absUrl(href, base) {
    if (!href) return "";
    try { return new URL(href, base).href; } catch (e) { return href; }
  }
  function absolutize(html, base) {
    try {
      const doc = new DOMParser().parseFromString("<div id='r'>" + html + "</div>", "text/html");
      const root = doc.getElementById("r");
      root.querySelectorAll("img[src]").forEach((img) => { img.setAttribute("src", absUrl(img.getAttribute("src"), base)); });
      root.querySelectorAll("a[href]").forEach((a) => { a.setAttribute("href", absUrl(a.getAttribute("href"), base)); });
      return root.innerHTML;
    } catch (e) { return html; }
  }

  function parseFeed(xmlText, baseUrl) {
    const text = String(xmlText || "").replace(/^\uFEFF/, "").trim();
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const err = doc.getElementsByTagName("parsererror")[0];
    if (err) throw new Error("订阅源不是有效的 XML / RSS");
    const root = doc.documentElement;
    const kind = localName(root);
    let feedTitle = "", rawItems = [];
    if (kind === "rss" || kind === "rdf") {
      const channel = doc.getElementsByTagName("channel")[0] || root;
      feedTitle = directText(channel, "title") || firstText(channel, ["title"]);
      rawItems = Array.from(doc.getElementsByTagName("item"));
    } else if (kind === "feed") {
      feedTitle = directText(root, "title") || firstText(root, ["title"]);
      rawItems = Array.from(root.children).filter((el) => localName(el) === "entry");
    } else if (kind === "html") {
      throw new Error("该链接是网页而不是 RSS 订阅源");
    } else {
      throw new Error("无法识别的订阅格式：" + kind);
    }
    const items = [];
    rawItems.forEach((it) => {
      const title = directText(it, "title") || firstText(it, ["title"]) || "无标题";
      // 链接
      let link = "";
      const linkEls = Array.from(it.children).filter((el) => localName(el) === "link");
      for (const le of linkEls) {
        const rel = (le.getAttribute("rel") || "alternate").toLowerCase();
        const href = le.getAttribute("href");
        if (href && (rel === "alternate" || rel === "self")) { link = href; break; }
        if (!href && le.textContent && le.textContent.trim() && !link) link = le.textContent.trim();
      }
      if (!link) link = directText(it, "guid") || directText(it, "id") || "";
      if (link && !/^https?:/i.test(link)) link = absUrl(link, baseUrl);
      const dateStr = directText(it, "pubdate") || directText(it, "published") || directText(it, "updated") || directText(it, "date") || firstText(it, ["pubDate", "published", "updated"]);
      let ts = 0;
      if (dateStr) { const t = Date.parse(dateStr); if (!isNaN(t)) ts = t; }
      const author = directText(it, "author") || directText(it, "creator") || firstText(it, ["author"]) || "";
      let content = "";
      const enc = it.getElementsByTagName("content:encoded")[0];
      if (enc && enc.textContent) content = enc.textContent.trim();
      if (!content) {
        const cEls = Array.from(it.children).filter((el) => localName(el) === "content" || localName(el) === "encoded");
        if (cEls[0] && cEls[0].textContent) content = cEls[0].textContent.trim();
      }
      let desc = directText(it, "description") || directText(it, "summary") || "";
      if (!content) content = desc;
      if (!desc) desc = content;
      const cleanText = MR.text.stripHtml(MR.text.sanitizeHtml(desc)).replace(/\s+/g, " ").trim();
      const id = U.hashString((directText(it, "guid") || directText(it, "id") || link || title) + "|" + (ts || dateStr || "")).toString(36);
      items.push({
        id, title: title.replace(/\s+/g, " ").trim(), link,
        author: author.replace(/\s+/g, " ").trim().slice(0, 60), ts,
        summary: cleanText.slice(0, 220),
        content: MR.text.sanitizeHtml(absolutize(content, link || baseUrl)),
      });
    });
    // 按时间排序（没有时间的保持原顺序靠后）
    if (items.some((i) => i.ts > 0)) items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return { title: feedTitle.replace(/\s+/g, " ").trim(), items };
  }

  /* ============================ 抓取 ============================ */
  async function refreshFeed(feedId, opts) {
    opts = opts || {};
    const feed = findFeed(feedId);
    if (!feed) return null;
    let res = await MR.bridge.http(feed.url, { method: "GET", timeout: 25000 });
    if (!res.ok && res.status === 0) {
      // 直连失败时尝试 http 回退（部分站点 HTTPS 证书异常）
      if (/^https:/i.test(feed.url)) {
        const alt = await MR.bridge.http(feed.url.replace(/^https:/i, "http:"), { method: "GET", timeout: 25000 });
        if (alt.ok) res = alt;
      }
    }
    if (!res.ok) throw new Error(res.error || ("HTTP " + res.status));
    const parsed = parseFeed(res.body, feed.url);
    const cache = { title: parsed.title || feed.title || "未命名订阅", items: parsed.items, fetchedAt: Date.now() };
    cacheMem[feedId] = cache;
    try { await MR.db.kvSet("rss_cache_" + feedId, cache); } catch (e) {}
    if (parsed.title && parsed.title !== feed.title) {
      feed.title = parsed.title;
      if (feed.autoTitle !== false) { saveFeeds(); }
    }
    return cache;
  }

  /* ============================ 订阅管理 ============================ */
  function openManager() {
    const html =
      '<div id="rssFeedsBox"></div>' +
      '<div class="sub-block" style="margin-top:14px"><h4>添加订阅</h4>' +
        '<div class="field"><input class="input" id="rssNewUrl" type="url" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://example.com/feed.xml"></div>' +
        '<div class="field"><input class="input" id="rssNewName" type="text" placeholder="备注名称（可选，自动识别）"></div>' +
        '<button class="btn primary block" id="rssAddBtn">' + MR.icon("plus") + "添加订阅</button>" +
        '<div class="sub-note">支持 RSS 2.0、Atom 与 RDF 格式。留空名称时会自动读取订阅源标题；若站点抓取失败，请检查链接是否正确或稍后重试。</div>' +
      "</div>";
    let sheet = null;
    const renderBox = () => {
      const box = sheet.sheet.querySelector("#rssFeedsBox");
      if (!box) return;
      const fs = feeds();
      if (!fs.length) {
        box.innerHTML = '<div class="empty" style="padding:18px 10px 6px"><div class="empty-ico" style="width:58px;height:58px;border-radius:20px;margin-bottom:10px">' + MR.icon("rss") + '</div><h3 style="font-size:14.5px">还没有订阅</h3><p style="margin-bottom:0">在下方粘贴一个 RSS / Atom 链接，添加后这里就像报架一样更新。</p></div>';
        return;
      }
      box.innerHTML = '<div class="set-card" style="padding:2px 15px">' + fs.map((f) => {
        const unread = unreadCount(f.id);
        return '<div class="feed-row" data-feed-id="' + esc(f.id) + '">' +
          '<div class="fr-main" data-ropen="' + esc(f.id) + '" style="cursor:pointer"><b>' + esc(f.title || f.url) + '</b><small>' + esc(f.url) + " · " + esc(statusText(f.id)) + "</small></div>" +
          '<button class="icon-btn sm plain" data-rrefresh="' + esc(f.id) + '" aria-label="刷新">' + MR.icon("refresh") + "</button>" +
          '<button class="icon-btn sm plain" data-redit="' + esc(f.id) + '" aria-label="重命名">' + MR.icon("edit") + "</button>" +
          '<button class="icon-btn sm plain" data-rdel="' + esc(f.id) + '" aria-label="删除">' + MR.icon("trash") + "</button>" +
          "</div>";
      }).join("") + "</div>";
    };
    sheet = MR.ui.openSheet({
      title: "RSS 报纸", sub: "订阅网站与博客，像翻报纸一样阅读", html,
      onMount: async (body) => {
        await init(); await ensureReadMap();
        renderBox();
        body.addEventListener("click", async (e) => {
          const add = e.target.closest("#rssAddBtn");
          if (add) {
            const url = (body.querySelector("#rssNewUrl").value || "").trim();
            const name = (body.querySelector("#rssNewName").value || "").trim();
            if (!/^https?:\/\/.+/i.test(url)) { MR.ui.toast("请输入以 http:// 或 https:// 开头的订阅链接", "err"); return; }
            add.disabled = true; add.textContent = "正在验证订阅源…";
            try {
              const res = await MR.bridge.http(url, { method: "GET", timeout: 25000 });
              if (!res.ok) throw new Error(res.error || ("HTTP " + res.status));
              const parsed = parseFeed(res.body, url);
              const feed = { id: U.uid("fd"), url, title: name || parsed.title || "未命名订阅", addedAt: Date.now(), autoTitle: !name };
              state().settings.rssFeeds = feeds().concat([feed]);
              saveFeeds();
              cacheMem[feed.id] = { title: feed.title, items: parsed.items, fetchedAt: Date.now() };
              await MR.db.kvSet("rss_cache_" + feed.id, cacheMem[feed.id]);
              body.querySelector("#rssNewUrl").value = ""; body.querySelector("#rssNewName").value = "";
              MR.ui.toast("已添加「" + feed.title + "」· " + parsed.items.length + " 篇", "ok");
              renderBox();
              if (MR.library && state().view === "library") MR.library.refresh();
            } catch (err) {
              MR.ui.toast("添加失败：" + (err && err.message || err), "err", 3000);
            }
            add.disabled = false; add.innerHTML = MR.icon("plus") + "添加订阅";
            return;
          }
          const ref = e.target.closest("[data-rrefresh]");
          if (ref) {
            const id = ref.dataset.rrefresh;
            ref.style.animation = "spin .8s linear infinite";
            try { const c = await refreshFeed(id); MR.ui.toast("已更新 · " + c.items.length + " 篇", "ok", 1400); }
            catch (err) { MR.ui.toast("刷新失败：" + (err && err.message || err), "err", 2600); }
            ref.style.animation = "";
            renderBox();
            if (MR.library) MR.library.refresh();
            return;
          }
          const edit = e.target.closest("[data-redit]");
          if (edit) {
            const f = findFeed(edit.dataset.redit);
            if (!f) return;
            const name = await MR.ui.prompt("重命名订阅", f.title || "", { placeholder: "订阅名称", okText: "保存" });
            if (name === null) return;
            f.title = String(name).trim() || f.title; f.autoTitle = false; saveFeeds();
            renderBox(); if (MR.library) MR.library.refresh();
            return;
          }
          const del = e.target.closest("[data-rdel]");
          if (del) {
            const f = findFeed(del.dataset.rdel);
            if (!f) return;
            const ok = await MR.ui.confirm("删除订阅？", "将移除「" + (f.title || f.url) + "」及其缓存的文章。", { okText: "删除", danger: true });
            if (!ok) return;
            state().settings.rssFeeds = feeds().filter((x) => x.id !== f.id);
            saveFeeds();
            delete cacheMem[f.id];
            try { await MR.db.del("kv", "rss_cache_" + f.id); } catch (e) {}
            renderBox(); if (MR.library) MR.library.refresh();
            return;
          }
          const open = e.target.closest("[data-ropen]");
          if (open) {
            sheet.close();
            setTimeout(() => openFeed(open.dataset.ropen), 160);
          }
        });
      },
    });
  }

  /* ============================ 报纸页面 ============================ */
  function openFeed(feedId) {
    const feed = findFeed(feedId);
    if (!feed) { MR.ui.toast("订阅不存在"); return; }
    init();
    // 若已打开同样的页面则复用
    const exist = pages.find((p) => p.feedId === feedId);
    if (exist) return;
    const root = document.getElementById("subpageRoot");
    const el = document.createElement("section");
    el.className = "subpage";
    el.innerHTML =
      '<header class="sub-header">' +
        '<button class="icon-btn plain" data-rback="1" aria-label="返回">' + MR.icon("left") + "</button>" +
        "<h2>" + esc(feed.title || "报纸") + "</h2>" +
        '<button class="icon-btn plain" data-rrefresh="1" aria-label="刷新">' + MR.icon("refresh") + "</button>" +
      "</header>" +
      '<div class="sub-body" id="rssFeedBody"></div>';
    root.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("show")));
    const rec = { el, feedId };
    pages.push(rec);
    const body = el.querySelector("#rssFeedBody");

    const paint = () => {
      const c = cacheMem[feedId];
      if (!c) { body.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("rss") + '</div><h3>正在抓取报纸…</h3><p>稍等片刻，文章马上送到。</p></div>'; return; }
      if (!c.items.length) { body.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("rss") + "</div><h3>这个订阅源暂时没有文章</h3><p>下拉或点击右上角刷新再试试。</p></div>"; return; }
      body.innerHTML = '<div class="lib-count" style="margin:0 4px 10px">共 ' + c.items.length + " 篇 · " + (c.fetchedAt ? U.fmtAgo(c.fetchedAt) + "更新" : "") + "</div>" +
        c.items.map((it, i) => {
          const unread = !(readMap && readMap[it.id]);
          return '<button class="paper-card" data-item="' + esc(it.id) + '" style="width:100%;text-align:left">' +
            '<div class="pc-num"><b>' + String(i + 1).padStart(2, "0") + "</b>篇</div>" +
            '<div class="pc-main"><h4>' + (unread ? '<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--accent);margin-right:6px;vertical-align:middle"></span>' : "") + esc(it.title) + "</h4>" +
            (it.summary ? "<p>" + esc(it.summary) + "</p>" : "") +
            "<small>" + (it.author ? esc(it.author) + " · " : "") + (it.ts ? U.fmtDate(it.ts, false) : "时间未知") + (unread ? " · 未读" : "") + "</small></div>" +
          "</button>";
        }).join("");
    };

    const load = async (force) => {
      await init(); await ensureReadMap();
      const c = cacheMem[feedId];
      if (!c || force || Date.now() - (c.fetchedAt || 0) > 5 * 60 * 1000) {
        const btn = el.querySelector("[data-rrefresh]");
        if (btn) btn.style.animation = "spin .8s linear infinite";
        try { await refreshFeed(feedId); }
        catch (err) { if (!cacheMem[feedId]) { body.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("wifi") + "</div><h3>抓取失败</h3><p>" + esc(String(err && err.message || err).slice(0, 140)) + "</p><button class=\"btn primary\" data-retry=\"1\">重试</button></div>"; } else { MR.ui.toast("刷新失败，显示缓存内容", "err", 2000); } }
        if (btn) btn.style.animation = "";
      }
      paint();
      if (MR.library && state().view === "library") MR.library.refresh();
    };

    body.addEventListener("click", async (e) => {
      if (e.target.closest("[data-retry]")) { body.innerHTML = ""; load(true); return; }
      const card = e.target.closest("[data-item]");
      if (!card) return;
      const item = ((cacheMem[feedId] || {}).items || []).find((x) => x.id === card.dataset.item);
      if (!item) return;
      await ensureReadMap();
      readMap[item.id] = 1; saveReadMap();
      // 限制 readMap 体积
      const keys = Object.keys(readMap);
      if (keys.length > 3000) { const trimmed = {}; keys.sort((a, b) => (readMap[b] || 0) - (readMap[a] || 0)).slice(0, 2000).forEach(() => {}); }
      openArticle(feedId, item);
      paint();
    });
    el.querySelector("[data-rback]").addEventListener("click", () => back());
    el.querySelector("[data-rrefresh]").addEventListener("click", async () => {
      const btn = el.querySelector("[data-rrefresh]");
      btn.style.animation = "spin .8s linear infinite";
      try { await refreshFeed(feedId); MR.ui.toast("已刷新", "ok", 1200); } catch (err) { MR.ui.toast("刷新失败：" + (err && err.message || err), "err", 2600); }
      btn.style.animation = "";
      paint();
    });
    paint();
    load(false);
  }

  /* ============================ 文章阅读 ============================ */
  function openArticle(feedId, item) {
    const feed = findFeed(feedId) || { title: "报纸" };
    const view = document.getElementById("articleView");
    view.querySelector("#artFeed").textContent = cacheMem[feedId] && cacheMem[feedId].title || feed.title || "报纸";
    view.querySelector("#artSub").textContent = (item.ts ? U.fmtDate(item.ts, true) : "") + (item.author ? " · " + item.author : "");
    const scroll = view.querySelector("#articleScroll");
    const bodyHtml = item.content || "<p>" + esc(item.summary || "（本文没有正文，点击右上角在浏览器中阅读原文）") + "</p>";
    scroll.innerHTML = '<h1>' + esc(item.title) + "</h1>" +
      '<div class="art-meta">' + (item.author ? "<span>" + esc(item.author) + "</span>" : "") + (item.ts ? "<span>" + esc(U.fmtDate(item.ts, true)) + "</span>" : "") + "<span>" + esc(view.querySelector("#artFeed").textContent) + "</span></div>" +
      '<div class="art-body">' + bodyHtml + "</div>" +
      '<div style="margin:26px 0 10px;display:flex;gap:10px;flex-wrap:wrap">' +
        (item.link ? '<button class="btn" id="artOpenBtn">' + MR.icon("external") + "阅读原文</button>" : "") +
        '<button class="btn" id="artShareBtn">' + MR.icon("share") + "分享文章</button>" +
      "</div>";
    scroll.scrollTop = 0;
    view.classList.add("show");
    view.setAttribute("aria-hidden", "false");
    article.open = true; article.itemId = item.id; article.feedId = feedId; article.item = item;
    const openBtn = scroll.querySelector("#artOpenBtn");
    if (openBtn) openBtn.addEventListener("click", () => { if (item.link) MR.bridge.openExternal(item.link); });
    const shareBtn = scroll.querySelector("#artShareBtn");
    if (shareBtn) shareBtn.addEventListener("click", () => MR.bridge.shareText(item.title + "\n" + (item.link || ""), view.querySelector("#artFeed").textContent));
  }

  function closeArticle() {
    const view = document.getElementById("articleView");
    view.classList.remove("show");
    view.setAttribute("aria-hidden", "true");
    article.open = false;
  }

  function back() {
    if (article.open) { closeArticle(); return true; }
    if (pages.length) {
      const rec = pages.pop();
      rec.el.classList.remove("show");
      setTimeout(() => rec.el.remove(), 330);
      return true;
    }
    return false;
  }
  function isOpen() { return article.open || pages.length > 0; }
  function closeAll() {
    if (article.open) closeArticle();
    pages.splice(0).forEach((rec) => { rec.el.classList.remove("show"); setTimeout(() => rec.el.remove(), 330); });
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest('[data-art="back"]')) {
      if (article.open) closeArticle(); else back();
    } else if (e.target.closest('[data-art="open"]')) {
      if (article.item && article.item.link) MR.bridge.openExternal(article.item.link);
    }
  });

  MR.rss = { init, openManager, openFeed, back, isOpen, closeAll, unreadCount, statusText, refreshFeed, parseFeed };
  return MR.rss;
})();