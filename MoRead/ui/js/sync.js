import { invoke } from "./api.js";
import { icon } from "./icons.js";
import { saveSettings, state } from "./store.js";
import { escapeHtml, toast } from "./ui.js";

let logLines = [];

function addLog(text, tone = "") {
  const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  logLines.unshift({ text, tone, time });
  if (logLines.length > 20) logLines.pop();
  const el = document.querySelector("#syncLog");
  if (el) el.innerHTML = logHtml();
}

function logHtml() {
  if (!logLines.length) return `<div class="sync-log-empty">还没有同步记录。配置完成后，先试一次「连接测试」。</div>`;
  return logLines
    .map(
      (l) => `<div class="sync-log-line ${l.tone}"><span class="sl-time">${l.time}</span><span class="sl-dot"></span><span>${escapeHtml(l.text)}</span></div>`
    )
    .join("");
}

export function renderSync(container) {
  container.innerHTML = `<section class="view sync-view"><div class="sync-panel"></div></section>`;
  renderSyncPanel(container.querySelector(".sync-panel"));
}

/** 设置弹窗里的「同步」页：只渲染内容，不带头部。 */
export function renderSyncPanel(container) {
  if (!container) return;
  try { renderSyncPanelInner(container); } catch (e) {
    console.error("sync panel render failed", e);
    container.innerHTML = `<section class="panel"><div class="panel-head"><h2>同步</h2><p>同步设置加载失败：${escapeHtml(String(e && e.message || e))}</p></div></section>`;
  }
}

function renderSyncPanelInner(container) {
  const s = state.settings || {};
  const $id = (id) => container.querySelector("#" + id);
  container.innerHTML = `
      <section class="panel">
        <div class="panel-head"><h2>连接</h2><p>支持坚果云、Nextcloud、群晖等 WebDAV 服务。</p></div>
        <div class="field">
          <label>服务器地址</label>
          <input class="input" id="davUrl" placeholder="https://dav.jianguoyun.com/dav/" value="${escapeHtml(s.davUrl)}" spellcheck="false">
          <div class="settings-note">填写 WebDAV 根地址，墨悦会自动在其中创建 <code>MoRead/</code> 目录。</div>
        </div>
        <div class="field-2">
          <div class="field"><label>用户名</label><input class="input" id="davUser" value="${escapeHtml(s.davUser)}" spellcheck="false" autocomplete="off"></div>
          <div class="field"><label>密码 / 应用密码</label><input class="input" id="davPass" type="password" value="${escapeHtml(s.davPass)}" autocomplete="off"></div>
        </div>
        <div class="row">
          <div><div class="row-label">同步书籍文件</div><div class="row-sub">把正文与插图一并打包上传，体积更大</div></div>
          <button class="switch ${s.davBooks ? "on" : ""}" id="swBooks"></button>
        </div>
        <div class="row">
          <div><div class="row-label">启动时自动同步</div><div class="row-sub">打开墨悦后静默执行一次双向合并</div></div>
          <button class="switch ${s.davAuto ? "on" : ""}" id="swAuto"></button>
        </div>
        <div class="sync-actions">
          <button class="btn" id="btnTest">${icon("link")} 连接测试</button>
          <span class="sync-state" id="syncState">未连接</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>手动同步</h2><p>选择一种同步方式。</p></div>
        <div class="sync-buttons">
          <button class="sync-action" data-mode="upload">
            <span class="sa-icon">${icon("upload")}</span>
            <span class="sa-title">上传备份</span>
            <span class="sa-desc">用本机书库覆盖云端，适合第一次备份</span>
          </button>
          <button class="sync-action" data-mode="download">
            <span class="sa-icon">${icon("download")}</span>
            <span class="sa-title">从云端恢复</span>
            <span class="sa-desc">拉取云端的进度与笔记，合并到本机</span>
          </button>
          <button class="sync-action primary" data-mode="merge">
            <span class="sa-icon">${icon("sync")}</span>
            <span class="sa-title">双向合并</span>
            <span class="sa-desc">按更新时间取新，最稳妥的日常选择</span>
          </button>
        </div>
        <div class="sync-log" id="syncLog">${logHtml()}</div>
      </section>

    <section class="panel">
      <div class="panel-head"><h2>云端保存内容</h2><p>数据保存在你的网盘里，墨悦不提供服务器。</p></div>
      <div class="sync-files">
        <div class="sync-file"><b>library.json</b><span>书库、阅读进度、书签与笔记</span></div>
        <div class="sync-file"><b>settings.json</b><span>排版与偏好（密码不会上传）</span></div>
        <div class="sync-file"><b>stats.json</b><span>每日阅读时长，按日期取较大值合并</span></div>
        <div class="sync-file"><b>books/*.zip</b><span>书籍正文、封面与插图（可选）</span></div>
      </div>
      <div class="settings-note" style="margin-top:12px">冲突处理：同一本书以更新时间较新的版本为准；阅读统计逐日取最大值。</div>
    </section>`;

  container.querySelectorAll(".sync-grid, .sync-panel > .panel").forEach((el) => el.classList.add("sync-panel-item"));

  const persist = () => {
    s.davUrl = $id("davUrl").value.trim();
    s.davUser = $id("davUser").value.trim();
    s.davPass = $id("davPass").value;
    saveSettings(500);
  };
  ["davUrl", "davUser", "davPass"].forEach((id) => $id(id).addEventListener("input", persist));

  $id("swBooks").addEventListener("click", (e) => {
    s.davBooks = !s.davBooks;
    e.currentTarget.classList.toggle("on", s.davBooks);
    saveSettings();
  });
  $id("swAuto").addEventListener("click", (e) => {
    s.davAuto = !s.davAuto;
    e.currentTarget.classList.toggle("on", s.davAuto);
    saveSettings();
  });

  const setBusy = (busy, label) => {
    container.querySelectorAll(".sync-action, #btnTest").forEach((b) => (b.disabled = busy));
    const st = $id("syncState");
    if (st) {
      st.textContent = label || (busy ? "连接中…" : "就绪");
      st.classList.toggle("busy", busy);
    }
  };

  $id("btnTest").addEventListener("click", async () => {
    persist();
    setBusy(true, "正在握手…");
    try {
      const msg = await invoke("webdav_test", {
        url: s.davUrl,
        user: s.davUser,
        pass: s.davPass,
      });
      setBusy(false, "已连接");
      $id("syncState").classList.add("ok");
      addLog(msg, "ok");
      toast(msg, "ok");
    } catch (e) {
      setBusy(false, "连接失败");
      $id("syncState").classList.add("err");
      addLog(String(e), "err");
      toast(String(e), "err", 5000);
    }
  });

  container.querySelectorAll(".sync-action").forEach((btn) =>
    btn.addEventListener("click", async () => {
      persist();
      const mode = btn.dataset.mode;
      const label = { upload: "正在上传…", download: "正在下载…", merge: "正在合并…" }[mode];
      setBusy(true, label);
      btn.classList.add("running");
      try {
        const report = await invoke("webdav_sync", { mode });
        addLog(`${report.message}（上传 ${report.uploaded} · 下载 ${report.downloaded}）`, "ok");
        toast(report.message, "ok", 4200);
        setBusy(false, "同步完成");
        if (mode === "download" || mode === "merge") {
          const boot = await invoke("bootstrap");
          state.library = boot.library || state.library;
          state.stats = boot.stats || state.stats;
        }
      } catch (e) {
        addLog(String(e), "err");
        toast(String(e), "err", 6000);
        setBusy(false, "同步失败");
      } finally {
        btn.classList.remove("running");
      }
    })
  );
}
