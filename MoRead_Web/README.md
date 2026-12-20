# 墨悦 MoRead · Web 版

墨悦的纯静态 Web 移植版：**不需要任何服务器端运行时**（无 Node / PHP / Python / 数据库），把本目录全部文件上传到 InfinityFree 的 `htdocs` 即可通过免费域名访问。

> 以 Windows 桌面版为功能蓝本：保留书库、阅读器、笔记、摘录、统计、AI 问答、RSS、备份恢复等核心能力；解析、存储与设置全部改由浏览器原生 JavaScript 完成。无法在浏览器中实现或依赖桌面系统的功能已移除（见下文）。

## 一、入口与设备适配

| 文件 | 用途 | 说明 |
| --- | --- | --- |
| `index.html` | 桌面 / 平板共用入口 | 以 Windows 桌面版为蓝本的宽屏布局（左侧导航栏 + 居中内容区）。页面头部内置设备检测脚本：检测到手机访问或手机分辨率时自动跳转 `mobile.html`；**iPad 与平板不再单独使用 Pad 页，而是与电脑版共用本 HTML / CSS**，以获得一致的设置、主题与双栏阅读体验。 |
| `mobile.html` | 手机适配版 | 底部五栏 Tab + 底部弹层 + 单列书架的手机布局（与 Android / iOS 手机版一致）；不提供双栏阅读。 |
| `pad.html` | 旧链接兼容页 | 仅保留一段重定向脚本，访问时自动跳转到 `index.html?desktop=1`（平板与桌面共用同一份 HTML）。 |

强制指定布局（调试 / 特殊设备）：

- `https://你的域名/?desktop=1` → 强制桌面版（不跳转）
- `https://你的域名/?mobile=1` → 强制手机适配页
- `https://你的域名/?pad=1` → 等同于桌面版（兼容旧链接）

设备检测规则（`index.html` 内联脚本）：iPhone / Android 手机 / 其它 Mobile UA 或屏幕短边 < 600px → 手机版 `mobile.html`；iPad（含 iPadOS 桌面模式）、Android Pad 与其他桌面设备 → 直接使用 `index.html` 桌面宽屏版。

> 若访客此前收藏过 `pad.html`，重定向后同样进入桌面版；无需单独维护 Pad 样式。

### 双栏阅读（仅桌面 / 平板，手机版不提供）

- 入口：设置 →「阅读偏好 → 双栏阅读」，或阅读器内「样式 → 版式 → 分栏」。
- 仅在左右翻页模式下生效：每屏显示左右两栏（带中间分隔细线），翻页按“两栏一屏”步进；上下滚动 / 奏折 / CBZ 漫画会自动退回单栏。
- 桌面窗口过窄（版心宽度 < 520px）时自动退回单栏，不会把文字挤成碎片。
- 该开关会随阅读偏好一起保存，并可「应用到全部书籍」；手机版 `mobile.html` 不显示该选项，即使旧设置中开启了双栏也会强制单栏。

## 二、部署到 InfinityFree（无服务器静态托管）

1. 在 InfinityFree 创建免费主机并进入控制面板（Control Panel）→ 在线文件管理器（File Manager）或使用 FTP 客户端连接。
2. 打开站点根目录 `htdocs/`，把本目录（`MoRead_Web/`）下的 **全部内容** 上传到 `htdocs/`，确认 `htdocs/index.html` 存在且为桌面入口。
3. 不需要创建数据库、不需要安装 PHP 扩展、不需要运行任何构建命令或后台程序 —— InfinityFree 只负责把静态文件（HTML / CSS / JS / 字体 / 图标）发给浏览器。
4. 上传完成后访问分配的免费域名（或 `?desktop=1` 强制桌面版）即可使用。首次打开如遇免费主机的临时页 / 缓存，请稍等片刻或强制刷新。

必须一并上传的字体文件（站点只使用随站点托管的字体，不读取访客系统字体，也不支持导入本地字体）：

- `assets/fonts/source-han-serif-sb.woff2`（思源宋体 SemiBold）
- `assets/fonts/canger-jinkai.woff2`（仓耳今楷 04）
- `assets/fonts/fzxbs.woff2`（方正小标宋）
- `assets/fonts/MiSans-Regular.woff2`、`assets/fonts/MiSans-Medium.woff2`（MiSans）

字体通过相对路径 `css/app.css` 中的 `@font-face` 加载；若使用子目录托管，请保持 `css/`、`js/`、`assets/` 与三个 HTML 文件的相对位置不变。

本地预览：

```powershell
cd MoRead_Web
python -m http.server 8765
# 浏览器打开 http://127.0.0.1:8765/
```

> 请勿直接双击 `file://` 打开：浏览器的 IndexedDB、Cookie 与 `fetch` 在 `file://` 下行为不一致，会导致书库无法持久化。

## 三、浏览器内保存阅读进度与设置

| 数据 | 主存储 | 辅助 / 备份存储 | 说明 |
| --- | --- | --- | --- |
| 书籍文件解析结果（章节、图片、封面） | IndexedDB `moread`（`books` / `content` / `covers`） | — | 正文体积较大，仅保存在当前浏览器中；清理站点数据会清空书库正文，可用「导出备份」保存书目、进度与笔记。 |
| 阅读进度（章节、页码、滚动位置、百分比） | IndexedDB `books` 中每本书的 `progress` | **Cookie `moread_progress`** | 每次保存进度时同步写入 Cookie；Cookie 中只保留最近约 40 本、总长约 3.6 KB 以内（超出自动裁剪最早的记录）。重新打开页面时，若 Cookie 中的进度比 IndexedDB 新，会自动回填并写回 IndexedDB。 |
| 最近阅读书籍 | 设置中的 `lastBook` | **Cookie `moread_last_book`** | 用于记住上次阅读入口。 |
| 用户本地设置（主题、排版、分类等） | IndexedDB `kv/settings` | **localStorage `moread.settings`** | IndexedDB 无数据时自动从 localStorage 恢复。 |
| AI 配置与 AI 对话 | localStorage `moread.ai`、`moread.chat.v1`（并写入 IndexedDB） | — | AI 配置只保存在本机浏览器。 |
| 统计 / RSS 缓存 | IndexedDB | — | 与设置一同本地保存。 |

注意：

- Cookie 与 localStorage / IndexedDB 按「域名」隔离。使用 InfinityFree 免费三级域名与之后绑定自定义域名，两者的本地数据互不相通；更换域名前请先在「我的 → 导出备份」导出 JSON。
- 隐私模式、iOS 无痕浏览或浏览器「清理站点数据 / 关闭时清除 Cookie」会清空本地记录；Cookie 受单条约 4 KB 限制，只用于保存最近阅读进度，不作为大容量存储。
- 首次访问会在本地解析并保存书籍；同一浏览器再次打开无需重新导入。

## 四、支持的导入格式

- **EPUB**（含目录、插图、封面、注脚等白名单清洗）
- **TXT**（自动识别编码与章节切分）
- **Markdown**（`.md` / `.markdown`）
- **FB2**、**HTML / XHTML**、**CBZ / ZIP 漫画**（共用同一导入引擎，一并保留）
- 导入入口：书架顶部上传按钮、右下角 ＋ 按钮、空书架「导入书籍」按钮；可多选文件。
- **iPad / iOS 文件选择兼容**：`#filePick` 不再使用 `display:none`（iOS Safari 会拦截隐藏 input 的 `.click()`），而是放在视口内透明隐藏，导入按钮点击时同步触发系统文件选择器；同时提供「作者推荐」作为无法弹出文件选择器时的兜底书源。
- **作者推荐（无法导入文件时的兜底）**：书架「继续阅读」下方会自动读取站点根目录 `books/` 下的全部 `.epub`，以卡片形式展示「作者推荐」。访客点击卡片即可从站点下载该 EPUB、解析入库并直接打开阅读（无需系统文件选择器，也不经过本地导入）。

### 往 `books/` 里添加作者推荐 EPUB（无需改代码）

1. 把 `.epub` 文件（建议文件名即书名，如 `小王子.epub`）放进 `MoRead_Web/books/` 目录。
2. 上传到 InfinityFree 时连同 `books/` 目录（以及隐藏文件 `books/.htaccess`）一起上传。该文件内容为 `Options +Indexes`，用于允许静态主机返回 `books/` 的目录索引；Web 版会解析目录索引自动发现新增的 EPUB，**不需要手动维护书单**。
3. 本地 `python -m http.server` 默认就会返回目录索引，因此本地放进 `books/` 后刷新页面也能直接看到。
4. 如果主机不支持目录索引（例如 GitHub Pages），可编辑 `books/manifest.json` 手动列出文件（可选字段 `title` / `author` / `cover`）：

```json
{
  "books": [
    { "file": "小王子.epub", "title": "小王子", "author": "圣埃克苏佩里" },
    "另一本书.epub"
  ]
}
```

5. 推荐书目不写入 IndexedDB 的“作者推荐列表”，只在点击时按需下载解析；同一文件导入过一次后会直接打开书库里的版本，不会重复下载。若 `books/` 为空，书架不显示该区块。

## 五、与 Windows 桌面版的差异（为 Web 端砍掉的功能）

已移除（依赖桌面系统或浏览器无法实现）：

- 读取系统字体、本地导入字体 —— 只能用随站点托管的 4 款内置字体（`assets/fonts/`）。
- 阅读小窗（独立悬浮窗）、番茄书库（BetterTND）、系统托盘、窗口置顶、老板键、全局快捷键、命令面板、窗口最小化 / 最大化 / 拖动等窗口控制。
- WebDAV 同步（浏览器跨域与自定义方法受限）。
- PDF 解析（与 Android / iOS 手机版一致不解析 PDF；扫描版 PDF 也无法渲染）。
- 数据目录迁移、锁屏密码、拖拽系统文件导入。

保留并重做：

- 书架 / 分类 / 搜索 / 排序 / 网格与列表视图；EPUB、TXT、Markdown、FB2、HTML、CBZ 导入。
- 阅读器：左右翻页、上下滚动、奏折模式；**桌面与平板支持双栏阅读**（手机版不提供）；三套主题 × 日间 / 夜间 / 护眼 / 夜护模式；字号、行距、字距、段距、页边距、两端对齐、简繁转换、自动翻页、亮度与蓝光。
- 目录、进度、全书搜索、书签、五色划线、笔记、选词菜单、文末阅读卡片与分享（浏览器支持 Web Share 时调用系统分享，否则复制到剪贴板）。
- 笔记聚合、摘录整理（Markdown / 纯文本 / JSON / 分享）、阅读统计、分类管理。
- **AI 问答**（OpenAI、DeepSeek、Kimi、智谱、硅基流动、Ollama、自定义兼容接口）：浏览器直接调用你填写的 API 地址。**若目标服务未开放跨域（CORS）**，浏览器会拦截请求；请改用允许跨域的接口地址或自建反向代理。AI Key 仅保存在本机浏览器。
- RSS 报纸（同样受目标站点 CORS 影响，抓取失败属预期限制）。
- JSON 备份导出（下载 `.json` 文件）与导入恢复。
- v1.17 界面动效（标签切换、书卡交错、弹层、切章方向动画等），并遵循 `prefers-reduced-motion`。

## 六、目录结构

```text
MoRead_Web/
├─ index.html          # 桌面 / 平板（含 iPad）共用入口；检测到手机时跳转 mobile.html
├─ mobile.html         # 手机适配入口（不提供双栏阅读）
├─ pad.html            # 旧链接兼容：重定向到 index.html?desktop=1
├─ css/
│  ├─ app.css          # 基础样式（移动基座 + 三套主题 × 四种模式 + 双栏分隔线 + 作者推荐/继续阅读封面）
│  ├─ desktop.css      # 桌面宽屏布局（左侧导航栏 / 居中弹层 / 宽屏版心）
│  ├─ web.css          # Web 通用补充（滚动条 / 焦点 / 悬停）
│  └─ reader.css
├─ js/
│  ├─ bridge.js        # 浏览器能力桥（fetch / 文件选择 / Web Share / Clipboard / Wake Lock）
│  ├─ db.js            # IndexedDB 封装（不可用时回退 localStorage）
│  ├─ store.js         # 全局状态、设置、外观、阅读配置
│  ├─ web.js           # Cookie 进度、localStorage 设置镜像、桌面侧栏品牌区
│  ├─ zip.js / text.js / import.js   # EPUB / TXT / MD / FB2 / HTML / CBZ 解析
│  ├─ recommend.js     # 「作者推荐」：发现 books/ 下 EPUB、按需下载并直接打开
│  ├─ reader.js / library.js / notes.js / excerpts.js / stats.js / rss.js / ai.js / settings.js / main.js
│  └─ …
├─ books/              # 作者推荐书源：直接放入 .epub 即可
│  ├─ .htaccess        # Options +Indexes（InfinityFree 等 Apache 主机的目录索引）
│  └─ manifest.json    # 可选书单模板（用于不支持目录索引的静态托管）
└─ assets/
   ├─ logo.png · icon-128.png
   └─ fonts/*.woff2    # 随站点托管的 4 款字体
```

## 七、边界与说明

- InfinityFree 免费主机的文件数 / 带宽 / 每日请求数限制以主机商政策为准；本目录约 7 MB（主要是 4 款中文字体），无需额外 CDN 即可直接托管。
- 作者推荐 EPUB 与字体一样随站点静态托管；建议单个 EPUB 控制在合理大小（数 MB 内），避免超出免费主机带宽与单文件限制。若主机禁用了 `.htaccess` 的 `Options +Indexes`，目录索引会返回 403，此时请改用 `books/manifest.json` 维护书单。
- 浏览器要求：支持 IndexedDB、Cookie、ES2017+ 与 CSS `color-mix()` 的现代浏览器（Chrome / Edge / Safari 16+ / Firefox 均可用）。iOS Safari 若启用「阻止所有 Cookie」，阅读进度仍保存在 IndexedDB 中，但 Cookie 备份会失效。
- 卸载 / 清理站点数据会删除当前浏览器中的书库与进度，请定期「导出备份」。
- 所有书籍解析与阅读均在本机浏览器完成，站点不收集、不上传任何个人数据。