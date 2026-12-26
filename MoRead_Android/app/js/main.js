window.MR = window.MR || {};

/* 应用入口：启动流程、底部标签栏、顶栏、视图路由、Android 返回键与生命周期回调 */
MR.main = (function () {
  const $ = (id) => document.getElementById(id);
  const state = () => MR.store.state;

  const TABS = [
    { k: "library", name: "书架", title: "我的书架", sub: "LIBRARY", icon: "library" },
    { k: "notes", name: "笔记", title: "笔记", sub: "BOOKMARKS & NOTES", icon: "note" },
    { k: "excerpts", name: "摘录", title: "摘录整理", sub: "EXCERPTS", icon: "quote" },
    { k: "stats", name: "统计", title: "阅读统计", sub: "READING STATS", icon: "chart" },
    { k: "settings", name: "我的", title: "我的", sub: "PROFILE & SETTINGS", icon: "settings" },
  ];
  let current = "library";
  let booted = false;

  function renderTabbar() {
    const bar = $("tabbar");
    bar.innerHTML = TABS.map((t) =>
      '<button class="tab-item' + (t.k === current ? " active" : "") + '" data-tab="' + t.k + '" aria-label="' + t.name + '">' +
        MR.icon(t.icon) + "<small>" + t.name + "</small></button>").join("");
  }

  function updateHeader() {
    const t = TABS.find((x) => x.k === current) || TABS[0];
    $("hdTitle").textContent = t.title;
    $("hdSub").textContent = t.sub;
    const act = $("hdActions");
    if (current === "library") {
      act.innerHTML = '<button class="icon-btn" data-hdact="import" aria-label="导入书籍">' + MR.icon("upload") + "</button>";
    } else if (current === "excerpts") {
      act.innerHTML = '<button class="icon-btn" data-hdact="ex-select" aria-label="全选摘录">' + MR.icon("check") + "</button>";
    } else if (current === "stats") {
      act.innerHTML = "";
    } else if (current === "notes" && MR.notes && MR.notes.clearBookFilter) {
      act.innerHTML = "";
    } else {
      act.innerHTML = "";
    }
  }

  function onHeaderAction(e) {
    const b = e.target.closest("[data-hdact]");
    if (!b) return;
    const act = b.dataset.hdact;
    if (act === "import") MR.library.openImport();
    else if (act === "ex-select") {
      const btn = document.querySelector("#exCheckAll");
      if (btn) btn.click();
    }
  }

  function renderTabbarAndHeader() {
    renderTabbar();
    updateHeader();
    $("tabbar").onclick = (e) => {
      const b = e.target.closest("[data-tab]");
      if (!b || b.dataset.tab === current) return;
      MR.bridge.haptic();
      switchTab(b.dataset.tab);
    };
  }

  function renderView() {
    const view = $("view");
    try {
      if (current === "library") MR.library.render(view);
      else if (current === "notes") MR.notes.render(view);
      else if (current === "excerpts") MR.excerpts.render(view);
      else if (current === "stats") MR.stats.render(view);
      else if (current === "settings") MR.settings.render(view);
    } catch (err) {
      console.error("render view fail", current, err);
      view.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("info") + "</div><h3>这个页面出了点问题</h3><p>" + MR.util.esc(String(err && err.message || err)) + "</p></div>";
    }
  }

  function switchTab(k) {
    if (!TABS.some((t) => t.k === k)) k = "library";
    current = k;
    state().view = k;
    renderTabbar();
    updateHeader();
    const view = $("view");
    view.scrollTop = 0;
    renderView();
    view.scrollTop = 0;
    // 界面动画开关开启时：只对当前视图做一次轻量的位移/淡入，不给每个子元素重放动画
    if (state().settings.uiAnim !== false) {
      view.classList.remove("mr-view-anim");
      void view.offsetWidth;
      view.classList.add("mr-view-anim");
    } else {
      view.classList.remove("mr-view-anim");
    }
  }

  /* ============================ 启动 ============================ */
  async function boot() {
    try {
      if (MR.icon && MR.mountSprite) { try { MR.mountSprite(); } catch (e) {} }
      try { await MR.bridge.init(); } catch (e) {}
      // 状态数据
      await MR.store.load();
      // 导入字体
      try {
        const dbFonts = await MR.db.getAll("fonts");
        const have = new Set((state().fonts || []).map((f) => f.name));
        for (const f of dbFonts || []) {
          if (!f || !f.name) continue;
          try {
            const data = f.data instanceof ArrayBuffer ? f.data : (f.data && f.data.buffer ? f.data.buffer : f.data);
            if (data) await MR.reader.registerFontBuffer(f.name, data);
          } catch (e) { console.warn("register font fail", f.name, e); }
          if (!have.has(f.name)) { state().fonts.push({ id: f.id || MR.util.uid("ft"), name: f.name, size: f.size || (f.data && f.data.byteLength) || 0, addedAt: f.addedAt || Date.now() }); have.add(f.name); }
        }
      } catch (e) {}
      MR.store.applyAppearance();
      await MR.library.ensureCoverUrls();
      // WebDAV 自动同步（可选，静默双向合并）
      if (MR.sync && state().settings.davAuto && state().settings.davUrl) {
        setTimeout(() => { try { MR.sync.autoSync(); } catch (e) {} }, 4000);
      }

      $("app").hidden = false;
      state().ready = true;
      renderTabbarAndHeader();
      try { if (MR.novelwatch) MR.novelwatch.start(); } catch (e) {}
      $("hdActions").addEventListener("click", onHeaderAction);
      switchTab("library");

      // 首次运行提示
      if (state().settings.firstRun) {
        state().settings.firstRun = false;
        MR.store.saveSettings();
        setTimeout(() => {
          MR.library.openImportHint && MR.library.openImportHint();
        }, 500);
      }

      // 收起启动画面
      const bootEl = $("boot");
      if (bootEl) {
        bootEl.classList.add("done");
        setTimeout(() => { try { bootEl.remove(); } catch (e) {} }, 560);
      }
      booted = true;
      // 恢复系统栏
      MR.store.applyAppearance();
    } catch (err) {
      console.error("boot fail", err);
      const bootEl = $("boot");
      if (bootEl) {
        bootEl.classList.add("failed");
        const sub = bootEl.querySelector(".boot-sub");
        if (sub) sub.textContent = "启动失败：" + String(err && err.message || err).slice(0, 80);
      }
      try { $("app").hidden = false; state().ready = true; renderTabbarAndHeader();
      try { if (MR.novelwatch) MR.novelwatch.start(); } catch (e) {} switchTab("library"); booted = true; } catch (e) {}
    }
  }

  /* ============================ 返回键 ============================ */
  window.__androidBack = function () {
    try {
      if (MR.dialogs && MR.dialogs.top) return false;
      // 对话框打开时，模拟点击遮罩取消
      const dlg = document.querySelector("#dialogRoot .dialog-wrap.show");
      if (dlg) { dlg.click(); return true; }
      // 底部弹层
      if (MR.ui && MR.ui.anySheetOpen && MR.ui.anySheetOpen()) { MR.ui.closeAllSheets(); return true; }
      // 设置子页面
      if (MR.settings && MR.settings.isOpen && MR.settings.isOpen()) { MR.settings.back(); return true; }
      // 阅读器
      if (MR.reader && MR.reader.isOpen && MR.reader.isOpen()) { return !!MR.reader.back(); }
      // AI 页面
      if (MR.ai && MR.ai.isOpen && MR.ai.isOpen()) { return !!MR.ai.back(); }
      // 非书架标签：回到书架
      if (booted && current !== "library") { switchTab("library"); return true; }
      return false;
    } catch (e) { console.warn("back error", e); return false; }
  };

  /* ============================ 生命周期 ============================ */
  window.__androidPause = function () {
    state().appVisible = false;
    try {
      if (MR.reader && MR.reader.isOpen && MR.reader.isOpen()) MR.reader.onPause();
      MR.store.persistSettingsNow();
      MR.store.persistStats();
      const b = state().library.find((x) => x.id === state().settings.lastBook);
      if (b && !(MR.reader && MR.reader.isOpen && MR.reader.isOpen())) MR.store.persistBookDebounced(b);
    } catch (e) {}
  };
  window.__androidResume = function () {
    state().appVisible = true;
    try {
      if (MR.reader && MR.reader.isOpen && MR.reader.isOpen()) MR.reader.onResume();
      MR.store.applyAppearance();
    } catch (e) {}
  };

  document.addEventListener("visibilitychange", () => {
    const visible = document.visibilityState === "visible";
    state().appVisible = visible;
    if (!visible) { try { window.__androidPause(); } catch (e) {} }
    else { try { window.__androidResume(); } catch (e) {} }
  });

  // 让 updateHeader 可被其它模块调用
  const api = { boot, switchTab, updateHeader, renderView, get current() { return current; } };
  MR.main = api;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  return api;
})();