# 墨悦

<p align="center"><img src="MoRead/ui/assets/logo.png" width="104" alt="墨悦"></p>

<p align="center"><strong>MoRead</strong><br>本地优先的 Windows 桌面阅读器</p>

<p align="center">
  <a href="https://github.com/zherunh/MoRead/releases"><img src="https://img.shields.io/badge/release-Windows-2ea44f?style=flat-square" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D4?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
</p>

墨悦是一款本地电子书阅读器，面向长时间阅读场景。书库、进度、笔记与统计均保存在本机，无需账号，不依赖网络。程序基于 Rust、Tauri 2 与系统 WebView 构建，前端为原生 HTML、CSS 与 ES Modules，不使用框架。

## 一 界面

包含书架、阅读页、设置弹窗与 AI 问答页。截图使用示例书库，不含个人数据。【不保证为最新版截图】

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

## 二 安装

系统要求：Windows 10 / 11（x64），以及 Microsoft Edge WebView2 Runtime（系统通常已预装）。

从 [Releases](https://github.com/zherunh/MoRead/releases) 下载安装包或便携版。启动后拖入书籍，或点击「导入书籍」。

支持的格式：EPUB、TXT、Markdown、FB2、HTML、带文字层的 PDF、CBZ / ZIP 漫画。

数据目录：

- 用户数据：程序目录下的 `user\`（不可写时回退到 `%APPDATA%\com.moread.desktop\`）。
- 缓存文件：程序目录下的 `temp\`（含 WebView2 缓存）。
- 数据目录可在「设置 → 存储」中迁移到其他位置。
- 便携模式：在 exe 同目录放置空的 `moread.portable` 文件，数据写入 `MoReadData\`。

安装脚本为 `mrd.iss`（Inno Setup）。安装包可选关联 EPUB / TXT / MOBI / AZW3 / FB2；卸载时清理 `temp\`、旧版缓存与 AI 密钥文件，保留 `user\` 中的书库、笔记与设置。

程序未做代码签名。若 Windows 提示「已保护你的电脑」，请选择「更多信息 → 仍要运行」。

## 三 构建

需要 Rust nightly（`x86_64-pc-windows-msvc`）、Visual Studio 2022 Build Tools（MSVC 与 Windows SDK）以及 WebView2 Runtime。

```powershell
cd MoRead

# 开发运行
cargo run

# 发布构建
cargo +nightly-x86_64-pc-windows-msvc build --release
```

产物为 `target\release\MoRead.exe`。发布配置启用了体积优化、LTO、单代码生成单元、`panic = "abort"` 与 strip，单文件约 10 MB。

## 四 结构

```text
MoRead/
├─ src/
│  ├─ lib.rs         生命周期、托盘、全局快捷键、窗口、数据目录与 AppState
│  ├─ commands.rs    Tauri 命令：导入、阅读、笔记、统计、同步、恢复出厂设置
│  ├─ formats.rs     EPUB / TXT / Markdown / FB2 / HTML / PDF / CBZ 解析
│  ├─ model.rs       前后端共享的数据模型
│  ├─ store.rs       JSON 原子写入与进度存储
│  ├─ btnd.rs        番茄书库定位、读取与更新
│  ├─ rss.rs         RSS / Atom 订阅抓取与解析
│  ├─ dav.rs         WebDAV 同步
│  └─ fonts.rs       字体导入与系统字体枚举
├─ ui/
│  ├─ index.html     主窗口
│  ├─ mini.html      阅读小窗
│  ├─ css/           base / views / mini
│  ├─ js/            原生 ES Modules
│  └─ assets/        logo 与内置资源
├─ icons/
├─ Cargo.toml
└─ tauri.conf.json
```

文档库位于仓库根目录 [`docs/`](docs/README.md)，包含快速上手与自定义 CSS。软件内「设置 → 关于」及阅读快捷设置均提供「文档」入口。

前端只负责渲染与交互，文件、解析、持久化和系统能力通过 `commands.rs` 调用 Rust。导入时由 `formats.rs` 解析并写入 `books/<id>/`，书库索引写入 `library.json`。阅读时按需读取章节，关闭阅读器后释放正文缓存。

## 五 功能

- **界面主题**：新拟态（默认）、纸质（自然有机风格）、简约。软件整体风格与阅读风格统一；所有主题均可自定义背景色；支持日间、夜间、护眼与夜晚护眼模式。夜晚护眼自动使用 22px 字号、22px 页边距与偏灰文字。窗口标题栏与整体背景融合显示。
- **设置弹窗**：设置以独立弹窗呈现，按外观、阅读、字体、阅读小窗、窗口与快捷键、同步、存储、番茄书库、RSS、AI、统计与隐私、恢复出厂设置、关于分类。
- **字体**：支持内置字体、导入本地字体，以及通过下拉列表直接选择电脑已安装的系统字体；快捷设置也可切换字体。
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
- **番茄书库**：只读读取 BetterTND 下载目录；检查与下载更新由番茄书库执行，完成后自动刷新书架；离开番茄书库时结束后台更新进程。
- **WebDAV 同步**：位于「设置 → 同步」，可同步书库、进度、书签、笔记与统计至自有网盘。
- **数据管理**：数据目录可迁移，缓存可清理，设置可导出与导入。
- **恢复出厂设置**：位于「设置 → 恢复出厂设置」，二次确认并倒计时 3 秒后清除全部个人数据。

自定义样式见 [docs/guide/custom-css.md](docs/guide/custom-css.md)，快速上手见 [docs/guide/getting-started.md](docs/guide/getting-started.md)。

## 六 边界

- PDF 仅提取文字层，不渲染扫描版与复杂版式。
- CBR / RAR 需先解压或转为 CBZ；MOBI / AZW3 需先转为 EPUB。
- EPUB 使用白名单清洗 HTML，复杂 fixed-layout 排版可能被简化。
- 老板键依赖系统全局快捷键；被其他程序占用时需在设置中更换。
- 番茄书库依赖 `TomatoDesk.exe` 所在目录及其 `downloads` 结构；目录变更后需重新定位。

## 七 许可

本项目以 Apache License 2.0 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

第三方依赖及随软件分发的第三方资源遵循各自授权，对外分发前请确认相关权利。

## 八 致谢

- [BetterTND](https://github.com/zherunh/BETTERNTD)：番茄书库下载与更新