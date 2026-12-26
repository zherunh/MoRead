window.MR = window.MR || {};

/* 原生桥：Android WebView（AndroidBridge）优先；桌面浏览器开发时回退到 fetch / 无操作 */
MR.bridge = (function () {
  const B = window.AndroidBridge || null;
  const has = !!B && typeof B.httpRequest === "function";
  let seq = 1;
  const pending = new Map();

  window.__bridgeResolve = function (id, res) {
    const p = pending.get(id);
    if (p) {
      pending.delete(id);
      p(res || { ok: false, status: 0, body: "", error: "empty" });
    }
  };

  function u8ToB64(u8) {
    let s = "";
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function b64ToU8(b64) {
    const bin = atob(String(b64 || ""));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  /* 原生 HTTP 通道：任意方法（含 MKCOL 等 WebDAV 方法）、自定义头与请求体 */
  function nativeRequest(url, method, headers, body, timeoutMs) {
    return new Promise((resolve) => {
      const id = seq++;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        pending.delete(id);
        resolve({ ok: false, status: 0, body: "", error: "请求超时" });
      }, (timeoutMs || 60000) + 5000);
      pending.set(id, (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res);
      });
      try {
        B.httpRequest(id, String(url), method, JSON.stringify(headers || {}), body);
      } catch (e) {
        done = true;
        clearTimeout(timer);
        pending.delete(id);
        resolve({ ok: false, status: 0, body: "", error: String(e && e.message || e) });
      }
    });
  }

  const api = {
    has,
    version: "1.17-1227",
    wallpaperColor: function () {
      try { if (B && B.wallpaperColor) return String(B.wallpaperColor() || ""); } catch (e) {}
      return "";
    },
    getNovelDir: function () {
      try { if (B && B.getNovelDir) return String(B.getNovelDir() || ""); } catch (e) {}
      return "";
    },
    pickNovelDir: function () {
      try { if (B && B.pickNovelDir) { B.pickNovelDir(); return true; } } catch (e) {}
      return false;
    },
    forgetNovelDir: function () {
      try { if (B && B.forgetNovelDir) B.forgetNovelDir(); } catch (e) {}
    },
    listNovelFiles: function () {
      try { if (B && B.listNovelFiles) return JSON.parse(B.listNovelFiles() || "[]"); } catch (e) {}
      return [];
    },
    readNovelFile: function (docId) {
      try { if (B && B.readNovelFile) { const b64 = B.readNovelFile(String(docId)); return b64 ? b64ToU8(b64) : null; } } catch (e) {}
      return null;
    },

    setSystemBars: function (statusColor, navColor, darkStatusIcons, darkNavIcons) {
      try {
        if (B && B.setSystemBars) B.setSystemBars(statusColor || "#E7EAF0", navColor || statusColor || "#E7EAF0", !!darkStatusIcons, !!darkNavIcons);
      } catch (e) {}
    },
    setFullscreen: function (on) {
      try { if (B && B.setFullscreen) B.setFullscreen(!!on); } catch (e) {}
    },
    keepScreenOn: function (on) {
      try { if (B && B.keepScreenOn) B.keepScreenOn(!!on); } catch (e) {}
    },
    haptic: function () {
      try { if (B && B.haptic) B.haptic(); } catch (e) {}
    },
    shareText: function (text, title) {
      try {
        if (B && B.shareText) { B.shareText(String(text || ""), title || "分享"); return true; }
      } catch (e) {}
      return false;
    },
    openExternal: function (url) {
      try {
        if (B && B.openExternal) { B.openExternal(String(url)); return true; }
        window.open(url, "_blank");
      } catch (e) {}
      return false;
    },
    toast: function (msg) {
      try { if (B && B.toast) B.toast(String(msg)); } catch (e) {}
    },
    exitApp: function () {
      try { if (B && B.exitApp) B.exitApp(); } catch (e) {}
    },

    http: function (url, opts) {
      opts = opts || {};
      const method = (opts.method || "GET").toUpperCase();
      const headers = opts.headers || {};
      const body = opts.body == null ? null : (typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body));
      const timeoutMs = opts.timeout || 60000;
      if (has) return nativeRequest(url, method, headers, body, timeoutMs);
      // 浏览器回退
      return fetch(url, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : body })
        .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.text(), error: "" }))
        .catch((e) => ({ ok: false, status: 0, body: "", error: String(e && e.message || e) }));
    },

    /* 二进制请求：opts.body 可为 Uint8Array；返回 { ok, status, bytes: Uint8Array, error } */
    httpBytes: async function (url, opts) {
      opts = opts || {};
      const method = (opts.method || "GET").toUpperCase();
      const headers = Object.assign({}, opts.headers || {});
      const timeoutMs = opts.timeout || 90000;
      const rawBody = opts.body != null && method !== "GET" && method !== "HEAD" ? opts.body : null;
      if (has) {
        headers["X-MoRead-Res-B64"] = "1";
        let bodyStr = null;
        if (rawBody != null) {
          if (typeof rawBody === "string") bodyStr = rawBody;
          else { headers["X-MoRead-Req-B64"] = "1"; bodyStr = u8ToB64(rawBody instanceof Uint8Array ? rawBody : new Uint8Array(rawBody)); }
        }
        const r = await nativeRequest(url, method, headers, bodyStr, timeoutMs);
        let bytes = null;
        if (r.ok && r.body) { try { bytes = b64ToU8(r.body); } catch (e) { bytes = null; } }
        return { ok: r.ok, status: r.status, bytes: bytes, error: r.error || "" };
      }
      try {
        const r = await fetch(url, { method, headers, body: rawBody == null ? undefined : rawBody });
        const buf = await r.arrayBuffer();
        return { ok: r.ok, status: r.status, bytes: new Uint8Array(buf), error: "" };
      } catch (e) {
        return { ok: false, status: 0, bytes: null, error: String(e && e.message || e) };
      }
    },

    httpJson: async function (url, opts) {
      const r = await api.http(url, opts);
      if (!r.ok) {
        const err = new Error(r.error || ("HTTP " + r.status + (r.body ? " · " + String(r.body).slice(0, 120) : "")));
        err.status = r.status;
        err.body = r.body;
        throw err;
      }
      try { return JSON.parse(r.body); }
      catch (e) { throw new Error("返回内容不是有效 JSON：" + String(r.body).slice(0, 100)); }
    },

    pickFiles: function (input) {
      return new Promise((resolve) => {
        const el = input || document.getElementById("filePick");
        if (!el) return resolve([]);
        el.value = "";
        const onChange = () => {
          el.removeEventListener("change", onChange);
          resolve(Array.from(el.files || []));
        };
        el.addEventListener("change", onChange);
        el.click();
      });
    },
    pickOne: function (accept) {
      return new Promise((resolve) => {
        const el = document.createElement("input");
        el.type = "file";
        el.accept = accept || "*/*";
        el.style.cssText = "position:fixed;left:-9999px;opacity:0";
        document.body.appendChild(el);
        el.addEventListener("change", () => {
          const f = el.files && el.files[0];
          el.remove();
          resolve(f || null);
        });
        el.click();
      });
    },
  };

  async function init() {
    if (B && B.getVersion) {
      try { api.version = String(B.getVersion()); } catch (e) {}
    }
  }

  api.init = init;
  MR.bridge = api;
  return api;
})();