window.MR = window.MR || {};

/* 作者推荐：自动发现站点根目录 books/ 下的 EPUB，点击即可下载解析并直接阅读。
   发现顺序：
   1. ./books/manifest.json（可选，用于补充书名 / 作者 / 封面，或给不支持目录列表的主机使用）；
   2. ./books/ 目录索引（InfinityFree 可通过 books/.htaccess 的 Options +Indexes 开启，本地 python http.server 同样可用）。
   文件放进 books/ 后无需修改任何代码或清单即可被自动识别。 */
MR.recommend = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;

  let entries = null;       // null = 尚未加载
  let loading = null;
  const opening = new Set();

  function naturalCmp(a, b) { return String(a).localeCompare(String(b), "zh-CN", { numeric: true, sensitivity: "base" }); }

  function cleanRel(file) {
    let f = String(file || "").split("#")[0].split("?")[0].replace(/\\/g, "/").trim();
    f = f.replace(/^https?:\/\/[^/]+\//i, "");
    f = f.replace(/^\.?\//, "");
    const m = f.match(/(?:^|\/)books\/(.+)$/i);
    if (m) f = m[1];
    return f.replace(/^\/+/, "");
  }

  function isUsableEpub(f) {
    return /\.epub$/i.test(f) && !/(^|\/)\._/.test(f) && !/(^|\/)__MACOSX\//i.test(f) && !/(^|\/)\./.test(f);
  }

  function titleFromFile(file) {
    const base = String(file || "").replace(/^.*\//, "").replace(/\.[^.]+$/, "");
    return base.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim() || "未命名";
  }

  function urlOf(file) {
    const rel = String(file || "").split("/").map((seg) => encodeURIComponent(seg)).join("/");
    return "./books/" + rel;
  }

  function normalize(list) {
    const out = new Map();
    const add = (item, order) => {
      let file = "", meta = {};
      if (typeof item === "string") file = item;
      else if (item && typeof item === "object") {
        file = item.file || item.href || item.name || item.path || item.url || "";
        meta = item;
      }
      file = cleanRel(file);
      if (!isUsableEpub(file)) return;
      const key = file.toLowerCase();
      const prev = out.get(key);
      const title = String(meta.title || "").trim();
      const author = String(meta.author || "").trim();
      const cover = String(meta.cover || "").trim();
      const base = prev || { file, url: urlOf(file), title: titleFromFile(file), author: "", cover: "", order: order == null ? 9999 : order };
      out.set(key, Object.assign({}, base, {
        file,
        url: meta.url && /^https?:\/\//i.test(meta.url) ? meta.url : (prev && prev.url) || urlOf(file),
        title: title || base.title,
        author: author || base.author || "",
        cover: cover || base.cover || "",
      }));
    };
    if (Array.isArray(list)) list.forEach((it, i) => add(it, i));
    else if (list && Array.isArray(list.books)) list.books.forEach((it, i) => add(it, i));
    else if (list && typeof list === "object") Object.keys(list).forEach((k, i) => {
      const v = list[k];
      if (typeof v === "string") add({ file: k, title: v }, i);
      else add(Object.assign({ file: k }, v || {}), i);
    });
    return out;
  }

  async function readManifest() {
    try {
      const res = await fetch("./books/manifest.json", { cache: "no-store" });
      if (!res.ok) return new Map();
      const text = await res.text();
      if (!text.trim()) return new Map();
      return normalize(JSON.parse(text));
    } catch (e) { return new Map(); }
  }

  async function readDirectory() {
    try {
      const res = await fetch("./books/", { cache: "no-store" });
      if (!res.ok) return new Map();
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "text/html");
      if (!doc || !doc.body) return new Map();
      const list = [];
      doc.querySelectorAll("a[href]").forEach((a) => {
        const href = a.getAttribute("href") || "";
        if (!href || /^[?#]/.test(href)) return;
        let p = href.split("#")[0].split("?")[0];
        try { p = decodeURIComponent(p); } catch (e) {}
        if (!/\.epub$/i.test(p)) return;
        const rel = cleanRel(p);
        if (!isUsableEpub(rel)) return;
        list.push(rel);
      });
      // 去重，避免 fancy index 中同一文件多个链接（图标 / 名称）
      return normalize(Array.from(new Set(list)));
    } catch (e) { return new Map(); }
  }

  function discover() {
    if (loading) return loading;
    loading = (async () => {
      const [manifest, listed] = await Promise.all([readManifest(), readDirectory()]);
      const merged = new Map();
      listed.forEach((v, k) => merged.set(k, v));
      manifest.forEach((v, k) => {
        const prev = merged.get(k);
        if (prev) {
          merged.set(k, Object.assign({}, prev, {
            title: v.title && v.title !== titleFromFile(v.file) ? v.title : prev.title,
            author: v.author || prev.author,
            cover: v.cover || prev.cover,
            url: (v.url && v.url !== urlOf(v.file)) ? v.url : prev.url,
            order: v.order,
          }));
        } else merged.set(k, v);
      });
      const arr = Array.from(merged.values());
      arr.sort((a, b) => (a.order - b.order) || naturalCmp(a.file, b.file));
      entries = arr;
      return entries;
    })().finally(() => { loading = null; });
    return loading;
  }

  function coverHtml(item) {
    let fallback = "";
    if (MR.library && MR.library.coverHtml) {
      fallback = MR.library.coverHtml({ id: "rec:" + item.file, title: item.title, author: item.author || "作者推荐", format: "EPUB" });
    }
    const img = item.cover ? '<img src="' + esc(item.cover) + '" alt="" loading="lazy" onerror="this.remove()">' : "";
    return fallback + img;
  }

  function sectionHtml() {
    if (!entries || !entries.length) return "";
    return '<div class="lib-section-head rec-section-head"><h3>' + MR.icon("sparkle") + '作者推荐</h3>' +
        '<span class="lib-count">' + entries.length + ' 本 · 点击直接阅读</span></div>' +
      '<div class="rec-strip" id="libRecStrip">' + entries.map((it) =>
        '<button class="rec-card" data-rec="' + esc(it.file) + '" aria-label="阅读《' + esc(it.title) + '》">' +
          '<div class="rec-cover">' + coverHtml(it) + '<span class="cv-badge">EPUB</span></div>' +
          '<div class="rec-title">' + esc(it.title) + '</div>' +
          '<div class="rec-meta">' + esc(it.author || "点击直接阅读") + '</div>' +
        '</button>').join("") + '</div>';
  }

  function paint(host) {
    if (!host || !host.isConnected) return;
    host.innerHTML = sectionHtml();
    host.querySelectorAll("[data-rec]").forEach((el) => {
      el.addEventListener("click", () => {
        if (MR.bridge && MR.bridge.haptic) MR.bridge.haptic();
        openItem(el.dataset.rec);
      });
    });
  }

  function mount(root) {
    if (!root) return;
    const host = root.querySelector("#libRecMount");
    if (!host) return;
    if (entries !== null) { paint(host); return; }
    host.innerHTML = "";
    discover().then(() => paint(host)).catch(() => {});
  }

  /* ---------------- 独立「作者推荐」页面（像书架一样平铺全部推荐，不再受横向溢出限制） ---------------- */
  const pageUi = { root: null, query: "" };

  function recCardHtml(it) {
    const inLib = !!findExisting(it.file);
    return '<button class="rec-card" data-rec="' + esc(it.file) + '" aria-label="阅读《' + esc(it.title) + '》">' +
      '<div class="rec-cover">' + coverHtml(it) + '<span class="cv-badge">EPUB</span>' + (inLib ? '<span class="rec-inlib">已在书架</span>' : '') + '</div>' +
      '<div class="rec-title">' + esc(it.title) + '</div>' +
      '<div class="rec-meta">' + esc(it.author || "点击直接阅读") + '</div>' +
    '</button>';
  }

  function paintList() {
    const root = pageUi.root;
    if (!root || !root.isConnected) return;
    const host = root.querySelector("#recListArea");
    if (!host) return;
    const q = pageUi.query.trim().toLowerCase();
    const list = (entries || []).filter((it) => {
      if (!q) return true;
      return String(it.title || "").toLowerCase().includes(q) || String(it.author || "").toLowerCase().includes(q) || String(it.file || "").toLowerCase().includes(q);
    });
    let html = '<div class="lib-section-head rec-section-head"><h3>' + MR.icon("sparkle") + '作者推荐</h3>' +
      '<span class="lib-count">' + (entries || []).length + ' 本 · 点击直接阅读</span></div>';
    if (!(entries || []).length) {
      html += '<div class="empty"><div class="empty-ico">' + MR.icon("bookSmall") + '</div><h3>暂时没有作者推荐</h3><p>把 EPUB 放进站点 books/ 目录，刷新后即可在这里看到。</p></div>';
    } else if (!list.length) {
      html += '<div class="empty"><div class="empty-ico">' + MR.icon("search") + '</div><h3>没有找到匹配的推荐</h3><p>换一个书名或作者试试。</p></div>';
    } else {
      html += '<div class="books grid rec-books" id="recBooks">' + list.map(recCardHtml).join("") + '</div>';
    }
    host.innerHTML = html;
    host.querySelectorAll("[data-rec]").forEach((el) => {
      el.addEventListener("click", () => {
        if (MR.bridge && MR.bridge.haptic) MR.bridge.haptic();
        openItem(el.dataset.rec);
      });
    });
  }

  function paintPage() {
    const root = pageUi.root;
    if (!root || !root.isConnected) return;
    root.innerHTML = '<div class="rec-page">' +
      '<div class="lib-search-row"><div class="search-box">' + MR.icon("search") +
        '<input id="recSearch" type="search" placeholder="搜索推荐书名或作者" value="' + esc(pageUi.query) + '" autocomplete="off">' +
      '</div></div>' +
      '<div id="recListArea"></div>' +
    '</div>';
    const input = root.querySelector("#recSearch");
    if (input) {
      input.addEventListener("input", () => {
        pageUi.query = input.value || "";
        paintList();
      });
    }
    paintList();
  }

  function render(root) {
    if (!root) return;
    pageUi.root = root;
    if (entries !== null) { paintPage(); return; }
    root.innerHTML = '<div class="rec-page"><div class="rec-loading">正在读取作者推荐…</div></div>';
    discover().then(() => paintPage()).catch(() => { entries = entries || []; paintPage(); });
  }
  function findExisting(file) {
    const low = String(file || "").toLowerCase();
    return state().library.find((b) => b && (String(b.originFile || "").toLowerCase() === low || (b.format === "EPUB" && String(b.sourceName || "").toLowerCase() === low)));
  }

  function makeFile(buf, name) {
    try { return new File([buf], name, { type: "application/epub+zip" }); } catch (e) {}
    const blob = new Blob([buf], { type: "application/epub+zip" });
    try { blob.name = name; } catch (e) {}
    return blob;
  }

  async function openItem(file) {
    if (!file || opening.has(file)) return;
    const item = (entries || []).find((x) => x.file === file) || { file, url: urlOf(file), title: titleFromFile(file) };
    const exist = findExisting(file);
    if (exist) { MR.reader.open(exist.id); return; }
    opening.add(file);
    let sheet = null;
    try {
      sheet = MR.ui.openSheet({
        title: "正在加载作者推荐",
        sub: item.title,
        html: '<div class="import-item working"><div class="imp-ico">' + MR.icon("bookSmall") + '</div>' +
          '<div class="imp-main"><b>' + esc(item.title) + '</b><small id="recLoadSub">正在从 books/ 下载 EPUB…</small></div>' +
          '<span class="imp-state">加载中</span></div>',
      });
      const res = await fetch(item.url, { cache: "no-cache" });
      if (!res.ok) throw new Error(res.status === 404 ? "books/ 中未找到该 EPUB，请确认文件已上传" : "下载失败（HTTP " + res.status + "）");
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength < 100) throw new Error("EPUB 文件为空或下载不完整");
      if (sheet && sheet.close) { sheet.close(); sheet = null; }
      await U.sleep(360);
      const fileObj = makeFile(buf, file);
      const before = state().library.length;
      const result = await MR.importer.importFiles([fileObj]);
      await MR.library.ensureCoverUrls();
      const book = findExisting(file) || state().library.find((b) => b.format === "EPUB" && b.sourceName === file) || (state().library.length > before ? state().library[0] : null);
      if (!book) {
        MR.ui.toast("《" + item.title + "》无法解析，请检查 EPUB 文件是否完整", "err", 3000);
        return;
      }
      if (!book.originFile) { book.origin = "author"; book.originFile = file; try { await MR.store.persistBook(book); } catch (e) {} }
      MR.library.refresh();
      await U.sleep(920);
      MR.reader.open(book.id);
    } catch (err) {
      console.warn("author book load fail", file, err);
      if (sheet && sheet.close) sheet.close();
      MR.ui.toast("加载失败：" + String((err && err.message) || err).slice(0, 90), "err", 3200);
    } finally {
      opening.delete(file);
    }
  }

  MR.recommend = { load: discover, mount, render, openItem, get entries() { return entries; } };
  return MR.recommend;
})();