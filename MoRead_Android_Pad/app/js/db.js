window.MR = window.MR || {};

/* IndexedDB 封装：kv（设置/统计/缓存）、books（书籍元数据）、content（章节/封面/图片）、fonts（导入字体）
   若 IndexedDB 不可用，自动回退到 localStorage（kv 与小型元数据）。 */
MR.db = (function () {
  const NAME = "moread";
  const VER = 1;
  const STORES = ["kv", "books", "content", "covers", "fonts"];
  let dbp = null;
  let broken = false;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) { broken = true; return reject(new Error("IndexedDB unavailable")); }
      let req;
      try { req = indexedDB.open(NAME, VER); } catch (e) { broken = true; return reject(e); }
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((s) => {
          if (!db.objectStoreNames.contains(s)) {
            if (s === "kv") db.createObjectStore(s);
            else db.createObjectStore(s, { keyPath: "id" });
          }
        });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { try { db.close(); } catch (e) {} dbp = null; };
        resolve(db);
      };
      req.onerror = () => { broken = true; reject(req.error || new Error("open failed")); };
      req.onblocked = () => { broken = true; reject(new Error("IndexedDB blocked")); };
    });
    return dbp;
  }

  /* 通用事务：fn(os) 返回 IDBRequest（取其 result）或 undefined */
  async function idb(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let t;
      try { t = db.transaction(store, mode); } catch (e) { return reject(e); }
      const os = t.objectStore(store);
      let req = null;
      try { req = fn(os) || null; } catch (e) { return reject(e); }
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error || new Error("tx error"));
      t.onabort = () => reject(t.error || new Error("tx abort"));
    });
  }

  /* ---------- localStorage 回退 ---------- */
  const LS = "mr_fb_";
  function lsRead(store) {
    try { return JSON.parse(localStorage.getItem(LS + store) || "[]"); } catch (e) { return []; }
  }
  function lsWrite(store, arr) {
    try { localStorage.setItem(LS + store, JSON.stringify(arr)); return true; } catch (e) { return false; }
  }

  const api = {
    isFallback: () => broken,

    get: async function (store, key) {
      if (!broken) {
        try { return await idb(store, "readonly", (os) => (store === "kv" ? os.get(key) : os.get(key))); }
        catch (e) { broken = true; }
      }
      if (store === "kv") {
        try { const v = localStorage.getItem(LS + "kv"); const obj = v ? JSON.parse(v) : {}; return obj[key]; } catch (e) { return undefined; }
      }
      return lsRead(store).find((x) => x.id === key);
    },

    put: async function (store, val, key) {
      if (store === "kv" && key == null && val && typeof val === "object" && val.id != null) key = val.id;
      if (store === "kv" && key == null) { console.warn("db.put: kv 缺少 key，已忽略", val); return false; }
      if (!broken) {
        try {
          await idb(store, "readwrite", (os) => (store === "kv" ? os.put(val, key) : os.put(val)));
          return true;
        } catch (e) {
          // 仅真正的存储不可用才切换回退模式；单次参数错误（如 DataError）不能污染全局 broken 标记
          const nm = e && e.name || "";
          console.warn("db.put fail", store, nm, e);
          if (nm === "DataError" || nm === "ConstraintError" || nm === "DataCloneError") return false;
          broken = true;
        }
      }
      try {
        if (store === "kv") {
          const v = localStorage.getItem(LS + "kv"); const obj = v ? JSON.parse(v) : {};
          obj[key] = val; localStorage.setItem(LS + "kv", JSON.stringify(obj));
        } else {
          const arr = lsRead(store);
          const i = arr.findIndex((x) => x.id === val.id);
          if (i >= 0) arr[i] = val; else arr.push(val);
          lsWrite(store, arr);
        }
      } catch (e) {}
      return true;
    },

    del: async function (store, key) {
      if (!broken) {
        try { await idb(store, "readwrite", (os) => os.delete(key)); return; } catch (e) { broken = true; }
      }
      if (store === "kv") {
        try { const v = localStorage.getItem(LS + "kv"); const obj = v ? JSON.parse(v) : {}; delete obj[key]; localStorage.setItem(LS + "kv", JSON.stringify(obj)); } catch (e) {}
      } else lsWrite(store, lsRead(store).filter((x) => x.id !== key));
    },

    getAll: async function (store) {
      if (!broken) {
        try { return (await idb(store, "readonly", (os) => os.getAll())) || []; } catch (e) { broken = true; }
      }
      if (store === "kv") return [];
      return lsRead(store);
    },

    clear: async function (store) {
      if (!broken) {
        try { await idb(store, "readwrite", (os) => os.clear()); return; } catch (e) { broken = true; }
      }
      if (store === "kv") { try { localStorage.removeItem(LS + "kv"); } catch (e) {} } else lsWrite(store, []);
    },

    delBook: async function (id) {
      await api.del("books", id);
      await api.del("content", id);
      await api.del("covers", id);
    },
  };

  api.kvGet = async function (key, def) {
    try { const v = await api.get("kv", key); return v === undefined ? def : v; } catch (e) { return def; }
  };
  api.kvSet = async function (key, val) {
    try { await api.put("kv", val, key); } catch (e) {}
  };
  api.estimate = async function () {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        return { usage: e.usage || 0, quota: e.quota || 0 };
      }
    } catch (e) {}
    return { usage: 0, quota: 0 };
  };

  MR.db = api;
  return api;
})();