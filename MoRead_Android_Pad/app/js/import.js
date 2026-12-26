window.MR = window.MR || {};

/* 电子书解析与导入：TXT / EPUB / FB2 / Markdown / HTML / CBZ(图片ZIP) */
MR.importer = (function () {
  const U = MR.util;
  const T = MR.text;

  const MIME = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
    bmp: "image/bmp", svg: "image/svg+xml", ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
  };
  function mimeOf(path) {
    const m = String(path).toLowerCase().match(/\.([a-z0-9]+)(?:[?#].*)?$/);
    return (m && MIME[m[1]]) || "application/octet-stream";
  }
  function extOf(name) {
    const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }
  function stripExt(name) {
    return String(name || "").replace(/\.[^.]+$/, "");
  }
  function resolvePath(baseDir, href) {
    let h = String(href || "").split("#")[0];
    try { h = decodeURIComponent(h); } catch (e) {}
    h = h.replace(/\\/g, "/");
    const parts = (h.startsWith("/") ? h.slice(1) : (baseDir || "") + h).split("/");
    const out = [];
    parts.forEach((p) => {
      if (!p || p === ".") return;
      if (p === "..") out.pop(); else out.push(p);
    });
    return out.join("/");
  }
  function dirOf(path) {
    const i = String(path).lastIndexOf("/");
    return i >= 0 ? path.slice(0, i + 1) : "";
  }
  const naturalCmp = (a, b) => a.localeCompare(b, "zh-CN", { numeric: true, sensitivity: "base" });

  /* ============================ TXT ============================ */
  function parseTxt(u8, filename) {
    const text = T.decodeBuffer(u8);
    let title = stripExt(filename), author = "";
    const headLines = text.replace(/^\uFEFF/, "").split(/\r?\n/).slice(0, 8).map((l) => l.trim()).filter(Boolean);
    for (const l of headLines) {
      let m = l.match(/^(?:作\s*者|著|author)\s*[:：]\s*(.{1,30})$/i);
      if (m && !author) { author = m[1].trim(); continue; }
      m = l.match(/^(?:书\s*名|title)\s*[:：]\s*(.{1,50})$/i);
      if (m && !title) { title = m[1].trim(); continue; }
    }
    const res = T.splitTxtChapters(text, title);
    return { title, author, chapters: res.chapters, wordCount: res.wordCount, images: {}, cover: null, format: "TXT" };
  }

  /* ============================ EPUB ============================ */
  function parseEpub(u8, filename) {
    const zip = MR.zip.readZip(u8);
    let opfPath = null;
    const container = zip.get("META-INF/container.xml");
    if (container) {
      const xml = T.decodeBuffer(container);
      const m = xml.match(/full-path\s*=\s*["']([^"']+)["']/i);
      if (m) opfPath = resolvePath("", m[1]);
    }
    if (!opfPath || !zip.has(opfPath)) {
      opfPath = zip.names.find((n) => /\.opf$/i.test(n)) || null;
    }
    if (!opfPath) throw new Error("EPUB 缺少 OPF 文件");
    const opfDir = dirOf(opfPath);
    const opfXml = T.decodeBuffer(zip.get(opfPath));
    const doc = new DOMParser().parseFromString(opfXml, "application/xml");
    const pickText = (names) => {
      for (const n of names) {
        const el = doc.getElementsByTagName(n)[0];
        if (el && el.textContent) return el.textContent.trim();
      }
      for (const n of names) {
        const local = n.split(":").pop();
        const list = doc.getElementsByTagNameNS("*", local);
        for (let i = 0; i < list.length; i++) {
          const p = list[i].parentNode;
          const pn = (p && p.nodeName || "").toLowerCase();
          if (n.includes(":") ? pn.includes(n.split(":")[0].toLowerCase()) : (pn === "metadata" || pn.endsWith(":metadata"))) {
            if (list[i].textContent) return list[i].textContent.trim();
          }
        }
      }
      return "";
    };
    const title = pickText(["dc:title", "title"]) || stripExt(filename);
    let author = pickText(["dc:creator", "creator"]);
    if (/^(佚名|unknown|calibre)$/i.test(author)) author = author;

    const manifest = {};
    let navPath = null, ncxPath = null, coverId = "";
    const metas = doc.getElementsByTagName("meta");
    for (let i = 0; i < metas.length; i++) {
      const m = metas[i];
      if ((m.getAttribute("name") || "").toLowerCase() === "cover") coverId = m.getAttribute("content") || "";
    }
    const items = doc.getElementsByTagName("item");
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const id = it.getAttribute("id") || "";
      const href = it.getAttribute("href") || "";
      const type = (it.getAttribute("media-type") || "").toLowerCase();
      const props = (it.getAttribute("properties") || "").toLowerCase();
      const full = resolvePath(opfDir, href);
      manifest[id] = { id, href, full, type, props };
      if (props.split(/\s+/).includes("nav")) navPath = full;
      if (type === "application/x-dtbncx+xml") ncxPath = full;
      if (props.split(/\s+/).includes("cover-image") && !coverId) coverId = id;
    }

    // 目录映射
    const tocMap = {};
    const addToc = (href, label) => {
      const p = resolvePath(dirOf(navPath || ncxPath || opfPath), href);
      const key = p.toLowerCase();
      if (label && !tocMap[key]) tocMap[key] = label.replace(/\s+/g, " ").trim();
    };
    if (navPath && zip.has(navPath)) {
      try {
        const navDoc = new DOMParser().parseFromString(T.decodeBuffer(zip.get(navPath)), "text/html");
        const navs = Array.from(navDoc.querySelectorAll("nav"));
        let tocNav = navs.find((n) => /toc/i.test(n.getAttribute("epub:type") || n.getAttribute("type") || "")) || navs[0];
        if (tocNav) {
          tocNav.querySelectorAll("a[href]").forEach((a) => addToc(a.getAttribute("href"), a.textContent));
        }
      } catch (e) {}
    }
    if (ncxPath && zip.has(ncxPath)) {
      try {
        const ncx = new DOMParser().parseFromString(T.decodeBuffer(zip.get(ncxPath)), "application/xml");
        const nps = ncx.getElementsByTagName("navPoint");
        for (let i = 0; i < nps.length; i++) {
          const lab = nps[i].getElementsByTagName("text")[0];
          const con = nps[i].getElementsByTagName("content")[0];
          if (lab && con) addToc(con.getAttribute("src") || "", lab.textContent);
        }
      } catch (e) {}
    }

    // 封面（v1.17-1227：支持 EPUB2 meta name=cover、EPUB3 cover-image、guide 封面引用、封面页 HTML（含 SVG 包图）与按文件名兜底）
    const images = {};
    let imgSeq = 0;
    let cover = null;
    const normZipPath = (p) => {
      let x = String(p || "").replace(/\\/g, "/").replace(/^\.?\//, "").replace(/^\/+/, "");
      try { x = decodeURIComponent(x); } catch (e) {}
      return x;
    };
    const findZipEntry = (p) => {
      const raw = String(p || "");
      const cands = [normZipPath(raw), normZipPath(raw.split(/[?#]/)[0])];
      for (const c of cands) { if (c && zip.has(c)) return c; }
      const lows = cands.filter(Boolean).map((c) => c.toLowerCase());
      const names = zip.names || [];
      for (const n of names) { if (lows.includes(normZipPath(n).toLowerCase())) return n; }
      return null;
    };
    const tryCover = (fullPath) => {
      if (!fullPath || cover) return;
      const p = findZipEntry(fullPath);
      if (!p) return;
      if (!/\.(jpe?g|png|webp|gif|bmp)$/i.test(p)) return;
      const data = zip.get(p);
      if (data && data.length && data.length < 6 * 1024 * 1024) cover = { type: mimeOf(p), data };
    };
    const resolveInZip = (href, baseDir) => {
      const cand = resolvePath(baseDir, href);
      return findZipEntry(cand) || cand;
    };
    const coverFromPage = (pagePath) => {
      const pp = findZipEntry(pagePath);
      if (!pp) return;
      const html = T.decodeBuffer(zip.get(pp));
      const pd = new DOMParser().parseFromString(html, "text/html");
      const im = pd.querySelector("img[src], image");
      let src = "";
      if (im) {
        src = im.getAttribute("src") || im.getAttribute("xlink:href") || im.getAttributeNS("http://www.w3.org/1999/xlink", "href") || im.getAttribute("href") || "";
      }
      if (!src) {
        const om = html.match(/(?:src|href)\s*=\s*["']([^"']+\.(?:jpe?g|png|webp|gif|bmp))["']/i);
        if (om) src = om[1];
      }
      if (src) tryCover(resolveInZip(src, dirOf(pp)));
    };
    const entry = coverId && manifest[coverId];
    if (entry) {
      if (/^image\//.test(entry.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(entry.full)) {
        tryCover(entry.full);
      } else {
        try { coverFromPage(resolveInZip(entry.href, opfDir)); } catch (e) {}
      }
    }
    if (!cover) {
      // guide / reference type="cover"（EPUB2 常见）
      try {
        const refsG = Array.from(doc.getElementsByTagName("reference"));
        for (const rf of refsG) {
          if (/cover|封面/i.test(rf.getAttribute("type") || "") && rf.getAttribute("href")) {
            const hp = resolvePath(opfDir, rf.getAttribute("href"));
            if (/\.(jpe?g|png|webp|gif|bmp)$/i.test(hp)) tryCover(hp); else coverFromPage(hp);
            if (cover) break;
          }
        }
      } catch (e) {}
    }
    if (!cover) {
      const byName = Object.values(manifest).find((m) => (/^image\//.test(m.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(m.full)) && /cover|封面/i.test(m.href + " " + m.id));
      if (byName) tryCover(byName.full);
    }
    if (!cover) {
      // 兜底：zip 里文件名带 cover / 封面的图片，或第一张体积适中的图片
      const imgNames = zip.names.filter((n) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(n) && !/^OEBPS\/?$/.test(n));
      const named = imgNames.find((n) => /(^|\/)(cover|封面)[^/]*\.(jpe?g|png|webp|gif|bmp)$/i.test(n));
      if (named) tryCover(named);
      if (!cover) {
        const first = imgNames.find((n) => !/nav|toc|logo|icon/i.test(n));
        if (first) tryCover(first);
      }
    }

    const spineEl = doc.getElementsByTagName("spine")[0];
    const refs = spineEl ? Array.from(spineEl.getElementsByTagName("itemref")) : [];
    const chapters = [];
    let seq = 0;
    refs.forEach((ref) => {
      const idref = ref.getAttribute("idref");
      const item = manifest[idref];
      if (!item) return;
      if (item.type && !/html|xml/.test(item.type) && !/\.(x?html?)$/i.test(item.full)) return;
      if (!zip.has(item.full)) return;
      let htmlText;
      try { htmlText = T.decodeBuffer(zip.get(item.full)); } catch (e) { return; }
      const hdoc = new DOMParser().parseFromString(htmlText, "text/html");
      const body = hdoc.body;
      if (!body) return;
      const chapterDir = dirOf(item.full);
      // EPUB 常用 <svg><image xlink:href="..."/></svg> 包一张图：先转成 <img>，再统一走图片解析
      body.querySelectorAll("svg").forEach((svg) => {
        try {
          const im = svg.querySelector("image");
          const href = im && (im.getAttribute("xlink:href") || im.getAttributeNS("http://www.w3.org/1999/xlink", "href") || im.getAttribute("href") || im.getAttribute("src"));
          if (href) {
            const ni = hdoc.createElement("img");
            ni.setAttribute("src", href);
            svg.parentNode.replaceChild(ni, svg);
          }
        } catch (e) {}
      });
      T.sanitizeInto(hdoc, body, {
        imageResolver: (src) => {
          if (!src) return null;
          if (/^data:image\//i.test(src)) return src;
          const p0 = resolvePath(chapterDir, src);
          const p = findZipEntry(p0);
          if (!p || !/\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(p)) return null;
          const data = zip.get(p);
          if (!data || !data.length || data.length > 6 * 1024 * 1024) return null;
          if (/\.svg$/i.test(p)) {
            try {
              const txt = T.decodeBuffer(data);
              const b64 = btoa(unescape(encodeURIComponent(txt)));
              const key = "img" + (++imgSeq);
              images[key] = { type: "image/svg+xml", data: new TextEncoder().encode(txt) };
              return "mrimg:" + key;
            } catch (e) { return null; }
          }
          const key = "img" + (++imgSeq);
          images[key] = { type: mimeOf(p), data };
          return "mrimg:" + key;
        },
      });
      const textLen = (body.textContent || "").replace(/\s/g, "").length;
      if (textLen === 0 && !body.querySelector("img,[data-img]")) return;
      seq++;
      let ctitle = tocMap[item.full.toLowerCase()];
      if (!ctitle) {
        const h = body.querySelector("h1,h2,h3,h4");
        ctitle = h && (h.textContent || "").trim() ? h.textContent.trim().slice(0, 60) : "";
      }
      if (!ctitle) ctitle = "第 " + seq + " 章";
      // 去掉与章节标题重复的首个正文标题，避免标题出现两次
      const leadH = body.querySelector("h1,h2,h3,h4");
      if (leadH && body.firstElementChild === leadH && (leadH.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60) === ctitle.replace(/\s+/g, " ").trim().slice(0, 60)) leadH.remove();
      const hk = T.headingKind(ctitle) || { kind: "chapter" };
      const label = hk.kind === "chapter" ? "第" + U.cnNum(seq) + "章" : (hk.kind === "volume" ? "卷" : hk.kind === "front" ? "序" : "后记");
      chapters.push({ title: ctitle, label, kind: hk.kind, no: seq, volNo: seq, volume: "", html: body.innerHTML.trim() });
    });
    if (!chapters.length) throw new Error("EPUB 中没有可读的正文章节");
    const wordCount = chapters.reduce((n, c) => n + T.stripHtml(c.html).replace(/\s/g, "").length, 0);
    return { title, author, chapters, wordCount, images, cover, format: "EPUB" };
  }

  /* ============================ FB2 ============================ */
  function parseFb2(text, filename) {
    text = String(text || "").replace(/^\uFEFF/, "");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const pick = (parent, name) => {
      const el = parent ? parent.getElementsByTagName(name)[0] : null;
      return el ? (el.textContent || "").trim() : "";
    };
    const ti = doc.getElementsByTagName("title-info")[0];
    const title = pick(ti, "book-title") || stripExt(filename);
    let author = "";
    const au = ti && ti.getElementsByTagName("author")[0];
    if (au) author = [pick(au, "first-name"), pick(au, "last-name")].filter(Boolean).join(" ").trim();
    const images = {};
    const binaries = doc.getElementsByTagName("binary");
    for (let i = 0; i < binaries.length; i++) {
      const b = binaries[i];
      const id = b.getAttribute("id");
      if (!id) continue;
      try {
        const bin = atob((b.textContent || "").replace(/\s+/g, ""));
        const arr = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
        images["fb2_" + id] = { type: b.getAttribute("content-type") || "image/jpeg", data: arr };
      } catch (e) {}
    }
    // 封面
    let cover = null;
    const coverpage = ti && ti.getElementsByTagName("coverpage")[0];
    if (coverpage) {
      const img = coverpage.getElementsByTagName("image")[0];
      if (img) {
        const href = img.getAttribute("l:href") || img.getAttribute("href") || "";
        const id = href.replace(/^#/, "");
        if (images["fb2_" + id]) cover = images["fb2_" + id];
      }
    }
    const body = doc.getElementsByTagName("body")[0];
    const chapters = [];
    function sectionHtml(sec) {
      const out = [];
      const t = sec.getElementsByTagName("title")[0];
      const kids = Array.from(sec.childNodes);
      kids.forEach((n) => {
        if (n.nodeType !== 1) return;
        const tag = n.nodeName.toLowerCase();
        if (tag === "title" || tag === "section" || tag === "image") return;
        if (tag === "p") out.push("<p>" + U.esc((n.textContent || "").trim()) + "</p>");
        else if (tag === "subtitle") out.push("<h3>" + U.esc((n.textContent || "").trim()) + "</h3>");
        else if (tag === "empty-line") out.push("<p><br></p>");
        else if (tag === "poem") {
          Array.from(n.getElementsByTagName("stanza")).forEach((st) => {
            Array.from(st.getElementsByTagName("v")).forEach((v) => out.push('<p class="noindent">' + U.esc((v.textContent || "").trim()) + "</p>"));
          });
        } else if (tag === "cite" || tag === "epigraph") {
          const ps = Array.from(n.getElementsByTagName("p")).map((p) => "<p>" + U.esc((p.textContent || "").trim()) + "</p>").join("");
          if (ps) out.push("<blockquote>" + ps + "</blockquote>");
        }
      });
      return out.join("");
    }
    function walk(sec, parentVol) {
      const tEl = sec.getElementsByTagName("title")[0];
      let stitle = tEl ? Array.from(tEl.getElementsByTagName("p")).map((p) => (p.textContent || "").trim()).filter(Boolean).slice(0, 2).join(" ") : "";
      if (!stitle) stitle = tEl ? (tEl.textContent || "").trim() : "";
      const childSecs = Array.from(sec.childNodes).filter((n) => n.nodeType === 1 && n.nodeName.toLowerCase() === "section");
      let html = sectionHtml(sec);
      if (stitle || html) {
        const hk = T.headingKind(stitle) || { kind: "chapter" };
        chapters.push({ title: stitle || ("第 " + (chapters.length + 1) + " 节"), kind: hk.kind, no: 0, volNo: 0, volume: parentVol || "", label: "", html });
      }
      childSecs.forEach((c) => walk(c, parentVol || (stitle && /卷|部|篇/.test(stitle) ? stitle : "")));
    }
    if (body) {
      Array.from(body.childNodes).forEach((n) => {
        if (n.nodeType !== 1) return;
        const tag = n.nodeName.toLowerCase();
        if (tag === "title") return;
        if (tag === "section") walk(n, "");
      });
    }
    if (!chapters.length) throw new Error("FB2 中没有可读的正文章节");
    let c = 0;
    chapters.forEach((ch) => {
      c++;
      ch.no = c; ch.volNo = c;
      ch.label = ch.kind === "volume" ? "卷" : (ch.kind === "front" ? "序" : (ch.kind === "back" ? "后记" : "第" + U.cnNum(c) + "章"));
    });
    const wordCount = chapters.reduce((n, ch) => n + T.stripHtml(ch.html).replace(/\s/g, "").length, 0);
    return { title, author, chapters, wordCount, images, cover, format: "FB2" };
  }

  /* ============================ CBZ / 漫画 ZIP ============================ */
  function parseCbz(u8, filename) {
    const zip = MR.zip.readZip(u8);
    const IMG = /\.(jpe?g|png|webp|gif|bmp)$/i;
    const names = zip.names.filter((n) => IMG.test(n) && !/(^|\/)__MACOSX\//.test(n) && !/(^|\/)\._/.test(n)).sort(naturalCmp);
    if (!names.length) throw new Error("压缩包中没有图片");
    const images = {};
    const chapters = [];
    let cover = null;
    names.forEach((name, i) => {
      const data = zip.get(name);
      if (!data || !data.length) return;
      const key = "cbz" + i;
      images[key] = { type: mimeOf(name), data };
      if (i === 0) cover = { type: mimeOf(name), data };
      chapters.push({
        title: "第 " + (i + 1) + " 页", label: "", kind: "comic", no: i + 1, volNo: i + 1, volume: "",
        html: '<div class="comic-page"><img src="mrimg:' + key + '" alt="' + U.esc(name) + '"></div>',
      });
    });
    return { title: stripExt(filename), author: "", chapters, wordCount: chapters.length * 50, images, cover, format: "CBZ" };
  }

  /* ============================ 统一入口 ============================ */
  function sniffFormat(filename, u8) {
    const ext = extOf(filename);
    if (ext === "epub") return "EPUB";
    if (ext === "txt") return "TXT";
    if (ext === "md" || ext === "markdown") return "MD";
    if (ext === "fb2") return "FB2";
    if (ext === "html" || ext === "htm" || ext === "xhtml") return "HTML";
    if (ext === "cbz") return "CBZ";
    if (ext === "zip") {
      try {
        const z = MR.zip.readZip(u8);
        if (z.has("META-INF/container.xml") || z.names.some((n) => /\.opf$/i.test(n))) return "EPUB";
        if (z.names.some((n) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(n))) return "CBZ";
      } catch (e) {}
      return "";
    }
    // 按内容嗅探
    try {
      const z = MR.zip.readZip(u8);
      if (z.has("META-INF/container.xml")) return "EPUB";
    } catch (e) {}
    return "";
  }

  async function parseFile(file) {
    const name = file.name || "未命名";
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const fmt = sniffFormat(name, u8);
    if (!fmt) throw new Error("不支持的文件格式（支持 EPUB / TXT / MD / FB2 / HTML / CBZ）");
    let r;
    if (fmt === "TXT") r = parseTxt(u8, name);
    else if (fmt === "EPUB") r = parseEpub(u8, name);
    else if (fmt === "FB2") r = parseFb2(T.decodeBuffer(u8), name);
    else if (fmt === "MD") {
      const res = T.parseMarkdown(T.decodeBuffer(u8), stripExt(name));
      r = { title: stripExt(name), author: "", chapters: res.chapters, wordCount: res.wordCount, images: {}, cover: null, format: "MD" };
    } else if (fmt === "HTML") {
      const res = T.parseHtmlText(T.decodeBuffer(u8), stripExt(name));
      r = { title: stripExt(name), author: "", chapters: res.chapters, wordCount: res.wordCount, images: {}, cover: null, format: "HTML" };
    } else r = parseCbz(u8, name);
    r.sourceName = name;
    r.size = file.size || u8.length;
    return r;
  }

  async function importFiles(files, opts) {
    files = Array.from(files || []);
    if (!files.length) return { ok: 0, failed: 0 };
    opts = opts || {};
    const store = MR.store, state = store.state, db = MR.db;

    const listEl = document.createElement("div");
    listEl.innerHTML = files.map((f, i) =>
      '<div class="import-item" data-ii="' + i + '"><div class="imp-ico">' + MR.icon("bookSmall") + '</div>' +
      '<div class="imp-main"><b>' + U.esc(f.name) + '</b><small>' + U.fmtSize(f.size) + '</small></div>' +
      '<span class="imp-state">等待</span></div>').join("");
    const sheet = MR.ui.openSheet({ title: "正在导入", sub: "共 " + files.length + " 个文件", html: listEl.outerHTML, onClose: () => {} });

    const rows = Array.from(document.querySelectorAll(".import-item"));
    let ok = 0, failed = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const row = rows[i];
      const stateEl = row && row.querySelector(".imp-state");
      if (row) row.classList.add("working");
      if (stateEl) stateEl.textContent = "解析中…";
      await U.sleep(20);
      try {
        // 去重
        const dup = state.library.find((b) => b.sourceName === f.name && b.size === f.size && b.format);
        if (dup) {
          if (stateEl) stateEl.textContent = "已存在";
          if (row) { row.classList.add("ok"); row.querySelector(".imp-ico").innerHTML = MR.icon("check"); }
          continue;
        }
        const parsed = await parseFile(f);
        const id = U.uid("bk");
        const now = Date.now();
        const book = store.normBook({
          id, title: parsed.title || stripExt(f.name), author: parsed.author || "", format: parsed.format,
          sourceName: f.name, size: parsed.size, chapterCount: parsed.chapters.length, wordCount: parsed.wordCount || 0,
          addedAt: now, updatedAt: now, lastReadAt: 0,
          hasCover: !!parsed.cover,
          progress: { chapter: 0, page: 0, scroll: 0, percent: 0, updatedAt: 0 },
          bookmarks: [], highlights: [], favorite: false, finished: false, category: "", tags: [],
          reading: {},
        });
        const content = {
          id,
          chapters: parsed.chapters,
          images: parsed.images || {},
          format: parsed.format,
        };
        await db.put("books", book);
        await db.put("content", content);
        if (parsed.cover && parsed.cover.data) {
          try {
            const blob = new Blob([parsed.cover.data], { type: parsed.cover.type || "image/jpeg" });
            await db.put("covers", { id, blob });
          } catch (e) {}
        }
        state.library.unshift(book);
        ok++;
        if (stateEl) stateEl.textContent = "完成";
        if (row) { row.classList.add("ok"); row.querySelector(".imp-ico").innerHTML = MR.icon("check"); }
      } catch (err) {
        console.warn("import fail", f && f.name, err);
        failed++;
        if (stateEl) stateEl.textContent = "失败";
        if (row) {
          row.classList.add("err");
          row.querySelector(".imp-ico").innerHTML = MR.icon("close");
          const small = row.querySelector("small");
          if (small) small.textContent = String(err && err.message || err).slice(0, 60);
        }
      }
      await U.sleep(10);
    }

    setTimeout(() => { try { sheet.close(); } catch (e) {} }, 900);
    if (ok > 0) MR.ui.toast("已导入 " + ok + " 本书" + (failed ? "，" + failed + " 个失败" : ""), "ok");
    else if (failed) MR.ui.toast("导入失败：" + failed + " 个文件", "err", 3000);
    if (opts.onDone) opts.onDone(ok, failed);
    return { ok, failed };
  }

  MR.importer = { parseFile, importFiles, parseTxt, parseEpub, parseFb2, parseCbz, sniffFormat, mimeOf };
  return MR.importer;
})();