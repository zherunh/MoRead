window.MR = window.MR || {};

/* v1.17-1227 Web 端新增：
   1) 用 Cookie 保存阅读进度等用户数据（解决部分浏览器/清理站点数据后 Cookie 保存失效、进度丢失）
   2) 「保存离线网页」：拉取当前入口页全部静态资源并内联为单文件 HTML，配合浏览器保存离线使用 */
MR.webx = (function () {
  const COOKIE = "moread_prog";
  let installed = false;

  /* ---------------- Cookie 进度 ---------------- */
  function setCookie(name, val, days) {
    try {
      const d = new Date(Date.now() + (days || 365) * 86400000).toUTCString();
      document.cookie = name + "=" + encodeURIComponent(val) + "; expires=" + d + "; path=/; SameSite=Lax";
    } catch (e) {}
  }
  function getCookie(name) {
    try {
      const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  }
  function packProgress() {
    try {
      const lib = (MR.store && MR.store.state && MR.store.state.library) || [];
      const arr = lib.filter((b) => b && b.progress && b.progress.updatedAt)
        .sort((a, b) => (b.progress.updatedAt || 0) - (a.progress.updatedAt || 0))
        .slice(0, 24)
        .map((b) => [b.id, b.progress.chapterIndex || 0, b.progress.page || 0, b.progress.percent || 0, b.progress.scroll || 0, b.progress.side || "", b.progress.updatedAt || 0]);
      // 控制在 Cookie 4KB 以内，放不下时逐步删减旧记录
      let s = JSON.stringify(arr);
      while (s.length > 3600 && arr.length > 1) { arr.pop(); s = JSON.stringify(arr); }
      setCookie(COOKIE, s, 365);
      // 另存最近阅读信息，供书架"继续阅读"恢复
      const lastRead = getLastRead();
      setCookie(COOKIE + "_info", JSON.stringify(lastRead).slice(0, 1500), 365);
    } catch (e) {}
  }
  function getLastRead() {
    const lib = (MR.store && MR.store.state && MR.store.state.library) || [];
    const c = lib.filter((b) => b && b.lastReadAt).sort((a, b) => b.lastReadAt - a.lastReadAt)[0];
    if (!c) return null;
    return { id: c.id, title: c.title || "", author: c.author || "", format: c.format || "", at: c.lastReadAt || 0 };
  }
  function unpackProgress() {
    try {
      const raw = getCookie(COOKIE);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr) || !MR.store || !MR.store.state) return;
      const lib = MR.store.state.library || [];
      let dirty = false;
      arr.forEach((r) => {
        if (!Array.isArray(r) || !r[0]) return;
        const b = lib.find((x) => x && x.id === r[0]);
        if (!b) return;
        const cur = b.progress || {};
        if ((Number(r[6]) || 0) > (Number(cur.updatedAt) || 0)) {
          const p = Object.assign({}, cur, { chapterIndex: r[1] || 0, page: r[2] || 0, percent: Number(r[3]) || 0, scroll: r[4] || 0, updatedAt: r[6] || 0 });
          if (r[5]) p.side = r[5];
          b.progress = p;
          dirty = true;
          try { MR.store.persistBook(b); } catch (e) {}
        }
      });
      // 恢复"继续阅读"所需的最近阅读时间（若 IndexedDB 丢失书架记录则仅提示，不强行伪造书籍）
      const infoRaw = getCookie(COOKIE + "_info");
      if (infoRaw) {
        const info = JSON.parse(infoRaw);
        const b = info && lib.find((x) => x && x.id === info.id);
        if (b && !b.lastReadAt && info.at) { b.lastReadAt = info.at; dirty = true; try { MR.store.persistBook(b); } catch (e) {} }
      }
      return dirty;
    } catch (e) {}
  }

  function install() {
    if (installed) return;
    installed = true;
    unpackProgress();
    setInterval(packProgress, 8000);
    document.addEventListener("visibilitychange", () => { if (document.hidden) packProgress(); });
    window.addEventListener("pagehide", packProgress);
    window.addEventListener("beforeunload", packProgress);
    try { if (MR.reader && MR.reader.onProgress) {} } catch (e) {}
    setInterval(() => { try { if (MR.store && MR.store.state && MR.store.state.library) packProgress(); } catch (e) {} }, 4000);
  }

  /* ---------------- 保存离线网页 ---------------- */
  function toDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  }
  async function inlineCss(cssText, baseUrl) {
    const urlRe = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
    const found = [];
    let m;
    while ((m = urlRe.exec(cssText))) { if (!/^data:/.test(m[2])) found.push(m[2]); }
    const uniq = Array.from(new Set(found));
    for (const ref of uniq) {
      try {
        const u = new URL(ref, baseUrl).href;
        const res = await fetch(u, { cache: "force-cache" });
        if (!res.ok) continue;
        const blob = await res.blob();
        const dataUrl = await toDataUrl(blob);
        cssText = cssText.split(ref).join(dataUrl);
      } catch (e) {}
    }
    return cssText;
  }
  async function saveOffline() {
    const entry = location.pathname.split("/").pop() || "index.html";
    const pageUrl = new URL(entry || "index.html", location.href).href;
    const htmlRes = await fetch(pageUrl, { cache: "no-store" });
    if (!htmlRes.ok) throw new Error("无法读取当前页面");
    let html = await htmlRes.text();
    const baseUrl = pageUrl;

    // 1) 内联 CSS
    const cssRe = /<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi;
    const cssTags = html.match(cssRe) || [];
    for (const tag of cssTags) {
      const hm = tag.match(/href=["']([^"']+)["']/i);
      if (!hm) continue;
      try {
        const u = new URL(hm[1], baseUrl).href;
        const r = await fetch(u, { cache: "force-cache" });
        if (!r.ok) continue;
        let css = await r.text();
        css = await inlineCss(css, u);
        html = html.replace(tag, "<style>\n" + css.replace(/<\/style/gi, "<\\/style") + "\n</style>");
      } catch (e) {}
    }
    // 2) 内联 JS
    const jsRe = /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi;
    let jm;
    const scripts = [];
    while ((jm = jsRe.exec(html))) scripts.push({ tag: jm[0], src: jm[1] });
    for (const s of scripts) {
      try {
        const u = new URL(s.src, baseUrl).href;
        const r = await fetch(u, { cache: "force-cache" });
        if (!r.ok) continue;
        const code = await r.text();
        html = html.replace(s.tag, "<script>\n" + code.replace(/<\/script/gi, "<\\/script") + "\n</script>");
      } catch (e) {}
    }
    // 3) 内联图标 / 图片（img src 与 SVG <use href="./icons.svg#...">）
    const imgRe = /(<img\b[^>]*\bsrc=["'])((?!data:)[^"']+)(["'])/gi;
    let im;
    const imgs = [];
    while ((im = imgRe.exec(html))) imgs.push(im[2]);
    for (const src of Array.from(new Set(imgs))) {
      try {
        const u = new URL(src, baseUrl).href;
        const r = await fetch(u, { cache: "force-cache" });
        if (!r.ok) continue;
        const dataUrl = await toDataUrl(await r.blob());
        html = html.split('"' + src + '"').join('"' + dataUrl + '"').split("'" + src + "'").join("'" + dataUrl + "'");
      } catch (e) {}
    }
    html = html.replace(/<head([^>]*)>/i, '<head$1>\n<!-- MoRead 离线单文件快照 · 生成于 ' + new Date().toLocaleString() + ' -->');
    // 4) 触发浏览器保存
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "MoRead-离线-" + entry.replace(/\.html?$/i, "") + ".html";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 3000);
    return { bytes: blob.size, name: a.download, scripts: scripts.length, styles: cssTags.length };
  }

  return { install, packProgress, unpackProgress, saveOffline };
})();