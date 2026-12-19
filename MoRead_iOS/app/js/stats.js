window.MR = window.MR || {};

/* 阅读统计：今日 / 累计 / 连续天数、近 30 天柱状图、12 时段热力图、书籍时长分布 */
MR.stats = (function () {
  const U = MR.util;
  const esc = U.esc;
  const state = () => MR.store.state;
  const SLOT_LABELS = ["0", "2", "4", "6", "8", "10", "12", "14", "16", "18", "20", "22"];

  function dayKeyOffset(daysAgo) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    return { key: U.dateKey(d), day: d.getDate(), label: (d.getMonth() + 1) + "/" + d.getDate() };
  }

  function render(root) {
    const s = state().stats || { days: {}, slots: {}, sessions: {}, words: {}, books: {} };
    const todayK = U.dateKey(Date.now());
    const yest = dayKeyOffset(1).key;
    const todaySec = s.days[todayK] || 0;
    const yestSec = s.days[yest] || 0;
    const totalSec = Object.values(s.days || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const totalWords = Object.values(s.words || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const totalSessions = Object.values(s.sessions || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const streak = MR.store.streakDays();
    // 最长连续
    let best = 0;
    {
      const keys = Object.keys(s.days || {}).filter((k) => (s.days[k] || 0) > 0).sort();
      let run = 0, prev = null;
      keys.forEach((k) => {
        const d = new Date(k + "T12:00:00");
        if (prev && Math.round((d - prev) / 86400000) === 1) run++; else run = 1;
        prev = d; if (run > best) best = run;
      });
    }
    const activeDays = Object.keys(s.days || {}).filter((k) => (s.days[k] || 0) > 0).length;

    if (totalSec < 1 && totalWords < 1) {
      root.innerHTML = '<div class="empty"><div class="empty-ico">' + MR.icon("chart") + "</div><h3>还没有阅读数据</h3><p>打开任意一本书开始阅读，阅读时长、时段与书籍分布会自动记录在这里。</p></div>";
      return;
    }

    let html = "";
    // 四张统计卡
    html += '<div class="stat-grid">' +
      statCard("今日阅读", todaySec > 0 ? U.fmtShortDuration(todaySec) : "0<small>分钟</small>", todaySec >= yestSec ? (yestSec > 0 ? "比昨天多 " + U.fmtShortDuration(Math.max(0, todaySec - yestSec)) : "今天已开始阅读") : "昨天 " + U.fmtShortDuration(yestSec), "sun") +
      statCard("累计时长", U.fmtShortDuration(totalSec), "共阅读 " + activeDays + " 天 · " + totalSessions + " 次", "clock") +
      statCard("连续阅读", streak + "<small>天</small>", "最长连续 " + best + " 天", "flame") +
      statCard("累计字数", U.fmtWords(totalWords), totalSec > 60 ? "约 " + Math.round(totalWords / (totalSec / 60)) + " 字/分钟" : "按实际阅读估算", "type") +
    "</div>";

    // 近 30 天柱状图
    const bars = [];
    let max30 = 1;
    for (let i = 29; i >= 0; i--) {
      const d = dayKeyOffset(i);
      const v = s.days[d.key] || 0;
      if (v > max30) max30 = v;
      bars.push({ v, day: d.day, key: d.key, isToday: i === 0, idx: 29 - i });
    }
    const todayD = new Date().getDate();
    html += '<div class="chart-card"><h4>近 30 天阅读<span>单位：分钟</span></h4><div class="bars">' +
      bars.map((b) => {
        const h = b.v > 0 ? Math.max(5, Math.round((b.v / max30) * 86)) : 0;
        const showLabel = b.isToday || (b.day % 5 === 0 && b.day <= todayD + 0 && b.idx % 5 === 0) || b.idx === 0;
        const mins = Math.round(b.v / 60);
        return '<div class="bar' + (b.v > 0 ? " has" : "") + (b.isToday ? " today" : "") + '" title="' + esc(b.key) + ' ' + mins + ' 分钟"><i style="height:' + h + 'px"></i><b>' + (showLabel ? b.day : "") + "</b></div>";
      }).join("") +
    "</div></div>";

    // 时段热力
    const slots = new Array(12).fill(0);
    for (let i = 29; i >= 0; i--) {
      const k = dayKeyOffset(i).key;
      const arr = s.slots[k];
      if (Array.isArray(arr)) arr.forEach((v, idx) => { if (idx < 12) slots[idx] += Number(v) || 0; });
    }
    const maxSlot = Math.max(1, ...slots);
    const peak = slots.indexOf(Math.max(...slots));
    html += '<div class="chart-card"><h4>阅读时段<span>' + (slots.some((v) => v > 0) ? "最常在 " + SLOT_LABELS[peak] + ":00–" + (Number(SLOT_LABELS[peak]) + 2) + ":00 阅读" : "暂无时段数据") + "</span></h4>" +
      '<div class="heat">' + slots.map((v) => {
        if (v <= 0) return '<div class="hcell" title="0 分钟"></div>';
        const r = v / maxSlot;
        const lv = r > 0.72 ? "l4" : r > 0.45 ? "l3" : r > 0.18 ? "l2" : "l1";
        return '<div class="hcell ' + lv + '" title="' + SLOT_LABELS[slots.indexOf(v)] + ' 点 · ' + U.fmtShortDuration(v) + '"></div>';
      }).join("") + "</div>" +
      '<div class="heat-labels"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>22:00</span></div></div>';

    // 书籍分布
    const booksArr = Object.entries(s.books || {}).map(([id, b]) => ({ id, seconds: Number(b.seconds) || 0, title: b.title || ((state().library.find((x) => x.id === id) || {}).title || "未知书籍"), sessions: b.sessions || 0 }))
      .filter((b) => b.seconds > 0).sort((a, b) => b.seconds - a.seconds);
    html += '<div class="chart-card"><h4>书籍阅读时长<span>' + (booksArr.length ? "共 " + booksArr.length + " 本" : "") + "</span></h4>";
    if (booksArr.length) {
      const top = booksArr.slice(0, 6);
      const maxB = Math.max(1, top[0].seconds);
      const sumB = booksArr.reduce((a, b) => a + b.seconds, 0) || 1;
      html += top.map((b) =>
        '<div class="dist-row"><span class="dr-name">' + esc(b.title) + '</span><div class="dr-track"><i style="width:' + Math.max(4, Math.round((b.seconds / maxB) * 100)) + '%"></i></div><span class="dr-val">' + U.fmtShortDuration(b.seconds) + "</span></div>").join("");
      const rest = sumB - top.reduce((a, b) => a + b.seconds, 0);
      if (rest > 0 || top.length > 1) html += '<div class="chart-card-foot" style="font-size:11.5px;color:var(--faint);margin-top:10px;text-align:right">占全部时长 ' + Math.round((top[0].seconds / sumB) * 100) + "% 来自《" + esc(top[0].title) + "》</div>";
    } else {
      html += '<div style="font-size:12.5px;color:var(--faint);padding:6px 0">暂无书籍时长记录</div>';
    }
    html += "</div>";

    // 近 7 天均值
    let sum7 = 0;
    for (let i = 0; i < 7; i++) sum7 += s.days[dayKeyOffset(i).key] || 0;
    html += '<div class="card" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">' +
      '<div><div style="font-size:13px;color:var(--ink-2)">近 7 天日均阅读</div><div style="font-size:11.5px;color:var(--faint);margin-top:3px">每天读一点，积少成多</div></div>' +
      '<b style="font-family:var(--font-display);font-size:24px;font-weight:400">' + U.fmtShortDuration(sum7 / 7) + "</b></div>";

    root.innerHTML = html;
  }

  function statCard(label, valHtml, sub, ic) {
    return '<div class="stat-card"><div class="st-label">' + MR.icon(ic) + esc(label) + '</div><div class="st-val">' + valHtml + '</div><div class="st-sub">' + esc(sub) + "</div></div>";
  }

  MR.stats = { render };
  return MR.stats;
})();