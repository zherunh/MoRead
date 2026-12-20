window.MR = window.MR || {};

MR.util = (function () {
  const U = {};

  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  U.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  };
  U.uid = function (prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
  U.hashString = function (str) {
    str = String(str || "");
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  };
  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  U.nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
  U.debounce = function (fn, ms) {
    let t = null;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  };
  U.throttle = function (fn, ms) {
    let last = 0, timer = null, lastArgs = null;
    return function () {
      const now = Date.now();
      lastArgs = arguments;
      if (now - last >= ms) { last = now; fn.apply(this, lastArgs); }
      else if (!timer) { timer = setTimeout(() => { last = Date.now(); timer = null; fn.apply(this, lastArgs); }, ms - (now - last)); }
    };
  };

  const pad2 = (n) => String(n).padStart(2, "0");
  U.dateKey = function (ts) {
    const d = ts instanceof Date ? ts : new Date(ts == null ? Date.now() : ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  };
  U.fmtDate = function (ts, withTime) {
    if (!ts) return "";
    const d = new Date(ts);
    const base = d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日";
    return withTime ? base + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) : base;
  };
  U.fmtAgo = function (ts) {
    if (!ts) return "";
    const diff = Date.now() - ts;
    if (diff < 60000) return "刚刚";
    if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
    if (diff < 86400000) return Math.floor(diff / 3600000) + " 小时前";
    if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + " 天前";
    return U.fmtDate(ts);
  };
  U.fmtDuration = function (sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + " 小时 " + m + " 分";
    if (m > 0) return m + " 分钟";
    return sec + " 秒";
  };
  U.fmtShortDuration = function (sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h > 0) return h + "h " + m + "m";
    if (m > 0) return m + " min";
    return sec + " s";
  };
  U.fmtWords = function (n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 10000).toFixed(n >= 100000 ? 0 : 1) + " 万";
    return String(n);
  };
  U.fmtSize = function (bytes) {
    bytes = Number(bytes) || 0;
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " KB";
    return bytes + " B";
  };

  U.cnNum = function (n) {
    const D = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    n = Number(n) || 0;
    if (n === 0) return "零";
    if (n >= 100000) return String(n);
    let out = "";
    const th = Math.floor(n / 1000), hu = Math.floor((n % 1000) / 100), te = Math.floor((n % 100) / 10), on = n % 10;
    if (th > 0) out += D[th] + "千";
    if (hu > 0) out += D[hu] + "百";
    else if (th > 0 && (te > 0 || on > 0)) out += "零";
    if (te > 0) {
      if (te === 1 && th === 0 && hu === 0) out += "";
      else if (te === 2 && th === 0 && hu === 0) out += "两";
      else out += D[te];
      out += "十";
    }
    if (on > 0) out += D[on];
    return out || "零";
  };

  const COVER_PALETTES = [
    ["#2E3A34", "#C9A36A", "#161B18", "#F4EBD8"],
    ["#232A3C", "#8FA7C9", "#11141F", "#ECEFF5"],
    ["#3A2A23", "#C98B6A", "#1B120E", "#F6E8DC"],
    ["#2A2F25", "#9BAF7C", "#141710", "#EFF1E4"],
    ["#302638", "#B49ACB", "#18121C", "#F0E7F5"],
    ["#1F3038", "#77B4B8", "#0E181C", "#E6F1F1"],
    ["#3B2F1F", "#D6B36A", "#1A150E", "#F7EEDB"],
    ["#2A2A2E", "#B9A9A0", "#141416", "#F2EEEA"],
  ];
  U.coverPalette = function (book) {
    const p = COVER_PALETTES[U.hashString((book.title || "") + (book.author || "")) % COVER_PALETTES.length];
    return { c1: p[0], c2: p[1], c3: p[2], ink: p[3] };
  };

  U.hexToRgb = function (hex) {
    let h = String(hex || "").replace("#", "").trim();
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  U.rgbToHex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  U.mixHex = function (hex, target, amount) {
    const a = U.hexToRgb(hex), b = U.hexToRgb(target);
    if (!a || !b) return hex;
    return U.rgbToHex(a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount);
  };
  U.rgba = function (hex, alpha) {
    const c = U.hexToRgb(hex);
    if (!c) return "rgba(108,121,240," + alpha + ")";
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + alpha + ")";
  };
  U.isDarkColor = function (hex) {
    const c = U.hexToRgb(hex);
    if (!c) return false;
    return (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 < 128;
  };

  U.copyText = async function (text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  };

  U.escapeReg = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  MR.util = U;
  return U;
})();