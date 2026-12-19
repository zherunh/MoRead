# 移植说明（桌面端 → Android）

本文记录「墨悦 MoRead」从 Windows 桌面（Rust / Tauri 2 + 原生前端）迁移到 Android 的方案、接口、数据结构与测试结论。

## 1. 总体架构

```
┌──────────────────────────── APK ────────────────────────────┐
│  MainActivity (Java, 约 500 行)                              │
│   ├─ WebView（全屏，无 ActionBar，禁用缩放/滚动条）           │
│   ├─ shouldInterceptRequest: https://moread.local/*          │
│   │       → getAssets().open("www/…")，按扩展名给 MIME        │
│   ├─ WebChromeClient.onShowFileChooser → ACTION_OPEN_DOCUMENT │
│   ├─ WebViewClient.shouldOverrideUrlLoading → 外链交系统浏览器  │
│   ├─ onBackPressed → window.__androidBack() 返回 true 则拦截   │
│   ├─ onPause / onResume → window.__androidPause / Resume()    │
│   └─ @JavascriptInterface AndroidBridge（系统栏/全屏/常亮/震动/ │
│        分享/外链/Toast/退出/版本/HTTP 代理）                    │
│                                                              │
│  assets/www/  (index.html + css/app.css + 18 个 js + 字体图标) │
│    window.MR.{util,bridge,ui,db,store,zip,text,importer,      │
│               reader,library,notes,excerpts,stats,rss,ai,     │
│               settings,main}                                  │
└──────────────────────────────────────────────────────────────┘
```

要点：

- **为什么用 `https://moread.local/` 而不是 `file://`**：https 源拥有正常的 IndexedDB、WebStorage、FontFace 与 Selection 行为，不受 `file://` 的存储/跨源限制；请求在 `shouldInterceptRequest` 里直接从 APK assets 读取，不走网络。`shouldOverrideUrlLoading` 放行该域名的页面跳转，其余 http(s) 链接交给系统浏览器。
- **无 ES Modules / 无构建**：所有脚本是经典 `<script>`，按依赖顺序在 `index.html` 末尾加载：`icons → util → bridge → ui → db → store → zip → text → import → reader → library → notes → excerpts → stats → rss → ai → settings → main`。便于 WebView 直接加载，也便于无头浏览器起本地静态服务器调试。
- **原本的 Rust 后端全部用 JS 重写**：
  - 文件格式解析（Rust `formats.rs`）→ `zip.js`（自实现 ZIP 中央目录解析 + puff 风格 `inflateRaw`，支持 stored/deflate、UTF-8 与 GB18030 文件名）+ `text.js`（编码探测、HTML 净化、章节标题识别与 TXT 分章、Markdown 渲染）+ `import.js`（EPUB / FB2 / CBZ / Markdown / HTML 统一为书籍对象）。
  - 持久化（Rust 文件存储）→ `db.js` IndexedDB（失败自动回退 localStorage `mr_fb_*`）。
  - 网络请求（Rust reqwest）→ `bridge.http()` → `AndroidBridge.httpRequest`（原生线程池 `HttpURLConnection`，20s 连接 / 60s 读取，不受 CORS 与混合内容限制）。

## 2. 原生桥协议

JS 侧 `MR.bridge` 封装，原生侧为 `MainActivity.Bridge`（`@JavascriptInterface`）：

| JS 调用 | 原生方法 | 说明 |
| --- | --- | --- |
| `MR.bridge.setSystemBars(status, nav, darkStatus, darkNav)` | `setSystemBars(String,String,boolean,boolean)` | 设置状态栏/导航栏颜色与浅色图标（夜间模式用），Android 15 起交给系统 edge-to-edge 行为兜底 |
| `MR.bridge.setFullscreen(on)` | `setFullscreen(boolean)` | 沉浸式（隐藏状态栏） |
| `MR.bridge.keepScreenOn(on)` | `keepScreenOn(boolean)` | 阅读时常亮 |
| `MR.bridge.haptic()` | `haptic()` | 轻震动反馈（`Vibrator`，无权限） |
| `MR.bridge.shareText(text, title)` | `shareText(String,String)` | 系统分享面板 |
| `MR.bridge.openExternal(url)` | `openExternal(String)` | 用系统浏览器打开外链 |
| `MR.bridge.toast(msg)` | `toast(String)` | 原生 Toast（WebView 加载失败等场景） |
| `MR.bridge.exitApp()` | `exitApp()` | 关闭应用 |
| `MR.bridge.version()` | `getVersion()` | 读取 `versionName`（`1.0.0`） |
| `MR.bridge.http(url, {method, headers, body, timeout})` | `httpRequest(int id, String url, String method, String headersJson, String body)` | 异步 HTTP；结果通过 `window.__bridgeResolve(id, {ok, status, body, error})` 回传。JS 侧自带 `timeout + 5s` 兜底。上层 `httpJson()` 直接解析 JSON |

反向回调（原生 → JS，`evaluateJavascript`）：

| 回调 | 触发时机 | 语义 |
| --- | --- | --- |
| `window.__androidBack()` | 系统返回键 / 手势返回 | 依次处理：打开的对话框 → sheet 弹层 → 设置子页 → 阅读器 → AI → RSS → 回到书架 Tab → 返回 `false` 让原生 `finish()` |
| `window.__androidPause()` | `onPause` 与 `visibilitychange(hidden)` | 暂停计时、保存进度/设置/统计 |
| `window.__androidResume()` | `onPageFinished` / `onResume` | 恢复计时、刷新外观与系统栏 |

文件导入：页面内隐藏的 `<input type="file" multiple>`（`#filePick`）触发 `onShowFileChooser`；原生用 `ACTION_OPEN_DOCUMENT` + `CATEGORY_OPENABLE` + `EXTRA_ALLOW_MULTIPLE` + `*/*` 发起选择，`onActivityResult` 里同时兼容 `ClipData`（多选）与 `data.getData()`（单选），回传 `Uri[]`。

## 3. 数据存储（IndexedDB `moread` v1）

| store | 主键 | 内容 |
| --- | --- | --- |
| `kv` | 无 keyPath（out-of-line key） | `settings`（全局设置：主题/模式/强调色/背景/阅读默认值/字体名/自动翻页等）、`stats`（阅读统计：每日秒数、时段、连续天数、字数、次数）、`ai`（供应商/BaseURL/Key/模型/温度/自定义提示）、`rss_feeds`（订阅列表）、`rss_read`（itemId→已读）、`rss_cache_<feedId>`（解析后的条目 + 抓取时间） |
| `books` | `id`（`bk_…`） | 书籍元数据：`title/author/format/sourceName/size/wordCount/addedAt/lastReadAt/finished/fav/category/collections/reading{…}/progress{chapter,page,scroll,percent,chapterTitle,updatedAt}/highlights[]/bookmarks[]/hasCover` |
| `content` | `id`（= book id） | `{chapters:[{title,label,kind,no,volNo,volume,html}], images:{imgN:{type,data(ArrayBuffer)}}}`；封面不在此处 |
| `covers` | `id`（= book id） | 封面 `Blob`（EPUB 封面图 / CBZ 首页图），运行时转 `URL.createObjectURL` |
| `fonts` | `id` | 已导入字体 `{id,name,data(ArrayBuffer),addedAt}`，启动时用 `FontFace` 注册并补充到 `state.fonts` |

其它：AI 配置在 `localStorage["moread.ai"]` 有一份副本（启动早期同步读取），AI 历史在 `localStorage["moread.chat.v1"]`（最多 40 条）。备份导出为 JSON（`app: "MoRead"`, `settings, stats, ai, chat, books`），导入后写回并刷新页面。

## 4. 模块对照（桌面 → Android）

| 桌面（`MoRead/ui/js/`） | Android（`app/js/`） | 变化 |
| --- | --- | --- |
| `main.js`（侧边栏 + 顶栏 + 快捷键 + 小窗/番茄入口） | `main.js`（底部五栏 Tab + 顶栏 + 返回键栈） | 重写导航；去掉命令面板/小窗/番茄 |
| `library.js`（表格/网格、拖拽导入、右键菜单、番茄书库区） | `library.js` | 网格/列表双视图、FAB 导入、长按操作表、分类 chips、RSS 报纸横条内嵌首页 |
| `reader.js`（分页/滚动/双栏/竖排/奏折、TTS、锁屏） | `reader.js` | 重新实现分页（CSS 多栏 + `translateX` + 裁剪层）、触摸手势、选区浮动条、五色划线、书签、搜索定位、目录/进度/样式三个底部弹层 |
| `store.js`（Rust 命令封装、Tauri 存储） | `store.js` + `db.js` | IndexedDB 持久化；`readingCfgFor` 合并「全局默认 ← 本书快照」 |
| Rust `formats.rs` / `zip.rs` 等 | `zip.js` `text.js` `import.js` | 纯 JS 重写解析器，统一书籍对象结构 |
| `settings.js`（桌面 20+ 分区） | `settings.js` | 精简单页 + 5 个子页（外观主题/阅读偏好/字体管理/分类管理/关于），保留 AI、RSS、备份、清空 |
| `ai.js`（Tauri HTTP） | `ai.js` | 走 `bridge.httpJson`；OpenAI 兼容 7 家供应商；上下文引用条 |
| `rss.js` | `rss.js` | DOMParser 解析 RSS2/RDF/Atom，报纸式列表 + 文章页 + 已读 + 缓存 |
| `notes.js` / `excerpts.js` / `stats.js` | 同名模块 | 版式重做为卡片流；摘录支持多选导出；统计用 CSS 绘制柱状图与热力格 |
| `mini.js` `mini.html` `mini.css` `sync.js` `palette.js` `docs.js` `api.js` `bus.js` | （无） | 桌面专属，移除 |
| `icons.js` / `ui.js` / `util.js` | 同名模块 | 保留 SVG 图标精灵思路，新增 sheet / actionSheet / countdownConfirm / 长按 |

## 5. 移动端 UI 重写要点

- **设计语言**：延续桌面端的「新拟态」变量体系（`--bg/#E7EAF0`、`--surface`、`--sh-out/--sh-in`、`--accent/#6C79F0`），另加纸质、极简两套主题；三套主题都支持 日间/夜间/暖纸/护眼（随主题定义），并可用强调色、背景色自定义。
- **移动版式**：视图容器 `height: 100%; overflow: hidden`，只有中间列表区滚动（`-webkit-overflow-scrolling: touch`，隐藏滚动条）；顶栏 `padding-top: calc(var(--safe-top) + 16px)`，底部 Tab 栏与 FAB 叠加 `env(safe-area-inset-bottom)`；所有可点区域 ≥ 44×44；`touch-action: manipulation` 去 300ms 延迟与双击缩放；`user-select: none` 防误选（正文与输入框单独放开）。
- **触控交互**：书架长按 460ms / 右键（桌面浏览器调试）弹操作表；阅读器单指轻点左 28% 上一页、右 28% 下一页、中间切 UI；横滑 > 52px 且 < 700ms 翻页，拖动时页面跟手位移 0.55 倍，松手回弹；有选区时不翻页。
- **底部弹层**：`MR.ui.sheet()` 统一从底部滑入（圆角顶 + 抓手 + 遮罩点击关闭），承载目录、进度、样式、搜索、书籍操作、AI 配置、RSS 管理等，替代桌面端的右键菜单与浮动面板。
- **返回键**：`window.__androidBack()` 按打开的层级逐层关闭。
- **WebView 适配**：`html { -webkit-text-size-adjust: 100%; text-size-adjust: 100% }` 关闭字体放大（否则移动端字体提升会让分页文字溢出被裁切）；`:root` 使用 `--safe-top: env(safe-area-inset-top, 0px)`；`viewport-fit=cover`；沉浸阅读时由 `bridge.setFullscreen` 隐藏状态栏。

## 6. 阅读器分页实现（本轮重点修复）

- 每个章节渲染为 `.ch-head`（章节编号 `第一章`、标题、装饰线）+ 净化后的正文 HTML；最后一章末尾追加「文末卡片」（书名、作者、字数/时长/笔记统计、分享按钮）。
- 翻页模式 DOM：`.reader-page[overflow:hidden; padding: mt mx mb] > .rd-clip[overflow:clip] > #readerContent[height:100%; column-width:var(--r-colw); column-gap:0; column-fill:auto]`。
  - `measurePages()`：`cw = readerPage.clientWidth - margin*2` → 写 `--r-colw: cw`；`pageCount = round(content.scrollWidth / cw)`（多栏溢出宽度即总栏数）；`showPage()` 对 `#readerContent` 做 `translateX(-page * cw)`；拖动手势临时叠加 `dx * 0.55` 预览位移。
  - 修复 1：**列溢出裁剪**。多栏布局的列水平溢出的是多栏容器自身盒子，原先 `overflow:hidden` 在 `.reader-page`（裁剪于 padding 边），导致下一页首列的几个字从右侧页边距露出来、正文看起来被“裁切”。新增 `.rd-clip` 裁剪层（宽高 = 内容盒）包住 `#readerContent`，列溢出在内容盒边界被裁掉。
  - 修复 2：**移动端字体放大**。`text-size-adjust` 未设置时，移动模拟/WebView 会对大段正文做字体提升（实测约 19px → 23px），而折行仍按原宽度计算，导致行尾溢出。设置 `-webkit-text-size-adjust: 100%` 后彻底恢复。
  - 修复 3：EPUB 正文若首个元素是标题且与章节标题相同，在导入阶段就去掉（避免与 `.ch-head` 标题重复），其它正文 `h1` 也补了统一样式。
- 滚动模式：`.reader-scroll[overflow-y:auto; touch-action: pan-y]`，进度以 `scrollTop` 记录，滚动回顶（<120px）视为当前章开头。

## 7. 测试记录

环境：Windows 本机 · Node v22 · Python 3.13 · JDK 17 · headless Microsoft Edge（Chromium 内核）+ DevTools 协议（CDP）模拟手机视口 `390×844 @2x`、`mobile:true`、触摸事件开启；静态服务器 `python -m http.server` 指向 `app/`。

| 用例 | 结果 |
| --- | --- |
| `node --check app/js/*.js` × 18 | 全部通过 |
| `MR.zip.readZip`（Node 冒烟：stored/deflate、中文文件名） | 解压结果与原始一致 |
| TXT 导入（无章节标题） | 切成 3 章（`第 1 节` 模式），笔记/进度结构正常 |
| EPUB 导入（2 章、含图片、封面、`<script onclick>`） | 标题作者正确、封面生成 Blob URL、图片 `img1` 渲染为 Blob、脚本/事件属性被清除、首章重复标题去除 |
| 书架渲染 | 空状态 → 导入后 2 张卡片（EPUB 真封面 + TXT 渐变封面）、继续阅读卡出现；chips/排序/网格列表/FAB 正常 |
| 阅读器翻页 | 390×844 下内容宽 346、2 页；右点/左点翻页、跨章、中间切 UI、目录 2 项跳转、搜索 8 处命中并跳转、进度面板正常 |
| 样式弹层 | 3 个 tab、3 个滑杆、8 个模式 pill、5 个字体；切夜间后 `--r-bg=#15181E`、`rootMode=dark`；三张截图（日/夜/划线）版面无裁切、无溢出 |
| 选区划线 + 书签 | 选区浮动条 5 个按钮；绿色划线写入 highlights 并渲染 `mark.hl`；书签后按钮变实心；关闭后「继续阅读」进度与笔记/摘录/统计均出现数据 |
| 笔记 / 摘录 / 统计 | 2 条笔记卡片；摘录 2 条可多选（底部条显示「已选 1 条」）；统计 4 张卡 / 30 天柱 / 12 时段热力格 |
| 设置 5 个子页 | 外观/阅读/字体/分类/关于 打开与返回正常；切纸质主题 `state.theme=paper`、`.theme-card.active` 正确，切回新拟态正常 |
| AI | 打开页与配置弹层：7 家供应商、默认 `https://api.deepseek.com/v1`、返回后全部关闭 |
| RSS 解析 | RSS 2.0（含 `content:encoded`、相对链接图片转绝对）2 条、Atom 1 条、表单存在；解析失败/未配置走提示 |
| 控制台 | 0 error / 0 warning |
| `python build.py` | 成功：`dist/MoRead_Android_1.0.0.apk` 3.16 MB |
| `pureapk info` | `com.moread.android` 1.0.0(1)，minSdk 23，targetSdk 34，Label 墨悦，Signed(v1,v2)，16KB Aligned，Universal |
| `pureapk verify` | 完整性 / 结构解析 / 对齐全部通过 |

## 8. 已知限制与后续可做

- **未在真机/模拟器验证**：本机没有 `adb` 设备，APK 的运行时表现（WebView 版本差异、系统文件选择器交互、状态栏配色、软键盘 adjustResize）只做了静态校验与 Chromium 无头浏览器模拟；建议首次装机后先走一遍「导入 → 阅读 → 划线 → 退出重进」。
- **RSS 真实网络抓取**：在浏览器调试时受 CORS 限制走 `fetch` 回退只能测解析；在 Android 上走原生 `HttpURLConnection` 不受 CORS 限制，但未实机联网验证。另：`parseFeed` 使用严格 XML 解析，遇到未声明命名空间前缀的非法 feed 会提示「订阅源不是有效的 XML / RSS」。
- **纯文本大文件**：整本读入内存后用 JS 切章，几十 MB 的 TXT 可能耗时数秒（导入弹层有逐项状态提示）。
- **PDF** 不在支持格式内；如需支持，可新增原生 `PdfRenderer` 转图片后在 `import.js` 里作为 `comic` 型章节接入。
- **应用图标**由 `app/assets/icon-128.png` 缩放生成（无自适应图标前景/背景分层，Android 8+ 会加圆形/圆角遮罩）。

## 8.1 安装问题排查（清单与资源编译修复）

首版 APK 发出后排查了安装失败的可能原因，发现并修复了两处真实缺陷（不影响 JS 逻辑，不需要重新跑端到端测试）：

1. **清单属性类型错误**：pureapk 的 `AxmlEncoder` 只识别 `@0x…` / 纯数字 / 布尔 / `0x…` 数值，源码里写成
   `@android:style/Theme.Material.Light.NoActionBar`、`@mipmap/ic_launcher`、`singleTask`、`adjustResize`、
   `orientation|screenSize|…` 的五个属性都被编成了 `TYPE_STRING`。真机上 `android:theme` / `android:icon` 取不到资源、
   `launchMode` / `configChanges` / `windowSoftInputMode` 回退为 0（旋转重建 Activity、软键盘不 adjustResize）。
   `build.py` 新增 `compile_manifest()`：编译前把这几项替换成 `@0x01030241`（Theme.Material.Light.NoActionBar）、
   `@0x7f020000`（mipmap/ic_launcher）、`2`（singleTask）、`0x10`（adjustResize）、`0xFB0`（configChanges 位掩码），
   再交给 `AxmlEncoder` 编码成 `TYPE_REFERENCE` / `TYPE_INT_DEC` / `TYPE_INT_HEX`。
2. **图标资源路径不存在**：旧 `resources.arsc` 的 `mipmap/ic_launcher` 指向 `res/mipmap/ic_launcher.png`，而 APK 里只有
   `res/mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png`。`build_arsc()` 改为给 mipmap 生成 5 个密度配置变体
   （160/240/320/480/640 dpi，`CONFIG_DENSITY`），每个变体指向对应的真实路径。

修复后自检：AXML 属性类型为 `theme:vtype=0x01 data=0x1030241`、`icon:vtype=0x01 data=0x7f020000`、`launchMode:0x10/2`、
`configChanges:0x11/0xfb0`、`windowSoftInputMode:0x11/0x10`；arsc 5 个图标路径均存在于 APK；v2 内容摘要按规范重算一致、
RSA 签名用 JDK `Signature("SHA256withRSA")` 验签通过；v1 的 34 个条目摘要全部一致。

其它常见安装失败（与 APK 本身无关，需按提示处理）：

- 国产 ROM 安全拦截（华为/荣耀「纯净模式」、小米「安全守护 / 需登录账号」、OPPO/vivo「未知来源」）：选「继续安装 / 允许安装未知应用」。
- 纯血鸿蒙 HarmonyOS NEXT 不能安装 APK；需要 Android 6.0（minSdk 23）及以上设备。
- 「应用未安装」若曾装过其它签名的同包名版本，先卸载旧版。
- 传输后文件损坏：正确文件大小 3,316,142 字节，SHA-256 `FE6C82C23DB84463121BDF9D9E65692D0D5142EAFD44E041BFE6526D83490743`。

## 9. 构建与升级

```powershell
cd D:\mainly\table\project\Foryereader\MoRead_Android
python build.py         # 产出 dist/MoRead_Android_1.0.0.apk
```

- 升级版本：改 `android/AndroidManifest.xml` 的 `versionCode/versionName`（`build.py` 从 manifest 读取）。
- 换签名：`android/moread-release.keystore`（storepass/keypass `moread2026`，alias `moread`）；首次构建若密钥不存在 `build.py` 会生成（用 `keytool`）。
- 仅改前端时也可直接重打：`python build.py` 会重新复制 `app/` 到 `build/assets/www` 并打包。
- 浏览器快速调试：在 `MoRead_Android` 目录执行 `python -m http.server 8123 --directory app`，访问 `http://127.0.0.1:8123/index.html`（此时 `MR.bridge.has=false`，HTTP 请求走 `fetch` 回退，其余功能与 WebView 一致）。
## 10. v1.10 变更记录（手机版）

- 版本：`AndroidManifest.xml` versionCode 2 / versionName 1.10；`build.py` VERSION_NAME="1.10"、APK_NAME `MoRead_Android_1.10.apk`。
- 新增 `app/js/hanzi.js`：从桌面 `reader.js` 的 `S2T_PAIRS`（448 字符 = 224 对）提取，提供 `MR.hanzi.text/char/node/label/size`；`node()` 用 TreeWalker 遍历文本节点跳过 pre/code/script/style，1:1 等长替换不破坏划线偏移。
- `store.js`：`pageMode` 允许 `"memorial"`；新增 `convert`（none/s2t/t2s）与 `davUrl/davUser/davPass/davBooks/davAuto`；导出 `normPageMode/normConvert`，`readingCfgFor` 透传 convert。
- `reader.js`：`R.side` 三态 `paged|scroll|memorial`；`layoutMemorial()` 复用 `#readerScroll` 展平章节外壳，每块 `writing-mode: vertical-rl; height: 100%`，宽度按列换算 `--sheet-w`，用 `scrollLeft = max*(1-ratio)` 以最右为开头；进度额外保存 `progress.mem`；点击左/右 28% 切章、中间切 UI；样式面板新增「奏折」与「原文/简→繁/繁→简」；`measurePages()` 改用 `#readerClip.clientWidth`。
- `app.css`：新增 `@font-face` CangerJinkai / SourceHanSerif；`--font-display` 指向 FZXBS；追加 `.reader-scroll.memorial` 样式。字体只保留 source-han-serif-sb、canger-jinkai、fzxbs、MiSans Regular/Medium。
- 新增 `app/js/sync.js`（`MR.sync`）：WebDAV 根 `MoRead/`（library.json / settings.json（密码清空）/ stats.json / books/<id>.zip）；`test()`、`runSync(upload|download|merge)`、`autoSync()`；自研 CRC32 + store ZIP；合并策略见 README。
- `bridge.js`：新增 `httpBytes()`（哨兵请求头 `X-MoRead-Res-B64` / `X-MoRead-Req-B64`）；`MainActivity.java` 的 `doHttp` 支持 headers JSON、Base64 请求/响应，并新增 `rawHttp()`（原始 Socket/SSLSocket 实现 MKCOL/PROPFIND 等非标准方法，支持 chunked 与 gzip）。
- `main.js`：启动后按 `davAuto && davUrl` 延迟 4s 自动同步。

## 11. v1.10 校验记录（手机版 / Pad 版）

- APK 签名：`testzip=None`；v1 摘要全部一致；v2 摘要按规范（chunks → 顶层 SHA-256）重算与 APK Signing Block 中 stored digest 一致（`apk_v2digest.py`）。
- 资源：`resources.arsc` 5 档 mipmap 路径均存在；`assets/www/assets/fonts/` 含 5 个字体文件（source-han-serif-sb / canger-jinkai / fzxbs / MiSans-Regular / MiSans-Medium）。
- 前端冒烟（无头浏览器，390×844@2x）：导入 TXT → 打开 → 样式面板 pill `paged/scroll/memorial`、`none/s2t/t2s` → 奏折起始最右、中间滚动 17%、左右分区切章 → 简繁替换生效 → 设置子页与 WebDAV（内存 mock：test/upload/merge/清库后 download 恢复）全部通过；字体 `document.fonts.check` 全 true；0 异常。
- 2026-12-19 最终包（measurePages 修复后）：`dist/MoRead_Android_1.10.apk` 7,282,863 字节，SHA-256 `5118009CB66E538424EF64786898AFCFB3378BF5C2AB38DA99A82E54828205E8`。
