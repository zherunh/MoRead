# 墨悦 MoRead

<p align="center"><img src="MoRead/ui/assets/logo.png" width="104" alt="墨悦"></p>

<p align="center"><strong>MoRead</strong><br>本地优先的多端电子书阅读器 · Windows / macOS / Android / Android Pad / iOS / iPadOS HD / Web</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.17-6C79F0?style=flat-square" alt="Version">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Android%20%7C%20iOS%20%7C%20Web-0078D4?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
</p>

墨悦是一款本地电子书阅读器，面向长时间阅读场景。书库、进度、笔记与统计均保存在本机，无需账号，不依赖网络。Windows / macOS 桌面版与 iPad HD 版基于 Rust、Tauri 2 构建；Android 手机版 / Pad 版与 iPhone 版为纯 WebView 架构（原生 JavaScript + 很薄的 Java / Swift 桥接），不依赖 Gradle / Android Studio / Xcode 工程文件，一条命令即可出包；Web 版为纯静态网页应用，不需要任何服务器端运行时，可直接部署到 InfinityFree 等免费静态主机。

> **v1.17 已加入 macOS、iOS、iPadOS HD 与 Web 四端，并上线 GitHub Actions 全自动多端构建**。各端由 CI 在真实 macOS / Windows / Linux 运行器上编译，成品见 GitHub Release（Web 版随源码托管，不单独发布 Release）。本版发布说明见 [docs/releases/v1.17.md](docs/releases/v1.17.md)，安装与使用声明见 [INSTALL-NOTICE.md](INSTALL-NOTICE.md)（安装包内为纯文本版 `INSTALL-NOTICE.txt`）。

## 一、七端一览

| 版本 | 目录 | 平台 | 包名 / 产物 | 版本 |
| --- | --- | --- | --- | --- |
| Windows 桌面版 | [`MoRead/`](MoRead/) | Windows 10/11 x64（WebView2） | `MoRead.exe` 便携版 + `MoRead_v1.17_Setup.exe` 安装包 | 1.17 |
| macOS 桌面版 | [`MoRead_MacOS/`](MoRead_MacOS/) | macOS 10.15+（Apple Silicon / Intel 通用） | `MoRead_1.17_macOS_universal.dmg`（另附 `.zip`） | 1.17 |
| Android 手机版 | [`MoRead_Android/`](MoRead_Android/) | Android 6.0+（minSdk 23 / targetSdk 34） | `com.moread.android` → `MoRead_Android_1.17.apk` | 1.17 |
| Android Pad 版 | [`MoRead_Android_Pad/`](MoRead_Android_Pad/) | Android 6.0+，横竖屏自适应 | `com.moread.pad` → `MoRead_Android_Pad_1.17.apk` | 1.17 |
| iOS 手机版 | [`MoRead_iOS/`](MoRead_iOS/) | iOS / iPadOS 14.0+ | `com.moread.ios` → `MoRead_iOS_1.17.ipa`（未签名，需自签） | 1.17 |
| iOS HD 版（iPad） | [`MoRead_iOS_HD/`](MoRead_iOS_HD/) | iPadOS 14.0+ | `com.moread.ioshd` → `MoRead_iOS_HD_1.17.ipa`（未签名，需自签） | 1.17 |
| Web 网页版 | [`MoRead_Web/`](MoRead_Web/) | 现代浏览器（桌面 / iPad / 手机自适应） | 纯静态站点：`index.html`（桌面与 iPad / 平板共用）+ `mobile.html`（手机）+ `books/`（作者推荐 EPUB），可直接上传 InfinityFree | 1.17 |

- 手机版与 Pad 版 Android 包名不同，可在同一台设备上共存安装。
- iOS 手机版是 Android 手机版前端的直接移植（同一套移动端 UI + Swift WKWebView 原生壳）；iOS HD 版移植 Windows 桌面端的界面与 Rust 后端，按 iPad 触控场景裁掉了无法使用的桌面专属功能（见下文对照表）。
- Web 版以 Windows 桌面版为功能蓝本移植为纯浏览器应用，iPad / 平板与桌面共用 `index.html`，检测到手机时跳转 `mobile.html`；桌面与平板支持双栏阅读，并提供「作者推荐」作为无法导入本地文件时的兜底书源，详见 [`MoRead_Web/README.md`](MoRead_Web/README.md)。

## 二、界面

Windows / macOS 桌面版包含书架、阅读页、独立设置窗口与 AI 问答页。截图使用示例书库，不含个人数据。【不保证为最新版截图】

<p align="center">
  <img src="docs/screenshots/home.webp" alt="墨悦书架" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/reader.webp" alt="墨悦阅读页" width="49%">
  <img src="docs/screenshots/settings.webp" alt="墨悦设置页" width="49%">
</p>

<p align="center">
  <img src="docs/screenshots/ai.webp" alt="墨悦 AI 问答" width="100%">
</p>

Android 手机版、Pad 版与 iOS 手机版全部 UI 为移动端重写：手机为底部五栏 Tab + 底部弹层；Pad 版在横屏/大屏下沿用桌面式侧栏与书架多列布局。iOS HD 版沿用桌面式的侧栏 + 书架 + 设置面板（设置以应用内覆盖层打开）。

## 三、安装

### Windows 桌面版

系统要求：Windows 10 / 11（x64），以及 Microsoft Edge WebView2 Runtime（系统通常已预装）。直接运行 `MoRead.exe` 便携版，或使用 `MoRead_v1.17_Setup.exe` 安装包（Inno Setup，可选文件关联与桌面快捷方式，由 `mrd.iss` 生成）。

- 数据目录：程序目录下的 `user\`（不可写时回退到 `%APPDATA%\com.moread.desktop\`）；缓存位于 `temp\`。
- 数据目录可在「设置 → 存储」中迁移；便携模式在 exe 同目录放空的 `moread.portable`，数据写入 `MoReadData\`。
- 支持格式：EPUB、TXT、Markdown、FB2、HTML、带文字层的 PDF、CBZ / ZIP 漫画。
- 程序未做代码签名。若 Windows 提示「已保护你的电脑」，请选择「更多信息 → 仍要运行」。

### macOS 桌面版

系统要求：macOS 10.15+，Apple Silicon 与 Intel 通用二进制。

- 下载 `MoRead_1.17_macOS_universal.dmg`，把 `MoRead.app` 拖进「应用程序」。
- 本包为 **ad-hoc 签名、未公证** 的开发版。首次打开若被 Gatekeeper 拦截，请右键 `MoRead.app` → 打开；或在终端执行 `xattr -dr com.apple.quarantine /Applications/MoRead.app` 后重试。
- 数据目录：`~/Library/Application Support/com.moread.macos/`；缓存：`~/Library/Caches/com.moread.macos/temp/`。
- 与 Windows 版共用同一套界面与功能（书架、阅读、独立设置窗口、阅读小窗、AI、RSS、WebDAV、番茄书库、系统托盘、老板键等）。系统字体列表在 macOS 上暂为空（可导入字体文件使用）；「打开数据目录」使用 Finder，「打开外部链接」使用默认浏览器。
- 首次打开会请求「辅助功能 / 输入监控」权限以启用老板键全局快捷键，拒绝不影响其他功能。

### Android 手机版 / Pad 版

- 手机版：`MoRead_Android_1.17.apk`（`com.moread.android`，versionCode 3）。
- Pad 版：`MoRead_Android_Pad_1.17.apk`（`com.moread.pad`，versionCode 2）。可装在平板或手机，支持横竖屏旋转。
- 两包使用同一签名密钥（`moread2026`），可直接覆盖安装旧版本；包名不同则可同时安装。
- 首次启动为空书架，点右下角 **＋** 用系统文件选择器导入（可多选）。
- 国产 ROM 的安全拦截（纯净模式、未知来源等）需手动允许；HarmonyOS NEXT 不支持 APK。

### iOS 手机版 / iOS HD 版

- 系统要求：iOS / iPadOS 14.0+。两个 IPA 均为 **未签名 ad-hoc 包**，不能直接通过 App Store 安装，需要用 AltStore、SideStore、Sideloadly、Impactor 或自购开发者证书重签后安装。
- iOS 手机版：`MoRead_iOS_1.17.ipa`（`com.moread.ios`），与 Android 手机版相同的移动端界面与功能；原生 Swift 壳内置 `127.0.0.1` 本地 HTTP 服务，因此 IndexedDB / localStorage 持久化与 Android 行为一致。
- iOS HD 版：`MoRead_iOS_HD_1.17.ipa`（`com.moread.ioshd`，应用名「墨悦 HD」），面向 iPad，还原 Windows 桌面端界面与 Rust 解析后端；首次打开为应用内设置，无需独立窗口。
- 导入书籍：阅读界面/书架中的「导入」会弹出系统文件选择器（从「文件」App 或 iCloud Drive 选择 EPUB / TXT / MD / FB2 / HTML / PDF / CBZ / ZIP，可多选）；字体导入、设置导入 / 导出也走系统文件选择器。
- iOS 上卸载重装会清空本地书库与进度，请善用「设置 → 存储 → 数据备份（JSON）」或 WebDAV 同步。

### Web 网页版（静态部署，无需服务器运行时）

`MoRead_Web/` 是纯静态网页应用：InfinityFree 等免费主机只负责分发 HTML / CSS / JS / 字体文件，不需要 PHP、数据库、Node 或任何服务端程序。

- 将 `MoRead_Web/` 下全部文件（保持 `css/`、`js/`、`assets/` 相对位置不变，字体文件必须一起上传）上传到 InfinityFree 的 `htdocs/`，访问域名即可；完整步骤、Cookie 说明与边界见 [`MoRead_Web/README.md`](MoRead_Web/README.md)。
- 入口与适配：根目录 `index.html` 为桌面 / 平板共用宽屏版（含设备检测，检测到手机 UA / 手机分辨率时自动跳转 `mobile.html`；iPad 与平板不再跳转 Pad 页）；可用 `?desktop=1` / `?mobile=1` 强制指定，`?pad=1` 等同于桌面版；旧 `pad.html` 仅保留自动跳转到 `index.html?desktop=1`。
- 作者推荐：`MoRead_Web/books/` 目录下放入 `.epub` 文件即可（连同 `books/.htaccess` 的 `Options +Indexes` 一起上传，Web 版会自动发现并显示在书架「作者推荐」；不支持目录索引的托管可改用 `books/manifest.json`）。点击卡片即可下载解析并直接阅读，作为访客无法导入本地文件时的兜底书源。
- 双栏阅读（仅 Web 的桌面 / 平板入口，手机版不提供）：阅读器「样式 → 版式 → 分栏」或设置「阅读偏好 → 双栏阅读」，左右翻页模式下每屏显示两栏；窗口过窄或滚动 / 奏折 / 漫画模式自动回退单栏。
- 本地预览：`cd MoRead_Web && python -m http.server 8765`，浏览器打开 `http://127.0.0.1:8765/`（请勿直接双击 `file://` 打开）。
- 数据保存：书籍正文与封面保存在浏览器 IndexedDB；阅读进度在写入 IndexedDB 的同时写入 Cookie（`moread_progress`，最多保留最近约 40 本、约 3.6 KB，超出自动裁剪）并在下次打开时回填；主题、排版等本地设置额外镜像到 localStorage；AI 配置与对话保存在 localStorage。
- 导入格式：EPUB、TXT、Markdown、FB2、HTML、CBZ / ZIP 漫画；**仅使用随站点托管的 4 款字体**（`assets/fonts/`，不读取系统字体、不支持导入本地字体）。
- 为 Web 端砍掉的功能：阅读小窗、番茄书库、系统托盘 / 老板键 / 全局快捷键、窗口控制与置顶、命令面板、WebDAV 同步、PDF 解析、数据目录迁移、锁屏密码、系统字体读取与本地字体导入、拖拽系统文件导入。AI 问答与 RSS 保留，但由浏览器直连目标服务，若目标未开放 CORS 可能请求失败。
- 更新与修复类改动随源码推送到 GitHub 仓库，不发布新的 Release 资产。

## 四、功能对照

| 能力 | Windows | macOS | Android 手机 | Android Pad | iOS 手机 | iOS HD | Web |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 书库 / 分类 / 搜索 / 排序 / 网格列表 | ✓ | ✓ | ✓ | ✓（大屏多列） | ✓ | ✓ | ✓ |
| EPUB / TXT / Markdown / HTML / FB2 / CBZ 导入 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| PDF 解析 | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ |
| 翻页 / 滚动阅读，三主题 × 多显示模式 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 奏折模式（竖排纸页） | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 繁简转换 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 划线 / 笔记 / 书签 / 全书搜索 / 摘录整理 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 阅读统计 / 阅读卡片 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| RSS 订阅 / AI 问答 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓（受 CORS 限制） |
| WebDAV 同步 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| 备份导出 / 导入（JSON） | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 界面动效（v1.17 增强） | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 设置以独立窗口 / 小窗呈现 | ✓ | ✓ | ✗（应用内） | ✗（应用内） | ✗（应用内） | ✗（应用内覆盖层） | ✗（应用内子页面） |
| 界面缩放（90%–140%） | ✓ | ✓ | — | — | — | ✗（由 iPadOS 显示缩放替代） | —（用浏览器缩放） |
| 阅读小窗（独立悬浮窗） | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| 系统托盘 / 窗口置顶 / 老板键 / 全局快捷键 | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| 番茄书库（BetterTND） | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| 数据目录迁移 / 拖动导入 / 命令面板 | ✓ | ✓ | ✗ | ✗ | ✗（用 JSON 备份替代迁移） | ✗ | ✗ |
| 系统字体枚举 / 锁屏密码 | ✓ | 部分（导入字体） | ✗（字体走文件导入） | ✗（字体走文件导入） | ✗（字体走文件导入） | 部分（导入字体） | ✗（仅站点托管的 4 款内置字体） |
| 横竖屏 / 多端尺寸适配 | 窗口响应式 | 窗口响应式 | 竖屏优先 | ✓ 横竖转屏自适应 | ✓ 竖屏优先 / 可转横屏 | ✓ 横竖屏自适应 | ✓ 桌面 / 平板共用桌面版，手机自动跳转 mobile.html |
| 双栏阅读 | ✓ | ✓ | — | — | — | — | ✓ 仅 Web 桌面 / 平板 |

### iOS HD 相对 Windows 桌面版裁剪的功能

iPadOS 只允许应用运行单个前台窗口且没有桌面级窗口管理，「无法使用的功能」直接隐藏而非报错：

- 阅读小窗、系统托盘、老板键 / 全局快捷键、窗口置顶 / 最小化 / 最大化 / 拖拽（标题栏隐藏，界面铺满并适配安全区）。
- 番茄书库（BetterTND 为 Windows 程序，无法在 iPad 运行）。
- 独立设置窗口 → 改为应用内覆盖层（侧栏「设置」直接打开）。
- 数据目录迁移、下载位置选择（iOS 沙盒限制；使用系统文件选择器导出 / 导入设置备份）。
- 拖拽文件导入（改用系统文件选择器）、命令面板按钮（保留快捷键逻辑，触控下不显示入口）。

### 内置字体（移动端）

Android 手机 / Pad 与 iOS 手机只保留以下 4 款内置字体（其余旧内置字体已剔除），另支持用户导入 ttf / otf / woff / woff2：

| 字体 | 用途 | 文件 |
| --- | --- | --- |
| 思源宋体 SemiBold | 默认正文字体 `serif` | `app/assets/fonts/source-han-serif-sb.woff2` |
| 仓耳今楷 04 W04 | 楷体风格 `canger`（兼容旧 `kai`） | `app/assets/fonts/canger-jinkai.woff2` |
| 方正小标宋 | 标题 / 展示字体 `fzxbs` | `app/assets/fonts/fzxbs.woff2` |
| MiSans（Regular / Medium） | 界面字体 `sans` | `app/assets/fonts/MiSans-*.woff2` |

## 五、v1.17 更新要点

### 全新平台

- **macOS 桌面版（`MoRead_MacOS/`）**：移植自 Windows 版，完整保留全部桌面功能；`windows-sys` 依赖改为仅 Windows 条件编译，`explorer` / `rundll32` 等替换为 macOS 的 `open`，临时目录迁移到 `~/Library/Caches/com.moread.macos/temp`，应用标识 `com.moread.macos`，生成 `.dmg` 与 `.zip` 通用二进制包。
- **iOS 手机版（`MoRead_iOS/`）**：直接移植 Android 手机版前端，新增 Swift 原生壳（`AppDelegate.swift`、`ViewController.swift`、`LocalServer.swift`）：WKWebView + 127.0.0.1 本地 HTTP 资源服务、`window.AndroidBridge` 兼容层、URLSession 原生网络代理（保留自定义 HTTP 方法 / 二进制 base64 协商头）、系统文件选择器返回真实 `File` 对象、分享面板、触感反馈、状态栏 / 全屏 / 常亮控制、前后台 pause / resume 事件。
- **iOS HD 版（`MoRead_iOS_HD/`）**：Tauri 2 iOS 移动端工程，复用 Windows 版 Rust 后端与界面；为 iOS 目标增加大量条件编译（托盘、全局快捷键、`rfd` 文件对话框、多窗口命令改为 `tauri-plugin-dialog` / 安全桩函数），前端在 iPad 上以应用内设置覆盖层呈现设置，并隐藏小窗、番茄书库等桌面专属入口。
- **Web 网页版（`MoRead_Web/`）**：以 Windows 版为功能蓝本的纯静态网页应用。两套主入口：`index.html`（桌面宽屏侧栏版，iPad / 平板与电脑共用同一份 HTML / CSS，内置设备检测，手机自动跳转）、`mobile.html`（手机适配）；`pad.html` 仅作旧链接重定向。桌面与平板 Web 支持双栏阅读（手机版不提供）；书架「作者推荐」自动读取 `books/` 下的 EPUB，点击即可直接阅读，作为文件无法导入时的兜底书源。解析、存储与阅读器全部由浏览器端原生 JavaScript 实现；书籍存 IndexedDB，阅读进度额外写入 Cookie（`moread_progress`，超出自动裁剪并可在下次打开时回填），设置镜像到 localStorage；字体仅使用随站点托管的 4 款内置字体；砍掉小窗、番茄书库、快捷键、系统托盘、WebDAV、PDF 等无法在浏览器实现的功能，保留 AI 问答、RSS、EPUB / TXT / Markdown / FB2 / HTML / CBZ 导入、笔记摘录统计与备份恢复。无需服务器运行时，直接上传 InfinityFree 即可访问（说明见 [`MoRead_Web/README.md`](MoRead_Web/README.md)）。

### 动效增强（Windows / macOS / Android 手机 / Android Pad / iOS 手机 / iOS HD）

- 切换页面 / 标签：整页轻柔淡入上浮；侧栏 / 底部导航选中图标弹跳，底部选中胶囊缩放浮现。
- 书墙：卡片交错延迟入场；桌面版封面悬停增加斜向扫光与层次提升；移动端按压封面有回弹缩放。
- 阅读器：切章按方向滑入（下一章自右、上一章自左淡入）；保留原有分页滑动过渡。
- 设置：桌面版设置页签切换内容区上浮淡入，页签按钮按压缩放；iOS HD 的设置面板沿用同一动效。
- 统计：柱状图自底部生长动画（桌面版 `chart-bar` / `st-bar` 与移动端 `bars`）。
- 弹层与反馈：移动端底部弹层采用带回弹的缓动、对话框弹性缩放 + 淡入、Toast 弹跳入场、FAB 悬浮按钮入场与按压缩放；桌面版按钮 / 图标按钮按压缩放、弹层内容轻柔入场。
- 主题切换：桌面版（含 macOS 与 iOS HD）切换主题 / 明暗 / 高对比度时短暂开启全局柔和颜色过渡。
- 全部新增动效均遵循 `prefers-reduced-motion`，系统开启减弱动态效果时自动禁用。

### 其他

- 版本号统一升级至 **1.17**（Windows / macOS / Android 手机 / Android Pad / iOS / iOS HD / Web）。
- 新增纯静态 Web 网页版（`MoRead_Web/`，随源码托管，不发布 Release 资产），并在根目录 README 与 Web 版 README 中补充 InfinityFree 免费静态托管部署说明。
- 新增 GitHub Actions 工作流 [`.github/workflows/build.yml`](.github/workflows/build.yml)：Windows、Android（手机 / Pad）、macOS 通用包、iOS、iOS HD 五类任务并行构建，推送 `v*` 标签或手动触发 `release` 时自动发布 GitHub Release 并上传全部产物。
- 修复 / 调整：Android 手机与 Pad 的 `versionCode` 分别升至 3 / 2；各端关于页、导出备份版本号、WebDAV User-Agent 同步更新为 1.17。

## 六、构建

所有平台的构建均已接入 GitHub Actions（`.github/workflows/build.yml`），在仓库页面 **Actions → Build & Release v1.17 → Run workflow** 即可无人值守出包；推送 `v1.17` 标签会自动构建并创建 Release。

### Windows 桌面版

需要 Rust（`x86_64-pc-windows-msvc`）、Visual Studio 2022 Build Tools（MSVC 与 Windows SDK）以及 WebView2 Runtime。

```powershell
cd MoRead
cargo tauri build --no-bundle   # 或 cargo +nightly-x86_64-pc-windows-msvc build --release
# 产物：target\release\moread.exe（复制为 MoRead\MoRead.exe 后可运行 mrd.iss 生成安装包）
```

发布配置启用了体积优化、LTO、单代码生成单元、`panic = "abort"` 与 strip，单文件约 10 MB。

### macOS 桌面版（须在 macOS 上执行）

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cd MoRead_MacOS
cargo tauri build --target universal-apple-darwin --bundles app
# .app 位于 target/universal-apple-darwin/release/bundle/macos/MoRead.app，可自行 hdiutil 打 DMG
```

### Android 手机版 / Pad 版

环境要求：Python 3.10+，JDK 17（`javac` / `java` 在 PATH 中），`pureapk`（`pip install pureapk`）；`.tools/` 中需有 `r8.jar` 与 `platform-34/**/android.jar`（CI 会自动下载，本地可按 `.github/workflows/build.yml` 中同名步骤获取）。

```powershell
cd MoRead_Android        # 手机版
python build.py          # → dist\MoRead_Android_1.17.apk
cd ..\MoRead_Android_Pad # Pad 版
python build.py          # → dist\MoRead_Android_Pad_1.17.apk
```

`build.py` 步骤：生成 5 档 mipmap 图标 → 手写二进制 `resources.arsc` → `javac` 编译 `MainActivity.java` → `r8 D8` 转 `classes.dex` → 复制 `app/` 到 `build/assets/www` → `pureapk.APKBuilder` 写入并 v1/v2 签名对齐。

### iOS 手机版（须在 macOS + Xcode 上执行）

```bash
bash MoRead_iOS/ios/build_ipa.sh            # → MoRead_iOS/build/MoRead_iOS_1.17.ipa
```

脚本直接调用 `xcrun --sdk iphoneos swiftc` 编译 arm64 真机可执行文件，手工组装 `Payload/MoRead.app`（含 `app/` 内置网页资源与经典 App 图标）并 ad-hoc 签名打包。

### iOS HD 版（须在 macOS + Xcode + Rust 上执行）

```bash
rustup target add aarch64-apple-ios
cd MoRead_iOS_HD
cargo tauri ios init --ci
xcodebuild -project gen/apple/MoReadHD.xcodeproj -scheme MoReadHD -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build/xcode \
  CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO build
# 对 build/xcode/Build/Products/Release-iphoneos/MoReadHD.app 做 codesign -s - 后装入 Payload 压缩为 IPA
```

### Web 网页版（无需构建）

纯静态文件，无需编译：直接把 `MoRead_Web/` 上传到任意静态托管（如 InfinityFree `htdocs/`）即可；本地可用 `python -m http.server 8765` 预览。注意连同 `assets/fonts/` 一起上传，且保留 `css/`、`js/`、`assets/` 相对路径。详细部署步骤见 [`MoRead_Web/README.md`](MoRead_Web/README.md)。

## 七、目录结构

```text
Foryereader/
├─ MoRead/                  # Windows 桌面版（Rust / Tauri 2 / WebView2）
│  ├─ src/                  # lib.rs · commands.rs · formats.rs · model.rs · store.rs · btnd.rs · rss.rs · dav.rs · fonts.rs
│  ├─ ui/                   # index.html · mini.html · css/ · js/（原生 ES Modules）· assets/
│  └─ capabilities/ · Cargo.toml · tauri.conf.json
├─ MoRead_MacOS/            # macOS 桌面版（与 Windows 同套源码，条件编译适配 macOS）
│  ├─ src/ · ui/ · icons/（含 icon.icns）· capabilities/ · Cargo.toml · tauri.conf.json
├─ MoRead_Android/          # Android 手机版（纯 WebView + pureapk）
│  ├─ app/ · android/ · build.py · .tools/ · dist/ · docs/PORTING.md
├─ MoRead_Android_Pad/      # Android Pad 定制版（结构同手机版，包名 com.moread.pad）
├─ MoRead_iOS/              # iOS 手机版（WKWebView + Swift 原生壳 + 本地 HTTP 服务）
│  ├─ app/                  # 与 Android 手机版同源的前端
│  ├─ ios/MoRead/           # AppDelegate.swift · ViewController.swift · LocalServer.swift · Info.plist · Icons/
│  ├─ icons/                # 1024 应用图标源文件
│  └─ ios/build_ipa.sh
├─ MoRead_iOS_HD/           # iOS HD 版（Tauri 2 iOS，桌面端界面裁剪版）
│  ├─ src/ · ui/ · capabilities/ · icons/ · Cargo.toml · tauri.conf.json
├─ MoRead_Web/              # Web 网页版（纯静态：桌面/平板共用 index.html、手机 mobile.html、作者推荐 books/）
│  ├─ index.html · mobile.html · pad.html（兼容重定向）
│  ├─ books/（放入 .epub 即可；.htaccess 开启目录索引，manifest.json 为可选书单）
│  ├─ css/（app.css · desktop.css · pad.css · web.css · reader.css）
│  ├─ js/（bridge.js · db.js · store.js · web.js · import.js · reader.js …）
│  └─ assets/fonts/（站点托管的 4 款内置字体）
├─ .github/workflows/build.yml   # 六端自动构建 + Release 发布
├─ docs/                    # 文档库（快速上手、自定义 CSS、releases/ 发布说明）
├─ mrd.iss                  # Inno Setup 安装脚本（v1.17）
├─ INSTALL-NOTICE.md        # 安装与使用声明（安装包内使用纯文本 INSTALL-NOTICE.txt）
└─ README.md
```

前端只负责渲染与交互，文件、解析、持久化和系统能力通过 `commands.rs` 调用 Rust。导入时由 `formats.rs` 解析并写入 `books/<id>/`，书库索引写入 `library.json`。Android 版把等价能力改写进 WebView：解析在 `zip.js / text.js / import.js`，存储用 IndexedDB，网络请求经原生桥发出；iOS 手机版复用同一套前端，由 Swift 实现同协议的 `AndroidBridge`。

## 八、功能（桌面版 · Windows / macOS）

- **界面主题**：新拟态（默认）、纸质（自然有机风格）、简约。软件整体风格与阅读风格统一；所有主题均可自定义背景色；支持日间、夜间、护眼与夜晚护眼模式。
- **设置**：独立设置窗口，按外观、阅读、字体、阅读小窗、窗口与快捷键、同步、存储、番茄书库、RSS、AI、统计与隐私、恢复出厂设置、关于分类。
- **界面大小**：外观页提供 90%–140% 五档界面缩放（Windows / macOS）。
- **字体**：支持内置字体、导入本地字体，以及系统字体下拉列表（Windows；macOS 暂仅内置 + 导入字体）。
- **排版**：字号、行距、字距、段距、页边距、两端对齐、首字下沉；单栏 / 双栏、简繁转换可调。
- **阅读样式**：按书保存字体、排版与翻页方式；亮度与蓝光调节全局生效。
- **奏折模式**：正文按段拆分为竖排纸页，滚轮横向翻阅，沿用当前阅读背景色。
- **阅读卡片**：全书末尾展示书名、封面、阅读时长与起止时间，可开关并分享为图片。
- **划线 / 笔记 / 摘录**：摘录、高亮、笔记、书签、目录与全书搜索；引用卡片提供五套样式，可复制为图片；摘录按书、类型、关键词筛选并导出 Markdown / 纯文本 / JSON。
- **AI 问答**：支持 OpenAI、DeepSeek、Moonshot、智谱 GLM、硅基流动、本机 Ollama 与自定义兼容服务；支持划词提问、自定义 AI 自称与用户称呼。
- **RSS 报纸 / 阅读统计 / 阅读小窗 / 系统托盘 / TXT 分章 / 番茄书库 / WebDAV 同步 / 数据管理 / 恢复出厂设置**：与 v1.10 一致。

自定义样式见 [docs/guide/custom-css.md](docs/guide/custom-css.md)，快速上手见 [docs/guide/getting-started.md](docs/guide/getting-started.md)。

## 九、边界

- PDF 仅提取文字层，不渲染扫描版与复杂版式；Android、iOS 手机版不解析 PDF。
- CBR / RAR 需先解压或转为 CBZ；MOBI / AZW3 需先转为 EPUB。
- EPUB 使用白名单清洗 HTML，复杂 fixed-layout 排版可能被简化。
- 老板键依赖系统全局快捷键；被其他程序占用时需在设置中更换；macOS 需授予辅助功能权限。
- 番茄书库依赖 Windows 版 `TomatoDesk.exe` 所在目录及其 `downloads` 结构；无法在 macOS / iOS / Android 使用。
- Android 版依赖系统 WebView（Android System WebView / Chrome）；iOS 手机版依赖 WKWebView。
- iOS 两个 IPA 为未签名包，须自签；签名过期后需重新签名安装（本地数据在重装前请备份）。
- iOS HD 为 Tauri 移动端工程，系统仅允许单窗口；与桌面版相比裁掉了小窗 / 托盘 / 番茄书库 / 目录迁移等桌面专属功能。
- Web 版为纯静态站点，InfinityFree 免费主机只托管静态文件，不提供任何服务端运行时；书籍与设置保存在当前浏览器（IndexedDB / localStorage / Cookie），更换域名或清理站点数据会丢失本地记录。阅读进度 Cookie 单条约 4 KB，仅保存最近约 40 本并在超出时自动裁剪。Web 版不支持 PDF、WebDAV、系统字体读取 / 本地字体导入、小窗、番茄书库与桌面快捷键；AI 与 RSS 由浏览器直连目标地址，受对方 CORS 策略限制。
- Web 版手机适配通过入口 `index.html` 的客户端检测跳转到 `mobile.html` 实现（静态托管没有服务端 UA 重定向）；iPad 与平板直接使用 `index.html` 桌面版，禁用 JavaScript 时不会自动跳转，手机可手动访问 `mobile.html`。
- Web 版 iPad Safari 对 `display:none` 文件输入框的 `.click()` 有拦截，已改为视口内透明隐藏的 file input；若某些设备仍无法弹出系统文件选择器，可直接使用书架「作者推荐」中随站点 `books/` 目录托管的 EPUB 兜底阅读。

## 十、许可

本项目以 Apache License 2.0 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。第三方依赖及随软件分发的第三方资源遵循各自授权，对外分发前请确认相关权利。

## 十一、致谢

- [BetterTND](https://github.com/zherunh/BETTERNTD)：番茄书库下载与更新
- 仓耳今楷、思源宋体、方正小标宋、MiSans：内置字体（仅用于本地排版渲染，权利归各自字体厂商所有）