window.MR = window.MR || {};

/* WebDAV 同步（v1.17 恢复）：连接测试、上传备份、从云端恢复、双向合并。
   云端目录布局与桌面端一致：<根地址>/MoRead/{library.json, settings.json, stats.json, books/<id>.zip}
   网络请求经由 MR.bridge（Android 走原生 HttpURLConnection / raw socket，浏览器回退 fetch）。 */
MR.sync = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;
  const S = () => state().settings;

  const logs = [];
  let uiBusy = false;
  let uiState = "未连接";

  /* ------------------------------ 编码 / URL ------------------------------ */
  function b64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function authHeader() {
    const s = S();
    return s.davUser ? "Basic " + b64(String(s.davUser) + ":" + String(s.davPass || "")) : "";
  }
  function baseUrl() {
    let u = String(S().davUrl || "").trim();
    if (!/^https?:\/\//i.test(u)) throw new Error("WebDAV 地址需要以 http:// 或 https:// 开头");
    if (!u.endsWith("/")) u += "/";
    return u;
  }
  function joinUrl(root, name) {
    return root + String(name).split("/").map(encodeURIComponent).join("/");
  }

  /* ------------------------------ HTTP 封装 ------------------------------ */
  async function req(method, url, opt) {
    opt = opt || {};
    const headers = Object.assign({}, opt.headers || {});
    const a = authHeader();
    if (a) headers["Authorization"] = a;
    headers["User-Agent"] = "MoReadPad/1.17-1227";
    const _bl = (v) => typeof v === "string" ? new TextEncoder().encode(v).length : (v && v.byteLength || 0);
    _traffic.up += _bl(opt.body);
    const r = await MR.bridge.http(url, { method: method, headers: headers, body: opt.body, timeout: opt.timeout || 60000 });
    if (typeof r.body === "string") _traffic.down += new TextEncoder().encode(r.body).length;
    if (r.status === 0) throw new Error("网络请求失败：" + (r.error || "无法连接服务器"));
    return r;
  }
  async function sendBytes(method, url, u8) {
    const headers = { "Content-Type": "application/octet-stream", "User-Agent": "MoReadPad/1.17-1227" };
    const a = authHeader();
    if (a) headers["Authorization"] = a;
    _traffic.up += u8 ? u8.length : 0;
    const r = await MR.bridge.httpBytes(url, { method: method, headers: headers, body: u8, timeout: 120000 });
    if (r.bytes) _traffic.down += r.bytes.length;
    if (r.status === 0) throw new Error("网络请求失败：" + (r.error || "无法连接服务器"));
    return r;
  }
  async function mkcol(url) {
    const r = await req("MKCOL", url);
    const st = r.status;
    if (st === 200 || st === 201 || st === 204 || st === 301 || st === 302 || st === 405) return;
    if (st === 401) throw new Error("认证失败（401），请检查用户名与应用密码");
    if (st === 403) throw new Error("没有写入权限（403）");
    if (st === 409) throw new Error("云端父目录不存在，请检查 WebDAV 地址");
    throw new Error("创建云端目录失败：" + st);
  }
  function putErr(r) {
    if (r.status === 401) return "认证失败（401）";
    if (r.status === 403) return "没有写入权限（403）";
    if (r.status === 507) return "云端空间不足（507）";
    return "上传失败：" + r.status;
  }

  /* ------------------------------ 连接测试 ------------------------------ */
  async function test() {
    const base = baseUrl();
    const root = base + "MoRead/";
    await mkcol(root);
    const r = await req("GET", root + "library.json");
    if (r.status === 200) {
      let n = 0;
      try { const arr = JSON.parse(r.body); if (Array.isArray(arr)) n = arr.length; } catch (e) {}
      return "连接成功，云端已有备份（" + n + " 本书）";
    }
    if (r.status === 404) return "连接成功，云端目录将在首次同步时创建";
    if (r.status === 401) throw new Error("用户名或密码不正确（401）");
    if (r.status === 405) return "连接成功（服务器不支持读取检测，将直接尝试同步）";
    throw new Error("服务器返回 " + r.status);
  }

  /* ------------------------------ 数据合并 ------------------------------ */
  function cleanBook(b) {
    return JSON.parse(JSON.stringify(b, (k, v) => (k === "__saveTimer" ? undefined : v)));
  }
  function mergeBook(lb, rb) {
    let changed = false;
    const lp = lb.progress || {}, rp = rb.progress || {};
    if ((Number(rp.updatedAt) || 0) > (Number(lp.updatedAt) || 0)) {
      lb.progress = Object.assign({}, lp, rp);
      changed = true;
    }
    // 划线：按 id 取并集，避免覆盖本机独有的笔记
    const hlMap = new Map((lb.highlights || []).map((h) => [h.id, h]));
    let hlChanged = false;
    (rb.highlights || []).forEach((h) => { if (h && h.id && !hlMap.has(h.id)) { hlMap.set(h.id, h); hlChanged = true; } });
    if (hlChanged) { lb.highlights = Array.from(hlMap.values()); changed = true; }
    // 书签：同样取并集
    const bmMap = new Map((lb.bookmarks || []).map((m) => [m.id, m]));
    let bmChanged = false;
    (rb.bookmarks || []).forEach((m) => { if (m && m.id && !bmMap.has(m.id)) { bmMap.set(m.id, m); bmChanged = true; } });
    if (bmChanged) { lb.bookmarks = Array.from(bmMap.values()); changed = true; }
    if (rb.favorite && !lb.favorite) { lb.favorite = true; changed = true; }
    if (rb.finished && !lb.finished) { lb.finished = true; changed = true; }
    if (!lb.category && rb.category) { lb.category = rb.category; changed = true; }
    if (Array.isArray(rb.tags) && rb.tags.length) {
      const tags = new Set(lb.tags || []);
      const before = tags.size;
      rb.tags.forEach((t) => tags.add(t));
      if (tags.size !== before) { lb.tags = Array.from(tags); changed = true; }
    }
    if ((Number(rb.lastReadAt) || 0) > (Number(lb.lastReadAt) || 0)) { lb.lastReadAt = rb.lastReadAt; changed = true; }
    if ((Number(rb.updatedAt) || 0) > (Number(lb.updatedAt) || 0)) { lb.updatedAt = rb.updatedAt; changed = true; }
    return changed;
  }
  function mergeStats(a, b) {
    if (!b || typeof b !== "object") return a;
    a.days = a.days || {}; a.slots = a.slots || {}; a.sessions = a.sessions || {}; a.words = a.words || {}; a.books = a.books || {};
    Object.keys(b.days || {}).forEach((k) => { a.days[k] = Math.max(Number(a.days[k]) || 0, Number(b.days[k]) || 0); });
    Object.keys(b.sessions || {}).forEach((k) => { a.sessions[k] = Math.max(Number(a.sessions[k]) || 0, Number(b.sessions[k]) || 0); });
    Object.keys(b.words || {}).forEach((k) => { a.words[k] = Math.max(Number(a.words[k]) || 0, Number(b.words[k]) || 0); });
    Object.keys(b.slots || {}).forEach((k) => {
      const ra = Array.isArray(a.slots[k]) ? a.slots[k].slice() : new Array(12).fill(0);
      const rb2 = b.slots[k] || [];
      for (let i = 0; i < 12; i++) ra[i] = Math.max(Number(ra[i]) || 0, Number(rb2[i]) || 0);
      a.slots[k] = ra;
    });
    Object.keys(b.books || {}).forEach((id) => {
      const x = a.books[id], y = b.books[id];
      if (!y) return;
      if (!x) { a.books[id] = Object.assign({}, y); return; }
      x.seconds = Math.max(Number(x.seconds) || 0, Number(y.seconds) || 0);
      x.sessions = Math.max(Number(x.sessions) || 0, Number(y.sessions) || 0);
      x.words = Math.max(Number(x.words) || 0, Number(y.words) || 0);
      x.firstAt = Math.min(Number(x.firstAt) || Infinity, Number(y.firstAt) || Infinity);
      x.lastAt = Math.max(Number(x.lastAt) || 0, Number(y.lastAt) || 0);
      if (!x.title && y.title) x.title = y.title;
    });
    return a;
  }

  /* ------------------------------ ZIP 写入（store） ------------------------------ */
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStored(entries) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | (Math.floor(now.getSeconds() / 2) & 31);
    const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    const chunks = [], central = [];
    let offset = 0;
    entries.forEach((e) => {
      const name = enc.encode(e.name);
      const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data);
      const crc = crc32(data);
      const lh = new Uint8Array(30 + name.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, dosTime, true);
      dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true);
      dv.setUint16(28, 0, true);
      lh.set(name, 30);
      chunks.push(lh, data);
      const ch = new Uint8Array(46 + name.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    let cdSize = 0;
    central.forEach((c) => { cdSize += c.length; });
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    const parts = chunks.concat(central, [end]);
    let total = 0;
    parts.forEach((p) => { total += p.length; });
    const out = new Uint8Array(total);
    let p = 0;
    parts.forEach((x) => { out.set(x, p); p += x.length; });
    return out;
  }

  async function buildBookZip(book, content, cover) {
    const enc = new TextEncoder();
    const entries = [];
    entries.push({ name: "book.json", data: enc.encode(JSON.stringify(cleanBook(book))) });
    const imgMeta = {};
    const imgEntries = [];
    const images = content.images || {};
    let idx = 0;
    Object.keys(images).forEach((key) => {
      const im = images[key];
      if (!im || !im.data) return;
      let u8 = null;
      if (im.data instanceof Uint8Array) u8 = im.data;
      else if (im.data instanceof ArrayBuffer) u8 = new Uint8Array(im.data);
      else if (im.data.buffer) u8 = new Uint8Array(im.data.buffer);
      if (!u8) return;
      const name = "img/" + (idx++);
      imgMeta[key] = { type: im.type || "image/jpeg", name: name };
      imgEntries.push({ name: name, data: u8 });
    });
    const c2 = { id: content.id, format: content.format, chapters: content.chapters, images: imgMeta };
    entries.push({ name: "content.json", data: enc.encode(JSON.stringify(c2)) });
    imgEntries.forEach((e) => entries.push(e));
    if (cover && cover.blob) {
      try {
        const buf = await cover.blob.arrayBuffer();
        entries.push({ name: "cover", data: new Uint8Array(buf) });
      } catch (e) {}
    }
    return zipStored(entries);
  }

  async function importBookZip(u8, id) {
    const z = MR.zip.readZip(u8);
    const cBytes = z.get("content.json");
    if (!cBytes) throw new Error("云端书籍缺少 content.json");
    const content = JSON.parse(new TextDecoder("utf-8").decode(cBytes));
    const meta = content.images || {};
    const images = {};
    Object.keys(meta).forEach((key) => {
      const m = meta[key];
      if (!m || !m.name) return;
      const b = z.get(m.name);
      if (b) images[key] = { type: m.type || "image/jpeg", data: b };
    });
    content.images = images;
    content.id = id;
    const coverBytes = z.get("cover");
    if (coverBytes) {
      try {
        let ct = "image/jpeg";
        if (coverBytes.length > 4 && coverBytes[0] === 0x89 && coverBytes[1] === 0x50) ct = "image/png";
        else if (coverBytes.length > 12 && coverBytes[8] === 0x57 && coverBytes[9] === 0x45) ct = "image/webp";
        await MR.db.put("covers", { id: id, blob: new Blob([coverBytes], { type: ct }) });
      } catch (e) {}
    }
    return content;
  }

  /* ------------------------------ 增量同步主流程 ------------------------------ */
  let _traffic = { up: 0, down: 0 };
  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }
  function metaHash(b) { return fnv(JSON.stringify(cleanBook(b))); }

  async function runSync(mode) {
    const s = S();
    if (!String(s.davUrl || "").trim()) throw new Error("请先填写 WebDAV 地址");
    const base = baseUrl();
    const root = base + "MoRead/";
    const booksRoot = root + "books/";
    try { await MR.store.persistSettingsNow(); } catch (e) {}
    _traffic = { up: 0, down: 0 };
    await mkcol(root);
    await mkcol(booksRoot);

    let uploaded = 0, downloaded = 0, note = "";
    const db = MR.db;
    const lib = state().library;

    // 读取远端增量清单（很小），只同步哈希变化的书目元数据
    let manifest = { v: 2, books: {}, settingsHash: "", statsHash: "" };
    const mr = await req("GET", root + "manifest.json");
    if (mr.status === 200) { try { const m = JSON.parse(mr.body); if (m && typeof m === "object") manifest = Object.assign(manifest, m); } catch (e) {} }
    else if (mr.status === 401) throw new Error("认证失败（401）");
    if (!manifest.books) manifest.books = {};
    let davState = null;
    try { davState = await db.get("kv", "davState"); } catch (e) {}
    davState = davState && davState.books ? davState : { books: {}, statsHash: "" };
    if (!davState.books) davState.books = {};

    if (mode === "download" || mode === "merge") {
      const ids = Object.keys(manifest.books);
      if (!ids.length && mode === "download") throw new Error("云端还没有备份，请先执行一次「上传备份」");
      for (const id of ids) {
        const re = manifest.books[id] || {};
        const lb = lib.find((b) => b.id === id);
        if (lb && metaHash(lb) === re.metaHash) { davState.books[id] = re; continue; }
        const mr2 = await req("GET", joinUrl(booksRoot, id + ".json"));
        if (mr2.status !== 200) continue;
        let rb; try { rb = JSON.parse(mr2.body); } catch (e) { continue; }
        if (!rb || !rb.id) continue;
        if (lb) {
          if (mergeBook(lb, rb)) { downloaded++; try { await db.put("books", cleanBook(lb)); } catch (e) {} }
          davState.books[id] = re;
        } else {
          let content = null;
          try { content = await db.get("content", id); } catch (e) {}
          if (!content && s.davBooks) {
            const zr = await sendBytes("GET", joinUrl(booksRoot, id + ".zip"), null);
            if (zr.status === 200 && zr.bytes && zr.bytes.length) { try { content = await importBookZip(zr.bytes, id); } catch (e) {} }
          }
          if (content && content.chapters && content.chapters.length) {
            const nb = MR.store.normBook(cleanBook(rb)); nb.id = id; content.id = id;
            await db.put("content", content); await db.put("books", nb); lib.push(nb); downloaded++;
            davState.books[id] = re;
          } else if (s.davBooks) note = "部分云端书籍下载或解析失败";
          else note = "部分云端书籍未下载（请开启「同步书籍文件」）";
        }
      }
      if (manifest.statsHash && manifest.statsHash !== davState.statsHash) {
        const gr = await req("GET", root + "stats.json");
        if (gr.status === 200) { try { mergeStats(state().stats, JSON.parse(gr.body)); await MR.store.persistStats(); davState.statsHash = manifest.statsHash; } catch (e) {} }
      }
      if (mode === "download") { try { await db.put("kv", Object.assign({ id: "davState" }, davState)); } catch (e) {} }
    }

    if (mode === "upload" || mode === "merge") {
      lib.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
      for (const b of lib) {
        const mh = metaHash(b);
        const cur = manifest.books[b.id] || {};
        if (cur.metaHash !== mh) {
          const pr = await req("PUT", joinUrl(booksRoot, b.id + ".json"), {
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify(cleanBook(b)),
            timeout: 90000,
          });
          if (!pr.ok) throw new Error(putErr(pr));
          uploaded++;
          manifest.books[b.id] = { metaHash: mh, contentHash: cur.contentHash || "", updatedAt: Number(b.updatedAt) || Date.now() };
        }
        if (s.davBooks) {
          const content = await db.get("content", b.id);
          if (content && content.chapters) {
            const ch = fnv(JSON.stringify(content));
            if ((manifest.books[b.id] || {}).contentHash !== ch) {
              let cover = null;
              try { cover = await db.get("covers", b.id); } catch (e) {}
              const zip = await buildBookZip(b, content, cover);
              const ur = await sendBytes("PUT", joinUrl(booksRoot, b.id + ".zip"), zip);
              if (!ur.ok) throw new Error("上传书籍失败：" + (ur.error || ("HTTP " + ur.status)));
              uploaded++;
              manifest.books[b.id] = Object.assign({}, manifest.books[b.id], { contentHash: ch });
            }
          }
        }
      }
      const safe = Object.assign({}, S()); safe.davPass = "";
      const sh = fnv(JSON.stringify(safe));
      if (manifest.settingsHash !== sh) {
        const sr = await req("PUT", root + "settings.json", { headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(safe) });
        if (!sr.ok) throw new Error(putErr(sr));
        manifest.settingsHash = sh;
      }
      if (manifest.statsHash !== davState.statsHash) {
        const gr = await req("GET", root + "stats.json");
        if (gr.status === 200) { try { mergeStats(state().stats, JSON.parse(gr.body)); await MR.store.persistStats(); } catch (e) {} }
      }
      const sth = fnv(JSON.stringify(state().stats || {}));
      if (manifest.statsHash !== sth) {
        const stR = await req("PUT", root + "stats.json", { headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(state().stats) });
        if (stR.ok) { uploaded++; manifest.statsHash = sth; }
      }
      manifest.v = 2;
      await req("PUT", root + "manifest.json", { headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(manifest) });
      davState = { books: manifest.books, statsHash: manifest.statsHash };
      try { await db.put("kv", Object.assign({ id: "davState" }, davState)); } catch (e) {}
    }

    const fmtB = (n) => n < 1024 ? n + " B" : n < 1024 * 1024 ? (n / 1024).toFixed(1) + " KB" : (n / 1024 / 1024).toFixed(2) + " MB";
    const msg = mode === "upload" ? "已上传（" + uploaded + " 项变更）"
      : mode === "download" ? "已从云端合并（" + downloaded + " 项）"
      : "双向同步完成：上传 " + uploaded + " 项，合并 " + downloaded + " 项";
    const msg2 = msg + " · 流量 上传 " + fmtB(_traffic.up) + " / 下载 " + fmtB(_traffic.down);
    return { ok: true, message: note ? msg2 + "；" + note : msg2, uploaded: uploaded, downloaded: downloaded };
  }
  async function refreshUI() {
    try {
      await MR.store.load();
      MR.store.applyAppearance();
      if (MR.library && MR.library.ensureCoverUrls) await MR.library.ensureCoverUrls();
      if (MR.main && MR.main.renderView) MR.main.renderView();
      if (MR.main && MR.main.updateHeader) MR.main.updateHeader();
    } catch (e) { console.warn("refresh after sync", e); }
  }

  /* ------------------------------ 界面 ------------------------------ */
  function nowTime() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  function addLog(text, tone) {
    logs.unshift({ text: String(text), tone: tone || "", time: nowTime() });
    if (logs.length > 20) logs.pop();
    const el = document.getElementById("davLog");
    if (el) el.innerHTML = logHtml();
  }
  function logHtml() {
    if (!logs.length) return '<span style="color:var(--faint)">还没有同步记录。配置完成后，先试一次「连接测试」。</span>';
    return logs.map((l) => {
      const c = l.tone === "err" ? "#D9534F" : l.tone === "ok" ? "#3E9B7C" : "var(--ink-2)";
      return '<div style="display:flex;gap:8px;align-items:baseline"><span style="font-size:11px;color:var(--faint);font-variant-numeric:tabular-nums;flex:none">' + esc(l.time) + '</span><span style="color:' + c + ';word-break:break-word">' + esc(l.text) + "</span></div>";
    }).join("");
  }
  function persistFields() {
    const url = document.getElementById("davUrl");
    const user = document.getElementById("davUser");
    const pass = document.getElementById("davPass");
    if (url) S().davUrl = url.value.trim();
    if (user) S().davUser = user.value.trim();
    if (pass) S().davPass = pass.value;
    MR.store.saveSettings();
  }
  function syncControls(body) {
    if (!body) return;
    const st = body.querySelector("#davState");
    if (st) st.textContent = uiState;
    body.querySelectorAll("[data-davmode], #davTest").forEach((b) => { b.disabled = uiBusy; });
  }

  async function doTest(body) {
    if (uiBusy) return;
    persistFields();
    uiBusy = true; uiState = "正在握手…"; syncControls(body);
    try {
      const msg = await test();
      uiState = "已连接";
      addLog(msg, "ok");
      MR.ui.toast(msg, "ok");
    } catch (e) {
      uiState = "连接失败";
      const m = String((e && e.message) || e);
      addLog(m, "err");
      MR.ui.toast(m, "err", 4500);
    } finally { uiBusy = false; syncControls(body); }
  }

  async function doSync(mode, body) {
    if (uiBusy) return;
    persistFields();
    uiBusy = true;
    uiState = mode === "upload" ? "正在上传…" : mode === "download" ? "正在下载…" : "正在合并…";
    syncControls(body);
    try {
      const report = await runSync(mode);
      addLog(report.message + "（上传 " + report.uploaded + " · 下载 " + report.downloaded + "）", "ok");
      MR.ui.toast(report.message, "ok", 4200);
      uiState = "同步完成";
      if (mode === "download" || mode === "merge") await refreshUI();
      if (body && body.isConnected) syncControls(body);
    } catch (e) {
      const m = String((e && e.message) || e);
      addLog(m, "err");
      MR.ui.toast(m, "err", 6000);
      uiState = "同步失败";
      syncControls(body);
    } finally { uiBusy = false; if (body && body.isConnected) syncControls(body); }
  }

  function openSync() {
    MR.settings.openSubpage("WebDAV 同步", (body) => {
      const s = S();
      body.innerHTML =
        '<div class="sub-block"><h4>连接</h4><div class="set-card" style="padding:12px 15px">' +
          '<div class="sub-note" style="margin:0 0 10px">支持坚果云、Nextcloud、群晖等 WebDAV 服务。墨悦会在根地址下自动创建 MoRead/ 目录。</div>' +
          '<div style="margin-bottom:10px"><div style="font-size:12.5px;color:var(--ink-2);margin-bottom:6px">服务器地址</div><input class="input" id="davUrl" placeholder="https://dav.jianguoyun.com/dav/" spellcheck="false" autocapitalize="off" value="' + esc(s.davUrl || "") + '"></div>' +
          '<div style="margin-bottom:10px"><div style="font-size:12.5px;color:var(--ink-2);margin-bottom:6px">用户名</div><input class="input" id="davUser" spellcheck="false" autocomplete="off" autocapitalize="off" value="' + esc(s.davUser || "") + '"></div>' +
          '<div><div style="font-size:12.5px;color:var(--ink-2);margin-bottom:6px">密码 / 应用密码</div><input class="input" id="davPass" type="password" autocomplete="off" value="' + esc(s.davPass || "") + '"></div>' +
        "</div></div>" +
        '<div class="sub-block"><div class="set-card" style="padding:2px 15px">' +
          '<div class="opt-row"><div><label style="display:block">同步书籍文件</label><span style="font-size:11.5px;color:var(--faint)">把正文、插图与封面一并打包上传，体积更大</span></div><label class="switch"><input type="checkbox" id="davBooks"' + (s.davBooks ? " checked" : "") + "><i></i></label></div>" +
          '<div class="opt-row"><div><label style="display:block">启动时自动同步</label><span style="font-size:11.5px;color:var(--faint)">打开墨悦后静默执行一次双向合并</span></div><label class="switch"><input type="checkbox" id="davAuto"' + (s.davAuto ? " checked" : "") + "><i></i></label></div>" +
        "</div></div>" +
        '<button class="btn block" id="davTest">' + MR.icon("refresh") + " 连接测试</button>" +
        '<div class="sub-note" id="davState" style="text-align:center;margin:8px 0 2px">' + esc(uiBusy ? "处理中…" : uiState) + "</div>" +
        '<div class="sub-block"><h4>手动同步</h4><div class="set-card" style="padding:10px 12px;display:grid;gap:8px">' +
          '<button class="btn" data-davmode="upload">' + MR.icon("upload") + ' 上传备份<span style="display:block;font-weight:400;font-size:11px;opacity:.62;margin-top:2px">用本机书库覆盖云端，适合第一次备份</span></button>' +
          '<button class="btn" data-davmode="download">' + MR.icon("download") + ' 从云端恢复<span style="display:block;font-weight:400;font-size:11px;opacity:.62;margin-top:2px">拉取云端的进度与笔记，合并到本机</span></button>' +
          '<button class="btn primary" data-davmode="merge">' + MR.icon("refresh") + ' 双向合并<span style="display:block;font-weight:400;font-size:11px;opacity:.8;margin-top:2px">按更新时间取新，最稳妥的日常选择</span></button>' +
        "</div></div>" +
        '<div class="sub-block"><h4>同步记录</h4><div class="set-card" id="davLog" style="padding:12px 15px;font-size:12.5px;line-height:1.85;color:var(--ink-2);display:grid;gap:4px">' + logHtml() + "</div></div>" +
        '<div class="sub-note">云端保存 library.json（书库、进度、书签与笔记）、settings.json（不会上传密码）、stats.json（逐日取较大值合并）与 books/*.zip（可选）。冲突处理：同一本书的进度以更新时间较新的一方为准，划线按条目合并，统计逐日取最大值。</div>';

      syncControls(body);
      body.oninput = (e) => {
        if (e.target.id === "davUrl" || e.target.id === "davUser" || e.target.id === "davPass") persistFields();
      };
      body.onchange = (e) => {
        if (e.target.id === "davBooks") { S().davBooks = e.target.checked; MR.store.saveSettings(); }
        else if (e.target.id === "davAuto") { S().davAuto = e.target.checked; MR.store.saveSettings(); }
      };
      body.onclick = (e) => {
        if (e.target.closest("#davTest")) { doTest(body); return; }
        const mb = e.target.closest("[data-davmode]");
        if (mb) doSync(mb.dataset.davmode, body);
      };
    });
  }

  /* 启动时静默同步一次（双向合并） */
  async function autoSync() {
    const s = S();
    if (!s.davAuto || !String(s.davUrl || "").trim()) return;
    if (MR.reader && MR.reader.isOpen && MR.reader.isOpen()) return;
    try {
      const report = await runSync("merge");
      addLog("启动自动同步：" + report.message, "ok");
      await refreshUI();
    } catch (e) {
      addLog("启动自动同步失败：" + String((e && e.message) || e), "err");
    }
  }

  MR.sync = { test, runSync, openSync, autoSync, addLog, _mergeStats: mergeStats, _zipStored: zipStored };
  return MR.sync;
})();