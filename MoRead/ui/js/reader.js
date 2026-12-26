import { invoke, listen } from "./api.js";
import { openAiBubble } from "./ai.js";
import { bus, go } from "./bus.js";
import { openDocs } from "./docs.js";
import { icon } from "./icons.js";
import {
  activateCssPreset,
  applyAppearance,
  applyReaderStyle,
  chapterTextOf,
  coverPalette,
  coverUrl,
  dateKey,
  decodeFontChoice,
  defaultReadingFor,
  ensureCustomFont,
  findBook,
  fmtMinutes,
  fontChoiceValue,
  fontOptionsHtml,
  lastReadBook,
  percent,
  readerCfg,
  saveSettings,
  setGlobalMode,
  setTitleMeta,
  state,
  upsertBook,
} from "./store.js";
import {
  closeLayers,
  debounce,
  escapeHtml,
  modal,
  openLayer,
  promptDialog,
  throttle,
  toast,
} from "./ui.js";

listen("app::fullscreen", (ev) => {
  document.getElementById("app")?.classList.toggle("immersive", ev?.payload === true);
  // 窗口进入/退出全屏时内宽可能不变（resize 不触发），这里主动补一次重排。
  setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  setTimeout(() => window.dispatchEvent(new Event("resize")), 320);
});

let fsTimer = 0;
window.addEventListener("resize", () => {
  const appEl = document.getElementById("app");
  if (!appEl?.classList.contains("immersive")) return;
  clearTimeout(fsTimer);
  fsTimer = setTimeout(async () => {
    try {
      const on = await invoke("win_fullscreen_state");
      if (!on) appEl.classList.remove("immersive");
    } catch {}
  }, 160);
});

function exitImmersive() {
  const appEl = document.getElementById("app");
  if (!appEl?.classList.contains("immersive")) return;
  appEl.classList.remove("immersive");
  invoke("win_fullscreen_state")
    .then((on) => {
      if (on) invoke("win_fullscreen");
    })
    .catch(() => {});
}

const HL_COLORS = [
  ["#F4D58B", "琥珀"],
  ["#BFE3C6", "青苔"],
  ["#BFD7F2", "雾蓝"],
  ["#F2C6D8", "藕粉"],
];

let lastLayoutWidth = 0;
let clockTimer = null;
let selection = null;
let selectionActive = false;
let selectionRaf = 0;
let readerTop = 0;
let pointerRaf = 0;
let chromeSelectionHandler = null;
let autoTurnTimer = null;
let reminderTimer = null;
let readingStartedAt = 0;

/* ------------------------------- progress -------------------------------- */

function computeRatio() {
  const vp = document.getElementById("readerViewport");
  if (!vp) return 0;
  const c = readerCfg();
  const memorial = document.getElementById("reader")?.dataset.mode === "memorial" || c.pageMode === "memorial";
  if (memorial) {
    const max = vp.scrollWidth - vp.clientWidth;
    return max > 0 ? Math.min(1, Math.max(0, 1 - vp.scrollLeft / max)) : 0;
  }
  if (c.writingMode === "vertical") {
    const max = vp.scrollWidth - vp.clientWidth;
    return max > 0 ? Math.min(1, Math.max(0, 1 - vp.scrollLeft / max)) : 0;
  }
  if (c.pageMode === "paged") {
    const pages = Math.max(1, state.pages || 1);
    return pages > 1 ? Math.min(1, (state.page || 0) / (pages - 1)) : 0;
  }
  const max = vp.scrollHeight - vp.clientHeight;
  return max > 0 ? Math.min(1, Math.max(0, vp.scrollTop / max)) : 0;
}

function overallPercent() {
  const count = Math.max(1, state.chapterCount || 1);
  return Math.max(0, Math.min(100, ((state.chapterIndex + computeRatio()) / count) * 100));
}

const paintProgressDebounced = throttle(() => paintProgress(), 90);

function paintProgress() {
  const pct = overallPercent();
  const pctEl = document.getElementById("pctText");
  const chEl = document.getElementById("chText");
  const line = document.getElementById("progressLine");
  if (pctEl) pctEl.textContent = `${pct.toFixed(pct < 10 ? 1 : 0)}%`;
  if (chEl) chEl.textContent = `${state.chapterIndex + 1} / ${state.chapterCount}`;
  if (line) line.style.width = `${pct}%`;
  state.livePercent = pct;
  saveProgressDebounced();
}

const doSaveProgress = async () => {
  if (!state.book) return;
  const ratio = computeRatio();
  const pct = overallPercent();
  const book = state.book;
  book.progress = { chapter: state.chapterIndex, scroll: ratio, percent: pct };
  book.lastReadAt = Date.now();
  book.updatedAt = Date.now();
  book.finished = pct >= 99.5;
  upsertBook(book);
  // 立即通知书架刷新（退出阅读器后进度马上反映在书架卡片上）
  bus.emit("library:refresh");
  try {
    await invoke("update_progress", {
      id: book.id,
      chapter: state.chapterIndex,
      scroll: ratio,
      percent: pct,
    });
  } catch (e) {
    /* ignore transient */
  }
  bus.emit("library:refresh");
};
const saveProgressDebounced = debounce(doSaveProgress, 900);

/* -------------------------------- reading time --------------------------- */

function startClock() {
  stopClock();
  state.readSeconds = 0;
  clockTimer = setInterval(() => {
    // 只在前台且正在阅读时计时：最小化、被遮挡、切到别的应用都不算。
    if (
      document.visibilityState === "visible" &&
      document.hasFocus() &&
      state.appFocused !== false &&
      state.view === "reader"
    ) {
      state.readSeconds += 30;
      if (state.readSeconds >= 120) flushTime();
    }
  }, 30000);
}

function stopClock() {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = null;
}

function flushTime() {
  if (state.readSeconds < 5) return;
  const secs = state.readSeconds;
  state.readSeconds = 0;
  // 一天 12 格、每格 2 小时：传当前小时，由后端折成格子。
  const slot = new Date().getHours();
  const book = state.book;
  const pct = Math.max(0, Math.min(100, Number(state.livePercent ?? book?.progress?.percent ?? 0)));
  const prev = Number(state.lastStatsPercent ?? pct);
  const delta = Math.max(0, pct - prev);
  const words = book?.wordCount ? Math.round((delta / 100) * book.wordCount) : 0;
  state.lastStatsPercent = pct;
  const counted = !state.sessionCounted;
  if (counted) state.sessionCounted = true;
  invoke("add_reading_time", {
    date: dateKey(),
    seconds: secs,
    slot,
    bookId: book?.id || null,
    words,
    session: counted,
  })
    .then((stats) => {
      state.stats = stats;
    })
    .catch(() => {});
}

function stopAutoTurn() {
  if (autoTurnTimer) clearInterval(autoTurnTimer);
  autoTurnTimer = null;
}

function startAutoTurn() {
  stopAutoTurn();
  const sec = Number(readerCfg().autoTurnSec || 0);
  if (!sec || sec < 5) return;
  autoTurnTimer = setInterval(() => {
    if (document.visibilityState !== "visible" || state.appFocused === false || state.view !== "reader") return;
    if (window.getSelection()?.toString()) return;
    turn(1);
  }, sec * 1000);
  toast(`自动翻页 · ${sec} 秒`, "", 1800);
}

function stopReminder() {
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = null;
}

function startReminder() {
  stopReminder();
  const min = Number(state.settings.reminderMin || 0);
  readingStartedAt = Date.now();
  if (!min) return;
  reminderTimer = setInterval(() => {
    if (state.view !== "reader" || document.visibilityState !== "visible" || state.appFocused === false) return;
    if (Date.now() - readingStartedAt >= min * 60000) {
      readingStartedAt = Date.now();
      toast(`已经读了 ${min} 分钟，起来活动一下，看看远处。`, "", 5200);
    }
  }, 30000);
}

/* -------------------------------- reader shell --------------------------- */

export async function openReader(id, opts = {}) {
  if (!id) return;
  if (state.settings.lockEnabled && !state.unlocked) {
    const ok = await askUnlock();
    if (!ok) return;
    state.unlocked = true;
  }
  try {
    const same = state.book && state.book.id === id;
    const book = same && !opts.reload ? state.book : await invoke("open_book", { id });
    state.book = book;
    if (!book.readingInitialized) {
      book.reading = defaultReadingFor(book);
      book.readingInitialized = true;
      invoke("save_book_reading", { id: book.id, reading: book.reading }).catch(() => {});
    } else if (
      book.reading?.fontFamily === "serif" &&
      book.reading.fontPath &&
      state.settings.fontFamily === "custom"
    ) {
      book.reading.fontFamily = "custom";
      invoke("save_book_reading", { id: book.id, reading: book.reading }).catch(() => {});
    }
    // 竖排文字已停用：旧书设置统一回横排，竖排翻页回落到滚动。
    if (book.reading) {
      if (book.reading.writingMode === "vertical" || book.reading.pageMode === "vertical") {
        book.reading.writingMode = "horizontal";
        if (book.reading.pageMode === "vertical") book.reading.pageMode = "scroll";
        invoke("save_book_reading", { id: book.id, reading: book.reading }).catch(() => {});
      }
    }
    const fontCfg = readerCfg();
    if (fontCfg.fontFamily === "custom" && fontCfg.fontPath) {
      ensureCustomFont(fontCfg).catch(() => {
        toast("自定义字体加载失败，已回退到内置字体", "err", 3800);
        if (book.reading) {
          book.reading.fontFamily = "serif";
          book.reading.fontPath = "";
          invoke("save_book_reading", { id: book.id, reading: book.reading }).catch(() => {});
        }
        state.customFontPath = "";
        state.customFontLoaded = false;
        applyAppearance();
      });
    }
    state.settings.lastBook = book.id;
    book.lastReadAt = Date.now();
    state.lastStatsPercent = Number(book.progress?.percent || 0);
    state.sessionCounted = false;
    state.lastSelection = "";
    upsertBook(book);
    state.view = "reader";
    setTitleMeta("阅读中");
    state.chapterIndex = Number.isInteger(opts.chapter)
      ? opts.chapter
      : same
        ? state.chapterIndex
        : book.progress?.chapter || 0;
    state.chapterCount = book.chapterCount || 1;
    state.page = 0;
    state.pages = 1;
    document.getElementById("app")?.classList.add("reading");
    renderShell();
    bus.emit("route", { view: "reader" });
    await loadChapter(state.chapterIndex, {
      scroll: opts.scroll ?? (opts.chapter != null ? 0 : book.progress?.scroll || 0),
      query: opts.query || "",
    });
    startClock();
    startAutoTurn();
    startReminder();
  } catch (e) {
    toast(String(e?.message || e), "err", 5000);
  }
}

function persistReading(patch = {}, opts = {}) {
  if (!state.book) return;
  const next = { ...readerCfg(), ...patch, writingMode: "horizontal" };
  state.book.reading = next;
  state.book.readingInitialized = true;
  upsertBook(state.book);
  const reader = document.getElementById("reader");
  if (reader) {
    applyReaderStyle(reader);
    reader.dataset.mode = next.pageMode;
  }
  if (opts.rerender) rerenderChapterBody();
  else if (next.pageMode === "paged") layoutPaged(computeRatio());
  invoke("save_book_reading", { id: state.book.id, reading: next }).catch((e) => toast(String(e), "err"));
  startAutoTurn();
}

export function applyReaderMode(next) {
  const reader = document.getElementById("reader");
  if (!reader) return;
  const mode = next.pageMode || "scroll";
  reader.dataset.mode = mode;
  reader.dataset.writing = "horizontal";
  applyReaderStyle(reader);
  const chapter = document.getElementById("chapter");
  if (chapter && (mode !== "paged" || chapter.dataset.memorial)) {
    // 退出翻页时清掉分页内联尺寸，避免滚动模式被固定高度裁切。
    chapter.style.height = "";
    chapter.style.width = "";
    chapter.style.margin = "";
    chapter.style.columnWidth = "";
    chapter.style.columnGap = "";
    chapter.style.transform = "";
    chapter.style.transition = "";
    chapter.style.display = "";
    chapter.style.flexDirection = "";
    const body = chapter.querySelector(".chapter-body");
    if (body) {
      body.style.display = "";
      body.style.flexDirection = "";
      body.style.height = "";
      body.style.width = "";
      body.style.columnWidth = "";
      body.style.columnGap = "";
      body.style.alignItems = "";
      body.querySelectorAll(":scope > p, :scope > blockquote, :scope > div").forEach((el) => {
        el.style.width = "";
        el.style.height = "";
        el.style.padding = "";
        el.style.flex = "";
        el.style.display = "";
        el.style.writingMode = "";
        el.style.textOrientation = "";
      });
    }
    const pw = document.querySelector(".page-window");
    if (pw) {
      pw.style.width = "";
      pw.style.height = "";
      pw.style.margin = "";
    }
  }
  if (mode === "memorial") {
    if (chapter) chapter.dataset.memorial = "1";
    layoutMemorial(computeRatio());
  } else if (chapter && chapter.dataset.memorial) {
    chapter.dataset.memorial = "";
    chapter.style.display = "";
    layoutDebounced();
  } else if (mode === "paged") {
    layoutPaged(computeRatio());
  }
}


function renderShell() {
  const main = document.getElementById("main");
  const b = state.book;
  const initial = readerCfg();
  main.innerHTML = `<section class="reader" id="reader" data-mode="${initial.pageMode}" data-writing="${initial.writingMode}" data-format="${escapeHtml(String(b.format || "").toLowerCase())}">
    <header class="reader-top" id="readerTop">
      <button class="icon-btn reader-back" data-act="back" title="返回书架（Esc）">${icon("back")}</button>
      <div class="rt-titles">
        <span class="rt-book">${escapeHtml(b.title)}${b.author ? " · " + escapeHtml(b.author) : ""}</span>
        <span class="rt-chapter" id="rtChapter">正在打开…</span>
      </div>
      <div class="reader-actions">
        <button class="icon-btn" data-act="toc" title="目录（T）">${icon("list")}</button>
        <button class="icon-btn" data-act="search" title="全书搜索（Ctrl F）">${icon("search")}</button>
        <button class="icon-btn hide-sm" data-act="bookmark" title="添加书签（B）">${icon("bookmark")}</button>
        <button class="icon-btn hide-sm" data-act="notes" title="书签与笔记">${icon("note")}</button>
        <button class="icon-btn" data-act="quick" title="快捷设置（Q）">${icon("settings")}</button>
        <button class="icon-btn" id="miniBtn" data-act="mini" title="阅读小窗（Ctrl Shift M）">${icon("window")}</button>
        <button class="icon-btn hide-sm" data-act="type" title="完整排版">${icon("type")}</button>
        <button class="icon-btn hide-sm" data-act="full" title="全屏沉浸">${icon("fullscreen")}</button>
      </div>
    </header>
    <div class="reader-viewport" id="readerViewport">
      <div class="page-window"><article class="chapter" id="chapter"></article></div>
    </div>
    <div class="reader-foot">
      <button class="icon-btn nav" data-act="prev" title="上一页">${icon("left")}</button>
      <button class="progress-pill" data-act="toc" title="目录与进度"><span id="pctText">0%</span><i class="pp-div"></i><span id="chText">0 / 0</span></button>
      <button class="icon-btn nav" data-act="next" title="下一页">${icon("right")}</button>
    </div>
    <div class="progress-line" id="progressLine"></div>
  </section>`;

  state.readerEl = document.getElementById("reader");
  applyReaderStyle(state.readerEl);

  const reader = state.readerEl;
  const top = document.getElementById("readerTop");
  // 顶栏只在指针接近阅读区上缘时出现；开始选区、已有选区或拖动时立即收起，
  // 避免奏折模式划词时顶栏盖住手指/鼠标。
  let chromeTimer = 0;
  let selecting = false;
  selectionActive = false;
  cancelAnimationFrame(pointerRaf);
  pointerRaf = 0;
  const refreshReaderTop = () => {
    readerTop = reader.getBoundingClientRect().top;
  };
  refreshReaderTop();
  const hasSelection = () => selectionActive;
  const hideChrome = () => {
    clearTimeout(chromeTimer);
    reader.classList.remove("show-chrome");
  };
  const hideChromeSoon = (ms = 2200) => {
    clearTimeout(chromeTimer);
    chromeTimer = window.setTimeout(() => {
      if (document.querySelector(".drawer, .modal-layer:not(.hidden), .palette-layer:not(.hidden)")) return;
      if (hasSelection()) return;
      reader.classList.remove("show-chrome");
    }, ms);
  };
  const showChrome = () => {
    if (hasSelection()) return;
    clearTimeout(chromeTimer);
    reader.classList.add("show-chrome");
    hideChromeSoon();
  };
  reader.addEventListener(
    "pointermove",
    (e) => {
      if (selecting || e.buttons || selectionActive || pointerRaf) return;
      if (e.clientY - readerTop > 24) return;
      pointerRaf = requestAnimationFrame(() => {
        pointerRaf = 0;
        if (!selecting && !selectionActive) showChrome();
      });
    },
    { passive: true }
  );
  reader.addEventListener(
    "pointerdown",
    (e) => {
      selecting = true;
      if (!e.target.closest("#readerTop")) hideChrome();
    },
    { passive: true }
  );
  reader.addEventListener("pointerup", () => {
    selecting = false;
    if (hasSelection()) hideChrome();
    else hideChromeSoon(900);
  });
  reader.addEventListener("pointercancel", () => {
    selecting = false;
    hideChrome();
  });
  reader.addEventListener("pointerleave", hideChrome);
  top?.addEventListener("pointerenter", () => {
    if (!hasSelection()) showChrome();
  });
  top?.addEventListener("pointermove", () => {
    if (!hasSelection()) hideChromeSoon();
  });
  if (chromeSelectionHandler) document.removeEventListener("selectionchange", chromeSelectionHandler);
  chromeSelectionHandler = () => {
    if (!document.getElementById("reader")) {
      document.removeEventListener("selectionchange", chromeSelectionHandler);
      chromeSelectionHandler = null;
      return;
    }
    // 选区变化可能连续触发；合并到一帧读取一次 Selection，长正文划词时不卡。
    if (selectionRaf) return;
    selectionRaf = requestAnimationFrame(() => {
      selectionRaf = 0;
      selectionActive = Boolean(window.getSelection()?.toString().trim());
      if (selectionActive) hideChrome();
    });
  };
  document.addEventListener("selectionchange", chromeSelectionHandler);
  reader.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act) {
      e.preventDefault();
      handleAction(act);
    }
  });

  const vp = document.getElementById("readerViewport");
  vp.addEventListener(
    "scroll",
    () => {
      if (reader.dataset.mode === "paged") return;
      top?.classList.toggle("scrolled", vp.scrollTop > 6 || vp.scrollLeft > 6);
      paintProgressDebounced();
    },
    { passive: true }
  );

  vp.addEventListener("click", (e) => {
    const c = readerCfg();
    if (c.pageMode !== "paged" || c.writingMode === "vertical") return;
    if (window.getSelection()?.toString()) return;
    if (e.target.closest("mark, a, img, button")) return;
    const rect = vp.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    if (x < 0.24) turn(-1);
    else if (x > 0.76) turn(1);
  });

  let wheelLock = 0;
  vp.addEventListener(
    "wheel",
    (e) => {
      const c = readerCfg();
      if (document.getElementById("reader")?.dataset.mode === "memorial" || c.pageMode === "memorial") {
        e.preventDefault();
        const now = Date.now();
        if (now < wheelLock) return;
        if (Math.abs(e.deltaY) < 4 && Math.abs(e.deltaX) < 4) return;
        wheelLock = now + 360;
        // 奏折：滚轮向右（delta > 0）翻上一张，向左翻下一张。
        turn(e.deltaY > 0 || e.deltaX > 0 ? -1 : 1);
        return;
      }
      if (c.pageMode !== "paged" || c.writingMode === "vertical") return;
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLock) return;
      if (Math.abs(e.deltaY) < 8) return;
      wheelLock = now + 420;
      turn(e.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );

  document.removeEventListener("mouseup", onSelectionMouseUp);
  document.addEventListener("mouseup", onSelectionMouseUp);
  window.removeEventListener("resize", layoutDebounced);
  window.addEventListener("resize", layoutDebounced);
  // 最大化、全屏、拖动窗口边缘时 WebView 的 resize 事件偶发早于真实尺寸，
  // 用 ResizeObserver 再兜一层，保证版心、页边距和页码在尺寸稳定后重排。
  state.readerRO?.disconnect?.();
  if ("ResizeObserver" in window) {
    state.readerRO = new ResizeObserver(() => {
      if (state.view === "reader") {
        refreshReaderTop();
        layoutDebounced();
      }
    });
    state.readerRO.observe(document.getElementById("readerViewport"));
  }

  document.fonts?.ready?.then(() => {
    if (readerCfg().pageMode === "paged") layoutPaged(0.5);
  });

  if (initial.pageMode === "paged") {
    document.getElementById("reader").dataset.mode = "paged";
  } else if (initial.pageMode === "memorial") {
    document.getElementById("reader").dataset.mode = "memorial";
    document.getElementById("reader").dataset.writing = "horizontal";
  }
}

function handleAction(act) {
  if (act === "back") return closeReader();
  if (act === "next") return turn(1);
  if (act === "prev") return turn(-1);
  if (act === "mini") return openMini();
  if (act === "toc") return openToc();
  if (act === "search") return openSearch();
  if (act === "bookmark") return addBookmark();
  if (act === "notes") return openNotes();
  if (act === "quick") return openQuick();
  if (act === "type") return openType();
  if (act === "full") return toggleFullscreen();
}

export function leaveReader() {
  exitImmersive();
  flushReader();
  stopClock();
  stopAutoTurn();
  stopReminder();
  document.getElementById("app")?.classList.remove("reading");
  delete document.documentElement.dataset.readerMode;
  if (chromeSelectionHandler) {
    document.removeEventListener("selectionchange", chromeSelectionHandler);
    chromeSelectionHandler = null;
  }
  document.removeEventListener("mouseup", onSelectionMouseUp);
  window.removeEventListener("resize", layoutDebounced);
  cancelAnimationFrame(pointerRaf);
  pointerRaf = 0;
  cancelAnimationFrame(selectionRaf);
  selectionRaf = 0;
  state.readerRO?.disconnect?.();
  state.readerRO = null;
  hideSelection();
  state.chapter = null;
  state.view = "library";
  // 通知后端释放整本书的解析缓存并回收内存。
  invoke("reader_closed").catch(() => {});
}

export function closeReader() {
  leaveReader();
  go("library");
  // 兜底：后端进度写完后再刷新一次书架
  setTimeout(() => bus.emit("library:refresh"), 180);
}

export function readerCommand(act) {
  if (act === "toc") return openToc();
  if (act === "search") return openSearch();
  if (act === "type") return openType();
  if (act === "bookmark") return addBookmark();
  if (act === "notes") return openNotes();
}

/* -------------------------------- chapter -------------------------------- */

function stripDuplicateHeading(html, title) {
  const div = document.createElement("div");
  div.innerHTML = html;
  const first = div.querySelector("h1,h2,h3");
  if (first && first.textContent.trim() === (title || "").trim()) first.remove();
  return div.innerHTML;
}

const S2T_PAIRS =
  "个個们們这這为為与與书書门門问問间間闻聞关關开開会會见見现現观觀欢歡权權对對时時长長头頭页頁题題读讀说說话話讲講谁誰请請谢謝让讓认認识識记記许許论論语語词詞试試谈談议議变變爱愛亲親儿兒几幾机機飞飛风風马馬鸟鳥鱼魚龙龍龟龜云雲电電气氣车車轮輪转轉轻輕较較边邊过過还還进進远遠运運达達连連选選递遞逻邏邮郵乡鄉亿億仅僅从從众眾优優传傳伟偉伤傷价價体體余餘侧側侨僑俭儉债債倾傾偿償储儲党黨兰蘭兴興养養兽獸内內冈岡册冊写寫军軍农農冯馮冲衝决決况況冻凍净淨准準凉涼减減凑湊凤鳳凭憑凯凱击擊划劃刘劉则則刚剛创創删刪别別制製剧劇劝勸办辦务務动動劲勁劳勞势勢勋勳区區医醫华華协協单單卖賣卢盧卫衛却卻厂廠厅廳历歷厉厲压壓厌厭厕廁县縣参參双雙发發叙敘叶葉号號叹嘆后後吓嚇吗嗎听聽启啟员員呜嗚咏詠响響哑啞唤喚喷噴嘱囑团團园園围圍图圖圆圓圣聖场場坏壞块塊坚堅坛壇坝壩坟墳坠墜垄壟垒壘垦墾垫墊执執扩擴扫掃扬揚扰擾抚撫抛拋抢搶护護报報担擔拟擬拥擁择擇挂掛挤擠挥揮损損换換据據捡撿掷擲揽攬搁擱搂摟搅攪携攜摆擺摇搖撑撐撵攆撷擷撸擼";
const T2S_PAIRS = Array.from({ length: S2T_PAIRS.length / 2 }, (_, i) => S2T_PAIRS[i * 2 + 1] + S2T_PAIRS[i * 2]).join("");
const CONVERT_MAP = { s2t: new Map(), t2s: new Map() };
for (let i = 0; i < S2T_PAIRS.length; i += 2) {
  CONVERT_MAP.s2t.set(S2T_PAIRS[i], S2T_PAIRS[i + 1]);
  CONVERT_MAP.t2s.set(S2T_PAIRS[i + 1], S2T_PAIRS[i]);
}

function convertNodeText(root, mode) {
  if (!mode || mode === "none") return;
  const map = CONVERT_MAP[mode];
  if (!map) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest("pre,code,script,style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let n;
  while ((n = walker.nextNode())) {
    let out = "";
    for (const ch of n.nodeValue) out += map.get(ch) || ch;
    if (out !== n.nodeValue) n.nodeValue = out;
  }
}

function squeezePunctuation(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest("pre,code,script,style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let n;
  while ((n = walker.nextNode())) {
    let t = n.nodeValue;
    t = t.replace(/[ \t]+([，。！？；：、）》」』】〕])/g, "$1");
    t = t.replace(/([（《「『【〔])[ \t]+/g, "$1");
    t = t.replace(/([，。！？；：、])\s*\n\s*/g, "$1\n");
    t = t.replace(/\u00a0/g, " ");
    if (t !== n.nodeValue) n.nodeValue = t;
  }
}

function applyChapterOptions(bodyEl) {
  if (!bodyEl) return;
  const c = readerCfg();
  convertNodeText(bodyEl, c.convert);
  if (c.punctSqueeze) squeezePunctuation(bodyEl);
}

// 竖排按可视高度切列，避免 Chromium 在竖排 + 多列下的列高计算出错。
function layoutVerticalText() {
  const reader = document.getElementById("reader");
  const chapter = document.getElementById("chapter");
  const body = document.getElementById("chapterBody");
  if (!reader || !chapter || !body || reader.dataset.writing !== "vertical") return;
  if (body.dataset.vlaid === "1") return;
  const ps = Array.from(body.querySelectorAll(":scope > p"));
  if (!ps.length) return;
  const lh = parseFloat(getComputedStyle(body).lineHeight) || 36;
  const padTop = parseFloat(getComputedStyle(chapter).paddingTop) || 0;
  // 竖排只吃“章高 - 顶部抬头区”，不再额外减一遍 head 高度，避免列高被低估后大量空白。
  const avail = Math.max(120, chapter.clientHeight - padTop - 6);
  const per = Math.max(6, Math.floor(avail / lh) - 1);
  let text = "";
  ps.forEach((p) => {
    const t = (p.textContent || "").replace(/\s+/g, " ").trim();
    if (!t) return;
    text += "\u3000\u3000" + t;
  });
  if (!text.trim()) return;
  // 按句读切列：优先在标点后断列，并把紧随其后的右引号/右括号带进同一列，
  // 避免旧实现按固定字数硬切导致“一句话被劈成两列”。
  const cols = [];
  let rest = text;
  while (rest.length > per) {
    let cut = per;
    const floor = Math.max(2, Math.floor(per * 0.62));
    for (let i = per; i >= floor; i--) {
      if (/[。！？；，、：]/.test(rest[i - 1])) {
        cut = i;
        while (cut < rest.length && /[”’」』）】〕]/.test(rest[cut])) cut++;
        break;
      }
    }
    cols.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) cols.push(rest);
  body.innerHTML = cols
    .map((c) => `<div class="v-col" style="width:${lh}px"><p>${escapeHtml(c)}</p></div>`)
    .join("");
  body.classList.remove("no-drop", "verse");
  body.classList.add("v-cols");
  body.dataset.vlaid = "1";
}

function rerenderChapterBody() {
  if (!state.chapter) return;
  const body = document.getElementById("chapterBody");
  if (!body) return;
  body.dataset.vlaid = "";
  body.classList.remove("v-cols");
  body.innerHTML = stripDuplicateHeading(state.chapter.html, state.chapter.title);
  body.classList.remove("no-drop", "verse");
  const firstP = body.querySelector("p");
  if (firstP && firstP.textContent.trim().length < 90) body.classList.add("no-drop");
  applyChapterOptions(body);
  applyHighlights();
  if (readerCfg().writingMode === "vertical") requestAnimationFrame(layoutVerticalText);
  else layoutDebounced();
}

function fmtCardDate(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmtCardDuration(sec) {
  const s = Math.max(0, Number(sec) || 0);
  if (s < 60) return s > 0 ? "不足 1 分钟" : "0 分钟";
  if (s < 3600) return `${Math.round(s / 60)} 分钟`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

function endCardData(book) {
  const stat = (state.stats?.books || {})[book.id] || {};
  const sec = Number(stat.seconds || 0);
  const firstAt = Number(stat.firstAt || 0) || Number(book.addedAt || 0);
  const lastAt = Number(stat.lastAt || 0) || Number(book.lastReadAt || 0);
  return { sec, firstAt, lastAt };
}

function endCardHtml(book) {
  const pal = coverPalette(book);
  const img = coverUrl(book);
  const { sec, firstAt, lastAt } = endCardData(book);
  return `<section class="book-end-card" id="bookEndCard">
    <div class="bec-cover" style="--gc-1:${pal.c1};--gc-2:${pal.c2};--gc-3:${pal.c3};--gc-ink:${pal.ink}">
      ${img ? `<img src="${img}" alt="" onerror="this.remove()">` : escapeHtml(book.title)}
    </div>
    <div class="bec-kicker">MOREAD · 阅读卡片</div>
    <h3 class="bec-title">${escapeHtml(book.title)}</h3>
    <div class="bec-author">${escapeHtml(book.author || "佚名")}</div>
    <div class="bec-slogan">读到了书籍尽头</div>
    <div class="bec-stats">
      <div><span>阅读时长</span><b>${escapeHtml(fmtCardDuration(sec))}</b></div>
      <div><span>开始时间</span><b>${escapeHtml(fmtCardDate(firstAt))}</b></div>
      <div><span>最后阅读</span><b>${escapeHtml(fmtCardDate(lastAt))}</b></div>
    </div>
    <button class="btn sm primary bec-share" id="shareEndCard">${icon("share")}分享阅读卡片</button>
  </section>`;
}

async function shareEndCard() {
  const book = state.book;
  if (!book) return;
  const pal = coverPalette(book);
  const { sec, firstAt, lastAt } = endCardData(book);
  const W = 720;
  const H = 1040;
  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  const rr = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  ctx.fillStyle = "#F7F1E7";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(139,157,119,.14)";
  ctx.beginPath();
  ctx.arc(620, 110, 170, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(212,163,115,.16)";
  ctx.beginPath();
  ctx.arc(90, 930, 200, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#8B7E70";
  ctx.font = '500 16px "Microsoft YaHei UI", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("MOREAD · 阅读卡片", W / 2, 76);
  const cx = W / 2 - 110;
  const cy = 122;
  const grad = ctx.createLinearGradient(cx, cy, cx + 220, cy + 300);
  grad.addColorStop(0, pal.c1);
  grad.addColorStop(1, pal.c2);
  ctx.save();
  rr(cx, cy, 220, 300, 16);
  ctx.clip();
  ctx.fillStyle = grad;
  ctx.fillRect(cx, cy, 220, 300);
  ctx.fillStyle = pal.ink;
  ctx.font = '600 26px "Microsoft YaHei UI", sans-serif';
  const lines = [];
  let line = "";
  for (const ch of String(book.title || "未命名")) {
    if (ctx.measureText(line + ch).width > 168 || line.length >= 9) {
      lines.push(line);
      line = ch;
    } else line += ch;
    if (lines.length >= 3) break;
  }
  if (line && lines.length < 3) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, W / 2, cy + 132 + i * 38));
  ctx.restore();
  ctx.fillStyle = "#3C3129";
  ctx.font = '600 36px "Songti SC", "SimSun", serif';
  ctx.fillText(String(book.title || "未命名").slice(0, 22), W / 2, 492);
  ctx.fillStyle = "#8B7E70";
  ctx.font = '400 18px "Microsoft YaHei UI", sans-serif';
  ctx.fillText(String(book.author || "佚名"), W / 2, 534);
  ctx.fillStyle = "#7C5B3E";
  ctx.font = '600 30px "Songti SC", "SimSun", serif';
  ctx.fillText("读到了书籍尽头", W / 2, 638);
  const rows = [
    ["阅读时长", fmtCardDuration(sec)],
    ["开始时间", fmtCardDate(firstAt)],
    ["最后阅读", fmtCardDate(lastAt)],
  ];
  ctx.textAlign = "left";
  rows.forEach(([label, value], i) => {
    const y = 728 + i * 62;
    ctx.strokeStyle = "rgba(92,64,51,.18)";
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(140, y - 22);
    ctx.lineTo(W - 140, y - 22);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#8B7E70";
    ctx.font = '400 18px "Microsoft YaHei UI", sans-serif';
    ctx.fillText(label, 140, y + 8);
    ctx.textAlign = "right";
    ctx.fillStyle = "#3C3129";
    ctx.font = '500 18px "Microsoft YaHei UI", sans-serif';
    ctx.fillText(value, W - 140, y + 8);
    ctx.textAlign = "left";
  });
  ctx.textAlign = "center";
  ctx.fillStyle = "#B0A395";
  ctx.font = '400 14px "Microsoft YaHei UI", sans-serif';
  ctx.fillText("墨悦 MoRead", W / 2, 988);
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("生成图片失败"))), "image/png"));
  if (!blob) return;
  let copied = false;
  if (navigator.clipboard?.write && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      copied = true;
    } catch {}
  }
  if (!copied) {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await invoke("copy_png_to_clipboard", { png: Array.from(bytes) });
      copied = true;
    } catch {}
  }
  if (copied) toast("阅读卡片图片已复制，可直接粘贴分享", "ok", 2600);
  else {
    downloadBlob(blob, `《${book.title}》阅读卡片.png`);
    toast("已保存阅读卡片图片", "ok", 2600);
  }
}

export async function loadChapter(index, opts = {}) {
  if (!state.book) return;
  const target = Math.max(0, Math.min((state.book.chapterCount || 1) - 1, index));
  const token = (state.chapterToken = (state.chapterToken || 0) + 1);
  try {
    const data = await invoke("get_chapter", { id: state.book.id, index: target });
    if (token !== state.chapterToken) return;
    state.chapter = data;
    state.chapterIndex = data.index;
    state.chapterCount = data.chapterCount;
    state.book.chapterCount = data.chapterCount;
    state.page = 0;
    state.pages = 1;
    bus.emit("reader:chapter", {
      index: data.index,
      title: data.title || "",
      count: data.chapterCount,
      bookId: state.book.id,
    });

    const chapter = document.getElementById("chapter");
    if (!chapter) return;
    const prevIdx = window.__mrLastChapterIdx;
    const chDir = prevIdx == null || data.index === prevIdx ? 0 : (data.index > prevIdx ? 1 : -1);
    window.__mrLastChapterIdx = data.index;
    chapter.classList.remove("chapter-enter", "chapter-next", "chapter-prev");
    // 切章时先关掉 transform 过渡，避免从上一章很远的页偏移“飞”回 0。
    chapter.style.transition = "none";
    const rawTitle = data.title || "";
    const label = data.label || `CHAPTER ${String(data.index + 1).padStart(2, "0")}`;
    // 抬头已经写“第一章”，标题里再重复一遍就只保留后半句
    let heading = rawTitle;
    if (data.label && rawTitle.startsWith(data.label)) {
      const rest = rawTitle.slice(data.label.length).replace(/^[\s·、,.，:：\-—]+/, "");
      if (rest) heading = rest;
    }
    chapter.innerHTML = `<header class="chapter-head">
        ${data.volume ? `<div class="ch-vol">${escapeHtml(data.volume)}</div>` : ""}
        <span class="ch-kicker">${escapeHtml(label)}</span>
        <h1>${escapeHtml(heading)}</h1>
        <div class="ch-orn"><i></i></div>
      </header>
      <div class="chapter-body" id="chapterBody">${stripDuplicateHeading(data.html, data.title)}</div>`;
    chapter.style.transform = "translateX(0)";
    void chapter.offsetWidth;
    chapter.classList.add("chapter-enter");
    if (chDir > 0) chapter.classList.add("chapter-next");
    else if (chDir < 0) chapter.classList.add("chapter-prev");
    window.setTimeout(() => chapter.classList.remove("chapter-enter", "chapter-next", "chapter-prev"), 380);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        chapter.style.transition = "";
      })
    );

    const bodyEl = document.getElementById("chapterBody");
    const firstP = bodyEl?.querySelector("p");
    if (bodyEl && firstP && firstP.textContent.trim().length < 90) {
      bodyEl.classList.add("no-drop");
    }
    if (bodyEl) {
      bodyEl.classList.remove("verse");
    }

    const book = state.book;
    if (state.settings.showEndCard !== false && data.index >= (data.chapterCount || 1) - 1) {
      chapter.insertAdjacentHTML("beforeend", endCardHtml(book));
      chapter.querySelector("#shareEndCard")?.addEventListener("click", shareEndCard);
    }
    document.getElementById("rtChapter").textContent = `${label} · ${heading}`;
    applyChapterOptions(bodyEl);
    applyHighlights();
    layoutDebounced.cancel?.();

    const vp = document.getElementById("readerViewport");
    const ratio = Math.max(0, Math.min(1, opts.scroll ?? 0));
    const c = readerCfg();
    requestAnimationFrame(() => {
      layoutVerticalText();
      const memorial = document.getElementById("reader")?.dataset.mode === "memorial";
      if (memorial) {
        layoutMemorial(ratio);
      } else if (c.writingMode === "vertical") {
        if (vp) {
          vp.scrollTop = 0;
          vp.scrollLeft = 0;
          const max = vp.scrollWidth - vp.clientWidth;
          // vertical-rl 的正文从最右侧开始，ratio 0 对应 scrollLeft=max。
          vp.scrollLeft = Math.max(0, max * (1 - ratio));
        }
      } else if (c.pageMode === "paged") {
        layoutPaged(ratio);
      } else if (vp) {
        vp.scrollTop = 0;
        const max = vp.scrollHeight - vp.clientHeight;
        vp.scrollTop = Math.max(0, max * ratio);
        document.getElementById("readerTop")?.classList.toggle("scrolled", vp.scrollTop > 6);
      }
      paintProgress();
      if (opts.query) highlightQuery(opts.query);
      chapter.querySelectorAll("img").forEach((img) =>
        img.addEventListener("load", () => {
          if (readerCfg().pageMode === "memorial") layoutMemorial(computeRatio());
          else if (readerCfg().pageMode === "paged" && readerCfg().writingMode !== "vertical") layoutPaged(0.4);
        })
      );
    });

    doSaveProgress();
    prefetch(target + 1);
    prefetch(target - 1);
  } catch (e) {
    toast(String(e?.message || e), "err", 5000);
  }
}

const prefetchCache = new Map();
async function prefetch(i) {
  if (!state.book || i < 0 || i >= state.chapterCount) return;
  const key = `${state.book.id}:${i}`;
  if (prefetchCache.has(key)) return;
  try {
    const data = await invoke("get_chapter", { id: state.book.id, index: i });
    prefetchCache.set(key, data);
    if (prefetchCache.size > 6) prefetchCache.delete(prefetchCache.keys().next().value);
  } catch {}
}

export function turn(dir) {
  if (!state.chapter) return;
  const total = state.chapterCount || 1;
  const c = readerCfg();
  if (document.getElementById("reader")?.dataset.mode === "memorial" || c.pageMode === "memorial") {
    const vp = document.getElementById("readerViewport");
    if (!vp) return;
    const step = Math.max(240, vp.clientWidth * 0.92);
    const max = vp.scrollWidth - vp.clientWidth;
    const atEnd = vp.scrollLeft <= 24;
    const atStart = vp.scrollLeft >= max - 24;
    const forward = dir > 0;
    if (forward && atEnd) {
      if (state.chapterIndex < total - 1) return loadChapter(state.chapterIndex + 1, { scroll: 0 });
      return toast("全书读完，去写点什么吧", "", 2200);
    }
    if (!forward && atStart) {
      if (state.chapterIndex > 0) return loadChapter(state.chapterIndex - 1, { scroll: 1 });
      return;
    }
    vp.scrollBy({ left: forward ? -step : step, behavior: "smooth" });
    return;
  }
  if (c.writingMode === "vertical") {
    const vp = document.getElementById("readerViewport");
    if (!vp) return;
    const step = Math.max(160, vp.clientWidth * 0.88);
    const max = vp.scrollWidth - vp.clientWidth;
    const atEnd = vp.scrollLeft <= 24;
    const atStart = vp.scrollLeft >= max - 24;
    const forward = dir > 0;
    if (forward && atEnd) {
      if (state.chapterIndex < total - 1) return loadChapter(state.chapterIndex + 1, { scroll: 0 });
      return toast("全书读完，去写点什么吧", "", 2200);
    }
    if (!forward && atStart) {
      if (state.chapterIndex > 0) return loadChapter(state.chapterIndex - 1, { scroll: 1 });
      return;
    }
    vp.scrollBy({ left: forward ? -step : step, behavior: "smooth" });
    return;
  }
  if (c.pageMode === "paged") {
    const pages = Math.max(1, state.pages || 1);
    if (dir > 0) {
      if ((state.page || 0) < pages - 1) return goPage((state.page || 0) + 1);
      if (state.chapterIndex < total - 1) return loadChapter(state.chapterIndex + 1, { scroll: 0 });
      return toast("已经是最后一页", "", 1600);
    }
    if ((state.page || 0) > 0) return goPage((state.page || 0) - 1);
    if (state.chapterIndex > 0) return loadChapter(state.chapterIndex - 1, { scroll: 1 });
    return toast("已经是第一页", "", 1600);
  }
  const vp = document.getElementById("readerViewport");
  if (!vp) return;
  const atBottom = vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 36;
  const atTop = vp.scrollTop <= 6;
  if (dir > 0 && atBottom) {
    if (state.chapterIndex < total - 1) return loadChapter(state.chapterIndex + 1, { scroll: 0 });
    return toast("全书读完，去写点什么吧", "", 2200);
  }
  if (dir < 0 && atTop) {
    if (state.chapterIndex > 0) return loadChapter(state.chapterIndex - 1, { scroll: 1 });
    return;
  }
  vp.scrollBy({ top: dir * vp.clientHeight * 0.86, behavior: "smooth" });
}

/* -------------------------------- paged layout --------------------------- */

function goPage(n) {
  const pages = Math.max(1, state.pages || 1);
  const page = Math.max(0, Math.min(pages - 1, n));
  state.page = page;
  const vp = document.getElementById("readerViewport");
  if (vp && vp.scrollLeft) vp.scrollLeft = 0;
  const chapter = document.getElementById("chapter");
  if (chapter) chapter.style.transform = `translateX(${-page * (state.pageW + state.pageGap)}px)`;
  paintProgress();
}

function layoutPaged(keepRatio = 0) {
  const c = readerCfg();
  if (c.pageMode !== "paged" || c.writingMode === "vertical" || !state.book) return;
  const reader = document.getElementById("reader");
  const vp = document.getElementById("readerViewport");
  const chapter = document.getElementById("chapter");
  const pageWindow = document.querySelector(".page-window");
  if (!reader || !vp || !chapter || !pageWindow) return;
  if (vp.scrollLeft) vp.scrollLeft = 0;
  if (vp.scrollTop) vp.scrollTop = 0;
  const oldPages = Math.max(1, state.pages || 1);
  // 最大化/全屏改变的是版心宽度，不是阅读位置；不再因为宽度跳变把页码重置到 0。
  const oldRatio = Math.max(0, Math.min(1, keepRatio || (oldPages > 1 ? (state.page || 0) / (oldPages - 1) : 0)));
  lastLayoutWidth = vp.clientWidth;

  // 页边距必须真实收窄版心：先按边距算出可用宽度，再受可读上限约束。
  const margin = Math.max(12, Number(c.margin) || 56);
  const cols = vp.clientWidth < 560 ? 1 : Math.max(1, Math.min(2, c.columns || 1));
  // 版心宽度直接吃满“窗口 - 页边距”，只保留一个可读上限；
  // 这样最大化/全屏后拖动页边距仍然每一档都有可见变化。
  const pageCap = cols === 2 ? 1500 : 1180;
  const pageW = Math.max(240, Math.min(pageCap, vp.clientWidth - margin * 2));
  const gap = cols === 2 ? Math.max(34, Math.round(pageW * 0.055)) : Math.max(34, Math.round(pageW * 0.06));
  const padTop = document.getElementById("app")?.classList.contains("immersive") ? 88 : 30;
  const padBottom = 46;
  const pageH = Math.max(260, vp.clientHeight - padTop - padBottom);
  state.pageW = pageW;
  state.pageGap = gap;
  state.pageH = pageH;
  reader.style.setProperty("--page-w", `${pageW}px`);
  reader.style.setProperty("--page-gap", `${gap}px`);
  reader.style.setProperty("--col-w", cols === 2 ? `${Math.floor((pageW - gap) / 2)}px` : `${pageW}px`);
  reader.dataset.columns = String(cols);
  // 页面窗口就是一张“纸”，宽高都跟版心一致，章内分栏不会再溢出到纸外。
  pageWindow.style.width = `${pageW}px`;
  pageWindow.style.height = `${pageH}px`;
  pageWindow.style.margin = `${padTop}px auto 0`;
  chapter.style.width = `${pageW}px`;
  chapter.style.height = `${pageH}px`;
  chapter.style.margin = "0";
  chapter.style.columnGap = `${gap}px`;
  chapter.style.columnWidth = reader.style.getPropertyValue("--col-w");
  const total = chapter.scrollWidth;
  state.pages = Math.max(1, Math.ceil((total + gap - 1) / (pageW + gap)));
  // 窗口尺寸变化时不要做翻页位移动画，否则会看到整页横向“糊过去”。
  const prevTransition = chapter.style.transition;
  chapter.style.transition = "none";
  goPage(Math.round(oldRatio * (state.pages - 1)));
  requestAnimationFrame(() => {
    chapter.style.transition = prevTransition || "";
  });
}

/* ------------------------------- memorial -------------------------------- */
// 奏折：正文按“段”拆成一张张竖排的纸，段落之间横向排开。
// 方向与古籍一致：标题在最右，向左依次读下去；滚轮向左翻下一张、向右翻上一张。
function layoutMemorial(keepRatio = 0) {
  const reader = document.getElementById("reader");
  if (reader?.dataset.mode !== "memorial" || !state.book) return;
  const vp = document.getElementById("readerViewport");
  const chapter = document.getElementById("chapter");
  const pageWindow = document.querySelector(".page-window");
  if (!reader || !vp || !chapter || !pageWindow) return;
  const ratio = Math.max(0, Math.min(1, keepRatio));
  vp.scrollTop = 0;
  const padTop = document.getElementById("app")?.classList.contains("immersive") ? 74 : 22;
  const padBottom = 52;
  const pageH = Math.max(260, vp.clientHeight - padTop - padBottom);
  const sheet = Math.max(300, Math.min(560, Math.round(vp.clientWidth * 0.78)));
  reader.style.setProperty("--sheet-w", `${sheet}px`);
  reader.dataset.columns = "1";
  // 纸卷是一条连续的横轴，页窗口本身不再限制宽度。
  pageWindow.style.width = "max-content";
  pageWindow.style.height = `${pageH}px`;
  pageWindow.style.margin = `${padTop}px 0 24px`;
  chapter.style.width = "max-content";
  chapter.style.height = `${pageH}px`;
  chapter.style.margin = "0";
  chapter.style.columnWidth = "auto";
  chapter.style.columnGap = "0";
  chapter.style.transform = "none";
  chapter.style.transition = "none";
  chapter.style.display = "flex";
  chapter.style.flexDirection = "row-reverse";
  const body = chapter.querySelector(".chapter-body");
  if (body) {
    body.style.display = "flex";
    body.style.flexDirection = "row-reverse";
    body.style.height = "100%";
    body.style.width = "max-content";
    body.style.columnWidth = "auto";
    body.style.columnGap = "0";
    body.style.alignItems = "stretch";
    // EPUB 常把整章包在 <section> 里。奏折要按段分列，先把这个单层壳拆掉，
    // 让每个 p 成为横向纸卷的直接子项；切章重绘后会恢复原始结构。
    const only = body.children.length === 1 ? body.firstElementChild : null;
    if (only && only.matches("section, div") && only.querySelector("p, blockquote, h1, h2, h3, h4, h5, h6")) {
      while (only.firstChild) body.insertBefore(only.firstChild, only);
      only.remove();
    }
  }
  // 空段落（卷首留白、分隔）不占一张纸。EPUB 常把正文包在 <section> 里，
  // 所以按“叶子块”取段落，而不是只取 .chapter-body 的直接子元素。
  let blocks = [...chapter.querySelectorAll(".chapter-body p, .chapter-body blockquote, .chapter-body h1, .chapter-body h2, .chapter-body h3, .chapter-body h4, .chapter-body h5, .chapter-body h6, .chapter-body figure, .chapter-body pre")];
  if (!blocks.length) blocks = [...chapter.querySelectorAll(".chapter-body > div, .chapter-body > section")];
  else blocks = blocks.filter((b) => !b.querySelector("p, blockquote, h1, h2, h3, h4, h5, h6, figure, pre"));
  const cs = getComputedStyle(chapter);
  const fs = parseFloat(cs.fontSize) || 19;
  const lh = parseFloat(cs.lineHeight) || fs * 1.9;
  const usable = Math.max(120, pageH - 52);
  const perCol = Math.max(6, Math.floor(usable / Math.max(1, lh)) - 1);
  blocks.forEach((p) => {
    if (!p.textContent.trim() && !p.querySelector("img")) {
      p.style.display = "none";
      return;
    }
    p.style.display = "";
    p.style.flex = "0 0 auto";
    p.style.height = "100%";
    p.style.writingMode = "vertical-rl";
    p.style.textOrientation = "mixed";
    p.style.padding = "20px 2px 16px";
    if (p.querySelector("img") && !p.textContent.trim()) {
      p.style.width = `${Math.min(520, Math.round(vp.clientWidth * 0.7))}px`;
    } else {
      const chars = p.textContent.replace(/\s+/g, "").length + 2;
      const cols = Math.max(1, Math.min(90, Math.ceil(chars / perCol)));
      p.style.width = `${Math.ceil(cols * Math.max(1, lh) + 6)}px`;
    }
  });
  const total = Math.max(chapter.scrollWidth, vp.clientWidth);
  const max = Math.max(0, total - vp.clientWidth);
  state.memorialPages = Math.max(1, Math.ceil(total / sheet));
  vp.scrollLeft = max * (1 - ratio);
  paintProgress();
}

const layoutDebounced = debounce(() => {
  readerTop = document.getElementById("reader")?.getBoundingClientRect().top || 0;
  const c = readerCfg();
  if (document.getElementById("reader")?.dataset.mode === "memorial") {
    layoutMemorial(computeRatio());
    return;
  }
  if (c.writingMode === "vertical") {
    rerenderChapterBody();
    return;
  }
  const ratio = computeRatio();
  layoutPaged(ratio);
}, 180);

/* -------------------------------- selection ------------------------------ */

function hideSelection() {
  document.querySelectorAll(".sel-pop").forEach((n) => n.remove());
  selection = null;
  selectionActive = false;
}

function textOffsetIn(root, node, offset) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let n;
  while ((n = walker.nextNode())) {
    if (n === node) return total + offset;
    total += n.nodeValue.length;
  }
  return total;
}

/** 把跨段选区按块级元素拆成自然段，避免 quote 卡片把两段粘成一段。 */
function paragraphsFromRange(range, body) {
  const blockOf = (node) => {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return el?.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, div") || null;
  };
  const startBlock = blockOf(range.startContainer);
  const endBlock = blockOf(range.endContainer);
  // 绝大多数划线只在同一段内：直接取选区文本，避免为一次划词遍历整章文本节点。
  if (startBlock && startBlock === endBlock) {
    const text = range.toString().replace(/[ \t\r\n]+/g, " ").trim();
    return text ? [text] : [];
  }
  const rows = [];
  let current = null;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (!range.intersectsNode(node)) continue;
    let start = 0;
    let end = node.nodeValue.length;
    if (node === range.startContainer) start = range.startOffset;
    if (node === range.endContainer) end = range.endOffset;
    if (start >= end) continue;
    const block =
      node.parentElement?.closest("p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, div") || body;
    if (!current || current.block !== block) {
      current = { block, text: "" };
      rows.push(current);
    }
    current.text += node.nodeValue.slice(start, end);
  }
  return rows
    .map((row) => row.text.replace(/[ \t\r\n]+/g, " ").trim())
    .filter(Boolean);
}

function onSelectionMouseUp(e) {
  if (!state.book || state.view !== "reader") return;
  if (e.target.closest?.(".sel-pop")) return;
  setTimeout(() => {
    if (state.view !== "reader") return;
    const sel = window.getSelection();
    const body = document.getElementById("chapterBody");
    if (!sel || sel.isCollapsed || !body) return hideSelection();
    let range = sel.getRangeAt(0);
    if (!body.contains(range.commonAncestorContainer)) return hideSelection();
    // v1.17-1227：选中文字时自动扩展到所在整段（跨段时覆盖首段开头到末段结尾）
    try {
      const blkSel = "p, blockquote, li, h2, h3, h4, h5, h6";
      const sEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      const eEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
      const sb = sEl && sEl.closest(blkSel), eb = eEl && eEl.closest(blkSel);
      if (sb && eb && body.contains(sb) && body.contains(eb) && !sb.classList.contains("ch-head") && !eb.classList.contains("ch-head")) {
        const nr = document.createRange();
        nr.setStart(sb, 0);
        nr.setEnd(eb, eb.childNodes.length);
        sel.removeAllRanges();
        sel.addRange(nr);
        range = nr;
      }
    } catch {}
    const rawFull = sel.toString();
    const rawText = rawFull.trim();
    if (!rawText) return hideSelection();
    const paragraphs = paragraphsFromRange(range, body);
    const text = paragraphs.length ? paragraphs.join("\n\n") : rawText;
    const start = textOffsetIn(body, range.startContainer, range.startOffset);
    const end = start + rawFull.length;
    const rect = range.getBoundingClientRect();
    if (!rect || !rect.width) return;
    showSelection(rect, text);
    selectionActive = true;
    selection = { start, end, text, rect };
    state.lastSelection = text.slice(0, 2000);
    bus.emit("reader:selection", { text: state.lastSelection, chapterIndex: state.chapterIndex || 0 });
  }, 12);
}

function showSelection(rect, text) {
  hideSelection();
  const pop = document.createElement("div");
  pop.className = "sel-pop";
  pop.innerHTML = `
    ${HL_COLORS.map(
      ([c, name]) => `<button data-color="${c}" title="${name}"><span class="dot" style="background:${c}"></span></button>`
    ).join("")}
    <i class="sep"></i>
    <button data-note="1" title="高亮并写笔记">${icon("note")}</button>
    <button data-copy="1" title="复制摘录">${icon("copy")}</button>
    <button data-quote="1" title="生成引用卡片">${icon("quote")}</button>
    <button data-ai="1" title="问 AI">${icon("sparkle")}</button>
    <button data-cancel="1" title="取消">${icon("close")}</button>`;
  document.body.appendChild(pop);
  const w = pop.offsetWidth;
  let left = rect.left + rect.width / 2 - w / 2;
  left = Math.max(10, Math.min(window.innerWidth - w - 10, left));
  let top = rect.top - pop.offsetHeight - 10;
  if (top < 50) top = rect.bottom + 12;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.style.setProperty("--arrow-x", `${Math.min(w - 18, Math.max(18, rect.left + rect.width / 2 - left))}px`);
  pop.addEventListener("mousedown", (e) => e.preventDefault());
  pop.addEventListener("click", async (e) => {
    const color = e.target.closest("[data-color]")?.dataset.color;
    const note = e.target.closest("[data-note]");
    const copy = e.target.closest("[data-copy]");
    const quote = e.target.closest("[data-quote]");
    const ai = e.target.closest("[data-ai]");
    const cancel = e.target.closest("[data-cancel]");
    if (cancel) return hideSelection();
    if (copy) {
      try {
        await navigator.clipboard.writeText(text);
        toast("摘录已复制", "ok", 1600);
      } catch {}
      return hideSelection();
    }
    if (quote) {
      showQuoteCard(text);
      return hideSelection();
    }
    if (ai) {
      const rect = selection?.rect || null;
      openAiBubble({ text, rect });
      return hideSelection();
    }
    if (!selection) return;
    if (color) {
      await addHighlight(selection, color, "");
      hideSelection();
      window.getSelection()?.removeAllRanges();
    }
    if (note) {
      const noteText = await promptDialog({
        title: "写一条笔记",
        message: "这条笔记会钉在这段文字上。",
        placeholder: "此刻的想法…",
      });
      if (noteText === null) return;
      await addHighlight(selection, "#F4D58B", noteText);
      hideSelection();
      window.getSelection()?.removeAllRanges();
    }
  });
}

const QUOTE_STYLE_META = {
  retro: {
    bg1: "#f7ecd4",
    bg2: "#ead7b4",
    color: "#3b2b1e",
    muted: "#7a5a42",
    mark: "#9c4a32",
    rule: "rgba(120,80,40,.32)",
    border: "#c9a97a",
    radius: 6,
    body: 31,
    line: 2,
  },
  minimal: {
    bg1: "#ffffff",
    bg2: "#ffffff",
    color: "#1d1e20",
    muted: "#77736c",
    mark: "#b7aa96",
    rule: "rgba(30,30,30,.14)",
    border: "#e6e2dc",
    radius: 3,
    body: 31,
    line: 2.02,
  },
  neu: {
    bg1: "#e9eef4",
    bg2: "#e9eef4",
    color: "#2a3442",
    muted: "#687586",
    mark: "#71839a",
    rule: "rgba(58,74,94,.13)",
    border: "#ffffff",
    radius: 34,
    body: 31,
    line: 1.98,
  },
  modern: {
    bg1: "#172554",
    bg2: "#2b5c8a",
    bg3: "#4e8a9a",
    color: "#f7fbff",
    muted: "rgba(247,251,255,.72)",
    mark: "#9ed8e4",
    rule: "rgba(255,255,255,.26)",
    border: "rgba(255,255,255,.12)",
    radius: 30,
    body: 32,
    line: 1.92,
  },
  ink: {
    bg1: "#f4efe3",
    bg2: "#e8dfcb",
    color: "#29251f",
    muted: "#6d6154",
    mark: "#a33a2b",
    rule: "rgba(70,48,34,.22)",
    border: "#d7c7ac",
    radius: 9,
    body: 31,
    line: 2,
  },
};

function canvasRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth) {
  const out = [];
  let line = "";
  for (const ch of String(text || "")) {
    if (ch === "\n") {
      if (line) out.push(line);
      line = "";
      continue;
    }
    const next = line + ch;
    if (line && ctx.measureText(next).width > maxWidth) {
      out.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

function fitCanvasText(ctx, text, maxWidth) {
  const src = String(text || "");
  if (ctx.measureText(src).width <= maxWidth) return src;
  let out = "";
  for (const ch of src) {
    if (ctx.measureText(`${out}${ch}…`).width > maxWidth) break;
    out += ch;
  }
  return `${out}…`;
}

async function renderQuotePng({ title, author, lines, style, fontFamily }) {
  const meta = QUOTE_STYLE_META[style] || QUOTE_STYLE_META.retro;
  const W = 860;
  const pad = 68;
  const bodySize = meta.body;
  const bodyLine = Math.round(bodySize * meta.line);
  const measure = document.createElement("canvas").getContext("2d");
  const family = fontFamily || '"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, serif';
  measure.font = `${bodySize}px ${family}`;
  const blocks = (lines.length ? lines : [" "]).map((p) => wrapCanvasText(measure, p, W - pad * 2));
  const bodyHeight =
    blocks.reduce((n, block) => n + Math.max(1, block.length) * bodyLine, 0) + Math.max(0, blocks.length - 1) * 14;
  const markArea = 122;
  const metaGap = 48;
  const metaHeight = 34;
  const ruleGap = 28;
  const bottom = 58;
  const maxHeight = 12000;
  let height = Math.max(640, pad + markArea + bodyHeight + metaGap + metaHeight + ruleGap + bottom);
  if (height > maxHeight) {
    const maxBody = maxHeight - (pad + markArea + metaGap + metaHeight + ruleGap + bottom);
    const kept = [];
    let used = 0;
    for (const block of blocks) {
      const cost = Math.max(1, block.length) * bodyLine + (kept.length ? 14 : 0);
      if (used + cost > maxBody) break;
      kept.push(block);
      used = cost + used;
    }
    if (kept.length) {
      const last = kept[kept.length - 1];
      if (last.length) last[last.length - 1] = `${last[last.length - 1].replace(/…$/, "")}…`;
    } else {
      kept.push(["…"]);
      used = bodyLine;
    }
    height = maxHeight;
  }

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.textBaseline = "top";

  if (style === "neu") {
    ctx.save();
    ctx.shadowColor = "rgba(155,171,192,.62)";
    ctx.shadowBlur = 36;
    ctx.shadowOffsetX = 13;
    ctx.shadowOffsetY = 15;
    canvasRoundRect(ctx, 1, 1, W - 2, height - 2, meta.radius);
    ctx.fillStyle = meta.bg1;
    ctx.fill();
    ctx.restore();
  } else if (style === "modern") {
    const g = ctx.createLinearGradient(0, 0, W, height);
    g.addColorStop(0, meta.bg1);
    g.addColorStop(0.58, meta.bg2);
    g.addColorStop(1, meta.bg3);
    canvasRoundRect(ctx, 0, 0, W, height, meta.radius);
    ctx.fillStyle = g;
    ctx.fill();
  } else {
    const g = ctx.createLinearGradient(0, 0, W, height);
    g.addColorStop(0, meta.bg1);
    g.addColorStop(1, meta.bg2);
    canvasRoundRect(ctx, 0.5, 0.5, W - 1, height - 1, meta.radius);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = meta.border;
    ctx.lineWidth = style === "minimal" ? 1.4 : 2;
    ctx.stroke();
  }
  if (style === "retro") {
    canvasRoundRect(ctx, 12, 12, W - 24, height - 24, 3);
    ctx.strokeStyle = "rgba(120,80,40,.18)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  if (style === "ink") {
    ctx.save();
    canvasRoundRect(ctx, 0.5, 0.5, W - 1, height - 1, meta.radius);
    ctx.clip();
    ctx.fillStyle = "#a33a2b";
    ctx.fillRect(0, 0, 10, height);
    ctx.restore();
  }
  if (style === "neu") {
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = 1.5;
    canvasRoundRect(ctx, 1, 1, W - 2, height - 2, meta.radius);
    ctx.stroke();
  }

  ctx.font = `112px Georgia, "Times New Roman", serif`;
  ctx.fillStyle = meta.mark;
  ctx.globalAlpha = style === "minimal" ? 0.55 : 0.68;
  ctx.fillText("“", pad - 4, pad - 2);
  ctx.globalAlpha = 1;

  ctx.font = `${bodySize}px ${family}`;
  ctx.fillStyle = meta.color;
  let y = pad + markArea;
  blocks.forEach((block, bi) => {
    block.forEach((line) => {
      ctx.fillText(line, pad, y);
      y += bodyLine;
    });
    if (bi < blocks.length - 1) y += 14;
  });

  const metaTop = pad + markArea + bodyHeight + metaGap;
  ctx.font = `600 28px ${family}`;
  ctx.fillStyle = meta.color;
  const titleText = fitCanvasText(ctx, title || "未命名", W - pad * 2 - 260);
  ctx.fillText(titleText, pad, metaTop);
  const titleWidth = ctx.measureText(titleText).width;
  ctx.font = `21px ${family}`;
  ctx.fillStyle = meta.muted;
  const authorText = fitCanvasText(ctx, author || "佚名", W - pad * 2 - titleWidth - 18);
  ctx.fillText(authorText, pad + titleWidth + 14, metaTop + 5);

  const ruleTop = metaTop + metaHeight + ruleGap;
  ctx.beginPath();
  ctx.strokeStyle = meta.rule;
  ctx.lineWidth = 1.4;
  if (style === "retro" || style === "ink") ctx.setLineDash([8, 7]);
  ctx.moveTo(pad, ruleTop);
  ctx.lineTo(W - pad, ruleTop);
  ctx.stroke();
  ctx.setLineDash([]);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("生成图片失败"))), "image/png");
  });
}

function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}


function showQuoteCard(text) {
  const book = state.book;
  if (!book) return;
  const chapter = state.chapter?.title || "";
  const title = book.title || "未命名";
  const author = book.author || "佚名";
  const paragraphs = String(text)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const lines = paragraphs.length ? paragraphs : [String(text).trim()].filter(Boolean);
  const plain = `「${lines.join("\n\n")}」\n—— 《${title}》 · ${author}${chapter ? `《${chapter}》` : ""}`;
  const esc = escapeHtml;
  const layer = document.createElement("div");
  layer.className = "quote-layer";
  layer.innerHTML = `<div class="quote-scrim"></div>
    <div class="quote-wrap" role="dialog" aria-label="引用卡片">
      <div class="quote-toolbar">
        <div><b>引用卡片</b><small>选一种样式，复制为图片后可直接粘贴到聊天或文档</small></div>
        <button class="icon-btn" data-qclose="1" aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="quote-stage">
        <div class="quote-card qs-retro" id="quoteCard" data-qstyle="retro">
          <div class="qc-mark">“</div>
          <div class="qc-text">${lines.map((p) => `<p>${esc(p)}</p>`).join("")}</div>
          <div class="qc-meta"><span>${esc(title)}</span><em>${esc(author)}</em>${chapter ? `<small>${esc(chapter)}</small>` : ""}</div>
          <div class="qc-rule"></div>
        </div>
      </div>
      <div class="quote-controls">
        <div class="seg quote-styles">
          <button data-qstyle="neu">新拟态</button>
          <button data-qstyle="minimal">极简</button>
          <button data-qstyle="retro" class="active">复古</button>
          <button data-qstyle="modern">现代</button>
          <button data-qstyle="ink">墨韵</button>
        </div>
        <div class="quote-actions">
          <button class="btn" data-qcopy="plain">复制文字</button>
          <button class="btn" data-qcopy="pngfile">保存 PNG</button>
          <button class="btn primary" data-qcopy="png">${icon("copy")}复制卡片图片</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(layer);
  const card = layer.querySelector("#quoteCard");
  let currentStyle = "retro";
  layer.querySelectorAll("[data-qstyle]").forEach((btn) =>
    btn.addEventListener("click", () => {
      layer.querySelectorAll("[data-qstyle]").forEach((b) => b.classList.toggle("active", b === btn));
      currentStyle = btn.dataset.qstyle;
      card.className = `quote-card qs-${currentStyle}`;
      card.dataset.qstyle = currentStyle;
    })
  );

  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    layer.remove();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener("keydown", onKey, true);
  layer.querySelector("[data-qclose]").addEventListener("click", close);
  layer.querySelector(".quote-scrim").addEventListener("click", close);

  const makePng = async () => {
    await document.fonts.ready.catch(() => {});
    return renderQuotePng({
      title,
      author,
      lines,
      style: currentStyle,
      fontFamily: getComputedStyle(card).fontFamily,
    });
  };
  const safeName = `《${title}》引用卡片.png`.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80);

  layer.querySelector('[data-qcopy="plain"]').addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(plain);
      toast("引文已复制", "ok", 1600);
    } catch {
      toast("复制失败，请手动选择文字", "err");
    }
  });

  layer.querySelector('[data-qcopy="pngfile"]').addEventListener("click", async () => {
    const btn = layer.querySelector('[data-qcopy="pngfile"]');
    btn.disabled = true;
    try {
      const blob = await makePng();
      downloadBlob(blob, safeName);
      toast("PNG 已保存", "ok", 1800);
    } catch (e) {
      toast(`生成图片失败：${e?.message || e}`, "err", 3600);
    } finally {
      btn.disabled = false;
    }
  });

  layer.querySelector('[data-qcopy="png"]').addEventListener("click", async () => {
    const btn = layer.querySelector('[data-qcopy="png"]');
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "正在生成…";
    try {
      const blob = await makePng();
      let copied = false;
      if (navigator.clipboard?.write && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          copied = true;
        } catch (e) {
          console.warn("clipboard image failed", e);
        }
      }
      if (!copied) {
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          await invoke("copy_png_to_clipboard", { png: Array.from(bytes) });
          copied = true;
        } catch (e) {
          console.warn("native clipboard image failed", e);
        }
      }
      if (copied) {
        toast("卡片图片已复制，可直接粘贴", "ok", 2400);
      } else {
        downloadBlob(blob, safeName);
        toast("系统不允许写入图片剪贴板，已保存 PNG", "", 3800);
      }
    } catch (e) {
      toast(`生成图片失败：${e?.message || e}`, "err", 3600);
    } finally {
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });
}


async function addHighlight(sel, color, note) {
  if (!state.book) return;
  try {
    const updated = await invoke("add_highlight", {
      id: state.book.id,
      chapter: state.chapterIndex,
      start: sel.start,
      end: sel.end,
      text: sel.text.slice(0, 1200),
      color,
      note: note || "",
    });
    state.book = updated;
    upsertBook(updated);
    wrapHighlight(sel.start, sel.end, color, note, updated.highlights[updated.highlights.length - 1]?.id);
    toast(note ? "已保存划线笔记" : "已划线", "ok", 1800);
  } catch (e) {
    toast(String(e), "err");
  }
}

function wrapHighlight(start, end, color, note, id) {
  const body = document.getElementById("chapterBody");
  if (!body) return;
  let pos = 0;
  const nodes = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  for (const node of nodes) {
    const len = node.nodeValue.length;
    const s = Math.max(start, pos);
    const e = Math.min(end, pos + len);
    if (s < e && !node.parentElement?.closest("mark.hl")) {
      const range = document.createRange();
      range.setStart(node, s - pos);
      range.setEnd(node, e - pos);
      const mark = document.createElement("mark");
      mark.className = `hl${note ? " note" : ""}`;
      mark.style.setProperty("--hl", color);
      if (id) mark.dataset.hid = id;
      try {
        range.surroundContents(mark);
      } catch {}
    }
    pos += len;
  }
}

function applyHighlights() {
  const body = document.getElementById("chapterBody");
  const hs = (state.book?.highlights || []).filter((h) => h.chapter === state.chapterIndex);
  for (const h of hs) {
    wrapHighlight(h.start, h.end, h.color, h.note, h.id);
  }
  body?.removeEventListener("click", onMarkClick);
  body?.addEventListener("click", onMarkClick);
}

function onMarkClick(e) {
  const mark = e.target.closest("mark.hl");
  if (!mark || !state.book) return;
  const h = state.book.highlights.find((x) => x.id === mark.dataset.hid);
  if (!h) return;
  modal({
    title: "划线",
    body: `<div style="margin-top:12px;font-family:var(--font-serif);font-size:13px;line-height:1.9;color:var(--ink-2);border-left:2px solid ${h.color};padding-left:12px">${escapeHtml(h.text)}</div>
      ${h.note ? `<p style="margin-top:12px">${escapeHtml(h.note)}</p>` : ""}
      <div class="hl-edit-colors" role="group" aria-label="划线颜色">
        ${HL_COLORS.map(
          ([c, name]) => `<button type="button" class="hl-color ${c.toLowerCase() === String(h.color).toLowerCase() ? "active" : ""}" data-hl-color="${c}" title="${name}"><i style="background:${c}"></i><span>${name}</span></button>`
        ).join("")}
      </div>
      <p class="hl-edit-tip">点颜色即时更换；解除划线会连同这段笔记一起移除。</p>`,
    actions: [
      { label: "关闭", value: "close" },
      { label: "解除划线", value: "delete", kind: "danger" },
      { label: "编辑笔记", value: "edit", kind: "primary" },
    ],
  }).then(async (action) => {
    if (action === "delete") {
      try {
        const updated = await invoke("remove_highlight", { id: state.book.id, highlightId: h.id });
        state.book = updated;
        upsertBook(updated);
        document.querySelectorAll(`mark[data-hid="${h.id}"]`).forEach((m) => {
          const t = document.createTextNode(m.textContent);
          m.replaceWith(t);
        });
        toast(h.note ? "已解除划线并移除笔记" : "已解除划线", "ok", 1600);
      } catch (err) {
        toast(String(err), "err");
      }
    } else if (action === "edit") {
      const note = await promptDialog({ title: "编辑笔记", value: h.note, placeholder: "此刻的想法…" });
      if (note === null) return;
      const updated = await invoke("update_highlight_note", {
        id: state.book.id,
        highlightId: h.id,
        note,
      });
      state.book = updated;
      upsertBook(updated);
      toast("笔记已更新", "ok", 1600);
    }
  });

  const overlay = document.getElementById("overlayRoot");
  overlay.querySelectorAll("[data-hl-color]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const color = btn.dataset.hlColor;
      const name = HL_COLORS.find(([c]) => c === color)?.[1] || "新颜色";
      try {
        const updated = await invoke("update_highlight_color", {
          id: state.book.id,
          highlightId: h.id,
          color,
        });
        state.book = updated;
        upsertBook(updated);
        document.querySelectorAll(`mark[data-hid="${h.id}"]`).forEach((m) => m.style.setProperty("--hl", color));
        overlay.querySelectorAll("[data-hl-color]").forEach((b) => b.classList.toggle("active", b === btn));
        toast(`已改为${name}`, "ok", 1400);
      } catch (err) {
        toast(String(err), "err");
      }
    })
  );
}

/* --------------------------------- search -------------------------------- */

function markQueryText(root, q) {
  if (!q) return null;
  const query = q.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue;
    const i = text.toLowerCase().indexOf(query);
    if (i >= 0) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + q.length);
      const mark = document.createElement("mark");
      mark.className = "search";
      try {
        range.surroundContents(mark);
        return mark;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function highlightQuery(q) {
  const body = document.getElementById("chapterBody");
  const mark = markQueryText(body, q);
  if (mark) setTimeout(() => mark.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
}

/* --------------------------------- panels -------------------------------- */

function openToc() {
  const b = state.book;
  if (!b) return;
  closeLayers();
  const titles = b.chapterTitles || [];
  const meta = (b.toc && b.toc.length === titles.length ? b.toc : titles.map((t) => ({ title: t, kind: "chapter" }))).map(
    (m, i) => ({ ...m, title: m.title || titles[i] || `第 ${i + 1} 节` })
  );
  const volCount = meta.filter((m) => m.kind === "volume").length;
  const bookmarks = new Set((b.bookmarks || []).map((x) => x.chapter));
  openLayer(`<div class="scrim"></div>
    <aside class="drawer left" id="tocDrawer">
      <div class="drawer-head">
        <div><h2>目录</h2><div class="sub">${escapeHtml(b.title)} · ${titles.length} 节${volCount ? ` · ${volCount} 卷` : ""}</div></div>
        <button class="icon-btn" data-close="1">${icon("close")}</button>
      </div>
      <div class="drawer-search"><input class="input" id="tocFilter" placeholder="筛选章节或卷" spellcheck="false"></div>
      <div class="drawer-body"><ol class="toc-list" id="tocList"></ol></div>
    </aside>`);
  const paint = (keyword = "") => {
    const k = keyword.trim().toLowerCase();
    const list = meta
      .map((m, i) => ({ ...m, i }))
      .filter((x) => !k || String(x.title).toLowerCase().includes(k));
    const el = document.getElementById("tocList");
    el.innerHTML = list.length
      ? list
          .map(({ title, i, kind, label }) => {
            const isVol = kind === "volume";
            return `<li class="${isVol ? "toc-vol-row" : ""}"><button class="toc-item ${isVol ? "volume" : ""} ${
              i === state.chapterIndex ? "active" : ""
            } ${bookmarks.has(i) ? "has-bm" : ""}" data-ch="${i}">
              <span class="toc-no">${isVol ? "卷" : String(i + 1).padStart(2, "0")}</span>
              <span class="toc-title">${escapeHtml(title)}</span>
              ${label && label !== title && !isVol ? `<span class="toc-label">${escapeHtml(label)}</span>` : ""}
              <i class="toc-mark"></i>
            </button></li>`;
          })
          .join("")
      : `<div class="note-empty">没有匹配的章节</div>`;
    el.querySelectorAll("[data-ch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.ch);
        closeLayers();
        loadChapter(i, { scroll: 0 });
      })
    );
    if (!keyword) {
      const active = el.querySelector(".toc-item.active");
      setTimeout(() => active?.scrollIntoView({ block: "center" }), 40);
    }
  };
  paint();
  document.getElementById("tocFilter").addEventListener("input", (e) => paint(e.target.value));
  document.querySelector("#tocDrawer [data-close]").addEventListener("click", closeLayers);
}

function openNotes(tab = "marks") {
  const b = state.book;
  if (!b) return;
  closeLayers();
  openLayer(`<div class="scrim"></div>
    <aside class="drawer right" id="notesDrawer">
      <div class="drawer-head">
        <div><h2>书签与笔记</h2><div class="sub">${escapeHtml(b.title)}</div></div>
        <button class="icon-btn" data-close="1">${icon("close")}</button>
      </div>
      <div class="notes-tabs">
        <button data-tab="marks" class="${tab === "marks" ? "active" : ""}">划线 ${b.highlights?.length || 0}</button>
        <button data-tab="bookmarks" class="${tab === "bookmarks" ? "active" : ""}">书签 ${b.bookmarks?.length || 0}</button>
      </div>
      <div class="drawer-body" id="notesBody"></div>
    </aside>`);
  const paint = (t) => {
    const body = document.getElementById("notesBody");
    if (t === "bookmarks") {
      const list = (b.bookmarks || []).slice().sort((x, y) => y.createdAt - x.createdAt);
      body.innerHTML = list.length
        ? list
            .map(
              (x) => `<div class="note-item" data-ch="${x.chapter}" data-bm="${x.id}" data-scroll="${x.scroll ?? ""}" data-percent="${x.percent || 0}">
                <i class="note-bar" style="--hl:var(--accent)"></i>
                <div class="note-main">
                  <div class="note-text">${escapeHtml(x.excerpt || "（无摘录）")}</div>
                  <div class="note-meta"><span>第 ${x.chapter + 1} 章 · ${Math.round(x.percent)}%</span><button data-del="${x.id}">删除</button></div>
                </div>
              </div>`
            )
            .join("")
        : `<div class="note-empty">还没有书签。<br>读到心动处按 B，留一枚。</div>`;
    } else {
      const list = (b.highlights || []).slice().sort((x, y) => y.createdAt - x.createdAt);
      body.innerHTML = list.length
        ? list
            .map(
              (x) => `<div class="note-item" data-ch="${x.chapter}" data-hl="${x.id}">
                <i class="note-bar" style="--hl:${x.color}"></i>
                <div class="note-main">
                  <div class="note-text">${escapeHtml(x.text)}</div>
                  ${x.note ? `<div class="note-meta" style="color:var(--ink-2)">${escapeHtml(x.note)}</div>` : ""}
                  <div class="note-meta"><span>第 ${x.chapter + 1} 章</span><button data-del="${x.id}">删除</button></div>
                </div>
              </div>`
            )
            .join("")
        : `<div class="note-empty">还没有划线。<br>选中文字，留下一点痕迹。</div>`;
    }
    body.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const id = btn.dataset.del;
        if (t === "bookmarks") {
          const updated = await invoke("remove_bookmark", { id: b.id, bookmarkId: id });
          state.book = updated;
          upsertBook(updated);
        } else {
          const updated = await invoke("remove_highlight", { id: b.id, highlightId: id });
          state.book = updated;
          upsertBook(updated);
          document.querySelectorAll(`mark[data-hid="${id}"]`).forEach((m) => {
            const tx = document.createTextNode(m.textContent);
            m.replaceWith(tx);
          });
        }
        openNotes(t);
      })
    );
    body.querySelectorAll("[data-ch]").forEach((item) =>
      item.addEventListener("click", (e) => {
        if (e.target.closest("[data-del]")) return;
        const ch = Number(item.dataset.ch);
        const hl = item.dataset.hl;
        const bm = item.dataset.bm;
        let scroll = 0;
        if (bm) {
          const stored = item.dataset.scroll;
          if (stored !== undefined && stored !== "") {
            scroll = Number(stored);
          } else {
            // 兼容旧书签：旧字段 percent 是全书进度，反算章节内位置。
            const total = Math.max(1, state.chapterCount || 1);
            const pct = Number(item.dataset.percent) || 0;
            scroll = (pct / 100) * total - ch;
          }
          scroll = Math.max(0, Math.min(1, scroll || 0));
        }
        closeLayers();
        loadChapter(ch, { scroll }).then(() => {
          if (hl) setTimeout(() => document.querySelector(`mark[data-hid="${hl}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 160);
        });
      })
    );
  };
  paint(tab);
  document.querySelectorAll(".notes-tabs [data-tab]").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.querySelectorAll(".notes-tabs [data-tab]").forEach((x) => x.classList.toggle("active", x === btn));
      paint(btn.dataset.tab);
    })
  );
  document.querySelector("#notesDrawer [data-close]").addEventListener("click", closeLayers);
}

function visibleExcerpt(max = 96) {
  const vp = document.getElementById("readerViewport");
  const nodes = Array.from(
    document.querySelectorAll("#chapterBody p, #chapterBody h2, #chapterBody h3, #chapterBody blockquote")
  );
  if (vp && nodes.length) {
    const box = vp.getBoundingClientRect();
    const hit = nodes.find((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > box.top + 56 && r.top < box.bottom - 70 && r.right > box.left + 16 && r.left < box.right - 16;
    });
    if (hit) {
      const text = (hit.textContent || "").replace(/\s+/g, " ").trim();
      if (text) return text.slice(0, max);
    }
  }
  return (chapterTextOf(state.chapter?.html || "") || state.chapter?.title || "").slice(0, max);
}

async function addBookmark() {
  if (!state.book || !state.chapter) return;
  const excerpt = visibleExcerpt() || state.chapter.title;
  try {
    const updated = await invoke("add_bookmark", {
      id: state.book.id,
      chapter: state.chapterIndex,
      percent: overallPercent(),
      scroll: computeRatio(),
      excerpt,
    });
    state.book = updated;
    upsertBook(updated);
    toast("已添加书签", "ok", 1800);
  } catch (e) {
    toast(String(e), "err");
  }
}

/* ------------------------------- type panel ------------------------------ */

function openType() {
  closeLayers();
  const s = state.book ? readerCfg() : state.settings;
  const perBook = !!state.book;
  const builtin = [
    ["serif", "宋体", "典籍气质，适合长读"],
    ["sans", "黑体", "干净利落，屏幕友好"],
    ["kai", "楷体", "手写温度，慢读"],
  ];
  const fonts = state.fonts || [];
  openLayer(`<div class="scrim"></div>
    <aside class="drawer right" id="typeDrawer">
      <div class="drawer-head">
        <div><h2>排版</h2><div class="sub">所有调整即时生效</div></div>
        <button class="icon-btn" data-close="1">${icon("close")}</button>
      </div>
      <div class="drawer-body">
        <div class="type-block">
          <div class="type-label"><span>字号</span><b id="vSize">${s.fontSize}px</b></div>
          <input class="range" type="range" id="rSize" min="14" max="32" step="1" value="${s.fontSize}">
        </div>
        <div class="type-block">
          <div class="type-label"><span>行距</span><b id="vLh">${s.lineHeight.toFixed(1)}</b></div>
          <input class="range" type="range" id="rLh" min="1.4" max="2.6" step="0.05" value="${s.lineHeight}">
        </div>
        <div class="type-block">
          <div class="type-label"><span>页边距</span><b id="vMargin">${s.margin}px</b></div>
          <input class="range" type="range" id="rMargin" min="24" max="140" step="2" value="${s.margin}">
        </div>
        <div class="type-block">
          <div class="type-label"><span>字距</span><b id="vLs">${s.letterSpacing.toFixed(2)}em</b></div>
          <input class="range" type="range" id="rLs" min="0" max="0.12" step="0.005" value="${s.letterSpacing}">
        </div>
        <div class="type-block">
          <div class="type-label"><span>段距</span><b id="vGap">${s.paragraphSpacing.toFixed(1)}</b></div>
          <input class="range" type="range" id="rGap" min="0.4" max="2" step="0.05" value="${s.paragraphSpacing}">
        </div>
        <div class="type-block">
          <div class="type-label"><span>翻页方式</span></div>
          <div class="seg" id="modeSeg">
            <button data-mode="scroll" class="${s.pageMode === "scroll" ? "active" : ""}">滚动</button>
            <button data-mode="paged" class="${s.pageMode === "paged" ? "active" : ""}">翻页</button>
            <button data-mode="memorial" class="${s.pageMode === "memorial" ? "active" : ""}">奏折</button>
          </div>
        </div>
        <div class="type-block">
          <div class="type-label"><span>栏数</span></div>
          <div class="seg" id="colSeg">
            <button data-cols="1" class="${(s.columns || 1) === 1 ? "active" : ""}">单栏</button>
            <button data-cols="2" class="${(s.columns || 1) === 2 ? "active" : ""}">双栏</button>
          </div>
        </div>
        <div class="type-block">
          <div class="type-label"><span>标题对齐</span></div>
          <div class="seg" id="titleAlignSeg">
            <button data-align="center" class="${(s.titleAlign || "center") !== "left" ? "active" : ""}">居中</button>
            <button data-align="left" class="${s.titleAlign === "left" ? "active" : ""}">左对齐</button>
          </div>
        </div>
        <div class="type-block">
          <div class="type-label"><span>简繁转换</span></div>
          <div class="seg" id="convertSeg">
            <button data-convert="none" class="${s.convert === "none" ? "active" : ""}">原文</button>
            <button data-convert="s2t" class="${s.convert === "s2t" ? "active" : ""}">简→繁</button>
            <button data-convert="t2s" class="${s.convert === "t2s" ? "active" : ""}">繁→简</button>
          </div>
        </div>
        <div class="type-block">
          <div class="row" style="border:0;padding:0">
            <div><div class="row-label">标点挤压</div><div class="row-sub">收紧标点周围空白，版面更紧凑</div></div>
            <button class="switch ${s.punctSqueeze !== false ? "on" : ""}" id="swPunct"></button>
          </div>
        </div>
        <div class="type-block">
          <div class="type-label"><span>断词规则</span></div>
          <div class="seg" id="breakSeg">
            <button data-break="normal" class="${(s.wordBreak || "normal") === "normal" ? "active" : ""}">自动</button>
            <button data-break="break-all" class="${s.wordBreak === "break-all" ? "active" : ""}">强制</button>
            <button data-break="keep-all" class="${s.wordBreak === "keep-all" ? "active" : ""}">保留</button>
          </div>
        </div>
        <div class="type-block">
          <div class="row" style="border:0;padding:0">
            <div><div class="row-label">两端对齐</div><div class="row-sub">中文长文的呼吸更均匀</div></div>
            <button class="switch ${s.justify ? "on" : ""}" id="swJustify"></button>
          </div>
        </div>
        <div class="type-block">
          <div class="type-label"><span>字体</span><span class="faint" style="font-size:9px">内置 · 已导入 · 系统字体</span></div>
          <div class="type-sample" id="typeSample">字体预览：阅读让生活更从容。</div>
          <select class="sort-select font-select" id="typeFontSel" aria-label="选择字体" style="width:100%;margin-top:8px">
            ${fontOptionsHtml(fontChoiceValue(s.fontFamily, s.fontPath))}
          </select>
          <div class="settings-note">可直接选择电脑已安装的字体；导入的字体在「设置 → 字体」中管理。</div>
        </div>
        <div class="type-block type-book-actions">
          <div class="settings-note">${perBook ? "这些设置只影响当前这本书，不改变其他书的排版。" : "这里编辑的是新书默认排版。"}</div>
          ${perBook ? `<div class="type-action-row">
            <button class="btn sm" id="saveFormatDefault">存为 ${escapeHtml(state.book.format || "本书")} 默认</button>
            <button class="btn sm" id="resetBookType">重置本书排版</button>
          </div>` : ""}
        </div>
      </div>
    </aside>`);

  const reader = document.getElementById("reader");
  const settings = state.book ? readerCfg() : state.settings;
  const persist = () => {
    if (state.book) persistReading(settings);
    else saveSettings();
  };
  const sync = () => {
    applyReaderStyle(reader);
    const sample = document.getElementById("typeSample");
    if (sample) sample.style.fontFamily = getComputedStyle(reader).getPropertyValue("--read-font");
  };
  const bind = (id, key, fmt, label) => {
    const el = document.getElementById(id);
    el?.addEventListener("input", () => {
      settings[key] = parseFloat(el.value);
      const lab = document.getElementById(label);
      if (lab) lab.textContent = fmt(settings[key]);
      sync();
      if (state.book) persistReading({ [key]: settings[key] });
      else saveSettings();
      if (state.book && readerCfg().pageMode === "paged") layoutDebounced();
    });
  };
  bind("rSize", "fontSize", (v) => `${v}px`, "vSize");
  bind("rLh", "lineHeight", (v) => Number(v).toFixed(1), "vLh");
  bind("rMargin", "margin", (v) => `${v}px`, "vMargin");
  bind("rLs", "letterSpacing", (v) => Number(v).toFixed(2) + "em", "vLs");
  bind("rGap", "paragraphSpacing", (v) => Number(v).toFixed(1), "vGap");

  document.querySelectorAll("#modeSeg [data-mode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.pageMode = btn.dataset.mode;
      document.querySelectorAll("#modeSeg [data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.book) persistReading({ pageMode: settings.pageMode });
      else {
        reader.dataset.mode = settings.pageMode;
        saveSettings();
      }
      applyReaderMode({ ...settings, pageMode: settings.pageMode });
      if (settings.pageMode === "paged") layoutPaged(computeRatio());
    })
  );

  document.querySelectorAll("#colSeg [data-cols]").forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.columns = Number(btn.dataset.cols);
      document.querySelectorAll("#colSeg [data-cols]").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.book) persistReading({ columns: settings.columns });
      else { saveSettings(); applyReaderStyle(reader); }
      layoutDebounced();
    })
  );

  document.querySelectorAll("#titleAlignSeg [data-align]").forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.titleAlign = btn.dataset.align;
      document.querySelectorAll("#titleAlignSeg [data-align]").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.book) persistReading({ titleAlign: settings.titleAlign });
      else { saveSettings(); applyReaderStyle(reader); }
    })
  );

  document.querySelectorAll("#convertSeg [data-convert]").forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.convert = btn.dataset.convert;
      document.querySelectorAll("#convertSeg [data-convert]").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.book) persistReading({ convert: settings.convert }, { rerender: true });
      else { saveSettings(); rerenderChapterBody(); }
    })
  );

  document.getElementById("swPunct")?.addEventListener("click", (e) => {
    settings.punctSqueeze = !(settings.punctSqueeze !== false);
    e.currentTarget.classList.toggle("on", settings.punctSqueeze);
    if (state.book) persistReading({ punctSqueeze: settings.punctSqueeze }, { rerender: true });
    else { saveSettings(); rerenderChapterBody(); }
  });

  document.querySelectorAll("#breakSeg [data-break]").forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.wordBreak = btn.dataset.break;
      document.querySelectorAll("#breakSeg [data-break]").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.book) persistReading({ wordBreak: settings.wordBreak });
      else { saveSettings(); applyReaderStyle(reader); }
      layoutDebounced();
    })
  );

  document.getElementById("swJustify")?.addEventListener("click", (e) => {
    settings.justify = !settings.justify;
    e.currentTarget.classList.toggle("on", settings.justify);
    sync();
    if (state.book) persistReading({ justify: settings.justify });
    else saveSettings();
  });

  document.getElementById("typeFontSel")?.addEventListener("change", async (e) => {
    const { fontFamily, fontPath } = decodeFontChoice(e.target.value);
    const next = { fontFamily, fontPath };
    if (fontFamily === "custom" && fontPath) {
      try {
        await ensureCustomFont({ ...(state.book ? readerCfg() : state.settings), ...next });
      } catch (err) {
        toast(`字体加载失败：${err?.message || err}`, "err", 4000);
        return;
      }
    }
    settings.fontFamily = fontFamily;
    settings.fontPath = fontPath;
    sync();
    if (state.book) persistReading(next);
    else { saveSettings(); applyReaderStyle(reader); }
  });

  document.getElementById("saveFormatDefault")?.addEventListener("click", () => {
    if (!state.book) return;
    const fmt = String(state.book.format || "book").toLowerCase();
    state.settings.formatDefaults = { ...(state.settings.formatDefaults || {}), [fmt]: { ...readerCfg() } };
    saveSettings(20);
    toast(`已保存为 ${state.book.format} 默认排版`, "ok", 2400);
  });

  document.getElementById("resetBookType")?.addEventListener("click", async () => {
    if (!state.book) return;
    const fresh = defaultReadingFor(state.book);
    state.book.reading = fresh;
    state.book.readingInitialized = true;
    try {
      await invoke("save_book_reading", { id: state.book.id, reading: fresh });
      upsertBook(state.book);
      applyReaderStyle(reader);
      applyReaderMode(fresh);
      rerenderChapterBody();
      closeLayers();
      toast("已重置本书排版", "ok");
    } catch (e) {
      toast(String(e), "err");
    }
  });

  document.querySelector("#typeDrawer [data-close]").addEventListener("click", closeLayers);
}

/* --------------------------------- search UI ----------------------------- */

function openQuick() {
  closeLayers();
  const s = readerCfg();
  const themes = [
    ["day", "日间"],
    ["night", "夜间"],
    ["eye", "护眼"],
    ["nighteye", "夜晚护眼"],
  ];
  const swatches = [["", "自动"], ["#F6EFE1", "纸白"], ["#E9F0E4", "豆绿"], ["#F3E9D8", "米黄"], ["#E8EEF6", "雾蓝"], ["#1B1F24", "墨黑"]];
  openLayer(`<div class="scrim quick-scrim"></div>
    <section class="quick-sheet" role="dialog" aria-label="快捷设置">
      <header class="quick-head">
        <div><b>快捷设置</b><small>样式与背景与软件整体统一</small></div>
        <button class="icon-btn" data-close="1" aria-label="关闭">${icon("close")}</button>
      </header>
      <div class="quick-body">
        <div class="quick-group">
          <label>阅读主题</label>
          <div class="seg quick-seg" id="qTheme">
            ${themes.map(([v, n]) => `<button data-qtheme="${v}" class="${s.themeMode === v ? "active" : ""}">${n}</button>`).join("")}
          </div>
        </div>
        <div class="quick-group">
          <label>背景色</label>
          <div class="quick-swatches" id="qBg">
            ${swatches.map(([v, n]) => `<button data-qbg="${v}" class="${(s.readBg || "") === v ? "active" : ""}" title="${n}"><i style="${v ? `background:${v}` : "background:linear-gradient(135deg,#fff,#ddd)"}"></i><span>${n}</span></button>`).join("")}
          </div>
        </div>
        <div class="quick-group quick-inline">
          <label>字体</label>
          <select id="qFont" class="sort-select font-select">
            ${fontOptionsHtml(fontChoiceValue(s.fontFamily, s.fontPath))}
          </select>
        </div>
        <div class="quick-row"><span>字号</span><input type="range" data-q="fontSize" min="14" max="34" step="1" value="${s.fontSize}"><b>${s.fontSize}</b></div>
        <div class="quick-row"><span>行距</span><input type="range" data-q="lineHeight" min="1.3" max="2.8" step="0.05" value="${s.lineHeight}"><b>${Number(s.lineHeight).toFixed(1)}</b></div>
        <div class="quick-row"><span>页边距</span><input type="range" data-q="margin" min="16" max="140" step="2" value="${s.margin}"><b>${s.margin}</b></div>
        <div class="quick-group">
          <label>翻页</label>
          <div class="seg quick-seg quick-seg-wide" id="qMode">
            <button data-qmode="scroll" class="${s.pageMode === "scroll" ? "active" : ""}">滚动</button>
            <button data-qmode="paged" class="${s.pageMode === "paged" ? "active" : ""}">翻页</button>
            <button data-qmode="memorial" class="${s.pageMode === "memorial" ? "active" : ""}">奏折</button>
          </div>
        </div>
        <div class="quick-group quick-inline">
          <label>版式</label>
          <div class="seg quick-seg" id="qCols">
            <button data-qcols="1" class="${(s.columns || 1) === 1 ? "active" : ""}">单栏</button>
            <button data-qcols="2" class="${(s.columns || 1) === 2 ? "active" : ""}">双栏</button>
          </div>
        </div>
        <div class="quick-group quick-inline">
          <label>CSS 库</label>
          <select id="qCss" class="sort-select">
            <option value="">不使用</option>
            ${(state.settings.cssLib || [])
              .map((item) => `<option value="${escapeHtml(item.id)}" ${state.settings.activeCssId === item.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`)
              .join("")}
          </select>
        </div>
        <div class="quick-group quick-inline">
          <label>自动翻页</label>
          <select id="qAuto" class="sort-select">
            ${[[0, "关闭"], [10, "10 秒"], [20, "20 秒"], [30, "30 秒"], [60, "60 秒"]].map(([v, n]) => `<option value="${v}" ${(s.autoTurnSec || 0) === v ? "selected" : ""}>${n}</option>`).join("")}
          </select>
        </div>
        <div class="quick-actions">
          <button class="btn sm" id="qFormatDefault">存为格式默认</button>
          <button class="btn sm" id="qResetBook">重置本书</button>
          <button class="btn sm" id="qDocs">文档</button>
          <button class="btn sm primary" id="qMore">完整排版</button>
        </div>
      </div>
    </section>`);

  const bindQ = (key, el, fmt) => {
    el.addEventListener("input", () => {
      const val = parseFloat(el.value);
      el.parentElement.querySelector("b").textContent = fmt ? fmt(val) : val;
      persistReading({ [key]: val });
    });
  };
  document.querySelectorAll("[data-q]").forEach((el) => {
    const key = el.dataset.q;
    bindQ(key, el, key === "lineHeight" ? (v) => Number(v).toFixed(1) : null);
  });
  document.querySelectorAll("#qTheme [data-qtheme]").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.querySelectorAll("#qTheme [data-qtheme]").forEach((b) => b.classList.toggle("active", b === btn));
      setGlobalMode(btn.dataset.qtheme);
      if (state.book) persistReading({ themeMode: state.settings.mode });
      rerenderChapterBody();
      layoutDebounced();
      saveSettings(60);
    })
  );
  document.querySelectorAll("#qBg [data-qbg]").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.querySelectorAll("#qBg [data-qbg]").forEach((b) => b.classList.toggle("active", b === btn));
      state.settings.bgColor = btn.dataset.qbg || "";
      applyAppearance();
      saveSettings(60);
    })
  );
  document.getElementById("qFont")?.addEventListener("change", async (e) => {
    const { fontFamily, fontPath } = decodeFontChoice(e.target.value);
    const next = { fontFamily, fontPath };
    if (fontFamily === "custom" && fontPath) {
      try {
        await ensureCustomFont({ ...readerCfg(), ...next });
      } catch (err) {
        toast(`字体加载失败：${err?.message || err}`, "err", 4000);
        return;
      }
    }
    persistReading(next);
    rerenderChapterBody();
  });
  document.querySelectorAll("#qMode [data-qmode]").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.querySelectorAll("#qMode [data-qmode]").forEach((b) => b.classList.toggle("active", b === btn));
      persistReading({ pageMode: btn.dataset.qmode });
      try {
        applyReaderMode({ ...readerCfg(), pageMode: btn.dataset.qmode });
      } catch (e) {
        toast(`切换排版失败：${e?.message || e}`, "err", 4200);
      }
    })
  );
  document.querySelectorAll("#qCols [data-qcols]").forEach((btn) =>
    btn.addEventListener("click", () => {
      document.querySelectorAll("#qCols [data-qcols]").forEach((b) => b.classList.toggle("active", b === btn));
      persistReading({ columns: Number(btn.dataset.qcols) });
      layoutDebounced();
    })
  );
  document.getElementById("qCss").addEventListener("change", (e) => {
    if (!activateCssPreset(e.target.value)) return;
    saveSettings(20);
    toast(e.target.value ? "已切换阅读器 CSS" : "已停用附加 CSS", "ok", 1600);
  });
  document.getElementById("qAuto").addEventListener("change", (e) => {
    const sec = Number(e.target.value);
    persistReading({ autoTurnSec: sec });
    startAutoTurn();
  });
  document.getElementById("qFormatDefault").addEventListener("click", () => {
    if (!state.book) return;
    const raw = String(state.book.format || "book").toLowerCase();
    const fmt = ["cbz", "cbr", "zip", "comic", "漫画"].includes(raw) ? "comic" : raw;
    state.settings.formatDefaults = { ...(state.settings.formatDefaults || {}), [fmt]: { ...readerCfg() } };
    saveSettings(20);
    toast(`已保存为 ${fmt === "comic" ? "漫画" : state.book.format} 默认`, "ok", 2000);
  });
  document.getElementById("qResetBook").addEventListener("click", async () => {
    if (!state.book) return;
    const fresh = defaultReadingFor(state.book);
    state.book.reading = fresh;
    state.book.readingInitialized = true;
    await invoke("save_book_reading", { id: state.book.id, reading: fresh }).catch(() => {});
    upsertBook(state.book);
    applyReaderStyle(document.getElementById("reader"));
    applyReaderMode(fresh);
    rerenderChapterBody();
    closeLayers();
    toast("已重置本书", "ok");
  });
  document.getElementById("qMore").addEventListener("click", () => {
    closeLayers();
    openType();
  });
  document.getElementById("qDocs")?.addEventListener("click", () => openDocs());
  document.querySelector(".quick-sheet [data-close]")?.addEventListener("click", () => closeLayers());
}

function openSearch() {
  if (!state.book) return;
  closeLayers();
  openLayer(`<div class="search-layer">
    <div class="search-box">
      <div class="search-input-row">${icon("search")}
        <input id="bookSearchInput" placeholder="在这本书里搜索…" spellcheck="false" autocomplete="off">
        <span class="kbd">Esc</span>
      </div>
      <div class="search-results" id="searchResults"><div class="search-empty">输入关键词，搜遍全书</div></div>
      <div class="search-tip"><span><span class="kbd">↵</span>打开</span><span><span class="kbd">Esc</span>关闭</span><span>最多显示 120 条</span></div>
    </div>
  </div>`, { closeOnScrim: true });
  const input = document.getElementById("bookSearchInput");
  input.focus();
  let hits = [];
  let active = 0;
  const render = (query) => {
    const box = document.getElementById("searchResults");
    if (!query.trim()) {
      box.innerHTML = `<div class="search-empty">输入关键词，搜遍全书</div>`;
      return;
    }
    if (!hits.length) {
      box.innerHTML = `<div class="search-empty">没有找到「${escapeHtml(query)}」</div>`;
      return;
    }
    box.innerHTML = hits
      .map((h, i) => {
        const snippet = escapeHtml(h.snippet).replace(
          new RegExp(escapeHtml(query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
          (m) => `<mark>${m}</mark>`
        );
        return `<button class="search-hit ${i === active ? "sel" : ""}" data-i="${i}">
          <div class="hit-ch">第 ${h.chapter + 1} 章 · ${escapeHtml(h.chapterTitle)}</div>
          <div class="hit-text">${snippet}</div>
        </button>`;
      })
      .join("");
    box.querySelectorAll("[data-i]").forEach((btn) =>
      btn.addEventListener("click", () => choose(Number(btn.dataset.i)))
    );
  };
  const choose = (i) => {
    const hit = hits[i];
    if (!hit) return;
    closeLayers();
    loadChapter(hit.chapter, { query: input.value.trim(), scroll: 0 });
  };
  const search = debounce(async () => {
    const q = input.value.trim();
    if (!q) {
      hits = [];
      render(q);
      return;
    }
    try {
      hits = await invoke("search_book", { id: state.book.id, query: q });
      active = 0;
      render(q);
    } catch (e) {
      toast(String(e), "err");
    }
  }, 240);
  input.addEventListener("input", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeLayers();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      active = Math.min(hits.length - 1, active + 1);
      render(input.value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      active = Math.max(0, active - 1);
      render(input.value);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
    }
  });
}

/* ------------------------------ 全屏 / 小窗 ------------------------------ */

async function toggleFullscreen() {
  try {
    await invoke("win_fullscreen");
    // 全屏 / 最大化后视口尺寸是新的，等一帧再重排版心，页边距才会跟着生效。
    setTimeout(() => layoutPaged(computeRatio()), 120);
    setTimeout(() => layoutPaged(computeRatio()), 420);
  } catch (e) {
    toast(String(e), "err");
  }
}

/* ------------------------------- 阅读小窗 -------------------------------- */

function openMini() {
  if (!state.book) return;
  invoke("mini_open", { id: state.book.id, chapter: state.chapterIndex })
    .then(() => toast("已放入小窗 · Ctrl Shift M 收起/展开", "ok", 3200))
    .catch((e) => toast(String(e), "err", 4200));
}

/* -------------------------------- 阅读密码 ------------------------------- */

function askUnlock() {
  return new Promise((resolve) => {
    document.getElementById("lockGate")?.remove();
    const gate = document.createElement("div");
    gate.className = "lock-gate";
    gate.id = "lockGate";
    gate.innerHTML = `<div class="lock-card">
      <h3>阅读器已上锁</h3>
      <p>输入密码继续阅读，密码只在本机校验。</p>
      <div class="lock-input"><input id="lockCode" type="password" maxlength="32" autocomplete="off" spellcheck="false" placeholder="••••"></div>
      <div class="lock-err" id="lockErr"></div>
      <div style="display:flex;gap:8px;justify-content:center">
        <button class="btn sm" id="lockCancel">取消</button>
        <button class="btn sm primary" id="lockOk">解锁</button>
      </div>
    </div>`;
    document.body.appendChild(gate);
    const input = gate.querySelector("#lockCode");
    const err = gate.querySelector("#lockErr");
    const done = (ok) => {
      gate.remove();
      resolve(ok);
    };
    const submit = async () => {
      const code = input.value.trim();
      if (!code) {
        err.textContent = "请输入密码";
        return;
      }
      try {
        const ok = await invoke("reader_lock_verify", { code });
        if (ok) done(true);
        else {
          err.textContent = "密码不对，再试一次";
          input.value = "";
          input.focus();
        }
      } catch (e) {
        err.textContent = String(e);
      }
    };
    gate.querySelector("#lockOk").addEventListener("click", submit);
    gate.querySelector("#lockCancel").addEventListener("click", () => done(false));
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") submit();
      if (e.key === "Escape") done(false);
    });
    setTimeout(() => input.focus(), 60);
  });
}

/* -------------------------------- keyboard ------------------------------- */

export function readerKey(e) {
  if (state.view !== "reader") return false;
  const tag = (e.target?.tagName || "").toUpperCase();
  if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return false;
  if (e.key === "Escape") {
    if (document.getElementById("overlayRoot")?.innerHTML) {
      closeLayers();
      return true;
    }
    if (document.getElementById("app")?.classList.contains("immersive")) {
      e.preventDefault();
      exitImmersive();
      return true;
    }
    closeReader();
    return true;
  }
  if (e.key === "q" || e.key === "Q") {
    e.preventDefault();
    openQuick();
    return true;
  }
  if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)) {
    e.preventDefault();
    turn(1);
    return true;
  }
  if (e.key === "ArrowLeft" || e.key === "PageUp" || (e.key === " " && e.shiftKey)) {
    e.preventDefault();
    turn(-1);
    return true;
  }
  if (e.key === "b" || e.key === "B") {
    addBookmark();
    return true;
  }
  if (e.key === "t" || e.key === "T") {
    openToc();
    return true;
  }
  if (e.key === "f" || e.key === "F") {
    toggleFullscreen();
    return true;
  }
  return false;
}

export function readerActive() {
  return state.view === "reader" && Boolean(state.book);
}

export function flushReader() {
  if (state.book) doSaveProgress();
  flushTime();
}
