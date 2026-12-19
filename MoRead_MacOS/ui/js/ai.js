// 官方 AI 问答 · 配置保存在本机 ai-config.json；只有发送时上下文才离开设备。
import { invoke } from "./api.js";
import { go } from "./bus.js";
import { icon } from "./icons.js";
import { dateKey, state } from "./store.js";
import { escapeHtml, toast } from "./ui.js";

const PROVIDERS = {
  deepseek: {
    label: "DeepSeek",
    base: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    hint: "sk-…",
    site: "https://platform.deepseek.com/api_keys",
  },
  openai: {
    label: "OpenAI",
    base: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hint: "sk-…",
    site: "https://platform.openai.com/api-keys",
  },
  moonshot: {
    label: "Moonshot",
    base: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    hint: "sk-…",
    site: "https://platform.moonshot.cn/console/api-keys",
  },
  zhipu: {
    label: "智谱 GLM",
    base: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    hint: "…",
    site: "https://open.bigmodel.cn/usercenter/apikeys",
  },
  siliconflow: {
    label: "硅基流动",
    base: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    hint: "sk-…",
    site: "https://cloud.siliconflow.cn/account/ak",
  },
  ollama: {
    label: "Ollama（本机）",
    base: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
    hint: "本机服务通常无需密钥",
    site: "https://ollama.com/download",
  },
  custom: {
    label: "自定义（OpenAI 兼容）",
    base: "",
    model: "",
    hint: "sk-…",
    site: "",
  },
};

const DEFAULT_CFG = {
  provider: "deepseek",
  baseUrl: "",
  model: "",
  apiKey: "",
  sendHighlights: true,
  sendBookmarks: true,
  sendReadingTime: true,
  sendChapter: false,
  selfName: "墨悦助手",
  userName: "读者",
};

let cfg = { ...DEFAULT_CFG };
let cfgLoaded = false;
let cfgLoading = null;
let messages = [];
let busy = false;
let statusText = "";
let statusKind = "";
let pageEl = null;
let bubbleEl = null;
let bubbleSelection = "";
let pagePainter = null;
let bubblePainter = null;

function provider() {
  return PROVIDERS[cfg.provider] || PROVIDERS.custom;
}
function baseUrl() {
  return String(cfg.baseUrl || provider().base || "").trim().replace(/\/+$/, "");
}
function modelName() {
  return String(cfg.model || provider().model || "").trim();
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function fmtMin(sec) {
  if (!sec) return "0 分钟";
  const m = Math.round(sec / 60);
  if (m < 60) return `${Math.max(1, m)} 分钟`;
  const h = Math.floor(m / 60);
  return `${h} 小时${m % 60 ? ` ${m % 60} 分钟` : ""}`;
}
function chapterTitle(book, index) {
  const i = Number(index) || 0;
  return state.chapter?.title || book?.chapterTitles?.[i] || `第 ${i + 1} 章`;
}

async function ensureConfig() {
  if (cfgLoaded) return cfg;
  if (!cfgLoading) {
    cfgLoading = invoke("ai_config_get")
      .then((data) => {
        cfg = { ...DEFAULT_CFG, ...(data && typeof data === "object" ? data : {}) };
        if (!PROVIDERS[cfg.provider]) cfg.provider = "custom";
      })
      .catch((e) => {
        statusText = `配置读取失败：${e?.message || e}`;
        statusKind = "err";
      })
      .finally(() => {
        cfgLoaded = true;
        cfgLoading = null;
      });
  }
  await cfgLoading;
  return cfg;
}

function saveConfig() {
  return invoke("ai_config_set", { config: { ...cfg } });
}

function saveConfigQuiet() {
  saveConfig().catch((e) => toast(`AI 配置保存失败：${e?.message || e}`, "err", 3600));
}

function currentBook() {
  if (state.book) return state.book;
  const id = state.settings.lastBook;
  return (state.library || []).find((b) => b.id === id) || null;
}

function contextData(selection = "") {
  const book = currentBook();
  if (!book) return { book: null, selection, text: "" };
  const chapterIndex = state.book ? Number(state.chapterIndex) || 0 : Number(book.progress?.chapter) || 0;
  return {
    book,
    chapterIndex,
    chapterTitle: chapterTitle(book, chapterIndex),
    percent: Number(book.progress?.percent) || 0,
    highlights: book.highlights || [],
    bookmarks: book.bookmarks || [],
    stat: state.stats?.books?.[book.id] || null,
    today: Number(state.stats?.days?.[dateKey(new Date())]) || 0,
    selection: String(selection || "").trim(),
  };
}

function contextText(ctx, includeSelection = true) {
  if (!ctx?.book) return "";
  const book = ctx.book;
  const lines = [
    `书名：《${book.title || "未命名"}》`,
    `作者：${book.author || "佚名"}`,
    `格式：${book.format || "未知"}；全书 ${book.chapterCount || 0} 章；约 ${book.wordCount || 0} 字`,
    `当前进度：${(ctx.percent || 0).toFixed(1)}%；${ctx.chapterTitle || "未定位章节"}`,
  ];
  if (cfg.sendReadingTime) {
    if (ctx.stat?.seconds) lines.push(`本书累计阅读：${fmtMin(ctx.stat.seconds)}（${ctx.stat.sessions || 0} 次）`);
    if (ctx.today) lines.push(`今日累计阅读：${fmtMin(ctx.today)}`);
  }
  if (cfg.sendHighlights && ctx.highlights?.length) {
    lines.push("\n【划线】");
    ctx.highlights
      .filter((h) => String(h.text || "").trim())
      .slice(0, 8)
      .forEach((h) => lines.push(`- ${h.text}${h.note ? `（笔记：${h.note}）` : ""}`));
  }
  if (cfg.sendBookmarks && ctx.bookmarks?.length) {
    lines.push("\n【书签】");
    ctx.bookmarks.slice(0, 6).forEach((b) => lines.push(`- ${b.excerpt || `第 ${(b.chapter || 0) + 1} 章`}`));
  }
  if (includeSelection && ctx.selection) lines.push(`\n【当前选中】\n${ctx.selection}`);
  return lines.join("\n");
}

async function chapterExcerpt(ctx) {
  if (!cfg.sendChapter || !ctx?.book) return "";
  try {
    const data = await invoke("get_chapter", { id: ctx.book.id, index: ctx.chapterIndex });
    const div = document.createElement("div");
    div.innerHTML = data?.html || "";
    return (div.textContent || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 3200);
  } catch {
    return "";
  }
}

function apiBody(answer) {
  const text = String(answer || "").trim();
  return text || "";
}

async function callApi(payload, timeoutMs = 90000) {
  if (!baseUrl() || !modelName()) throw new Error("先填写接口地址与模型名。");
  if (!cfg.apiKey && cfg.provider !== "ollama") throw new Error("还没有填写 API Key。密钥只保存在本机，不会进入设置备份。");
  const endpoint = baseUrl().endsWith("/chat/completions") ? baseUrl() : `${baseUrl()}/chat/completions`;
  const headers = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const res = await invoke("http_request", {
    req: {
      url: endpoint,
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      timeoutMs,
    },
  });
  let data = null;
  try {
    data = JSON.parse(res?.body || "");
  } catch {}
  if (res.status < 200 || res.status >= 300) {
    const detail = data?.error?.message || data?.message || String(res.body || "").slice(0, 240);
    let hint = `请求失败（HTTP ${res.status}）`;
    if (res.status === 401 || res.status === 403) hint = "密钥无效或没有权限，请检查 API Key";
    else if (res.status === 404) hint = "接口地址或模型名不对（404）";
    else if (res.status === 429) hint = "请求过于频繁或额度不足（429）";
    else if (res.status >= 500) hint = "服务商暂时不可用，请稍后再试";
    throw new Error(`${hint}${detail ? `\n${detail}` : ""}`);
  }
  const raw = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? data?.message?.content ?? "";
  const answer = Array.isArray(raw) ? raw.map((x) => x?.text || "").join("") : apiBody(raw);
  if (!answer) throw new Error("服务商返回了空内容。");
  return answer;
}

function renderMd(text) {
  const blocks = String(text || "").split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.every((l) => /^[-*]\s+/.test(l))) {
        return `<p>${lines.map((l) => "· " + inlineMd(l.replace(/^[-*]\s+/, ""))).join("<br>")}</p>`;
      }
      if (lines.length && lines.every((l) => /^\d+[.、]\s*/.test(l))) {
        return `<p>${lines.map((l) => inlineMd(l)).join("<br>")}</p>`;
      }
      return `<p>${inlineMd(lines.join("<br>"))}</p>`;
    })
    .join("");
}

function inlineMd(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function logHtml(scope) {
  if (!messages.length) {
    return `<div class="ai-empty">
      <b>把书摊开，再问它。</b>
      我会带着这本书的信息、你的划线与书签一起读。<br>上下文只在你点「发送」时离开本机。
      <div class="ai-sugs">
        <button class="ai-sug" data-ask="这本书大概讲了什么？请用三句话概括。">这本书讲了什么</button>
        <button class="ai-sug" data-ask="解释当前章节的核心内容，并指出三个关键词。">解释当前章节</button>
        <button class="ai-sug" data-ask="把我最近的一条划线讲透：它是什么意思，为什么重要？">讲透一条划线</button>
      </div>
    </div>`;
  }
  return (
    messages
      .map((m, i) => {
        if (m.role === "user") return `<div class="ai-msg user">${esc(m.text)}</div>`;
        if (m.role === "error") return `<div class="ai-msg err">${esc(m.text)}</div>`;
        return `<div class="ai-msg bot">${renderMd(m.text)}<button class="ai-copy" data-copy="${i}">复制</button></div>`;
      })
      .join("") + (busy ? `<div class="ai-typing"><i></i><i></i><i></i> 正在读你的书…</div>` : "")
  );
}

function bindLog(root, scope) {
  if (!root) return;
  root.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.ask, scope === "bubble" ? bubbleSelection : "")));
  root.querySelectorAll("[data-copy]").forEach((b) =>
    b.addEventListener("click", async () => {
      const m = messages[Number(b.dataset.copy)];
      try {
        await navigator.clipboard.writeText(m?.text || "");
        toast("已复制", "ok", 1400);
      } catch {}
    })
  );
}

function ctxChips(ctx) {
  if (!ctx?.book) return `<span class="ai-chip warn">还没有打开书，AI 只能回答一般问题</span>`;
  return `<span class="ai-chip"><b>${esc(ctx.book.title)}</b></span>
    <span class="ai-chip">${esc(ctx.chapterTitle || "未定位章节")}</span>
    <span class="ai-chip">${(ctx.percent || 0).toFixed(0)}%</span>
    <span class="ai-chip">划线 ${ctx.highlights?.length || 0}</span>
    <span class="ai-chip">书签 ${ctx.bookmarks?.length || 0}</span>
    ${cfg.sendReadingTime && ctx.stat?.seconds ? `<span class="ai-chip">读了 ${fmtMin(ctx.stat.seconds)}</span>` : ""}
    ${ctx.selection ? `<span class="ai-chip warn">已带入选中文字</span>` : ""}`;
}

function paintPage() {
  if (!pageEl || !document.body.contains(pageEl)) return;
  const ctx = contextData(state.lastSelection || "");
  pageEl.querySelectorAll("#aiCtx, #aiCtxTop").forEach((chips) => {
    chips.innerHTML = ctxChips(ctx);
  });
  const log = pageEl.querySelector("#aiLog");
  if (log) {
    log.innerHTML = logHtml("page");
    bindLog(log, "page");
    log.scrollTop = log.scrollHeight;
  }
  const status = pageEl.querySelector("#aiStatus");
  if (status) {
    status.className = `ai-status ${statusKind}`;
    status.textContent = statusText || (cfg.apiKey ? "配置已在本机保存。上下文只在你点发送时离开设备。" : "密钥只保存在本机 ai-config.json，不进入设置备份。");
  }
  const send = pageEl.querySelector("#aiSend");
  if (send) send.disabled = busy;
}

function paintBubble() {
  if (!bubbleEl || !document.body.contains(bubbleEl)) return;
  const ctx = contextData(bubbleSelection);
  const chips = bubbleEl.querySelector("#aiBubbleCtx");
  if (chips) chips.innerHTML = ctxChips(ctx);
  const log = bubbleEl.querySelector("#aiBubbleLog");
  if (log) {
    log.innerHTML = logHtml("bubble");
    bindLog(log, "bubble");
    log.scrollTop = log.scrollHeight;
  }
  const send = bubbleEl.querySelector("[data-ai-bubble='send']");
  if (send) send.disabled = busy;
  const status = bubbleEl.querySelector("#aiBubbleStatus");
  if (status) {
    status.textContent = statusText || (cfg.apiKey || cfg.provider === "ollama" ? "选中文字已带入本次对话。" : "先在 AI 问答页配置密钥。");
  }
}

function refresh() {
  pagePainter?.();
  bubblePainter?.();
}

async function ask(question, selection = "") {
  if (busy) return false;
  const q = String(question || "").trim();
  if (!q) return false;
  if (!baseUrl() || !modelName()) {
    statusText = "先填写接口地址与模型名。";
    statusKind = "err";
    messages.push({ role: "error", text: "先填写接口地址与模型名，再发送。" });
    refresh();
    return false;
  }
  if (!cfg.apiKey && cfg.provider !== "ollama") {
    statusText = "还没有配置 API Key。";
    statusKind = "err";
    messages.push({ role: "error", text: "还没有填写 API Key。请到 AI 问答页配置；密钥只保存在本机。" });
    refresh();
    return false;
  }
  busy = true;
  messages.push({ role: "user", text: q });
  refresh();
  try {
    const ctx = contextData(selection);
    let packed = contextText(ctx, true);
    const excerpt = await chapterExcerpt(ctx);
    if (excerpt) packed += `\n\n【当前章节节选】\n${excerpt}`;
    const history = messages
      .filter((m) => m.role === "user" || m.role === "bot")
      .slice(-9, -1)
      .map((m) => ({ role: m.role === "bot" ? "assistant" : "user", content: m.text }));
    const payload = {
      model: modelName(),
      temperature: 0.7,
      max_tokens: 1200,
      messages: [
        {
          role: "system",
          content:
            `你是“${String(cfg.selfName || "墨悦助手").trim() || "墨悦助手"}”，墨悦阅读器里的读书助手，称呼用户为“${String(cfg.userName || "读者").trim() || "读者"}”。回答要克制、准确，优先依据用户提供的书籍上下文；` +
            "上下文没有的信息不要编造，可以说明不确定。用简体中文回答，引用原文时用「」。",
        },
        {
          role: "user",
          content: `【书籍上下文】\n${packed || "（未打开书籍）"}\n\n【问题】\n${q}`,
        },
        ...history,
      ],
    };
    const answer = await callApi(payload);
    messages.push({ role: "bot", text: answer });
    statusText = "连接正常。上下文仅在本机组装。";
    statusKind = "ok";
    return true;
  } catch (e) {
    statusText = "本次请求失败，问题已保留。";
    statusKind = "err";
    messages.push({
      role: "error",
      text: `${e?.message || e}\n可以复制问题，改用网页版继续问。`,
    });
    return true;
  } finally {
    busy = false;
    refresh();
  }
}

function fillForm() {
  if (!pageEl) return;
  const p = provider();
  const set = (sel, val) => {
    const el = pageEl.querySelector(sel);
    if (el) el.value = val ?? "";
  };
  set("#aiProvider", cfg.provider);
  set("#aiBase", cfg.baseUrl || p.base);
  set("#aiModel", cfg.model || p.model);
  set("#aiKey", cfg.apiKey || "");
  const checks = {
    "#aiHl": cfg.sendHighlights,
    "#aiBm": cfg.sendBookmarks,
    "#aiTime": cfg.sendReadingTime,
    "#aiChapter": cfg.sendChapter,
  };
  Object.entries(checks).forEach(([sel, on]) => {
    const el = pageEl.querySelector(sel);
    if (el) el.checked = !!on;
  });
  const link = pageEl.querySelector("[data-ai='keys']");
  if (link) {
    link.textContent = p.site ? `去 ${p.label} 申请密钥 →` : "";
    link.hidden = !p.site;
  }
}

function readForm() {
  if (!pageEl) return;
  const val = (sel) => pageEl.querySelector(sel)?.value?.trim() || "";
  cfg.provider = val("#aiProvider") || "custom";
  cfg.baseUrl = val("#aiBase");
  cfg.model = val("#aiModel");
  cfg.apiKey = val("#aiKey");
  cfg.sendHighlights = !!pageEl.querySelector("#aiHl")?.checked;
  cfg.sendBookmarks = !!pageEl.querySelector("#aiBm")?.checked;
  cfg.sendReadingTime = !!pageEl.querySelector("#aiTime")?.checked;
  cfg.sendChapter = !!pageEl.querySelector("#aiChapter")?.checked;
}

async function testConnection() {
  readForm();
  if (!baseUrl() || !modelName()) {
    statusText = "先填写接口地址与模型。";
    statusKind = "err";
    refresh();
    return;
  }
  if (!cfg.apiKey && cfg.provider !== "ollama") {
    statusText = "先填写 API Key。";
    statusKind = "err";
    refresh();
    return;
  }
  busy = true;
  statusText = "正在测试连接…";
  statusKind = "";
  refresh();
  try {
    await callApi(
      {
        model: modelName(),
        max_tokens: 8,
        messages: [{ role: "user", content: "只回复：好" }],
      },
      30000
    );
    statusText = "连接正常。配置已保存在本机。";
    statusKind = "ok";
    await saveConfig();
    toast("连接正常", "ok", 2200);
  } catch (e) {
    statusText = `连接失败：${e?.message || e}`;
    statusKind = "err";
    toast(statusText, "err", 4200);
  } finally {
    busy = false;
    refresh();
  }
}

export function renderAi(container) {
  pageEl = container;
  pagePainter = paintPage;
  container.innerHTML = `<section class="view ai-view">
    <header class="ai-head">
      <div>
        <p class="eyebrow">AI 问答</p>
        <h1 class="display">AI 问答</h1>
        <p class="ai-lede">让 AI 带着这本书的划线与书签回答你。密钥留在本机，上下文只在发送时离开。</p>
      </div>
      <div class="ai-head-actions">
        <button class="btn sm" data-ai="clear">${icon("trash")}清空对话</button>
      </div>
    </header>
    <div class="ai-shell">
      <aside class="ai-side">
        <section class="ai-panel">
          <h3>AI 设置</h3>
          <p class="ai-priv">服务商、接口地址、模型、API Key、AI 自称与对你的称呼均可在「设置 → AI」中修改。</p>
          <button class="btn sm" data-ai="openSettings">${icon("settings")}打开 AI 设置</button>
        </section>
        <section class="ai-panel">
          <h3>当前书目</h3>
          <div id="aiCtx" class="ai-ctx"></div>
          <p class="ai-priv">划词气泡里的「问 AI」会自动带入选中文字，不必复制粘贴。</p>
        </section>
      </aside>
      <section class="ai-chat">
        <div class="ai-ctx" id="aiCtxTop"></div>
        <div class="ai-log" id="aiLog"></div>
        <div class="ai-compose">
          <textarea id="aiInput" placeholder="问这本书的任何事…  （Ctrl + Enter 发送）"></textarea>
          <div class="ai-compose-foot">
            <span>回答由你配置的服务商生成，请自行核对其中的事实。</span>
            <div class="ai-row">
              <button class="btn sm" data-ai="copyq">复制问题</button>
              <button class="ai-send" id="aiSend" data-ai="send">发送</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </section>`;

  fillForm();
  pagePainter = paintPage;
  ensureConfig().then(() => {
    if (pageEl !== container) return;
    fillForm();
    refresh();
  });

  container.querySelector("#aiProvider")?.addEventListener("change", (e) => {
    const key = e.target.value;
    const next = PROVIDERS[key];
    if (!next) return;
    const base = container.querySelector("#aiBase");
    const model = container.querySelector("#aiModel");
    if (base) base.value = next.base;
    if (model) model.value = next.model;
    cfg.provider = key;
    cfg.baseUrl = next.base;
    cfg.model = next.model;
    fillForm();
  });

  container.querySelectorAll("[data-ai]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const act = btn.dataset.ai;
      if (act === "save") {
        readForm();
        try {
          await saveConfig();
          statusText = "配置已保存在本机。";
          statusKind = "ok";
          toast("配置已保存", "ok", 2000);
        } catch (e) {
          statusText = `保存失败：${e?.message || e}`;
          statusKind = "err";
          toast(statusText, "err", 3600);
        }
        refresh();
      } else if (act === "test") {
        await testConnection();
      } else if (act === "clear") {
        messages = [];
        statusText = "";
        refresh();
        toast("对话已清空", "ok", 1600);
      } else if (act === "send") {
        const input = container.querySelector("#aiInput");
        const q = input?.value || "";
        if (await ask(q, "")) {
          if (input) input.value = "";
        }
      } else if (act === "copyq") {
        const q =
          container.querySelector("#aiInput")?.value.trim() ||
          messages.filter((m) => m.role === "user").slice(-1)[0]?.text ||
          "";
        if (!q) return toast("还没有可复制的问题", "", 1600);
        try {
          await navigator.clipboard.writeText(q);
          toast("问题已复制，可粘贴到网页版 AI", "ok", 2200);
        } catch {
          toast("复制失败", "err", 1800);
        }
      } else if (act === "openSettings") {
        go("settings");
        setTimeout(() => document.querySelector('#settingsNav [data-stab="ai"]')?.click(), 80);
      } else if (act === "docs") {
        return;
      } else if (act === "keys") {
        return;
      }
    })
  );

  container.querySelectorAll("#aiHl,#aiBm,#aiTime,#aiChapter").forEach((el) =>
    el.addEventListener("change", () => {
      readForm();
      saveConfigQuiet();
      refresh();
    })
  );

  const input = container.querySelector("#aiInput");
  input?.addEventListener("keydown", async (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const q = input.value;
      if (await ask(q, "")) input.value = "";
    }
  });

  refresh();
}

export async function renderAiSettings(container) {
  if (!container) return;
  try {
    await ensureConfig();
  } catch {}
  if (!document.body.contains(container)) return;
  const s = (v) => escapeHtml(String(v ?? ""));
  container.innerHTML = `
  <section class="panel">
    <div class="panel-head"><h2>服务商与模型</h2><p>密钥保存在本机 ai-config.json，只有发送请求时才会离开设备。</p></div>
    <div class="row"><div><div class="row-label">服务商</div><div class="row-sub">选择预设或自定义兼容接口</div></div>
      <select class="sort-select" id="setAiProvider">
        ${Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}" ${cfg.provider === k ? "selected" : ""}>${v.label}</option>`).join("")}
      </select>
    </div>
    <div class="row"><div><div class="row-label">接口地址</div><div class="row-sub">OpenAI 兼容地址</div></div>
      <input class="input" id="setAiBase" value="${s(cfg.baseUrl || provider().base)}" placeholder="https://…/v1" spellcheck="false">
    </div>
    <div class="row"><div><div class="row-label">模型</div><div class="row-sub">填写服务商提供的模型名</div></div>
      <input class="input" id="setAiModel" value="${s(cfg.model || provider().model)}" placeholder="模型名" spellcheck="false">
    </div>
    <div class="row"><div><div class="row-label">API Key</div><div class="row-sub">仅保存在本机；Ollama 可留空</div></div>
      <input class="input" id="setAiKey" type="password" value="${s(cfg.apiKey || "")}" placeholder="sk-…" autocomplete="off" spellcheck="false">
    </div>
    <div class="row"><div><div class="row-label">AI 自称</div><div class="row-sub">AI 在对话中的名字</div></div>
      <input class="input" id="setAiSelfName" value="${s(cfg.selfName || "墨悦助手")}" placeholder="墨悦助手">
    </div>
    <div class="row"><div><div class="row-label">对你的称呼</div><div class="row-sub">AI 如何称呼你</div></div>
      <input class="input" id="setAiUserName" value="${s(cfg.userName || "读者")}" placeholder="读者">
    </div>
    <div class="row"><div><div class="row-label">测试连接</div><div class="row-sub">发送一条最小请求验证配置</div></div>
      <button class="btn primary" id="setAiTest">测试连接</button>
    </div>
    <div class="settings-note" id="setAiStatus"></div>
  </section>
  <section class="panel">
    <div class="panel-head"><h2>上下文</h2><p>只有勾选的内容会随问题发送，书籍文件不会上传。</p></div>
    <div class="row"><div><div class="row-label">最近 8 条划线</div><div class="row-sub">带入当前书的划线</div></div><button class="switch ${cfg.sendHighlights ? "on" : ""}" data-aisw="sendHighlights"></button></div>
    <div class="row"><div><div class="row-label">最近 6 条书签</div><div class="row-sub">带入当前书签</div></div><button class="switch ${cfg.sendBookmarks ? "on" : ""}" data-aisw="sendBookmarks"></button></div>
    <div class="row"><div><div class="row-label">阅读时长</div><div class="row-sub">本书与今日阅读时长</div></div><button class="switch ${cfg.sendReadingTime ? "on" : ""}" data-aisw="sendReadingTime"></button></div>
    <div class="row"><div><div class="row-label">当前章节节选</div><div class="row-sub">约 3000 字正文</div></div><button class="switch ${cfg.sendChapter ? "on" : ""}" data-aisw="sendChapter"></button></div>
    <div class="row"><div><div class="row-label">保存设置</div><div class="row-sub">保存服务商、密钥、称呼与上下文选项</div></div>
      <button class="btn primary" id="setAiSave">保存</button></div>
  </section>`;

  const $ = (sel) => container.querySelector(sel);
  const statusEl = $("#setAiStatus");
  const setStatus = (text, kind = "") => {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = `settings-note ${kind}`;
  };
  const collect = () => {
    cfg.provider = $("#setAiProvider")?.value || "custom";
    cfg.baseUrl = $("#setAiBase")?.value.trim() || "";
    cfg.model = $("#setAiModel")?.value.trim() || "";
    cfg.apiKey = $("#setAiKey")?.value.trim() || "";
    cfg.selfName = $("#setAiSelfName")?.value.trim() || "墨悦助手";
    cfg.userName = $("#setAiUserName")?.value.trim() || "读者";
    for (const key of ["sendHighlights", "sendBookmarks", "sendReadingTime", "sendChapter"]) {
      const btn = container.querySelector(`[data-aisw="${key}"]`);
      if (btn) cfg[key] = btn.classList.contains("on");
    }
  };

  $("#setAiProvider")?.addEventListener("change", (e) => {
    const p = PROVIDERS[e.target.value];
    if (!p) return;
    const baseEl = $("#setAiBase");
    const modelEl = $("#setAiModel");
    if (baseEl) baseEl.value = p.base || "";
    if (modelEl) modelEl.value = p.model || "";
  });
  container.querySelectorAll("[data-aisw]").forEach((btn) =>
    btn.addEventListener("click", () => btn.classList.toggle("on"))
  );
  $("#setAiSave")?.addEventListener("click", async () => {
    collect();
    try {
      await saveConfig();
      setStatus("设置已保存。", "ok");
      toast("AI 设置已保存", "ok", 2000);
    } catch (e) {
      setStatus(`保存失败：${e?.message || e}`, "err");
      toast(String(e?.message || e), "err", 3200);
    }
  });
  $("#setAiTest")?.addEventListener("click", async () => {
    const snapshot = JSON.stringify(cfg);
    collect();
    if (!baseUrl() || !modelName()) {
      setStatus("先填写接口地址与模型。", "err");
      return;
    }
    if (!cfg.apiKey && cfg.provider !== "ollama") {
      setStatus("先填写 API Key。", "err");
      return;
    }
    setStatus("正在测试连接…");
    try {
      await callApi({ model: modelName(), max_tokens: 8, messages: [{ role: "user", content: "只回复：好" }] }, 30000);
      await saveConfig();
      setStatus("连接正常，设置已保存。", "ok");
      toast("连接正常", "ok", 2200);
    } catch (e) {
      Object.assign(cfg, JSON.parse(snapshot));
      setStatus(`连接失败：${e?.message || e}`, "err");
      toast(`连接失败：${e?.message || e}`, "err", 4200);
    }
  });
}

function closeBubble() {
  bubbleEl?.remove();
  bubbleEl = null;
  bubbleSelection = "";
  bubblePainter = null;
  document.removeEventListener("keydown", onBubbleKey, true);
}

function onBubbleKey(e) {
  if (e.key === "Escape") {
    e.stopPropagation();
    closeBubble();
  }
}

export function openAiBubble({ text = "", rect = null } = {}) {
  closeBubble();
  bubbleSelection = String(text || "").trim();
  const layer = document.createElement("div");
  layer.className = "ai-bubble";
  layer.innerHTML = `<section class="ai-bubble-card" role="dialog" aria-label="AI 问答">
    <header class="ai-bubble-head">
      <div><b>${icon("sparkle")} AI 问答</b><small>选中文字已带入</small></div>
      <div class="ai-bubble-tools">
        <button class="icon-btn" data-ai-bubble="config" title="打开 AI 配置">${icon("settings")}</button>
        <button class="icon-btn" data-ai-bubble="close" title="关闭">${icon("close")}</button>
      </div>
    </header>
    <div class="ai-ctx" id="aiBubbleCtx"></div>
    <div class="ai-bubble-log" id="aiBubbleLog"></div>
    <div class="ai-bubble-compose">
      <textarea id="aiBubbleInput" placeholder="就这段文字提问…（Ctrl + Enter）"></textarea>
      <div class="ai-bubble-foot">
        <span id="aiBubbleStatus">选中文字已带入本次对话。</span>
        <button class="ai-send" data-ai-bubble="send">发送</button>
      </div>
    </div>
  </section>`;
  document.body.appendChild(layer);
  bubbleEl = layer;
  bubblePainter = paintBubble;

  const width = Math.min(392, window.innerWidth - 20);
  const height = Math.min(520, window.innerHeight - 20);
  const r = rect && rect.width ? rect : { left: window.innerWidth / 2, right: window.innerWidth / 2, top: 120 };
  let left = r.right + 12;
  if (left + width > window.innerWidth - 10) left = r.left - width - 12;
  if (left < 10) left = Math.max(10, (window.innerWidth - width) / 2);
  let top = Math.max(10, r.top - 8);
  top = Math.min(top, window.innerHeight - height - 10);
  layer.style.width = `${width}px`;
  layer.style.left = `${Math.round(left)}px`;
  layer.style.top = `${Math.round(top)}px`;

  layer.querySelector("[data-ai-bubble='close']")?.addEventListener("click", closeBubble);
  layer.querySelector("[data-ai-bubble='config']")?.addEventListener("click", () => {
    closeBubble();
    go("settings");
    setTimeout(() => document.querySelector('#settingsNav [data-stab="ai"]')?.click(), 80);
  });
  const input = layer.querySelector("#aiBubbleInput");
  layer.querySelector("[data-ai-bubble='send']")?.addEventListener("click", async () => {
    const q = input?.value || "";
    if (await ask(q, bubbleSelection)) {
      if (input) input.value = "";
    }
  });
  input?.addEventListener("keydown", async (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const q = input.value;
      if (await ask(q, bubbleSelection)) input.value = "";
    }
  });

  const head = layer.querySelector(".ai-bubble-head");
  let drag = null;
  head?.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    drag = { x: e.clientX, y: e.clientY, left: parseFloat(layer.style.left) || 0, top: parseFloat(layer.style.top) || 0 };
    head.setPointerCapture?.(e.pointerId);
  });
  head?.addEventListener("pointermove", (e) => {
    if (!drag) return;
    layer.style.left = `${Math.round(Math.max(6, Math.min(window.innerWidth - width - 6, drag.left + e.clientX - drag.x)))}px`;
    layer.style.top = `${Math.round(Math.max(6, Math.min(window.innerHeight - 160, drag.top + e.clientY - drag.y)))}px`;
  });
  head?.addEventListener("pointerup", () => {
    drag = null;
  });

  document.addEventListener("keydown", onBubbleKey, true);
  ensureConfig().then(() => {
    refresh();
    setTimeout(() => input?.focus(), 40);
  });
  refresh();
}
