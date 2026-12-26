window.MR = window.MR || {};

/* v1.17-1227：自定义小说存放目录监听（Android SAF）
   用户在设置里选定一个目录（支持 SD 卡 / 任意文档目录），应用定期扫描该目录；
   发现新增或内容变更的书籍文件（epub/txt/md/fb2/html/cbz）时自动读取并导入书架，
   无需手动导入；已存在且未变更的文件不会重复导入。 */
MR.novelwatch = (function () {
  const U = MR.util;
  let timer = null;
  let busy = false;
  let lastDir = "";
  let lastMsg = "";

  async function loadMap() {
    try { const r = await MR.db.kvGet("novelWatch", null); return (r && r.map) || {}; } catch (e) { return {}; }
  }
  async function saveMap(map) {
    try { await MR.db.kvSet("novelWatch", { id: "novelWatch", map: map }); } catch (e) {}
  }

  async function scan(manual) {
    if (busy) return { added: 0, updated: 0, removed: 0, msg: "正在同步中…" };
    const dir = MR.bridge.getNovelDir ? MR.bridge.getNovelDir() : "";
    if (!dir) { lastDir = ""; return { added: 0, updated: 0, removed: 0, msg: "未指定小说目录" }; }
    busy = true;
    let added = 0, updated = 0, removed = 0;
    try {
      const list = MR.bridge.listNovelFiles ? (MR.bridge.listNovelFiles() || []) : [];
      const map = await loadMap();
      const lib = MR.store.state.library;
      const seen = {};
      for (const f of list) {
        const sig = String(f.size) + ":" + String(f.mtime);
        seen[f.id] = sig;
        const prev = map[f.id];
        const known = lib.find((b) => b && (b.novelDocId === f.id || (b.novelDocId == null && prev && prev.bookId)));
        if (prev && prev.sig === sig) continue;
        // 新文件，或同名文件内容已变更：读取并导入（变更时保留原书 id 的进度/收藏/笔记）
        const bytes = MR.bridge.readNovelFile ? MR.bridge.readNovelFile(f.id) : null;
        if (!bytes || !bytes.length) continue;
        try {
          const file = new File([bytes], f.name, { type: MR.importer.mimeOf(f.name) });
          const before = MR.store.state.library.length;
          const oldBookId = prev && prev.bookId;
          await MR.importer.importFiles([file], { onDone: null });
          const libNow = MR.store.state.library;
          const nb = libNow.find((b) => b && (b.novelDocId === f.id || (oldBookId && b.id === oldBookId)))
            || libNow.slice(before).find((b) => b && (b.title === f.name.replace(/\.[^.]+$/, "") || f.name.indexOf(b.title) >= 0))
            || libNow[libNow.length - 1];
          if (nb) {
            nb.novelDocId = f.id;
            nb.novelPath = f.uri || "";
            if (prev && prev.bookId && prev.bookId !== nb.id) {
              // 内容变更后重新导入生成新条目：迁移原书进度与收藏等元数据
              const old = lib.find((b) => b.id === prev.bookId);
              if (old) {
                nb.progress = old.progress || nb.progress;
                nb.favorite = old.favorite; nb.category = old.category; nb.tags = old.tags;
                nb.highlights = old.highlights; nb.bookmarks = old.bookmarks; nb.notes = old.notes;
                nb.addedAt = old.addedAt || nb.addedAt;
                MR.store.persistBook(nb);
              }
              updated++;
            } else if (prev) { updated++; } else { added++; }
            map[f.id] = { sig: sig, name: f.name, bookId: nb.id, uri: f.uri || "" };
          }
        } catch (e) { console.warn("novel dir import fail", f.name, e); }
      }
      // 目录里已删除的文件：仅从监听表移除记录，不删除本地书架里的书
      Object.keys(map).forEach((k) => { if (!seen[k]) { delete map[k]; removed++; } });
      await saveMap(map);
      if ((added || updated) && MR.library) {
        try { await MR.library.ensureCoverUrls(); MR.library.refresh(); } catch (e) {}
      }
      const msg = "新增 " + added + " · 更新 " + updated + " · 移出监听 " + removed;
      lastMsg = msg;
      if (manual || added || updated) U.toast && MR.ui && MR.ui.toast("小说目录同步：" + msg, "ok", 1800);
      return { added: added, updated: updated, removed: removed, msg: msg };
    } finally { busy = false; }
  }

  async function tick() {
    const dir = MR.bridge.getNovelDir ? MR.bridge.getNovelDir() : "";
    if (dir !== lastDir) { lastDir = dir; if (dir) scan(false); }
    else if (dir) scan(false);
  }

  function start() {
    if (timer) return;
    lastDir = MR.bridge.getNovelDir ? MR.bridge.getNovelDir() : "";
    // 性能优化：降低轮询频率（SAF 目录遍历较重），阅读中不扫描，避免翻页掉帧
    timer = setInterval(() => {
      try {
        if (document.hidden) return;
        if (MR.store && MR.store.state && MR.store.state.readerOpen) return;
        tick();
      } catch (e) {}
    }, 20000);
  }

  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  return { start, stop, scan, status: () => ({ dir: MR.bridge.getNovelDir ? MR.bridge.getNovelDir() : "", msg: lastMsg }) };
})();