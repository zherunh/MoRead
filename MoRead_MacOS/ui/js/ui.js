import { icon } from "./icons.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function escapeHtml(s = "") {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function debounce(fn, wait = 200) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
  wrapped.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function throttle(fn, wait = 100) {
  let last = 0;
  let timer = null;
  return (...args) => {
    const now = Date.now();
    const remain = wait - (now - last);
    if (remain <= 0) {
      last = now;
      fn(...args);
    } else {
      clearTimeout(timer);
      timer = setTimeout(() => {
        last = Date.now();
        fn(...args);
      }, remain);
    }
  };
}

let toastSeq = 0;
export function toast(message, type = "", ms = 3200) {
  const root = document.getElementById("toastRoot");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.dataset.id = String(++toastSeq);
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  while (root.children.length > 4) root.firstElementChild.remove();
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 320);
  }, ms);
}

export function openLayer(html, { closeOnScrim = true } = {}) {
  const root = document.getElementById("overlayRoot");
  root.innerHTML = html;
  if (closeOnScrim) {
    root.querySelector(".scrim")?.addEventListener("click", () => closeLayers());
  }
  return root;
}

export function closeLayers() {
  const root = document.getElementById("overlayRoot");
  if (root) root.innerHTML = "";
  closeContextMenu();
}

export function closeContextMenu() {
  document.querySelectorAll(".ctx-menu").forEach((n) => n.remove());
}

export function contextMenu(x, y, items) {
  closeContextMenu();
  const el = document.createElement("div");
  el.className = "ctx-menu";
  el.innerHTML = items
    .map((it, i) =>
      it.sep
        ? `<div class="ctx-sep"></div>`
        : `<button class="ctx-item ${it.danger ? "danger" : ""}" data-i="${i}">${it.icon ? icon(it.icon) : ""}<span>${escapeHtml(it.label)}</span></button>`
    )
    .join("");
  document.body.appendChild(el);
  const rect = el.getBoundingClientRect();
  el.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`;
  el.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`;
  el.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-i]");
    if (!btn) return;
    const item = items[Number(btn.dataset.i)];
    closeContextMenu();
    item?.onClick?.();
  });
  setTimeout(() => {
    const off = (ev) => {
      if (!el.contains(ev.target)) {
        closeContextMenu();
        document.removeEventListener("mousedown", off);
      }
    };
    document.addEventListener("mousedown", off);
  }, 0);
}

export function modal({ title, message = "", body = "", actions = [] }) {
  return new Promise((resolve) => {
    const root = document.getElementById("overlayRoot");
    const keys = actions.map((a, i) => `${i}:${a.label}`).join("|");
    root.innerHTML = `
      <div class="modal-layer">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>${escapeHtml(title)}</h3>
          ${message ? `<p>${escapeHtml(message)}</p>` : ""}
          ${body}
          <div class="modal-actions">
            ${actions
              .map(
                (a, i) =>
                  `<button class="btn ${a.kind === "primary" ? "primary" : ""} ${a.kind === "danger" ? "danger" : ""}" data-i="${i}">${escapeHtml(a.label)}</button>`
              )
              .join("")}
          </div>
        </div>
      </div>`;
    const layer = root.querySelector(".modal-layer");
    const close = (val) => {
      root.innerHTML = "";
      document.removeEventListener("keydown", onKey, true);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    layer.addEventListener("click", (e) => {
      if (e.target === layer) close(null);
      const btn = e.target.closest("[data-i]");
      if (btn) close(actions[Number(btn.dataset.i)]?.value ?? null);
    });
    layer.dataset.keys = keys;
  });
}

export async function confirmDialog(title, message, confirmText = "确认", danger = false) {
  const val = await modal({
    title,
    message,
    actions: [
      { label: "取消", value: false },
      { label: confirmText, value: true, kind: danger ? "danger" : "primary" },
    ],
  });
  return val === true;
}

export function promptDialog({ title, message = "", value = "", placeholder = "", multiline = true }) {
  return new Promise((resolve) => {
    const root = document.getElementById("overlayRoot");
    const field = multiline
      ? `<textarea class="input" id="promptField" rows="8" style="width:100%;min-height:190px;height:auto;padding:12px 14px;font-size:14px;line-height:1.85;resize:vertical" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>`
      : `<input class="input" id="promptField" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">`;
    root.innerHTML = `
      <div class="modal-layer">
        <div class="modal ${multiline ? "prompt-wide" : ""}" role="dialog">
          <h3>${escapeHtml(title)}</h3>
          ${message ? `<p>${escapeHtml(message)}</p>` : ""}
          <div style="margin-top:14px">${field}</div>
          <div class="modal-actions">
            <button class="btn" data-act="cancel">取消</button>
            <button class="btn primary" data-act="ok">保存</button>
          </div>
        </div>
      </div>`;
    const layer = root.querySelector(".modal-layer");
    const input = root.querySelector("#promptField");
    setTimeout(() => input?.focus(), 40);
    const close = (val) => {
      root.innerHTML = "";
      document.removeEventListener("keydown", onKey, true);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(null);
      }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) close(input.value);
    };
    document.addEventListener("keydown", onKey, true);
    layer.addEventListener("click", (e) => {
      if (e.target === layer) close(null);
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "cancel") close(null);
      if (act === "ok") close(input.value);
    });
  });
}

export function spinner(cls = "") {
  return `<svg class="ic spin ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round"/></svg>`;
}
