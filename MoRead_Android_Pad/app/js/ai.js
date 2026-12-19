window.MR = window.MR || {};

/* AI 问答：OpenAI 兼容接口（OpenAI / DeepSeek / Moonshot / 智谱 / 硅基流动 / Ollama / 自定义） */
MR.ai = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;
  const $ = (id) => document.getElementById(id);

  const PROVIDERS = [
    { k: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    { k: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    { k: "moonshot", name: "Kimi", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
    { k: "zhipu", name: "智谱", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    { k: "siliconflow", name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
    { k: "ollama", name: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b" },
    { k: "custom", name: "自定义", baseUrl: "", model: "" },
  ];

  const ai = {
    open: false, msgs: [], ctx: null, busy: false, page: null, bound: false,
    inputFocused: false,
  };

  function cfg() { return state().ai || store().AI_DEFAULTS; }
  function store() { return MR.store; }
  function loadHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem("moread.chat.v1") || "[]");
      if (Array.isArray(arr)) ai.msgs = arr.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-40);
    } catch (e) { ai.msgs = []; }
  }
  function saveHistory() {
    try { localStorage.setItem("moread.chat.v1", JSON.stringify(ai.msgs.slice(-40))); } catch (e) {}
  }

  function bindOnce() {
    if (ai.bound) return;
    ai.bound = true;
    ai.page = $("aiPage");
    ai.page.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ai]");
      if (b) {
        const act = b.dataset.ai;
        if (act === "back") back();
        else if (act === "clear") clearChat();
        else if (act === "config") openConfig();
        else if (act === "send") send();
        else if (act === "clear-ctx") { ai.ctx = null; renderCtx(); }
        else if (act === "retry") { const last = ai.msgs[ai.msgs.length - 1]; if (last && last.role === "user") { ai.msgs.pop(); doSend(last.content, true); } }
      }
      const q = e.target.closest("[data-quick]");
      if (q) {
        const t = q.dataset.quick;
        $("aiInput").value = t;
        autoGrow();
        send();
      }
    });
    const input = $("aiInput");
    input.addEventListener("input", autoGrow);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
  }
  function autoGrow() {
    const el = $("aiInput");
    el.style.height = "auto";
    el.style.height = Math.min(120, Math.max(42, el.scrollHeight)) + "px";
  }

  /* ============================ 打开 / 关闭 ============================ */
  function open(initial) {
    bindOnce();
    loadHistory();
    ai.open = true;
    renderMsgs();
    renderCtx();
    const p = $("aiPage");
    p.classList.add("show");
    p.setAttribute("aria-hidden", "false");
    MR.bridge.setSystemBars(null, null, null, null);
    if (initial && initial.question) {
      if (initial.text) ai.ctx = { text: initial.text, bookTitle: initial.bookTitle || "", chapter: initial.chapter || "" };
      renderCtx();
      $("aiInput").value = initial.question;
      autoGrow();
      setTimeout(() => send(), 260);
    }
  }
  function openWith(info) { open(info || {}); }
  function back() {
    if (!ai.open) return false;
    ai.open = false;
    const p = $("aiPage");
    p.classList.remove("show");
    p.setAttribute("aria-hidden", "true");
    MR.store.applyAppearance();
    return true;
  }
  function isOpen() { return ai.open; }

  /* ============================ 渲染 ============================ */
  function renderCtx() {
    const el = $("aiCtx");
    if (!ai.ctx) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.innerHTML = '<span>' + MR.icon("quote") + " 《" + esc(ai.ctx.bookTitle || "当前书籍") + "》" + (ai.ctx.chapter ? " · " + esc(ai.ctx.chapter) : "") + "：" + esc((ai.ctx.text || "").slice(0, 60)) + ((ai.ctx.text || "").length > 60 ? "…" : "") + '</span><button data-ai="clear-ctx" aria-label="移除引用">' + MR.icon("close") + "</button>";
    // aiCtx span 内有 svg 图标，调整对齐
    el.style.display = "flex";
  }

  function welcomeHtml() {
    const c = cfg();
    return '<div class="ai-welcome"><div class="aw-ico">' + MR.icon("sparkle") + "</div>" +
      "<h3>你好，" + esc(c.userName || "读者") + "，我是" + esc(c.selfName || "墨悦") + "</h3>" +
      "<p>我可以和你聊聊正在读的书，解释难懂的句子，梳理人物关系，或者帮你总结章节要点。</p>" +
      '<div class="ai-quick">' +
        '<button data-quick="帮我总结一下这本书/章节的要点">总结要点</button>' +
        '<button data-quick="解释一下我选中的这段话的意思">解释选段</button>' +
        '<button data-quick="把下面这段话翻译成现代白话文">译为白话</button>' +
        '<button data-quick="根据我读的内容，推荐几本相关的书">相关推荐</button>' +
      "</div>" +
      (configured() ? "" : '<div class="sub-note" style="margin-top:16px">还没有配置 AI 服务，点击右上角 <b>⚙</b> 填入 API Key 即可开始对话。</div>') +
      "</div>";
  }
  function configured() { const c = cfg(); return !!(c.apiKey && c.baseUrl && c.model) || (c.provider === "ollama" && c.baseUrl); }

  function msgHtml(m, idx) {
    if (m.role === "user") {
      return '<div class="ai-msg user" data-mi="' + idx + '"><div class="av">' + MR.icon("user") + '</div><div class="bubble">' + esc(m.content) + "</div></div>";
    }
    let body = m.error ? esc(m.content) : (m.raw ? esc(m.content) : MR.text.renderMarkdown(m.content || ""));
    return '<div class="ai-msg assistant' + (m.error ? " err" : "") + '" data-mi="' + idx + '"><div class="av">' + MR.icon("sparkle") + '</div><div class="bubble">' + body + (m.error ? '<div style="margin-top:8px"><button class="btn sm" data-ai="retry">重试</button></div>' : "") + "</div></div>";
  }

  function renderMsgs() {
    const box = $("aiMsgs");
    let html = "";
    if (!ai.msgs.length && !ai.busy) html = welcomeHtml();
    else {
      html = ai.msgs.map(msgHtml).join("");
      if (ai.busy) html += '<div class="ai-msg assistant pending"><div class="av">' + MR.icon("sparkle") + '</div><div class="bubble"><i></i><i></i><i></i></div></div>';
    }
    box.innerHTML = html;
    box.scrollTop = box.scrollHeight;
  }
  function appendPendingAndScroll() {
    let p = $("aiMsgs").querySelector(".ai-msg.pending");
    if (!p) {
      p = document.createElement("div");
      p.className = "ai-msg assistant pending";
      p.innerHTML = '<div class="av">' + MR.icon("sparkle") + '</div><div class="bubble"><i></i><i></i><i></i></div>';
      $("aiMsgs").appendChild(p);
    }
    $("aiMsgs").scrollTop = $("aiMsgs").scrollHeight;
  }

  /* ============================ 发送 ============================ */
  function buildMessages(question) {
    const c = cfg();
    const sys = "你是「" + (c.selfName || "墨悦") + "」，一位温和、博学、耐心的 AI 阅读助手。请用简洁、清晰的中文回答，称呼用户为「" + (c.userName || "读者") + "」。" +
      (ai.ctx ? "\n用户正在阅读《" + (ai.ctx.bookTitle || "") + "》" + (ai.ctx.chapter ? "的「" + ai.ctx.chapter + "」" : "") + "，以下是与问题相关的选段：\n" + String(ai.ctx.text || "").slice(0, 1500) : "");
    const msgs = [{ role: "system", content: sys }];
    ai.msgs.slice(-12).forEach((m) => { if (!m.error && m.content) msgs.push({ role: m.role, content: m.content }); });
    if (!msgs.some((m, i) => i > 0 && m.role === "user" && m.content === question)) msgs.push({ role: "user", content: question });
    return msgs;
  }

  async function send() {
    const input = $("aiInput");
    const text = (input.value || "").trim();
    if (!text) return;
    if (ai.busy) { MR.ui.toast("正在思考中，请稍候…"); return; }
    input.value = ""; autoGrow();
    await doSend(text, false);
  }

  async function doSend(text, isRetry) {
    if (!isRetry) { ai.msgs.push({ role: "user", content: text }); saveHistory(); }
    const box = $("aiMsgs");
    if (box.querySelector(".ai-welcome")) box.innerHTML = "";
    if (!configured()) {
      ai.msgs.push({ role: "assistant", content: "还没有配置 AI 服务。请点击右上角的设置按钮，选择服务商并填入 API Key（Ollama 本地模型需在手机可访问的地址上运行）。", error: true });
      renderMsgs();
      setTimeout(() => openConfig(), 350);
      return;
    }
    const c = cfg();
    ai.busy = true;
    // 追加用户消息 DOM
    if (isRetry) renderMsgs(); else {
      const lastIdx = ai.msgs.length - 1;
      box.insertAdjacentHTML("beforeend", msgHtml(ai.msgs[lastIdx], lastIdx));
    }
    appendPendingAndScroll();
    try {
      const url = String(c.baseUrl || "").replace(/\/+$/, "") + "/chat/completions";
      const headers = { "Content-Type": "application/json" };
      if (c.apiKey) headers["Authorization"] = "Bearer " + c.apiKey;
      const body = JSON.stringify({
        model: c.model,
        messages: buildMessages(text),
        temperature: Number(c.temperature) >= 0 && Number(c.temperature) <= 2 ? Number(c.temperature) : 0.7,
        stream: false,
      });
      const res = await MR.bridge.http(url, { method: "POST", headers, body, timeout: 90000 });
      if (!res.ok) {
        let msg = res.error || ("请求失败（HTTP " + res.status + "）");
        try {
          const j = JSON.parse(res.body);
          const e = (j.error && (j.error.message || j.error.code)) || j.message || j.msg;
          if (e) msg = typeof e === "string" ? e : JSON.stringify(e);
        } catch (e2) {}
        throw new Error(msg);
      }
      let data;
      try { data = JSON.parse(res.body); } catch (e) { throw new Error("AI 返回了无法解析的内容"); }
      let content = "";
      if (data.choices && data.choices[0]) {
        const ch0 = data.choices[0];
        content = (ch0.message && (ch0.message.content || ch0.message.reasoning_content)) || ch0.text || "";
      } else if (data.message && data.message.content) { content = data.message.content; }
      else if (typeof data.response === "string") { content = data.response; }
      if (Array.isArray(content)) content = content.map((x) => (typeof x === "string" ? x : x.text || "")).join("");
      content = String(content || "").trim();
      if (!content) throw new Error("AI 没有返回内容");
      ai.msgs.push({ role: "assistant", content });
      saveHistory();
    } catch (err) {
      console.warn("ai error", err);
      ai.msgs.push({ role: "assistant", content: "请求失败：" + (err && err.message || err) + "\n请检查网络、接口地址、模型名与 API Key 是否正确。", error: true });
    } finally {
      ai.busy = false;
      renderMsgs();
    }
  }

  async function clearChat() {
    if (!ai.msgs.length) { MR.ui.toast("对话已经是空的"); return; }
    const ok = await MR.ui.confirm("清空对话记录？", "将清除全部历史消息，引用中的选段也会一并移除。", { okText: "清空", danger: true });
    if (!ok) return;
    ai.msgs = []; ai.ctx = null; ai.busy = false;
    saveHistory(); renderCtx(); renderMsgs();
    MR.ui.toast("已清空对话");
  }

  /* ============================ 设置 ============================ */
  function openConfig() {
    const c = cfg();
    const html =
      '<div class="sub-block"><h4>服务商</h4><div class="opt-grid" id="aiProvGrid">' +
        PROVIDERS.map((p) => '<button class="opt-pill' + (c.provider === p.k ? " active" : "") + '" data-prov="' + p.k + '">' + p.name + "</button>").join("") +
      "</div></div>" +
      '<div class="field"><label>接口地址 Base URL</label><input class="input" id="aiBase" type="url" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://api.deepseek.com/v1" value="' + esc(c.baseUrl || "") + '"></div>' +
      '<div class="field"><label>API Key</label><input class="input" id="aiKey" type="password" autocomplete="off" placeholder="sk-…（Ollama 可留空）" value="' + esc(c.apiKey || "") + '"></div>' +
      '<div class="field"><label>模型名称</label><input class="input" id="aiModel" type="text" autocapitalize="off" spellcheck="false" placeholder="deepseek-chat" value="' + esc(c.model || "") + '"></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="field"><label>AI 自称</label><input class="input" id="aiSelf" type="text" placeholder="墨悦" value="' + esc(c.selfName || "") + '"></div>' +
        '<div class="field"><label>对你的称呼</label><input class="input" id="aiUser" type="text" placeholder="读者" value="' + esc(c.userName || "") + '"></div>' +
      "</div>" +
      '<div class="opt-row"><label>创造性（温度）</label><input type="range" class="rng" id="aiTemp" min="0" max="1.5" step="0.1" value="' + (Number(c.temperature) || 0.7) + '" style="max-width:150px"><span class="opt-val" id="aiTempVal">' + (Number(c.temperature) || 0.7).toFixed(1) + "</span></div>" +
      '<div style="display:flex;gap:8px;margin-top:14px"><button class="btn" id="aiTestBtn" style="flex:1">' + MR.icon("wifi") + '测试连接</button><button class="btn primary" id="aiSaveBtn" style="flex:1.4">保存配置</button></div>' +
      '<div class="sub-note">接口需兼容 OpenAI Chat Completions（POST {Base URL}/chat/completions）。API Key 仅保存在本机 WebView 存储中，不会上传到其他地方。</div>';
    let sheet = null;
    sheet = MR.ui.openSheet({
      title: "AI 服务设置", html,
      onMount: (body) => {
        const readForm = () => ({
          provider: (body.querySelector("#aiProvGrid .opt-pill.active") || { dataset: { prov: "custom" } }).dataset.prov,
          baseUrl: (body.querySelector("#aiBase").value || "").trim(),
          apiKey: (body.querySelector("#aiKey").value || "").trim(),
          model: (body.querySelector("#aiModel").value || "").trim(),
          selfName: (body.querySelector("#aiSelf").value || "").trim() || "墨悦",
          userName: (body.querySelector("#aiUser").value || "").trim() || "读者",
          temperature: Number(body.querySelector("#aiTemp").value) || 0.7,
        });
        body.addEventListener("click", async (e) => {
          const prov = e.target.closest("[data-prov]");
          if (prov) {
            body.querySelectorAll("[data-prov]").forEach((b) => b.classList.remove("active"));
            prov.classList.add("active");
            const p = PROVIDERS.find((x) => x.k === prov.dataset.prov);
            if (p && p.k !== "custom") {
              body.querySelector("#aiBase").value = p.baseUrl;
              body.querySelector("#aiModel").value = p.model;
            }
            return;
          }
          if (e.target.closest("#aiSaveBtn")) {
            const f = readForm();
            if (!f.baseUrl) { MR.ui.toast("请填写接口地址", "err"); return; }
            const s = state().ai || (state().ai = {});
            Object.assign(s, MR.store.AI_DEFAULTS, f);
            MR.store.saveAiConfig();
            sheet.close();
            MR.ui.toast("AI 配置已保存", "ok");
            renderMsgs();
            return;
          }
          if (e.target.closest("#aiTestBtn")) {
            const f = readForm();
            const btn = body.querySelector("#aiTestBtn");
            if (!f.baseUrl) { MR.ui.toast("请填写接口地址", "err"); return; }
            btn.disabled = true; btn.textContent = "正在测试…";
            try {
              const url = f.baseUrl.replace(/\/+$/, "") + "/models";
              const headers = {};
              if (f.apiKey) headers["Authorization"] = "Bearer " + f.apiKey;
              const res = await MR.bridge.http(url, { method: "GET", headers, timeout: 15000 });
              if (res.ok) MR.ui.toast("连接成功 ✓ 接口可用", "ok");
              else {
                // 某些兼容接口不提供 /models，改用一次极短的对话测试
                const res2 = await MR.bridge.http(f.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
                  method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, f.apiKey ? { Authorization: "Bearer " + f.apiKey } : {}),
                  body: JSON.stringify({ model: f.model, messages: [{ role: "user", content: "hi" }], max_tokens: 1, stream: false }), timeout: 20000,
                });
                if (res2.ok) MR.ui.toast("连接成功 ✓ 接口可用", "ok");
                else MR.ui.toast("连接失败：" + (res2.error || ("HTTP " + res2.status)), "err", 2800);
              }
            } catch (err) { MR.ui.toast("连接失败：" + (err && err.message || err), "err", 2800); }
            btn.disabled = false; btn.innerHTML = MR.icon("wifi") + "测试连接";
          }
        });
        body.addEventListener("input", (e) => {
          if (e.target.id === "aiTemp") body.querySelector("#aiTempVal").textContent = Number(e.target.value).toFixed(1);
        });
      },
    });
  }

  MR.ai = { open, openWith, back, isOpen, send, renderMsgs, openConfig };
  return MR.ai;
})();