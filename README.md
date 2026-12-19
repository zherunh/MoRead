# 墨悦 MoRead

<p align="center"><img src="MoRead/ui/assets/logo.png" width="104" alt="墨悦"></p>

<p align="center"><strong>MoRead</strong><br>本地优先的多端电子书阅读器 · Windows 桌面 / Android 手机 / Android Pad</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.10-6C79F0?style=flat-square" alt="Version">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D4?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/platform-Android%206%2B-3DDC84?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
</p>

墨悦是一款本地电子书阅读器，面向长时间阅读场景。书库、进度、笔记与统计均保存在本机，无需账号，不依赖网络。桌面版基于 Rust、Tauri 2 与 WebView2 构建；Android 版为纯 WebView 架构（原生 JavaScript + 很薄的 Java 桥接），不依赖 Gradle / Android Studio，用 `build.py` + `pureapk` 一条命令即可出包。

> **v1.10 暂未上传 GitHub Release**，成品见各目录 `dist/` 与 `MoRead/MoRead.exe`。本版发布说明见 [docs/releases/v1.10.md](docs/releases/v1.10.md)，安装与使用声明见 [INSTALL-NOTICE.md](INSTALL-NOTICE.md)（安装包内为纯文本版 `INSTALL-NOTICE.txt`）。

## 一、三端一览

| 版本 | 目录 | 平台 | 包名 / 产物 | 版本 |
| --- | --- | --- | --- | --- |
| Windows 桌面版 | [`MoRead/`](MoRead/) | Windows 10/11 x64（WebView2） | `MoRead.exe`（便携单文件，约 10 MB） | 1.10 |
| Android 手机版 | [`MoRead_Android/`](MoRead_Android/) | Android 6.0+（minSdk 23 / targetSdk 34） | `com.moread.android` → `dist/MoRead_Android_1.10.apk`（约 7.0 MB） | 1.10 |
| Android Pad 定制版 | [`MoRead_Android_Pad/`](MoRead_Android_Pad/) | Android 6.0+，横竖屏自适应 | `com.moread.pad` → `dist/MoRead_Android_Pad_1.10.apk`（约 7.0 MB） | 1.10 |

手机版与 Pad 版包名不同，可在同一台设备上共存安装；Pad 版 APK 也可直接装在手机上。

## 二、界面

Windows 桌面版包含书架、阅读页、独立设置窗口与 AI 问答页。截图使用示例书库，不含个人数据。【不保证为最新版截图】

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

Android 手机版与 Pad 版全部 UI 为移动端重写：手机版为底部五栏 Tab + 底部弹层；Pad 版在横屏/大屏下沿用桌面式侧栏与书架多列布局，竖屏和手机上自动切换为紧凑布局。

## 三、安装

### Windows 桌面版

系统要求：Windows 10 / 11（x64），以及 Microsoft Edge WebView2 Runtime（系统通常已预装）。直接运行 `MoRead/MoRead.exe`（或 `MoRead/target/release/moread.exe`），或使用仓库根目录 `mrd.iss` 编译的安装包（Inno Setup 6 / 7，输出到 `..\pickup\MoRead_v1.10_Setup.exe`，可选文件关联与桌面快捷方式）。

- 数据目录：程序目录下的 `user\`（不可写时回退到 `%APPDATA%\com.moread.desktop\`）；缓存位于 `temp\`。
- 数据目录可在「设置 → 存储」中迁移到其他位置；便携模式在 exe 同目录放空的 `moread.portable`，数据写入 `MoReadData\`。
- 支持格式：EPUB、TXT、Markdown、FB2、HTML、带文字层的 PDF、CBZ / ZIP 漫画。
- 程序未做代码签名。若 Windows 提示「已保护你的电脑」，请选择「更多信息 → 仍要运行」。

### Android 手机版 / Pad 版

- 手机版：`MoRead_Android/dist/MoRead_Android_1.10.apk`（`com.moread.android`，versionCode 2）。
- Pad 版：`MoRead_Android_Pad/dist/MoRead_Android_Pad_1.10.apk`（`com.moread.pad`，versionCode 1）。可装在平板或手机，支持横竖屏旋转。
- 两包使用同一签名密钥（`moread2026`），可直接覆盖安装旧版本；包名不同则可同时安装。
- 首次启动为空书架，点右下角 **＋** 用系统文件选择器导入（可多选）。
- 国产 ROM 的安全拦截（纯净模式、未知来源等）需手动允许；HarmonyOS NEXT 不支持 APK。

## 四、功能对照

| 能力 | Windows | Android 手机 | Android Pad |
| --- | :---: | :---: | :---: |
| 书库 / 分类 / 搜索 / 排序 / 网格列表 | ✓ | ✓ | ✓（大屏多列） |
| EPUB / TXT / Markdown / HTML / FB2 / CBZ 导入 | ✓ | ✓ | ✓ |
| PDF 解析 | ✓ | ✗ | ✗ |
| 翻页 / 滚动阅读，三主题 × 多显示模式 | ✓ | ✓ | ✓ |
| 奏折模式（竖排纸页） | ✓ | ✓（v1.10 恢复） | ✓（保留；其余竖排排版移除） |
| 繁简转换 | ✓ | ✓（v1.10 恢复） | ✓（v1.10 恢复） |
| 划线 / 笔记 / 书签 / 全书搜索 / 摘录整理 | ✓ | ✓ | ✓ |
| 阅读统计 / 阅读卡片 | ✓ | ✓ | ✓ |
| RSS 订阅 / AI 问答 | ✓ | ✓ | ✓ |
| WebDAV 同步 | ✓ | ✓（v1.10 恢复） | ✓（v1.10 恢复） |
| 备份导出 / 导入（JSON） | ✓ | ✓ | ✓ |
| 阅读小窗（独立悬浮窗） | ✓ | ✗ | ✗ |
| 系统托盘 / 窗口置顶 / 老板键 / 全局快捷键 | ✓ | ✗ | ✗ |
| 番茄书库（BetterTND） | ✓ | ✗ | ✗ |
| 数据目录迁移 | ✓ | ✗（以 JSON 备份导出 / 导入替代） | ✗（同手机版） |
| 拖动导入 / DPI 缩放 / 命令面板 | ✓ | ✗ | ✗ |
| 系统字体枚举 / 锁屏密码 | ✓ | ✗（字体走文件导入） | ✗（字体走文件导入） |
| 设置以独立窗口呈现 | ✓（v1.10 改为独立窗口） | ✗（应用内页面） | ✗（应用内页面，无悬浮窗） |
| 界面缩放（90%–140%） | ✓（v1.10） | — | — |
| 横竖屏 / 多端尺寸适配 | 窗口响应式 | 竖屏优先 | ✓ 横竖转屏自适应 |

### 内置字体（手机版 / Pad 版）

两版 Android 只保留以下 4 款内置字体（其余旧内置字体已剔除），另支持用户导入 ttf / otf / woff / woff2：

| 字体 | 用途 | 文件 |
| --- | --- | --- |
| 思源宋体 SemiBold | 默认正文字体 `serif` | `app/assets/fonts/source-han-serif-sb.woff2` |
| 仓耳今楷 04 W04 | 楷体风格 `canger`（兼容旧 `kai`） | `app/assets/fonts/canger-jinkai.woff2` |
| 方正小标宋 | 标题 / 展示字体 `fzxbs` | `app/assets/fonts/fzxbs.woff2` |
| MiSans（Regular / Medium） | 界面字体 `sans` | `app/assets/fonts/MiSans-*.woff2` |

## 五、v1.10 更新要点

### Windows 桌面版（`MoRead/`）

- **设置页改为独立窗口**：点击侧栏/底栏「设置」会打开一个类似阅读小窗的独立窗口（无边框、可拖动、最小化、关闭仅隐藏），不再在主窗口内弹层；设置窗口与主窗口实时同步（保存设置后主窗口自动刷新外观与当前视图）。
- **界面缩放（大小变换适配）**：「设置 → 外观 → 界面大小」提供 90% / 100% / 110% / 125% / 140% 五档，主窗口与设置窗口同步生效，配合窗口响应式断点适配不同尺寸窗口与高分屏。
- 版本号升级至 1.10（`Cargo.toml` / `tauri.conf.json` / 界面关于页）。

### Android 手机版（`MoRead_Android/`）

- **恢复三项能力**：奏折模式（竖排纸页、横向滚动）、简繁转换（原文 / 简→繁 / 繁→简）、WebDAV 同步（根目录 `MoRead/`，支持连接测试、上传备份、从云端恢复、双向合并、自动同步）。
- 样式面板与「我的 → 阅读」均可切换奏折与简繁转换。
- 字体调整为 4 款内置（见上表）+ 自定义导入。
- 修复翻页版心宽度在居中留白下的测量问题。

### Android Pad 定制版（`MoRead_Android_Pad/`）

- 独立包名 `com.moread.pad`、应用名「墨悦 Pad」，可与手机版共存。
- 保留桌面式 UI 架构（宽屏侧栏导航），新增竖屏与中等宽度适配：大屏书架多列显示、底栏居中胶囊、设置/弹层/搜索框居中弹窗、翻页阅读版心居中；窄屏与手机上自动回落为紧凑布局。
- APK 支持横竖转屏与手机安装。
- 设置以应用内页面呈现，不打开悬浮小窗。
- 在手机版基础上明确移除：番茄书库、阅读小窗、老板键、系统托盘、窗口置顶、拖拽导入、DPI 缩放、竖排排版（保留奏折模式）、PDF 解析、数据目录迁移、系统字体枚举、锁屏密码。

## 六、构建

### Windows 桌面版

需要 Rust nightly（`x86_64-pc-windows-msvc`）、Visual Studio 2022 Build Tools（MSVC 与 Windows SDK）以及 WebView2 Runtime。

```powershell
cd MoRead
cargo +nightly-x86_64-pc-windows-msvc build --release
# 产物：target\release\moread.exe（可复制为 MoRead\MoRead.exe）
```

发布配置启用了体积优化、LTO、单代码生成单元、`panic = "abort"` 与 strip，单文件约 10 MB。

### Android 手机版 / Pad 版

环境要求：Python 3.10+，JDK 17（`javac` / `java` 在 PATH 中），`pureapk` 命令行（`pip install pureapk`，已随工程提供 `.tools` 构建依赖，不需要 Android SDK / Gradle / Android Studio）。

```powershell
cd MoRead_Android        # 手机版
python build.py          # → dist\MoRead_Android_1.10.apk

cd ..\MoRead_Android_Pad # Pad 版
python build.py          # → dist\MoRead_Android_Pad_1.10.apk
```

`build.py` 步骤：生成 5 档 mipmap 图标 → 手写二进制 `resources.arsc` → `javac` 编译 `MainActivity.java` → `r8 D8` 转 `classes.dex` → 复制 `app/` 到 `build/assets/www` → `pureapk.APKBuilder` 写入并 v1/v2 签名对齐。

> `.tools/` 是构建期依赖目录（`r8.jar` 用于 D8 转 dex，`platform-34/android.jar` 提供编译期 Android API），不会被打进 APK；删掉它就需要自行安装 Android SDK 才能构建。

## 七、目录结构

```text
Foryereader/
├─ MoRead/                  # Windows 桌面版（Rust / Tauri 2）
│  ├─ src/                  # lib.rs · commands.rs · formats.rs · model.rs · store.rs · btnd.rs · rss.rs · dav.rs · fonts.rs
│  ├─ ui/                   # index.html · mini.html · css/ · js/（原生 ES Modules）· assets/
│  ├─ capabilities/         # Tauri 权限（main / mini / settings 窗口）
│  ├─ Cargo.toml · tauri.conf.json · MoRead.exe
│  └─ target/release/moread.exe
├─ MoRead_Android/          # Android 手机版（纯 WebView + pureapk）
│  ├─ app/                  # index.html · css/ · assets/fonts/ · js/（经典脚本，挂 window.MR）
│  ├─ android/              # AndroidManifest.xml · MainActivity.java · 签名 keystore
│  ├─ build.py · .tools/ · dist/ · docs/PORTING.md · README.md
├─ MoRead_Android_Pad/      # Android Pad 定制版（结构同手机版，包名 com.moread.pad）
├─ docs/                    # 文档库（快速上手、自定义 CSS、releases/v1.10.md 发布说明）
├─ z/                       # 字体素材（仓耳今楷 / 思源宋体 woff2）
├─ mrd.iss                  # Inno Setup 安装脚本（v1.10）
├─ INSTALL-NOTICE.md        # 安装与使用声明（安装包内使用纯文本 INSTALL-NOTICE.txt）
├─ README.md
```

前端只负责渲染与交互，文件、解析、持久化和系统能力通过 `commands.rs` 调用 Rust。导入时由 `formats.rs` 解析并写入 `books/<id>/`，书库索引写入 `library.json`。阅读时按需读取章节，关闭阅读器后释放正文缓存。Android 版把等价能力改写进 WebView：解析在 `zip.js / text.js / import.js`，存储用 IndexedDB，网络请求经原生桥发出。

## 八、功能（Windows 桌面版）

- **界面主题**：新拟态（默认）、纸质（自然有机风格）、简约。软件整体风格与阅读风格统一；所有主题均可自定义背景色；支持日间、夜间、护眼与夜晚护眼模式。夜晚护眼自动使用 22px 字号、22px 页边距与偏灰文字。
- **设置窗口**：以独立窗口呈现（类似阅读小窗），按外观、阅读、字体、阅读小窗、窗口与快捷键、同步、存储、番茄书库、RSS、AI、统计与隐私、恢复出厂设置、关于分类。
- **界面大小**：外观页提供 90%–140% 五档界面缩放，设置窗口与主窗口同步。
- **字体**：支持内置字体、导入本地字体，以及通过下拉列表直接选择电脑已安装的系统字体。
- **排版**：字号、行距、字距、段距、页边距、两端对齐、首字下沉；单栏 / 双栏、简繁转换可调。
- **阅读样式**：按书保存字体、排版与翻页方式；亮度与蓝光调节全局生效。
- **奏折模式**：正文按段拆分为竖排纸页，滚轮横向翻阅，沿用当前阅读背景色。
- **阅读卡片**：全书末尾展示书名、封面、阅读时长与起止时间，可开关并分享为图片。
- **书架管理**：支持自定义新建分类与搜索。
- **划线**：摘录、高亮、笔记、书签、目录与全书搜索；引用卡片提供五套样式，可复制为图片。
- **书签与笔记**：汇总全库划线、笔记与书签，支持筛选、搜索、跳回原文与删除。
- **摘录整理**：按书、类型、关键词筛选，可复制为 Markdown、纯文本或 JSON。
- **AI 问答**：支持 OpenAI、DeepSeek、Moonshot、智谱 GLM、硅基流动、本机 Ollama 与自定义兼容服务；支持划词提问、自定义 AI 自称与用户称呼。AI 配置位于「设置 → AI」，密钥保存在本机 `ai-config.json`，不进入设置备份。
- **RSS 报纸**：在「设置 → RSS」管理 RSS / Atom 订阅，每个订阅地址作为一份“报纸”显示在书架中，支持刷新与站内阅读。
- **阅读统计**：累计时长、今日时长、连续天数、次数、字数、近 30 天柱状图、时段热力图与书籍分布。仅在应用位于前台时计时。
- **阅读小窗**：独立浮动窗口，可调底色、透明度、字号、字体、行距、段距与自动翻页。
- **系统托盘**：可在设置中开关；「关闭时最小化到托盘」默认关闭。
- **TXT 分章**：支持中文章节、卷、上下部与英文 Volume/Chapter 规则，导入前可预览。
- **番茄书库**：只读读取 BetterTND 下载目录；检查与下载更新由番茄书库执行，完成后自动刷新书架。
- **WebDAV 同步**：位于「设置 → 同步」，可同步书库、进度、书签、笔记与统计至自有网盘。
- **数据管理**：数据目录可迁移，缓存可清理，设置可导出与导入。
- **恢复出厂设置**：位于「设置 → 恢复出厂设置」，二次确认并倒计时 3 秒后清除全部个人数据。

自定义样式见 [docs/guide/custom-css.md](docs/guide/custom-css.md)，快速上手见 [docs/guide/getting-started.md](docs/guide/getting-started.md)。

## 九、边界

- PDF 仅提取文字层，不渲染扫描版与复杂版式；Android 版不解析 PDF。
- CBR / RAR 需先解压或转为 CBZ；MOBI / AZW3 需先转为 EPUB。
- EPUB 使用白名单清洗 HTML，复杂 fixed-layout 排版可能被简化。
- 老板键依赖系统全局快捷键；被其他程序占用时需在设置中更换。
- 番茄书库依赖 `TomatoDesk.exe` 所在目录及其 `downloads` 结构；目录变更后需重新定位。
- Android 版依赖系统 WebView（Android System WebView / Chrome），未在低版本 WebView 上做深度兼容测试。
- Pad 版在手机上会以紧凑布局显示，横竖屏切换时阅读进度与排版会自动重算。

## 十、许可

本项目以 Apache License 2.0 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。第三方依赖及随软件分发的第三方资源遵循各自授权，对外分发前请确认相关权利。

## 十一、致谢

- [BetterTND](https://github.com/zherunh/BETTERNTD)：番茄书库下载与更新
- 仓耳今楷、思源宋体、方正小标宋、MiSans：内置字体（仅用于本地排版渲染，权利归各自字体厂商所有）