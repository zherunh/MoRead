# 墨悦 MoRead

<p align="center"><img src="MoRead/ui/assets/logo.png" width="96" alt="墨悦 MoRead"></p>

<p align="center"><strong>本地优先的多端电子书阅读器</strong><br>Windows · Android 手机版 / Pad 版 · Web</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.17--1227-6C79F0?style=flat-square" alt="Version">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Android%20%7C%20Web-0078D4?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/stack-Rust%20%7C%20Tauri%202%20%7C%20JavaScript-24C8DB?style=flat-square" alt="Stack">
</p>

> 当前版本：**v1.17-1227**（大版本 `1.17`，构建编号 `1227`）。
>
> 自本版起不再维护 macOS、iOS / iPadOS HD 端，相关目录、构建物与文档已移除；仓库只保留并持续更新 **Windows、Android 手机版、Android Pad 版与 Web**。

墨悦 MoRead 面向长时间本地阅读：书库、阅读进度、笔记、摘录与阅读统计保存在本机，不需要账号，也不依赖在线服务。Windows 版基于 Rust、Tauri 2 与 WebView2；Android 手机版 / Pad 版采用纯 WebView 前端加薄 Java 桥接，由纯 Python `pureapk` 直接产出 APK，不依赖 Gradle、Android Studio 或额外运行环境；Web 版为纯静态网页应用，可直接部署到任意静态主机。

## 平台与产物

| 版本 | 目录 | 系统要求 | 包名 / 产物 |
| --- | --- | --- | --- |
| Windows 桌面版 | [`MoRead/`](MoRead/) | Windows 10 / 11 x64、WebView2 | 便携版 `MoRead.exe`；NSIS 安装包 `MoRead_v<版本>_Setup.exe` |
| Android 手机版 | [`MoRead_Android/`](MoRead_Android/) | Android 6.0+（minSdk 23 / targetSdk 34） | `com.moread.android` → `MoRead_Android_<版本>.apk` |
| Android Pad 版 | [`MoRead_Android_Pad/`](MoRead_Android_Pad/) | Android 6.0+，横竖屏自适应 | `com.moread.pad` → `MoRead_Android_Pad_<版本>.apk` |
| Web 版 | [`MoRead_Web/`](MoRead_Web/) | 现代桌面 / 平板 / 手机浏览器 | 纯静态站点：`index.html`（桌面 / 平板）、`mobile.html`（手机）、`books/`（作者推荐 EPUB） |

- 手机版与 Pad 版使用同一签名，包名不同，可在同一设备上共存安装。
- macOS、iOS 与 iPadOS HD 端已停止维护并从仓库移除；旧版本不再提供下载或构建支持。

## 当前版本重点

### Windows

- **安装包改为 NSIS 自定义安装器**：界面简洁且带圆角窗口，写入项目基本信息；启动时读取注册表检测已安装的 MoRead，自动定位原目录覆盖更新。
- **WebDAV 增量同步**：基于本机基线只同步发生变化的书目元数据与内容，并显示本次上传 / 下载消耗的流量。
- **界面与设置修复**：设置弹窗居中显示；修复设置 → 同步页图标不显示、弹窗右上角多余圆圈等问题。
- **阅读与书库**：支持自定义小说存放目录与目录监听；支持 EPUB 内嵌图片、封面读取；选中文本自动扩展到整段并支持跨页选段；修复退出阅读器后进度不立即刷新、自动翻页失效等问题。
- **外观**：新拟态 / 纸质 / 简约主题，支持自定义背景色、系统壁纸自动取色与圆角大小调节。
- **移除 RSS 功能**。

### Android 手机版 / Pad 版

- **性能与动画**：优化滚动与切页性能；新增可关闭的轻量界面动画（设置 → 外观主题），关闭后立即切换，最省电也最跟手。
- **背景色与主题色重构**：支持从系统壁纸提取一份主题色，并同步替换背景色与强调色；颜色选择改为输入 16 进制 / RGB 代码，移除调色盘；移除圆角大小调节与双栏排版。
- **本地小说目录**：支持通过系统目录授权（SAF）指定 SD 卡 / 任意目录作为小说存放目录，直接从该目录读取并监听新增文件，自动同步到书架。
- **阅读体验**：新增翻页区域设置（右侧下一页 / 左侧上一页、两侧翻页、滚动时上下点击翻章）；一次跨 2 章及以上跳转时底部弹出提示，可一键回到原阅读位置（5 秒自动消失）；阅读器更多菜单移除「阅读卡片」。
- **书库与阅读器修复**：移除书架悬浮「＋」，保留搜索框旁的上传按钮；搜索输入防抖；滑动书架不误弹书籍详情；章节标题左对齐并加粗；修复 EPUB 封面读取、书籍详情、收藏、标记读完、书籍设置分类、阅读器内更多功能、设置页用户数据被清空、进入阅读器文字错位（自动校正排版）、自动翻页不可用等问题。
- **选段与内容**：选中文本默认扩展为整段，支持跨页选段；支持读取 EPUB 内嵌图片与封面。
- **字体**：移除安装包内置 MiSans，界面直接跟随系统默认字体；阅读字体保留思源宋体、仓耳今楷、方正小标宋。
- **移除 RSS 功能**。

### Web 版

- **独立作者推荐页**：新增独立的「作者推荐」页面并加入底部导航（六标签），修复作者推荐内容溢出时看不到新书的问题，手机端同样可见。
- **阅读能力**：恢复桌面 / 平板双栏阅读；新增自动阅读、奏折模式、翻页区域设置、背景色设置，以及一次跨 2 章及以上跳转后回到原阅读位置的提示弹窗。
- **设置新增「保存离线网页」**：拉取全部静态资源并生成离线 HTML，配合浏览器保存即可离线阅读。
- **数据与导入**：用 Cookie 保存阅读进度并修复 Cookie 保存失效问题；手机端补充作者推荐页并支持从云端拉取 EPUB，改善部分设备无法导入书籍的问题。
- **移除 AI 问答、RSS 与 WebDAV 功能**。

### 通用

- 版本号统一为 **v1.17-1227**，各端 UI 分别展示大版本号与构建编号。
- 全端移除 RSS。
- 根目录 `build.cmd` 统一构建 Windows 便携版、Windows 安装包与两个 Android APK，并支持按需选择打包目标、上传 Web 至托管平台与 ADB 安装。
- 打包清理仅清理非必要临时文件，保留 `MoRead/target`、`MoRead/gen`、Android `build` / `dist` 等缓存以加速下次构建。

## 功能对照

| 能力 | Windows | Android 手机 / Pad | Web |
| --- | :---: | :---: | :---: |
| 书库 / 分类 / 搜索 / 排序 / 网格与列表 | ✓ | ✓ | ✓ |
| EPUB / TXT / Markdown / FB2 / HTML / CBZ / ZIP 导入 | ✓ | ✓ | ✓ |
| PDF 文字层解析 | ✓ | — | — |
| 翻页 / 滚动阅读、自动翻页 | ✓ | ✓ | ✓ |
| 奏折模式 | ✓ | ✓ | ✓ |
| 双栏阅读 | ✓ | — | ✓（桌面 / 平板） |
| 新拟态 / 纸质 / 简约主题，日间 / 夜间 / 护眼 | ✓ | ✓ | ✓ |
| 自定义背景色 | ✓ | ✓ | ✓ |
| 系统壁纸自动取色 | ✓ | ✓ | — |
| 圆角大小调节 | ✓ | — | — |
| 选区自动扩展为整段 / 跨页选段 | ✓ | ✓ | ✓ |
| 划线 / 笔记 / 书签 / 摘录 / 全书搜索 | ✓ | ✓ | ✓ |
| 阅读统计与阅读时长记录 | ✓ | ✓ | ✓ |
| EPUB 封面与内嵌图片读取 | ✓ | ✓ | ✓ |
| 自定义小说目录与目录监听 | ✓ | ✓（SAF） | — |
| 跳转多章后回到原阅读位置提示 | — | ✓ | ✓ |
| AI 问答 | ✓ | ✓ | — |
| WebDAV 同步 | ✓ 增量 + 流量统计 | ✓ | — |
| RSS | — | — | — |
| 离线网页保存 | — | — | ✓ |
| 系统托盘 / 小窗 / 老板键 / 番茄书库 | ✓ | — | — |
| 数据备份导出 / 导入（JSON） | ✓ | ✓ | ✓ |

## 安装与使用

### Windows 桌面版

1. 下载 `MoRead.exe` 便携版直接运行，或运行 `MoRead_v<版本>_Setup.exe` 安装（安装器检测到旧版时会自动覆盖更新）。
2. 系统需为 Windows 10 / 11 x64，并具备 Microsoft Edge WebView2 Runtime（系统通常已预装）。
3. 数据目录默认位于程序目录下的 `user/`，缓存位于 `temp/`；可在设置中迁移数据目录。
4. 程序未做代码签名，若被 Windows SmartScreen 拦截，请选择「更多信息 → 仍要运行」。

### Android 手机版 / Pad 版

1. 安装对应 APK（手机版 `com.moread.android`、Pad 版 `com.moread.pad`）。
2. 首次启动为空书架，点击书架搜索框旁的上传按钮，用系统文件选择器导入书籍（支持多选）。
3. 可在设置中选择「小说存放目录」，授权 SD 卡或任意目录后自动监听并同步新增文件。
4. 国产 ROM 的纯净模式、未知来源安装等限制需手动放行；HarmonyOS NEXT 不支持 APK。

### Web 版

- `MoRead_Web/` 是纯静态站点，上传到静态主机的 `htdocs/` 等站点根目录即可，无需 PHP、数据库或 Node 运行时；请保持 `css/`、`js/`、`assets/` 的相对路径，并将字体文件一起上传。
- 本地预览：`cd MoRead_Web && python -m http.server 8765`，然后打开 `http://127.0.0.1:8765/`（请勿使用 `file://` 直接打开）。
- 入口：`index.html` 为桌面 / 平板共用页面，检测到手机时跳转到 `mobile.html`；支持 `?desktop=1` / `?mobile=1` 强制切换。
- 作者推荐：把 `.epub` 放入 `MoRead_Web/books/`（保留 `.htaccess`；也可在 `books/manifest.json` 中维护书单）；Web 端会自动发现并展示在独立的作者推荐页。
- 数据保存：书籍正文和封面保存在浏览器 IndexedDB；阅读进度同时写入 Cookie（`moread_progress`，超出自动裁剪）；设置保存到 localStorage。更换域名或清理站点数据会丢失本地记录。
- 如浏览器禁止直接导入本地文件，可使用「作者推荐」中随站点托管的 EPUB，或使用从云端拉取 EPUB 的入口。

## 构建与发布

### 一键构建脚本

仓库根目录提供 `build.cmd`（调用 `tools/build.ps1`），交互式选择构建目标并输入版本号（例如 `1.17-1227`），产物统一输出到 `dist/<版本号>/`：

| 选项 | 内容 |
| :---: | --- |
| 1 | 全部：Windows 便携版 + 安装包 + Android 手机版 + Android Pad 版 |
| 2 | 仅 Windows 便携版（`MoRead.exe`） |
| 3 | 仅 Windows 安装包（`MoRead_v<版本>_Setup.exe`） |
| 4 | 仅 Android 手机版 APK |
| 5 | 仅 Android Pad 版 APK |
| 6 | 仅上传 Web 版到托管平台（FTP） |
| 7 | 全部 + 上传 Web 版 |
| 8 | 通过 ADB 安装 `dist/<版本>/` 中刚构建好的 APK（需手动确认） |

构建前会清理项目内本地用户数据与临时文件，但保留增量构建缓存；Android APK 使用 `pureapk` 直接生成，无需安装 Gradle 或 Android Studio。

### 环境依赖

- **Windows**：Rust（`nightly-x86_64-pc-windows-msvc` 或 stable）、Visual Studio 2022 C++ 生成工具与 Windows SDK、Tauri CLI（`@tauri-apps/cli`）、WebView2 Runtime；NSIS 安装包需要 `makensis.exe`（脚本会优先使用 `tools/.cache/nsis` 中的便携版，首次可自动下载约 2.3 MB）。
- **Android**：Python 3.10+、JDK 17（需 `javac` / `java`）、`pureapk` Python 包；两个 Android 工程各自的 `.tools/` 中需放置 `r8.jar` 与 `platform-34/**/android.jar`（本地工具链不入库）。
- **Web**：无需构建；上传静态文件即可。

### FTP 配置

Web 上传凭据不会写入仓库。在 `tools/.ftp.local.json` 中配置（该文件已加入 `.gitignore`），或使用环境变量 `MOREAD_FTP_USER` / `MOREAD_FTP_PASS`：

```json
{
  "host": "ftp.example.com",
  "port": 21,
  "user": "your-ftp-user",
  "pass": "your-ftp-password",
  "dir": "your-site/htdocs"
}
```

### 手动构建（可选）

```powershell
# Windows 单文件版（需要 VS 2022 开发者命令环境）
cd MoRead
cargo tauri build --no-bundle
# 产物：MoRead\target\release\moread.exe

# Android 手机版 / Pad 版（在各自目录执行）
cd MoRead_Android
python build.py
cd ..\MoRead_Android_Pad
python build.py
```

## 目录结构

```text
Moread/
├─ MoRead/                  # Windows 桌面版（Rust / Tauri 2 / WebView2）
│  ├─ src/                  # lib.rs、commands.rs、formats.rs、model.rs、dav.rs、btnd.rs、fonts.rs 等
│  ├─ ui/                   # index.html、mini.html、css/、js/、assets/
│  └─ icons/ · Cargo.toml · tauri.conf.json
├─ MoRead_Android/          # Android 手机版（WebView + pureapk，包名 com.moread.android）
│  ├─ app/                  # 前端页面、CSS、JS、字体
│  ├─ android/              # MainActivity.java 原生桥
│  ├─ build.py              # 纯 Python APK 构建脚本
│  └─ .tools/               # 本地构建工具（不入库）
├─ MoRead_Android_Pad/      # Android Pad 版（包名 com.moread.pad，结构同上）
├─ MoRead_Web/              # Web 静态版（桌面 / 平板 index.html、手机 mobile.html、作者推荐 books/）
│  ├─ css/ · js/            # 原生 JavaScript 应用与样式
│  ├─ assets/fonts/         # 站点内置字体
│  └─ books/                # 作者推荐 EPUB 与索引配置
├─ installer/               # NSIS 安装脚本（nsis/）与版本文件 version.txt
├─ tools/build.ps1          # 统一构建脚本
├─ build.cmd                # Windows 一键构建入口
├─ docs/                    # 使用文档与截图
├─ INSTALL-NOTICE.md        # 安装与使用声明
├─ LICENSE / NOTICE         # Apache License 2.0 与版权声明
└─ README.md
```

## 边界说明

- **平台范围**：当前只维护 Windows、Android 手机版、Android Pad 版与 Web 版；macOS、iOS / iPadOS HD 已停止维护并从仓库移除。
- **PDF**：仅 Windows 支持带文字层 PDF 的文字提取；Android 与 Web 不解析 PDF。
- **格式**：CBR / RAR 需先解压或转为 CBZ；MOBI / AZW3 需先转为 EPUB；EPUB 会使用白名单清洗 HTML，复杂 fixed-layout 排版可能被简化。
- **Android**：依赖系统 WebView（Android System WebView / Chrome）；不内置 MiSans 界面字体，界面跟随系统默认字体；只保留单栏阅读排版；双栏与圆角调节已移除。
- **番茄书库**：依赖 Windows 上的 `TomatoDesk.exe` 与其 `downloads` 目录结构，仅 Windows 可用。
- **Web**：不支持 PDF、WebDAV、AI 问答、RSS、系统字体读取 / 本地字体导入、小窗、番茄书库与桌面快捷键；书籍与设置保存在浏览器本地，清理站点数据会丢失记录；手机适配依赖客户端检测跳转到 `mobile.html`。
- **同步与流量**：Windows 端 WebDAV 为增量同步并显示流量统计；Web 端不提供 WebDAV；各端同步仍受远端服务可用性与网络状况影响。
- **版权**：作者推荐目录中的 EPUB 由使用者自行提供与上传，请确保拥有相应分发与阅读权利。

## 许可证与致谢

本项目以 [Apache License 2.0](LICENSE) 发布，版权与第三方声明见 [NOTICE](NOTICE) 与 [INSTALL-NOTICE.md](INSTALL-NOTICE.md)。

- 感谢 [BetterTND](https://github.com/zherunh/BETTERNTD) 提供的番茄书库相关能力。
- 内置阅读字体（思源宋体、仓耳今楷、方正小标宋等）仅用于本地排版渲染，权利归各自字体厂商所有。
- 第三方依赖及随软件分发的资源遵循各自授权，对外分发前请确认相关权利。