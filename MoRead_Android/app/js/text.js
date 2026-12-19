window.MR = window.MR || {};

/* 文本工具：编码识别、HTML 清理与纯文本化、TXT 章节切分、Markdown / HTML 渲染 */
MR.text = (function () {
  const U = MR.util;
  const esc = U.esc;

  /* ---------------- 编码识别 ---------------- */
  function decodeBuffer(u8) {
    u8 = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
      return new TextDecoder("utf-8").decode(u8.subarray(3));
    }
    if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) {
      return new TextDecoder("utf-16le").decode(u8.subarray(2));
    }
    if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) {
      return new TextDecoder("utf-16be").decode(u8.subarray(2));
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(u8);
    } catch (e) {}
    try {
      return new TextDecoder("gb18030").decode(u8);
    } catch (e) {}
    try {
      return new TextDecoder("big5").decode(u8);
    } catch (e) {}
    return new TextDecoder("utf-8").decode(u8);
  }

  function decodeEntities(str) {
    if (!str || str.indexOf("&") < 0) return str || "";
    const ta = document.createElement("textarea");
    ta.innerHTML = str;
    return ta.value;
  }

  /* ---------------- HTML 清理 ---------------- */
  const BLOCK_TAGS = { P: 1, DIV: 1, BR: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, TR: 1, BLOCKQUOTE: 1, SECTION: 1, ARTICLE: 1, PRE: 1, HR: 1 };

  function stripHtml(html) {
    if (!html) return "";
    let s = String(html);
    s = s.replace(/<(script|style|svg|head)[^>]*>[\s\S]*?<\/\1>/gi, "");
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section|article|pre)>/gi, "\n");
    s = s.replace(/<[^>]+>/g, "");
    return decodeEntities(s).replace(/[ \t\u00a0]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }

  function sanitizeInto(doc, root, opts) {
    opts = opts || {};
    const REMOVE = "script,style,link,meta,iframe,object,embed,form,input,button,select,textarea,noscript,svg,canvas,video,audio,source";
    root.querySelectorAll(REMOVE).forEach((n) => n.remove());
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, null);
    const els = [];
    let n;
    while ((n = walker.nextNode())) els.push(n);
    els.forEach((el) => {
      const tag = el.tagName.toLowerCase();
      Array.from(el.attributes).forEach((a) => {
        const name = a.name.toLowerCase();
        if (name.startsWith("on") || name === "style" && opts.dropStyle || name === "id" || name === "class" && opts.dropClass || name === "contenteditable") {
          el.removeAttribute(a.name);
        }
      });
      if (tag === "a") {
        const href = el.getAttribute("href") || "";
        if (/^\s*javascript:/i.test(href)) el.removeAttribute("href");
        el.removeAttribute("target");
      }
      if (tag === "img") {
        const src = el.getAttribute("src") || "";
        if (opts.imageResolver) {
          const resolved = opts.imageResolver(src, el);
          if (resolved) el.setAttribute("src", resolved);
          else el.removeAttribute("src");
        } else if (/^\s*(javascript:|data:text\/html)/i.test(src)) {
          el.removeAttribute("src");
        }
        el.setAttribute("loading", "lazy");
        el.removeAttribute("width"); el.removeAttribute("height");
      }
    });
  }

  function sanitizeHtml(html) {
    const doc = new DOMParser().parseFromString("<div id='root'>" + String(html || "") + "</div>", "text/html");
    const root = doc.getElementById("root");
    if (!root) return "";
    sanitizeInto(doc, root, {});
    return root.innerHTML.trim();
  }

  /* ---------------- 章节标题识别（移植自桌面端 formats.rs） ---------------- */
  const CHAPTER_RE = /^(?:第\s*[0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,12}\s*[章节回卷集部篇话幕](?:[^\n]{0,40})?|卷\s*(?:之\s*)?[0-9零〇一二三四五六七八九十百千万两廿卅壹贰叁肆伍陆柒捌玖拾佰仟]{1,10}(?:[^\n]{0,30})?|(?:上|中|下)(?:卷|部|篇)(?:[^\n]{0,30})?|volume\s+[0-9ivxlc]+(?:[^\n]{0,40})?|book\s+[0-9ivxlc]+(?:[^\n]{0,40})?|chapter\s+[0-9ivxlc]+(?:[^\n]{0,40})?|序章|楔子|引子|前言|序言|后记|尾声|终章|番外|外传|感言|作者的话|写在|完本感言|附录|后跋|跋|目录|目\s*录|contents|序)/i;

  function headingKind(line) {
    let t = String(line || "").trim();
    t = t.replace(/^[【〔［\[（(]\s*/, "").trim();
    if (t.startsWith("正文")) {
      const rest = t.slice(2).replace(/^[\s　·、:：]+/, "");
      if (rest) t = rest;
    }
    const bare = t.replace(/[】〕］\]）)]\s*$/, "").trim();
    if (!bare || bare.length > 60) return null;
    if (/[。，；！？、：]$/.test(bare)) return null;
    if (/[。“”]/.test(bare)) return null;
    const m = bare.match(CHAPTER_RE);
    if (!m) return null;
    const full = m[0];
    const lower = full.toLowerCase();
    const isVolume = (full.startsWith("第") && /[卷集部篇]/.test(full)) || full.startsWith("卷") || /^[上中下]卷|^[上中下]部/.test(full) || lower.startsWith("volume") || lower.startsWith("book ");
    if (isVolume) return { kind: "volume", title: line.trim() };
    if (/^(目录|目\s*录)$/i.test(bare) || bare.toLowerCase() === "contents") return { kind: "toc", title: line.trim() };
    if (/感言|后记|尾声|终章|附录|跋|番外|外传/.test(bare)) return { kind: "back", title: line.trim() };
    if (/序章|楔子|引子|前言|序言/.test(bare) || bare === "序") return { kind: "front", title: line.trim() };
    return { kind: "chapter", title: line.trim() };
  }

  function labelFor(kind, no, volNo, inVolume) {
    if (kind === "volume") return "卷";
    if (kind === "front") return "序";
    if (kind === "back") return "后记";
    if (kind === "toc") return "目录";
    return inVolume ? "第" + U.cnNum(volNo) + "章" : "第" + U.cnNum(no) + "章";
  }

  function paragraphsToHtml(lines) {
    const out = [];
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      const text = buf.join("").trim();
      buf = [];
      if (text) out.push("<p>" + esc(text) + "</p>");
    };
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].replace(/\u3000/g, "　").trim();
      if (!raw) { flush(); continue; }
      buf.push(raw);
      // 单独成段的短行（对话等）遇到下一行也分段
      if (raw.length < 200) flush();
    }
    flush();
    return out.join("");
  }

  const PARA_RE = /^[\s　]{0,8}(?:"|“|「|『|（|\()/;

  function splitTxtChapters(text, fallbackTitle) {
    text = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = text.split("\n");
    const chapters = [];
    let cur = null, absNo = 0, volNo = 0, volumeTitle = "";
    let paraLines = [];

    function flushChapter() {
      if (!cur) return;
      cur.html = paragraphsToHtml(paraLines);
      paraLines = [];
      if (!cur.html && cur.kind === "volume") {
        // 卷标题单独成章
      }
      chapters.push(cur);
      cur = null;
    }
    function startChapter(h) {
      flushChapter();
      if (h.kind === "volume") {
        volumeTitle = h.title;
        volNo = 0;
        absNo++;
        cur = { title: h.title, label: "卷", kind: "volume", no: absNo, volNo: 0, volume: h.title, html: "" };
        return;
      }
      absNo++;
      if (h.kind === "chapter" || h.kind === "front" || h.kind === "back") volNo++;
      cur = {
        title: h.title,
        label: labelFor(h.kind, absNo, volNo, !!volumeTitle),
        kind: h.kind, no: absNo, volNo: volNo, volume: volumeTitle, html: "",
      };
    }

    // 前导内容
    let i = 0;
    const pre = [];
    let foundHeading = false;
    for (; i < lines.length; i++) {
      const h = headingKind(lines[i]);
      if (h && lines[i].trim().length <= 60) { foundHeading = true; break; }
      pre.push(lines[i]);
    }
    if (!foundHeading) {
      // 没有任何标题：按长度切分
      const clean = pre.filter((l) => l.trim());
      const chunks = [];
      let buf = [], size = 0;
      for (const l of clean) {
        buf.push(l); size += l.length;
        if (size >= 3800) { chunks.push(buf.splice(0)); size = 0; }
      }
      if (buf.length) chunks.push(buf);
      if (chunks.length <= 1) {
        return { chapters: [{ title: fallbackTitle || "正文", label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: paragraphsToHtml(clean) }], wordCount: text.replace(/\s/g, "").length };
      }
      chunks.forEach((c, idx) => {
        chapters.push({ title: "第 " + (idx + 1) + " 节", label: "第" + U.cnNum(idx + 1) + "节", kind: "chapter", no: idx + 1, volNo: idx + 1, volume: "", html: paragraphsToHtml(c) });
      });
      return { chapters, wordCount: text.replace(/\s/g, "").length };
    }
    if (pre.join("").trim().length > 20) {
      chapters.push({ title: "卷首", label: "序", kind: "front", no: 0, volNo: 0, volume: "", html: paragraphsToHtml(pre) });
    }
    for (; i < lines.length; i++) {
      const line = lines[i];
      const h = headingKind(line);
      if (h && line.trim().length <= 60) { startChapter(h); continue; }
      if (!cur) { cur = { title: fallbackTitle || "正文", label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: "" }; absNo = 0; volNo = 1; }
      paraLines.push(line);
    }
    flushChapter();
    if (!chapters.length) chapters.push({ title: fallbackTitle || "正文", label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: paragraphsToHtml(lines) });
    // 重新编号（卷首占 0）
    let c = 0;
    chapters.forEach((ch) => {
      if (ch.kind !== "volume") { c++; ch.seq = c; }
    });
    return { chapters, wordCount: text.replace(/\s/g, "").length };
  }

  /* ---------------- Markdown ---------------- */
  function mdInline(s) {
    let out = esc(s);
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "$1");
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "<a href=\"$2\">$1</a>");
    return out;
  }

  function renderMarkdown(md) {
    const lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0, inCode = false, codeBuf = [], listType = null, listBuf = [];
    function flushList() {
      if (!listType) return;
      out.push("<" + listType + ">" + listBuf.map((x) => "<li>" + mdInline(x) + "</li>").join("") + "</" + listType + ">");
      listType = null; listBuf = [];
    }
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line.trim())) {
        if (inCode) { out.push("<pre><code>" + esc(codeBuf.join("\n")) + "</code></pre>"); codeBuf = []; inCode = false; }
        else { flushList(); inCode = true; }
        i++; continue;
      }
      if (inCode) { codeBuf.push(line); i++; continue; }
      if (!line.trim()) { flushList(); i++; continue; }
      let m;
      if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
        flushList();
        const lv = Math.min(6, m[1].length + 1);
        out.push("<h" + lv + ">" + mdInline(m[2].trim()) + "</h" + lv + ">");
      } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
        flushList(); out.push("<hr>");
      } else if ((m = line.match(/^\s*>\s?(.*)$/))) {
        flushList();
        const q = [m[1]];
        while (i + 1 < lines.length && /^\s*>\s?/.test(lines[i + 1])) { i++; q.push(lines[i].replace(/^\s*>\s?/, "")); }
        out.push("<blockquote><p>" + mdInline(q.join(" ")) + "</p></blockquote>");
      } else if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
        if (listType !== "ul") { flushList(); listType = "ul"; }
        listBuf.push(m[1]);
      } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
        if (listType !== "ol") { flushList(); listType = "ol"; }
        listBuf.push(m[1]);
      } else {
        flushList();
        const p = [line.trim()];
        while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#{1,6}\s|```|>\s?|[-*+]\s|\d+[.)]\s)/.test(lines[i + 1].trim())) { i++; p.push(lines[i].trim()); }
        out.push("<p>" + mdInline(p.join(" ")) + "</p>");
      }
      i++;
    }
    if (inCode) out.push("<pre><code>" + esc(codeBuf.join("\n")) + "</code></pre>");
    flushList();
    return out.join("\n");
  }

  function parseMarkdown(text, fallbackTitle) {
    text = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = text.split("\n");
    let level = 0;
    for (const l of lines) { const m = l.match(/^(#{1,2})\s+\S/); if (m) { level = m[1].length; break; } }
    const chapters = [];
    if (!level) {
      return { chapters: [{ title: fallbackTitle || "正文", label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: renderMarkdown(text) }], wordCount: text.replace(/\s/g, "").length };
    }
    const re = level === 1 ? /^#\s+(.*)$/ : /^##\s+(.*)$/;
    let cur = null, buf = [];
    function flush() {
      if (!cur) return;
      cur.html = renderMarkdown(buf.join("\n"));
      chapters.push(cur);
      cur = null; buf = [];
    }
    for (const line of lines) {
      const m = line.match(re);
      if (m) {
        flush();
        const h = headingKind(m[1]) || { kind: "chapter", title: m[1].trim() };
        cur = { title: m[1].trim(), kind: h.kind, no: 0, volNo: 0, volume: "", html: "" };
      } else if (cur) buf.push(line);
      else if (line.trim()) {
        cur = { title: fallbackTitle || "正文", kind: "chapter", no: 0, volNo: 0, volume: "", html: "" };
        buf.push(line);
      }
    }
    flush();
    let c = 0;
    chapters.forEach((ch) => { c++; ch.no = c; ch.volNo = c; if (ch.kind === "chapter") ch.label = "第" + U.cnNum(c) + "章"; });
    return { chapters, wordCount: text.replace(/\s/g, "").length };
  }

  /* ---------------- HTML 文件 ---------------- */
  function parseHtmlText(html, fallbackTitle) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const title = (doc.querySelector("title") && doc.querySelector("title").textContent || fallbackTitle || "正文").trim();
    const body = doc.body || doc.documentElement;
    if (!body) return { chapters: [{ title, label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: "<p>" + esc(fallbackTitle || "正文") + "</p>" }], wordCount: 0 };
    sanitizeInto(doc, body, {});
    const children = Array.from(body.childNodes);
    const chapters = [];
    let cur = null, buf = [], hasHead = children.some((n) => n.nodeType === 1 && /^H[12]$/.test(n.tagName) && (n.textContent || "").trim().length <= 60 && (n.textContent || "").trim().length > 0);
    if (!hasHead) {
      return { chapters: [{ title, label: "", kind: "chapter", no: 1, volNo: 1, volume: "", html: body.innerHTML.trim() }], wordCount: (body.textContent || "").replace(/\s/g, "").length };
    }
    function flush() {
      if (!cur) return;
      const div = document.createElement("div");
      div.innerHTML = buf.join("");
      cur.html = div.innerHTML;
      chapters.push(cur);
    }
    children.forEach((n) => {
      if (n.nodeType === 1 && /^H[12]$/.test(n.tagName) && (n.textContent || "").trim().length <= 60 && (n.textContent || "").trim().length > 0) {
        flush();
        cur = { title: n.textContent.trim(), kind: "chapter", no: 0, volNo: 0, volume: "", html: "" };
        buf = [];
      } else {
        if (!cur) { cur = { title, kind: "chapter", no: 0, volNo: 0, volume: "", html: "" }; }
        buf.push(n.outerHTML !== undefined ? n.outerHTML : esc(n.textContent || ""));
      }
    });
    flush();
    let c = 0;
    chapters.forEach((ch) => { c++; ch.no = c; ch.volNo = c; ch.label = "第" + U.cnNum(c) + "章"; });
    return { chapters, wordCount: (body.textContent || "").replace(/\s/g, "").length };
  }

  MR.text = {
    decodeBuffer, decodeEntities, stripHtml, sanitizeHtml, sanitizeInto,
    headingKind, labelFor, splitTxtChapters, renderMarkdown, parseMarkdown, parseHtmlText, paragraphsToHtml,
  };
  return MR.text;
})();