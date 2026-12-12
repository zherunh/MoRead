# 插件开发

> 适用版本：0.17Beta。插件 API 版本为 `1`。文中的字段名都用 camelCase。

墨悦的插件是一个 **zip 包**，里面放一份 `plugin.json`、一个入口 ES Module（默认 `main.js`），以及可选的 CSS、图片、字体与说明文档。插件在应用的 WebView 里以本地模块运行，通过宿主暴露的 `api` 对象访问书库、阅读器、统计、样式和网络。

> ⚠️ 插件是本地代码，不是安全沙箱。宿主会校验包结构、路径、权限和网络主机，但无法阻止插件读取页面上已经渲染的内容。**只安装你信任来源的插件。**

---

## 1. 最小插件

目录：

```
hello/
├─ plugin.json
├─ main.js
└─ README.md
```

`plugin.json`：

```json
{
  "id": "hello",
  "name": "你好",
  "version": "1.0.0",
  "description": "一个最小插件。",
  "author": "你的名字",
  "entry": "main.js",
  "icon": "sparkle",
  "homepage": "https://example.com/hello",
  "permissions": ["ui"],
  "hosts": [],
  "minApp": "0.17"
}
```

`main.js`：

```js
let off = null;

export async function activate(api) {
  api.ui.registerPage({
    id: "home",
    title: "你好",
    icon: "sparkle",
    mount(root) {
      root.innerHTML = `<section class="panel">
        <h2>你好，墨悦</h2>
        <p>这是一个插件页面。</p>
        <button class="btn primary" id="hi">点我</button>
      </section>`;
      root.querySelector("#hi").addEventListener("click", () => api.toast("你好", "ok"));
      return () => {
        // 页面卸载时清理定时器、事件监听
      };
    },
  });

  off = api.reader.on("selection", ({ text }) => {
    api.log("选中了", text);
  });
}

export function deactivate() {
  off?.();
  off = null;
}
```

打包：

```powershell
Compress-Archive -Path .\hello\* -DestinationPath .\hello.zip
```

`plugin.json` 必须在 zip 根目录，或位于唯一的顶层目录里。

---

## 2. 生命周期

| 阶段 | 行为 |
| --- | --- |
| 安装 | 校验 zip 大小、文件数、扩展名、路径穿越、manifest；解压到暂存目录后原子换入 |
| 启用 | 动态 `import()` 入口模块，调用 `activate(api)` |
| 停用 / 卸载 | 调用 `deactivate()`，移除注入的 `<style>`，清空注册页面与命令 |
| 应用启动 | 读取注册表，只加载已启用的插件；内置插件缺失时自动补齐 |

入口模块可以导出：

```js
export async function activate(api) {}
export function deactivate() {}
```

`activate` 抛错不会导致应用崩溃，但该插件会被标记为「加载失败」，插件中心会显示错误。`deactivate` 抛错会被忽略并继续清理。

---

## 3. manifest 字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 小写字母开头，只含 `a-z0-9-`，2–40 字符；必须与目录名一致 |
| `name` | 是 | 显示名，1–40 字符 |
| `version` | 是 | 语义化版本，如 `1.0.0` |
| `description` | 否 | 一句话说明，最长 200 字 |
| `author` | 否 | 作者或组织 |
| `entry` | 是 | 入口文件，相对路径，默认 `main.js` |
| `icon` | 否 | 使用内置图标名：`plug` `watch` `palette` `sparkle` `note` `book` `doc` `read` `chart` `folder` 等 |
| `homepage` | 否 | 项目主页或文档地址 |
| `permissions` | 是 | 权限数组，见下一节；未声明的能力调用会直接抛错 |
| `hosts` | 否 | 网络主机白名单，支持 `api.example.com`、`*.example.com`、`192.168.*`；`["*"]` 表示任意主机 |
| `minApp` | 否 | 最低墨悦版本，如 `0.17` |

### 包限制

| 项目 | 限制 |
| --- | --- |
| zip 大小 | ≤ 8 MB |
| 解压后总大小 | ≤ 24 MB |
| 单文件 | ≤ 6 MB |
| 文件数 | ≤ 240 |
| 允许的扩展名 | `.js .mjs .css .json .md .txt .png .jpg .jpeg .webp .svg .woff .woff2 .ttf .otf` |
| manifest | ≤ 256 KB |

路径必须相对、不能包含 `..`，不能是绝对路径；安装时会做规范化和越界校验。

---

## 4. 权限

| 权限 | 能做什么 |
| --- | --- |
| `reader` | 读取当前阅读上下文、章节纯文本、监听选中与切章 |
| `library` | 读书库摘要与书籍详情、写进度、加书签、导入/导出书籍 |
| `stats` | 读统计、写阅读时长 |
| `css` | 向 CSS 库写入预设、启用/移除样式、注入临时 `<style>` |
| `ui` | 注册插件页面、弹窗、toast、刷新视图 |
| `storage` | 读写插件自己的 JSON 存储（≤ 512 KB） |
| `network` | 通过宿主代理发起 HTTP(S) 请求 |

原则：**只申请你真正需要的权限**。用户会在插件卡上看到权限标签。

---

## 5. 宿主 API

`activate(api)` 收到的对象是冻结的，不能修改。所有异步方法失败时都会抛错，请用 `try/catch` 并给用户可读的提示。

### 5.1 基础

```js
api.version                 // "1"
api.plugin                  // { id, name, version, permissions }
api.app                     // { version, platform }
api.log(...args)            // 带插件前缀的 console.log
api.toast(message, tone, ms) // tone: "" | "ok" | "err"
api.openExternal(url)       // 用系统浏览器打开 http(s) 链接
api.docs()                  // 打开文档库
api.asset(path)             // 读取插件包内文本资源，返回字符串
```

### 5.2 网络

```js
const res = await api.http({
  url: "https://api.example.com/v1/items",
  method: "GET",
  headers: { Authorization: "Bearer ..." },
  body: null,
  timeoutMs: 30000,
  binary: false,
});
// res = { status, body, binary, contentType, bytes }
```

- 需要 `network` 权限，且主机必须命中 `hosts`。
- 公网地址强制 `https`；本机 / 局域网允许 `http`。
- 请求体 ≤ 1 MB，响应 ≤ 8 MB，超时上限 120 秒。
- `binary: true` 时 `body` 是 base64 字符串，适合下载书籍或图片。
- 宿主会拒绝 `file:`、`ftp:` 等非 HTTP(S) 协议。

### 5.3 存储

```js
const data = await api.storage.get(); // 对象；首次为空 {}
await api.storage.set({ ...data, theme: "dark" });
```

- 需要 `storage` 权限。
- `set(data)` 只接受普通对象（不能是数组或字符串），否则会抛 `TypeError`；请先 `get()` 再合并写入。
- 每个插件独立一个 JSON 文件，上限 512 KB。
- 存储不会随设置备份导出；卸载插件时删除。
- **不要在这里存大文件或书籍全文**，书籍请走书籍导入。

### 5.4 书库

```js
const books = api.books.list();          // 摘要数组
const book = api.books.get(id);           // 完整书籍对象或 null
const current = api.books.current();      // 当前打开的书摘要或 null

await api.books.open(id, { chapter: 3, scroll: 0 });
await api.books.applyProgress(id, chapter, scroll, percent);
await api.books.addBookmark(id, { chapter, percent, scroll, excerpt });
const text = await api.books.chapterText(id, index);
const report = await api.books.importFile("同步书.epub", base64);
const file = await api.books.exportFile(id); // { id, name, format, size, data(base64) }
```

- `list()` 的摘要包含：`id/title/author/format/chapterCount/wordCount/percent/progress/lastReadAt/addedAt/finished/favorite/category/tags/bookmarks/highlights`。
- 写进度与书签需要 `library` 权限。
- `chapterText` 需要 `reader` 权限，返回去掉 HTML 的纯文本。
- `importFile` 需要 `library` 权限，单个文件 ≤ 30 MB；导入后书库会自动刷新。
- `exportFile` 返回源文件字节；源文件被移动后会报错。

### 5.5 阅读器

```js
const ctx = api.reader.context();
// {
//   book, chapterIndex, chapterTitle, percent,
//   selection, highlights, bookmarks, bookStat
// }
const selected = api.reader.selection();
api.reader.goto(chapterIndex, ratio);
const off = api.reader.on("selection", ({ text, chapterIndex }) => {});
const off2 = api.reader.on("chapter", ({ index, title, count, bookId }) => {});
off();
```

- `context()` 返回最近 8 条划线、最近 6 条书签和当前书的累计统计。
- `selection` 是最近一次划选的文本（最多 2000 字），不会因为取消选择立即清空。
- `goto` 会打开阅读页并跳到指定章节与比例。
- `on` 返回取消订阅函数，页面卸载或插件停用时务必调用。

### 5.6 统计

```js
const stats = api.stats.get();
await api.stats.add(seconds, bookId, words, session);
```

- 需要 `stats` 权限。
- `seconds` 会被限制在 1–3600；`session=true` 表示这是一次新的连续阅读。
- 返回更新后的统计对象。

### 5.7 样式

```js
await api.css.addPreset({ id: "my-theme", name: "我的纸面", css: "..." });
await api.css.activate("my-theme");
await api.css.removePreset("my-theme");

api.css.inject("runtime", "/* 临时样式 */");
api.css.removeInjected("runtime");
```

- `addPreset` 写入设置里的 CSS 库，`id` 建议加插件前缀，例如 `guanmei:notebook`。
- `activate` 会立即应用并保存。
- `inject` 只注入当前会话，不写设置；插件停用时自动移除。
- 注入样式请限定在插件页面容器或明确的阅读器选择器下，避免污染全局。

### 5.8 页面与 UI

```js
api.ui.registerPage({
  id: "home",
  title: "我的插件",
  icon: "sparkle",
  async mount(root, { plugin }) {
    // 构建 DOM
    return () => { /* 清理 */ };
  },
});

api.ui.openPage("my-plugin", "home");
api.ui.modal({ title, message, body, actions });
api.ui.toast("完成", "ok");
api.ui.refresh();
```

- `mount` 可以是 async；返回的函数会在页面卸载时调用。
- 页面容器已经处理好滚动与最大宽度；请用现有类名（`.panel` `.btn` `.input` `.seg` `.row` `.empty`）保持风格一致。
- 不要修改 `document.body` 或应用外壳的布局。

### 5.9 命令与事件

```js
api.commands.register({
  id: "sync-now",
  title: "立即同步",
  run: async () => { /* ... */ },
});

const off = api.events.on("sync-done", (data) => {});
api.events.emit("sync-done", { count: 3 });
```

命令会出现在命令面板（`Ctrl + K`）。事件只在插件自己的命名空间内收发。

---

## 6. 页面与样式建议

1. 先读现有 UI：设置页的 `.panel`、书架页的 `.btn`、统计页的 `.st-*` 都是可复用语言。
2. 插件页面只负责内容，不要自己画标题栏；外层已经提供返回、文档与重载。
3. 颜色一律用 `var(--ink)` `var(--faint)` `var(--accent)` 等变量，自动适配三套主题与夜间。
4. 不要在插件里 `@import` 远程 CSS；样式写成字符串或用 `api.asset("style.css")` 读取。
5. 大列表请分页或虚拟滚动；插件页面和主界面共享同一个 WebView，卡顿会影响阅读。

---

## 7. 网络与安全

- 只访问 `hosts` 中声明的主机；重定向到其他主机会被拒绝。
- 不要把 API Key 写进 `main.js`。让用户在插件页面输入，存到 `api.storage`。
- 不要把密钥、书籍内容打到 `console` 或 toast。
- 对外请求设置合理 `timeoutMs`，并处理 401/403/429/5xx。
- 下载书籍请走 `api.books.importFile`，不要自己写文件系统（插件没有文件系统权限）。
- 卸载插件会删除插件目录与 `plugin-data/<id>.json`；如果需要保留用户数据，请提示用户先导出。

---

## 8. 调试

| 问题 | 排查 |
| --- | --- |
| 插件显示「加载失败」 | 看插件卡错误文案；常见是 `activate` 抛错、入口路径写错、模块语法错误 |
| 页面空白 | `mount` 是否抛错；检查是否用了未声明的权限 |
| 网络 403 | `hosts` 是否包含实际主机；公网是否 https |
| 样式不生效 | `css` 权限；选择器是否被更高优先级覆盖；是否注入到了错误容器 |
| 存储超限 | 单个插件 512 KB；清理旧数据或改存书签/进度 |
| 修改后没更新 | 插件中心「重新加载」，或停用再启用；模块 URL 带版本号，改版本号可强制刷新缓存 |

发布前至少验证：安装 → 启用 → 打开页面 → 关键按钮 → 停用 → 卸载 → 重装。

---

## 9. 发布清单

- [ ] `id` 唯一，与目录名一致
- [ ] `version` 已递增
- [ ] `README.md` 写清楚功能、权限用途、网络主机与隐私说明
- [ ] 只申请必要权限
- [ ] 所有 `await` 都有错误处理，失败时给用户可读提示
- [ ] `deactivate` 清理事件、定时器、注入样式
- [ ] 在纸质 / 简约 / 夜读、横排 / 竖排 / 奏折下都看过页面
- [ ] zip 根目录含 `plugin.json`，不含 `node_modules`、`.git`、测试截图
- [ ] 安装包 ≤ 8 MB

---

## 10. 内置插件参考

七个内置插件的源码在：

```
MoRead/src/builtin_plugins/
├─ vela-sync/        网络同步、设备桥接
├─ guanmei/          CSS 预设与引用卡
├─ ai-reader/        AI 对话与密钥配置
├─ read-aloud/       系统语音逐句朗读
├─ daily-goal/       每日目标与七日统计
├─ ambient/          Web Audio 环境音
└─ excerpt-export/   全库摘录筛选与导出
```

它们覆盖网络同步、样式预设、AI 对话、语音、统计可视化、音频合成与剪贴板导出七类场景，可分别作为完整示例阅读。
