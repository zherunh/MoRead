import { invoke } from "./api.js";
import { go } from "./bus.js";
import { icon } from "./icons.js";
import { importFiles } from "./library.js";
import { openReader, readerCommand, turn } from "./reader.js";
import {
  applyAppearance,
  lastReadBook,
  saveSettings,
  state,
} from "./store.js";
import { closeLayers, escapeHtml, openLayer, toast } from "./ui.js";

let commands = [];
let filtered = [];
let selected = 0;

function build() {
  const list = [
    { group: "前往", id: "lib", label: "书架", hint: "全部书籍", icon: "books", keys: "library shelf", run: () => go("library") },
    { group: "前往", id: "stats", label: "阅读统计", hint: "阅读时长与统计", icon: "chart", keys: "stats reading", run: () => go("stats") },
    { group: "前往", id: "sync", label: "同步", hint: "WebDAV 备份与恢复", icon: "sync", keys: "dav webdav backup", run: () => go("sync") },
    { group: "前往", id: "set", label: "设置", hint: "主题、字体、快捷键", icon: "gear", keys: "settings preferences", run: () => go("settings") },
    { group: "动作", id: "import", label: "导入书籍…", hint: "EPUB / TXT / Markdown / FB2", icon: "plus", keys: "import add epub txt", run: () => importFiles() },
    { group: "动作", id: "theme-paper", label: "主题：纸质", hint: "温热纸感", icon: "brush", keys: "theme paper", run: () => setTheme("paper") },
    { group: "动作", id: "theme-minimal", label: "主题：简约", hint: "克制的秩序", icon: "brush", keys: "theme minimal", run: () => setTheme("minimal") },
    { group: "动作", id: "theme-neu", label: "主题：新拟态", hint: "柔光浮雕", icon: "brush", keys: "theme neumorphism soft", run: () => setTheme("neu") },
    {
      group: "动作",
      id: "dark",
      label: state.settings.dark ? "切换到浅色" : "切换到深色",
      hint: "每个主题都有暗色版本",
      icon: "moon",
      keys: "dark light mode",
      run: () => {
        state.settings.dark = !state.settings.dark;
        applyAppearance();
        saveSettings();
      },
    },
    { group: "动作", id: "hide", label: "立即隐藏窗口", hint: "老板键的另一种按法", icon: "eyeOff", keys: "boss hide", run: () => invoke("win_close") },
    { group: "动作", id: "datadir", label: "打开数据目录", hint: "书库、笔记与统计都在这里", icon: "folder", keys: "folder data", run: () => invoke("open_data_dir") },
  ];

  const b = state.book && state.view === "reader" ? state.book : null;
  if (b) {
    list.push(
      { group: "阅读", id: "toc", label: "目录", hint: b.title, icon: "list", keys: "toc chapters", run: () => readerCommand("toc") },
      { group: "阅读", id: "search", label: "在本书中搜索", hint: "Ctrl F", icon: "search", keys: "find search", run: () => readerCommand("search") },
      { group: "阅读", id: "bm", label: "添加书签", hint: "留一枚记号", icon: "bookmark", keys: "bookmark", run: () => readerCommand("bookmark") },
      { group: "阅读", id: "type", label: "排版与字体", hint: "字号、行距、本地字体", icon: "type", keys: "font typography", run: () => readerCommand("type") },
      { group: "阅读", id: "next", label: "下一章 / 下一页", hint: "→", icon: "right", keys: "next", run: () => turn(1) },
      { group: "阅读", id: "prev", label: "上一章 / 上一页", hint: "←", icon: "left", keys: "prev", run: () => turn(-1) },
      { group: "阅读", id: "full", label: "全屏阅读", hint: "F", icon: "fullscreen", keys: "fullscreen", run: () => invoke("win_fullscreen") },
      { group: "阅读", id: "back", label: "回到书架", hint: "Esc", icon: "back", keys: "back library", run: () => go("library") }
    );
  } else {
    const last = lastReadBook();
    if (last) {
      list.push({
        group: "阅读",
        id: "continue",
        label: `继续阅读《${last.title}》`,
        hint: `${Math.round(last.progress?.percent || 0)}% · 第 ${(last.progress?.chapter || 0) + 1} 章`,
        icon: "book",
        keys: "continue last",
        run: () => openReader(last.id),
      });
    }
  }

  list.push({
    group: "危险",
    id: "quit",
    label: "退出墨悦",
    hint: "关闭托盘与所有窗口",
    icon: "power",
    keys: "quit exit",
    danger: true,
    run: () => invoke("win_quit"),
  });
  return list;
}

function setTheme(theme) {
  state.settings.theme = theme;
  applyAppearance();
  saveSettings();
  if (document.getElementById("settingsWindow")) go("settings");
  toast(`已切换到「${theme === "paper" ? "纸质" : theme === "minimal" ? "简约" : "新拟态"}」`, "ok", 1600);
}

export function openPalette() {
  closeLayers();
  commands = build();
  filtered = commands.slice();
  selected = 0;
  openLayer(`<div class="palette-layer" id="paletteLayer">
    <div class="cmd" id="cmdBox" role="dialog" aria-label="命令面板">
      <div class="cmd-input">
        ${icon("command")}
        <input id="cmdInput" placeholder="输入命令，或搜索一本书…" spellcheck="false" autocomplete="off">
        <span class="kbd">Esc</span>
      </div>
      <div class="cmd-list" id="cmdList"></div>
      <div class="cmd-foot">
        <span><span class="kbd">↑</span><span class="kbd">↓</span> 选择</span>
        <span><span class="kbd">↵</span> 执行</span>
        <span class="grow"></span>
        <span class="cmd-brand">MOREAD COMMANDS</span>
      </div>
    </div>
  </div>`, { closeOnScrim: false });

  const layer = document.getElementById("paletteLayer");
  const input = document.getElementById("cmdInput");
  input.focus();
  render();

  layer.addEventListener("click", (e) => {
    if (e.target === layer) closeLayers();
  });

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    filtered = q
      ? commands.filter((c) => `${c.label} ${c.hint} ${c.keys}`.toLowerCase().includes(q))
      : commands.slice();
    selected = 0;
    render();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeLayers();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!filtered.length) return;
      selected = (selected + 1) % filtered.length;
      render();
      scrollSelected();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!filtered.length) return;
      selected = (selected - 1 + filtered.length) % filtered.length;
      render();
      scrollSelected();
    } else if (e.key === "Enter") {
      e.preventDefault();
      runSelected();
    } else if (e.key === "Tab") {
      e.preventDefault();
      input.value = filtered[selected]?.label || "";
      input.dispatchEvent(new Event("input"));
    }
  });
}

function render() {
  const list = document.getElementById("cmdList");
  if (!list) return;
  if (!filtered.length) {
    list.innerHTML = `<div class="cmd-empty">没有匹配的命令。</div>`;
    return;
  }
  let lastGroup = "";
  list.innerHTML = filtered
    .map((c, i) => {
      const head = c.group !== lastGroup ? `<div class="cmd-group">${c.group}</div>` : "";
      lastGroup = c.group;
      return `${head}<button class="cmd-item ${i === selected ? "sel" : ""} ${c.danger ? "danger" : ""}" data-i="${i}">
        <span class="ci-icon">${icon(c.icon || "chev")}</span>
        <span class="ci-text"><b>${escapeHtml(c.label)}</b><em>${escapeHtml(c.hint || "")}</em></span>
        ${i === selected ? `<span class="ci-enter">↵</span>` : ""}
      </button>`;
    })
    .join("");
  list.querySelectorAll("[data-i]").forEach((btn) =>
    btn.addEventListener("click", () => {
      selected = Number(btn.dataset.i);
      runSelected();
    })
  );
}

function scrollSelected() {
  document.querySelector(".cmd-item.sel")?.scrollIntoView({ block: "nearest" });
}

function runSelected() {
  const cmd = filtered[selected];
  if (!cmd) return;
  closeLayers();
  setTimeout(() => {
    try {
      Promise.resolve(cmd.run()).catch((e) => toast(String(e), "err", 4000));
    } catch (e) {
      toast(String(e), "err", 4000);
    }
  }, 50);
}
