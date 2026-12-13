import { openDocs } from "./docs.js";
import { icon } from "./icons.js";
import { openReader } from "./reader.js";
import { coverPalette, dateKey, daysAgo, fmtRelative, percent, saveSettings, state } from "./store.js";
import { escapeHtml, toast } from "./ui.js";

const WEEK_CN = ["日", "一", "二", "三", "四", "五", "六"];
const SLOT_LABEL = ["0–2", "2–4", "4–6", "6–8", "8–10", "10–12", "12–14", "14–16", "16–18", "18–20", "20–22", "22–24"];

function fmtDuration(sec) {
  if (!sec || sec < 30) return { main: "0", unit: "分钟", sub: "还没有记录" };
  const min = sec / 60;
  if (min < 60) return { main: String(Math.round(min)), unit: "分钟", sub: "" };
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return { main: String(h), unit: "小时", sub: m ? `${m} 分钟` : "" };
}

function fmtNum(n) {
  if (!n) return "0";
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万`;
  return new Intl.NumberFormat("zh-CN").format(Math.round(n));
}

function computeStreak(days) {
  const has = (i) => (days[dateKey(daysAgo(i))] || 0) > 0;
  const start = has(0) ? 0 : has(1) ? 1 : -1;
  if (start < 0) return 0;
  let n = 0;
  for (let i = start; i < 3650; i++) {
    if (!has(i)) break;
    n++;
  }
  return n;
}

function heatLevel(sec) {
  if (!sec || sec < 60) return 0;
  if (sec < 15 * 60) return 1;
  if (sec < 40 * 60) return 2;
  if (sec < 80 * 60) return 3;
  return 4;
}

function heatmap(stats) {
  const slots = stats.slots || {};
  const rows = [];
  const totals = new Array(12).fill(0);
  for (let i = 6; i >= 0; i--) {
    const d = daysAgo(i);
    const key = dateKey(d);
    const arr = Array.isArray(slots[key]) ? slots[key].slice(0, 12) : new Array(12).fill(0);
    while (arr.length < 12) arr.push(0);
    arr.forEach((sec, s) => (totals[s] += sec || 0));
    rows.push({ d, key, arr, today: i === 0 });
  }
  let best = 0;
  totals.forEach((v, i) => {
    if (v > totals[best]) best = i;
  });
  const cells = rows
    .map((r) =>
      r.arr
        .map((sec, s) => {
          const lv = heatLevel(sec);
          const tip = `${r.d.getMonth() + 1} 月 ${r.d.getDate()} 日 周${WEEK_CN[r.d.getDay()]} · ${SLOT_LABEL[s]} 时 · ${
            sec >= 60 ? Math.round(sec / 60) + " 分钟" : "未读"
          }`;
          return `<i class="st-heat-cell l${lv} ${r.today ? "today" : ""}" title="${tip}"></i>`;
        })
        .join("")
    )
    .join("");
  return {
    html: `<div class="st-heat">
      <div class="st-heat-y">${rows
        .map((r) => `<span class="${r.today ? "today" : ""}">${r.today ? "今天" : "周" + WEEK_CN[r.d.getDay()]}</span>`)
        .join("")}</div>
      <div class="st-heat-grid">${cells}</div>
      <div class="st-heat-x">${SLOT_LABEL.filter((_, i) => i % 2 === 0)
        .map((x) => `<span>${x.split("–")[0]} 时</span>`)
        .join("")}</div>
    </div>`,
    best: totals[best] ? `${SLOT_LABEL[best]} 点` : "—",
  };
}

function bars(days) {
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const d = daysAgo(i);
    const key = dateKey(d);
    series.push({ key, min: (days[key] || 0) / 60, label: `${d.getMonth() + 1}/${d.getDate()}`, today: i === 0 });
  }
  const max = Math.max(20, ...series.map((x) => x.min));
  return {
    html: `<div class="st-bars">
      ${series
        .map(
          (x) => `<div class="st-bar ${x.today ? "today" : ""}" title="${x.label} · ${Math.round(x.min)} 分钟">
            <i style="height:${Math.max(1.5, (x.min / max) * 100)}%"></i>
          </div>`
        )
        .join("")}
    </div>
    <div class="st-bar-axis">${[series[0], series[9], series[19], series[29]]
      .map((x) => `<span>${x.label}</span>`)
      .join("")}</div>`,
    total: series.reduce((a, b) => a + b.min, 0),
    max,
  };
}

function donut(stats) {
  const byId = new Map(state.library.map((b) => [b.id, b]));
  const entries = Object.entries(stats.books || {})
    .map(([id, s]) => ({ id, sec: s.seconds || 0, book: byId.get(id) }))
    .filter((x) => x.sec > 0 && x.book)
    .sort((a, b) => b.sec - a.sec);
  const total = entries.reduce((a, b) => a + b.sec, 0);
  if (!entries.length) return { html: `<div class="st-empty-mini">还没有按书统计的时长</div>` };
  const top = entries.slice(0, 5);
  const rest = entries.slice(5).reduce((a, b) => a + b.sec, 0);
  if (rest > 0) top.push({ id: "__rest", sec: rest, book: { title: "其他" } });
  let acc = 0;
  const stops = top
    .map((x, i) => {
      const from = (acc / total) * 100;
      acc += x.sec;
      const to = (acc / total) * 100;
      const hue = [214, 168, 32, 345, 268, 190][i % 6];
      return `hsl(${hue} 48% 54%) ${from}% ${to}%`;
    })
    .join(",");
  return {
    html: `<div class="st-donut-wrap">
      <div class="st-donut" style="background:conic-gradient(${stops})">
        <div class="st-donut-hole"><b>${total >= 3600 ? Math.round(total / 3600) : "<1"}</b><span>小时</span></div>
      </div>
      <div class="st-legend">${top
        .map((x, i) => {
          const hue = [214, 168, 32, 345, 268, 190][i % 6];
          return `<div><i style="background:hsl(${hue} 48% 54%)"></i><span>${escapeHtml(x.book.title)}</span><em>${Math.round(
            (x.sec / total) * 100
          )}%</em></div>`;
        })
        .join("")}</div>
    </div>`,
  };
}

function topBooks(stats) {
  const byId = new Map(state.library.map((b) => [b.id, b]));
  const rows = Object.entries(stats.books || {})
    .map(([id, s]) => ({ id, ...s, book: byId.get(id) }))
    .filter((x) => x.book && x.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);
  if (!rows.length) return `<div class="st-empty-mini">读过的书会在这里排队</div>`;
  const max = Math.max(...rows.map((r) => r.seconds));
  return `<div class="st-top">${rows
    .map((r, i) => {
      const p = coverPalette(r.book);
      return `<button class="st-top-row" data-id="${r.book.id}">
        <span class="st-top-no">${String(i + 1).padStart(2, "0")}</span>
        <span class="st-top-cover" style="background:linear-gradient(150deg,${p.c1},${p.c3});color:${p.ink}">${escapeHtml(
          r.book.title
        ).slice(0, 1)}</span>
        <span class="st-top-main"><b>${escapeHtml(r.book.title)}</b><i><em style="width:${Math.max(4, (r.seconds / max) * 100)}%"></em></i></span>
        <span class="st-top-val">${Math.round(r.seconds / 60)} 分<small>${r.sessions || 0} 次</small></span>
      </button>`;
    })
    .join("")}</div>`;
}

export function renderStats(container) {
  if (!state.settings.statsEnabled) {
    container.innerHTML = `<section class="view stats-view">
      <header class="view-head"><div><p class="eyebrow">READING · 阅读痕迹</p><h1 class="display">阅读统计</h1></div><div class="lede">统计是可选功能，只记在本机。</div></header>
      <div class="empty"><div class="empty-art">${icon("chart")}</div><h2>统计已关闭</h2><p>打开后会记录每天的阅读时长、次数、字数与时段的阅读密度，<br>数据只存在这台电脑上。</p><button class="btn primary" id="statsOn">${icon("chart")}开启统计</button></div>
    </section>`;
    container.querySelector("#statsOn")?.addEventListener("click", () => {
      state.settings.statsEnabled = true;
      saveSettings();
      toast("统计已开启", "ok", 2000);
      renderStats(container);
    });
    return;
  }

  const stats = state.stats || {};
  const days = stats.days || {};
  const totalSec = Object.values(days).reduce((a, b) => a + b, 0);
  const todaySec = days[dateKey()] || 0;
  const total = fmtDuration(totalSec);
  const today = fmtDuration(todaySec);
  const streak = computeStreak(days);
  const sessions = Object.values(stats.sessions || {}).reduce((a, b) => a + b, 0);
  const words = Object.values(stats.words || {}).reduce((a, b) => a + b, 0);
  const finished = state.library.filter((b) => percent(b) >= 99.5 || b.finished).length;
  const last30 = [];
  for (let i = 0; i < 30; i++) last30.push(days[dateKey(daysAgo(i))] || 0);
  const active30 = last30.filter((s) => s > 30).length;
  const avgSession = sessions ? totalSec / sessions : 0;
  const speed = totalSec > 30 && words > 0 ? words / (totalSec / 60) : 0;
  const heat = heatmap(stats);
  const bar = bars(days);
  const ring = donut(stats);
  const recent = [...state.library]
    .filter((b) => (b.lastReadAt || 0) > 0)
    .sort((a, b) => b.lastReadAt - a.lastReadAt)
    .slice(0, 3);

  const empty = totalSec < 30 && !sessions && !words;
  container.innerHTML = `<section class="view stats-view">
    <header class="view-head">
      <div><p class="eyebrow">READING · 阅读痕迹</p><h1 class="display">阅读统计</h1></div>
      <div class="st-head-side">
        <div class="lede">读过的每一分钟，<br>都变成了你。</div>
        <button class="btn sm" data-st-docs="1" title="统计口径与文档库">${icon("external")}访问文档</button>
      </div>
    </header>

    ${
      empty
        ? `<div class="empty st-empty"><div class="empty-art">${icon("clock")}</div><h2>还没有阅读记录</h2><p>翻开一本书，读上几分钟，这里就会长出第一根柱子。<br>所有统计只写入本机，不联网、不上传。</p><button class="btn primary" data-st-go="1">${icon("read")}去书架</button></div>`
        : `
    <div class="st-hero">
      <div class="st-hero-main">
        <p class="eyebrow">TOTAL TIME</p>
        <div class="st-big">${total.main}<small>${total.unit}</small>${total.sub ? `<em>${total.sub}</em>` : ""}</div>
        <div class="st-hero-sub">累计阅读 · 今日 ${today.main} ${today.unit}${today.sub ? " " + today.sub : ""} · 连续 ${streak} 天</div>
      </div>
      <div class="st-kpis">
        <div><span>阅读次数</span><b>${sessions || "—"}</b><small>${sessions ? `平均 ${Math.round(avgSession / 60)} 分钟 / 次` : "新版记录后开始统计"}</small></div>
        <div><span>阅读字数</span><b>${words ? fmtNum(words) : "—"}</b><small>${speed ? `约 ${Math.round(speed)} 字 / 分钟` : "按进度增量估算"}</small></div>
        <div><span>近 30 天</span><b>${active30}<i>/30</i></b><small>天有阅读 · 读完 ${finished} 本</small></div>
      </div>
    </div>

    <div class="st-row">
      <section class="panel st-panel-wide">
        <div class="panel-head st-ph"><div><h2>近 30 天</h2><p>每天翻开的时长 · 共 ${Math.round(bar.total)} 分钟</p></div><span class="st-peak">峰值 ${Math.round(bar.max)} 分钟</span></div>
        ${bar.html}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>书籍分布</h2><p>时间都花在了哪里</p></div>
        ${ring.html}
      </section>
    </div>

    <div class="st-row">
      <section class="panel st-panel-wide">
        <div class="panel-head st-ph"><div><h2>阅读时段</h2><p>近一周 · 一天 12 格（每格 2 小时）</p></div><span class="st-peak">最常在 ${heat.best}</span></div>
        ${heat.html}
        <div class="st-heat-legend">少 <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> 多</div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>读得最多</h2><p>按累计时长排序</p></div>
        ${topBooks(stats)}
      </section>
    </div>

    <div class="st-row st-row-bottom">
      <section class="panel">
        <div class="panel-head"><h2>最近在读</h2><p>拾起上次的那一页</p></div>
        ${
          recent.length
            ? `<div class="st-recent">${recent
                .map((b) => {
                  const p = coverPalette(b);
                  return `<button class="st-recent-row" data-id="${b.id}">
                    <span class="st-recent-cover" style="background:linear-gradient(150deg,${p.c1},${p.c3});color:${p.ink}">${escapeHtml(b.title).slice(0, 1)}</span>
                    <span class="st-recent-main"><b>${escapeHtml(b.title)}</b><small>${fmtRelative(b.lastReadAt)} · ${percent(b).toFixed(0)}%</small><i><em style="width:${percent(b)}%"></em></i></span>
                  </button>`;
                })
                .join("")}</div>`
            : `<div class="st-empty-mini">还没有读过书</div>`
        }
      </section>
      <section class="panel st-method">
        <div class="panel-head"><h2>这些数字怎么来</h2><p>统计口径</p></div>
        <ul>
          <li><b>阅读时长</b>按阅读页前台停留时间累计，每 30 秒记一次，单次最多 1 小时。</li>
          <li><b>阅读次数</b>一次连续阅读算一次；切到后台超过两分钟会重新计数。</li>
          <li><b>阅读字数</b>按两次进度差 × 全书字数估算，不等于精确字数。</li>
          <li><b>时段</b>按本机时区把阅读秒数落入 12 个两小时格子。</li>
        </ul>
        <div class="st-method-foot">统计可随时在设置里关闭；关闭后不再写入。</div>
      </section>
    </div>`
    }
  </section>`;

  container.querySelector("[data-st-go]")?.addEventListener("click", () => import("./bus.js").then(({ go }) => go("library")));
  container.querySelector("[data-st-docs]")?.addEventListener("click", () => openDocs());
  container.querySelectorAll("[data-id]").forEach((btn) =>
    btn.addEventListener("click", () => openReader(btn.dataset.id))
  );
}
