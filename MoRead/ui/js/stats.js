import { icon } from "./icons.js";
import { openReader } from "./reader.js";
import {
  coverPalette,
  dateKey,
  daysAgo,
  fmtRelative,
  percent,
  saveSettings,
  state,
} from "./store.js";
import { escapeHtml, toast } from "./ui.js";

const WEEK_CN = ["日", "一", "二", "三", "四", "五", "六"];

function miniCover(book) {
  const p = coverPalette(book);
  return `<div class="recent-cover" style="background:linear-gradient(150deg,${p.c1},${p.c3});color:${p.ink}">
    <span style="position:absolute;inset:0;display:grid;place-items:center;font-family:var(--font-serif);font-size:9px;writing-mode:vertical-rl;letter-spacing:.06em">${escapeHtml(
      book.title
    ).slice(0, 7)}</span>
  </div>`;
}

function computeStreak(days, todayKey) {
  const has = (i) => (days[dateKey(daysAgo(i))] || 0) > 0;
  let start = has(0) ? 0 : has(1) ? 1 : -1;
  if (start < 0) return 0;
  let n = 0;
  for (let i = start; i < 3650; i++) {
    if (!has(i)) break;
    n++;
  }
  return n;
}

function heatLevel(minutes) {
  if (!minutes || minutes <= 0.2) return 0;
  if (minutes < 8) return 1;
  if (minutes < 20) return 2;
  if (minutes < 40) return 3;
  return 4;
}

function heatWeekMarkup(days) {
  const slots = state.stats.slots || {};
  const rows = [];
  for (let i = 6; i >= 0; i--) {
    const d = daysAgo(i);
    const key = dateKey(d);
    const total = days[key] || 0;
    const arr = Array.isArray(slots[key]) ? slots[key] : null;
    const secs = arr && arr.length ? arr.slice(0, 12) : new Array(12).fill(total > 0 ? total / 12 : 0);
    rows.push({ d, key, total, secs, today: i === 0 });
  }
  const cells = rows
    .map((r) =>
      r.secs
        .map((sec, s) => {
          const min = sec / 60;
          const lv = heatLevel(min);
          const hh = String(s * 2).padStart(2, "0");
          const tip = `${r.d.getMonth() + 1} 月 ${r.d.getDate()} 日 周${WEEK_CN[r.d.getDay()]} · ${hh}:00–${String(
            s * 2 + 2
          ).padStart(2, "0")}:00 · ${min >= 1 ? Math.round(min) + " 分钟" : "未读"}`;
          return `<i class="hw-cell l${lv} ${r.today ? "now" : ""}" title="${tip}"></i>`;
        })
        .join("")
    )
    .join("");
  return `<div class="heat-week">
    <div class="hw-axis-y">${rows.map((r) => `<span class="hw-daylabel ${r.today ? "now" : ""}">${r.today ? "今天" : "周" + WEEK_CN[r.d.getDay()]}</span>`).join("")}</div>
    <div class="hw-grid">${cells}</div>
    <div class="heat-axis-x">${["0", "4", "8", "12", "16", "20"].map((h) => `<span>${h} 时</span>`).join("")}</div>
  </div>`;
}

export function renderStats(container) {
  if (!state.settings.statsEnabled) {
    container.innerHTML = `<section class="view stats-view">
      <header class="view-head">
        <div><p class="eyebrow">READING · 阅读痕迹</p><h1 class="display">阅读统计</h1></div>
        <div class="lede">统计是可选功能，只记在本机。</div>
      </header>
      <div class="empty">
        <div class="empty-art">${icon("chart")}</div>
        <h2>统计已关闭</h2>
        <p>打开后会记录每天的阅读时长与时段的阅读密度，<br>数据只存在这台电脑上。</p>
        <button class="btn primary" id="statsOn">${icon("chart")}开启统计</button>
      </div>
    </section>`;
    container.querySelector("#statsOn")?.addEventListener("click", () => {
      state.settings.statsEnabled = true;
      saveSettings();
      toast("统计已开启", "ok", 2000);
      renderStats(container);
    });
    return;
  }

  const days = state.stats.days || {};
  const totalMin = Object.values(days).reduce((a, b) => a + b, 0) / 60;
  const todayKey = dateKey();
  const todayMin = (days[todayKey] || 0) / 60;
  const finished = state.library.filter((b) => percent(b) >= 99.5 || b.finished).length;
  const streak = computeStreak(days, todayKey);

  const series = [];
  for (let i = 29; i >= 0; i--) {
    const d = daysAgo(i);
    series.push({ key: dateKey(d), min: (days[dateKey(d)] || 0) / 60, label: `${d.getMonth() + 1}/${d.getDate()}` });
  }
  const max = Math.max(20, ...series.map((x) => x.min));

  let weekMin = 0;  for (let i = 6; i >= 0; i--) {
    const d = daysAgo(i);
    weekMin += (days[dateKey(d)] || 0) / 60;
  }

  const recent = [...state.library]
    .filter((b) => (b.lastReadAt || 0) > 0)
    .sort((a, b) => b.lastReadAt - a.lastReadAt)
    .slice(0, 3);

  container.innerHTML = `<section class="view stats-view">
    <header class="view-head">
      <div>
        <p class="eyebrow">READING · 阅读痕迹</p>
        <h1 class="display">阅读统计</h1>
      </div>
      <div class="lede" style="max-width:300px;text-align:right">读过的每一分钟，<br>都变成了你。</div>
    </header>

    <div class="stat-cards">
      <div class="stat-card">
        <p class="eyebrow">TOTAL TIME</p>
        <div class="stat-num">${Math.floor(totalMin / 60)}<small>小时</small> ${Math.round(totalMin % 60)}<small>分</small></div>
        <div class="stat-sub">累计阅读时长 · 今日 ${Math.round(todayMin)} 分钟</div>
      </div>
      <div class="stat-card">
        <p class="eyebrow">STREAK</p>
        <div class="stat-num">${streak}<small>天</small></div>
        <div class="stat-sub">${streak > 1 ? "连续阅读中，别断" : "今天也翻两页吧"}</div>
      </div>
      <div class="stat-card">
        <p class="eyebrow">FINISHED</p>
        <div class="stat-num">${finished}<small>本</small></div>
        <div class="stat-sub">书架共 ${state.library.length} 本 · 本周 ${Math.round(weekMin)} 分钟</div>
      </div>
    </div>

    <div class="stats-row">
      <section class="panel">
        <div class="panel-head" style="display:flex;justify-content:space-between;align-items:flex-start">
          <div><h2>近 30 天</h2><p>每天翻开的时长</p></div>
          <span class="faint" style="font-family:var(--font-mono);font-size:9px">峰值 ${Math.round(max)} 分钟</span>
        </div>
        <div class="chart-wrap">
          <div class="chart" style="height:100%">
            ${series
              .map(
                (x) => `<div class="chart-bar ${x.key === todayKey ? "today" : ""}">
                  <i style="height:${Math.max(2, (x.min / max) * 100)}%"></i>
                  <span class="tip">${x.label} · ${Math.round(x.min)} 分钟</span>
                </div>`
              )
              .join("")}
          </div>
        </div>
        <div class="chart-axis"><span>${series[0].label}</span><span>${series[9].label}</span><span>${series[19].label}</span><span>今天</span></div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>最近在读</h2><p>拾起上次的那一页</p></div>
        ${
          recent.length
            ? `<div class="recent-list">${recent
                .map(
                  (b) => `<button class="recent-row" data-id="${b.id}">
                    ${miniCover(b)}
                    <div class="recent-main">
                      <div class="recent-title">${escapeHtml(b.title)}</div>
                      <div class="recent-meta">${fmtRelative(b.lastReadAt)} · ${percent(b).toFixed(0)}%</div>
                      <div class="recent-prog"><i style="width:${percent(b)}%"></i></div>
                    </div>
                  </button>`
                )
                .join("")}</div>`
            : `<div class="note-empty">还没有读过书。<br>去书架挑一本吧。</div>`
        }
      </section>
    </div>

    <section class="panel">
      <div class="panel-head" style="display:flex;justify-content:space-between;align-items:flex-start">
        <div><h2>近一周</h2><p>一天 12 格（每格 2 小时） · 一周 7 行，看看自己在什么时段读书</p></div>
        <div class="heat-legend">少 <i style="background:color-mix(in srgb,var(--ink) 7%,transparent)"></i><i style="background:color-mix(in srgb,var(--accent) 26%,transparent)"></i><i style="background:color-mix(in srgb,var(--accent) 50%,transparent)"></i><i style="background:color-mix(in srgb,var(--accent) 74%,transparent)"></i><i style="background:var(--accent)"></i> 多</div>
      </div>
      ${heatWeekMarkup(days)}
    </section>
  </section>`;

  container.querySelectorAll("[data-id]").forEach((btn) =>
    btn.addEventListener("click", () => openReader(btn.dataset.id))
  );
}
