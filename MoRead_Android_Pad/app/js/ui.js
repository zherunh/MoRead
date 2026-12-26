window.MR = window.MR || {};

/* UI 基础件：Toast、底部弹层 Sheet、对话框 Dialog、操作菜单 */
MR.ui = (function () {
  const U = MR.util;
  let sheetStack = [];

  function toast(msg, type, ms) {
    const root = document.getElementById("toastRoot");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    root.appendChild(el);
    while (root.children.length > 3) root.firstChild.remove();
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 320);
    }, ms || 2200);
  }

  /* ---------- 底部弹层 ---------- */
  function openSheet(opts) {
    const root = document.getElementById("sheetRoot");
    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";
    const sheet = document.createElement("div");
    sheet.className = "sheet";
    sheet.innerHTML =
      '<div class="sheet-grip"><i></i></div>' +
      '<div class="sheet-head">' +
        '<div><h3>' + U.esc(opts.title || "") + '</h3>' + (opts.sub ? '<div class="sh-sub">' + U.esc(opts.sub) + '</div>' : '') + '</div>' +
        '<button class="sheet-close" aria-label="关闭">' + MR.icon("close") + '</button>' +
      '</div>' +
      '<div class="sheet-body' + (opts.flush ? " flush" : "") + '" id="sheetBody_' + (opts.id || U.uid("s")) + '">' + (opts.html || "") + '</div>';
    root.appendChild(backdrop);
    root.appendChild(sheet);

    const entry = { backdrop, sheet, opts, closed: false };
    sheetStack.push(entry);

    function close() {
      if (entry.closed) return;
      entry.closed = true;
      sheet.classList.remove("show");
      backdrop.classList.remove("show");
      sheetStack = sheetStack.filter((s) => s !== entry);
      setTimeout(() => { sheet.remove(); backdrop.remove(); }, 330);
      if (opts.onClose) { try { opts.onClose(); } catch (e) {} }
    }
    entry.close = close;

    backdrop.addEventListener("click", close);
    sheet.querySelector(".sheet-close").addEventListener("click", close);

    // 下拉关闭手势（仅从把手开始）
    const grip = sheet.querySelector(".sheet-grip");
    let sy = 0, dy = 0, dragging = false;
    grip.addEventListener("touchstart", (e) => { dragging = true; sy = e.touches[0].clientY; dy = 0; sheet.style.transition = "none"; }, { passive: true });
    grip.addEventListener("touchmove", (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.touches[0].clientY - sy);
      sheet.style.transform = "translateY(" + dy + "px)";
    }, { passive: true });
    grip.addEventListener("touchend", () => {
      if (!dragging) return;
      dragging = false;
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (dy > 90) close();
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        backdrop.classList.add("show");
        sheet.classList.add("show");
      });
    });

    if (opts.onMount) { try { opts.onMount(sheet.querySelector(".sheet-body"), entry); } catch (e) { console.error(e); } }
    return entry;
  }

  function closeAllSheets() {
    sheetStack.slice().reverse().forEach((s) => s.close());
  }

  function anySheetOpen() { return sheetStack.length > 0; }

  /* ---------- 对话框 ---------- */
  function dialog(opts) {
    return new Promise((resolve) => {
      const root = document.getElementById("dialogRoot");
      const wrap = document.createElement("div");
      wrap.className = "dialog-wrap";
      const hasInput = opts.input !== undefined;
      wrap.innerHTML =
        '<div class="dialog" role="dialog" aria-modal="true">' +
          (opts.title ? '<h3>' + U.esc(opts.title) + '</h3>' : '') +
          (opts.message ? '<p>' + U.esc(opts.message) + '</p>' : '') +
          (hasInput ? '<input class="input" id="dlgInput" type="' + (opts.inputType || "text") + '" value="' + U.esc(opts.value || "") + '" placeholder="' + U.esc(opts.placeholder || "") + '">' : '') +
          (opts.html ? '<div class="dlg-html">' + opts.html + '</div>' : '') +
          '<div class="dialog-acts">' +
            (opts.cancelText === null ? '' : '<button class="btn" data-d="cancel">' + U.esc(opts.cancelText || "取消") + '</button>') +
            '<button class="btn ' + (opts.danger ? "danger solid" : "primary") + '" data-d="ok">' + U.esc(opts.okText || "确定") + '</button>' +
          '</div>' +
        '</div>';
      root.appendChild(wrap);
      const input = wrap.querySelector("#dlgInput");
      let settled = false;
      function done(val) {
        if (settled) return;
        settled = true;
        wrap.classList.remove("show");
        setTimeout(() => wrap.remove(), 240);
        resolve(val);
      }
      wrap.querySelector('[data-d="ok"]').addEventListener("click", () => {
        done(hasInput ? (input ? input.value : "") : true);
      });
      const cancelBtn = wrap.querySelector('[data-d="cancel"]');
      if (cancelBtn) cancelBtn.addEventListener("click", () => done(hasInput ? null : false));
      wrap.addEventListener("click", (e) => { if (e.target === wrap) done(hasInput ? null : false); });
      if (input) setTimeout(() => { try { input.focus(); } catch (e) {} }, 180);
      requestAnimationFrame(() => wrap.classList.add("show"));
    });
  }

  function confirmBox(title, message, opts) {
    opts = opts || {};
    return dialog({ title, message, okText: opts.okText || "确定", cancelText: opts.cancelText || "取消", danger: !!opts.danger, input: undefined });
  }
  function alertBox(title, message) {
    return dialog({ title, message, okText: "知道了", cancelText: null, input: undefined });
  }
  function promptBox(title, value, opts) {
    opts = opts || {};
    return dialog({ title, message: opts.message || "", value: value || "", placeholder: opts.placeholder || "", input: "", inputType: opts.inputType || "text", okText: opts.okText || "确定" });
  }

  /* ---------- 操作菜单（底部动作表） ---------- */
  function actionSheet(title, actions) {
    const html = '<div class="action-list">' + actions.map(function (a, i) {
      return '<button class="action-item' + (a.danger ? " danger" : "") + '" data-ai="' + i + '">' +
        MR.icon(a.icon || "right") + '<span>' + U.esc(a.label) + '</span>' +
        (a.hint ? '<small>' + U.esc(a.hint) + '</small>' : '') + '</button>';
    }).join("") + '</div>';
    let entry = null;
    let resolved = null;
    let picked = false;
    return new Promise((resolve) => {
      resolved = resolve;
      entry = openSheet({
        title: title || "", html, onClose: () => { if (!picked) resolve(null); },
        onMount: (body) => {
          body.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-ai]");
            if (!btn) return;
            const a = actions[Number(btn.dataset.ai)];
            picked = true;
            resolve(a && a.onClick ? a.onClick() : a && a.value);
            try { entry.close(); } catch (err) {}
          });
        },
      });
    });
  }

  /* 倒计时确认（恢复出厂设置等） */
  function countdownConfirm(title, message, okText, seconds) {
    return new Promise((resolve) => {
      const root = document.getElementById("dialogRoot");
      const wrap = document.createElement("div");
      wrap.className = "dialog-wrap";
      wrap.innerHTML =
        '<div class="dialog" role="dialog" aria-modal="true">' +
          '<h3>' + U.esc(title) + '</h3><p>' + U.esc(message) + '</p>' +
          '<div class="dialog-acts">' +
            '<button class="btn" data-d="cancel">取消</button>' +
            '<button class="btn danger solid" data-d="ok" disabled>' + U.esc(okText) + '（' + seconds + '）</button>' +
          '</div>' +
        '</div>';
      root.appendChild(wrap);
      const okBtn = wrap.querySelector('[data-d="ok"]');
      const cancelBtn = wrap.querySelector('[data-d="cancel"]');
      let left = seconds, settled = false, timer = null;
      function finish(v) {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        wrap.classList.remove("show");
        setTimeout(() => wrap.remove(), 240);
        resolve(v);
      }
      timer = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(timer);
          okBtn.disabled = false;
          okBtn.textContent = okText;
        } else {
          okBtn.textContent = okText + "（" + left + "）";
        }
      }, 1000);
      okBtn.addEventListener("click", () => { if (!okBtn.disabled) finish(true); });
      cancelBtn.addEventListener("click", () => finish(false));
      wrap.addEventListener("click", (e) => { if (e.target === wrap) finish(false); });
      requestAnimationFrame(() => wrap.classList.add("show"));
    });
  }

  MR.ui = {
    toast, openSheet, closeAllSheets, anySheetOpen,
    dialog, confirm: confirmBox, alert: alertBox, prompt: promptBox,
    actionSheet, countdownConfirm,
  };
  return MR.ui;
})();