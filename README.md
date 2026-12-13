# 墨悦

<p align="center"><img src="MoRead/ui/assets/logo.png" width="104" alt="墨悦"></p>

<p align="center"><strong>MoRead</strong><br>本地优先的 Windows 桌面阅读器</p>

<p align="center">
  <a href="https://github.com/zherunh/MoRead/releases"><img src="https://img.shields.io/badge/version-0.17Beta-2ea44f?style=flat-square" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D4?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2">
</p>

墨悦用于长时间阅读本地书籍。书库、笔记、进度与统计保存在本机；不设账号，不依赖云端。界面以正文为中心，功能在需要时出现。

程序基于 Rust、Tauri 2 与系统 WebView 构建。前端为原生 HTML、CSS 与 ES Modules，不使用框架，也不需要 Node 打包。0.17Beta 的发布版仍是约 10 MB 的单文件 exe，目标上限 15 MB。

## 一 界面

书架、阅读页、设置页与 AI 问答页。截图使用示例书库，不含个人数据。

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

要求 Windows 10 / 11（x64）与 Microsoft Edge WebView2 Runtime。Windows 10/11 通常已自带。

从 [Releases](https://github.com/zherunh/MoRead/releases) 下载安装包或便携版，启动后拖入书籍，或点「导入书籍」。

支持 EPUB、TXT、Markdown、FB2、HTML、带文字层的 PDF，以及 CBZ / ZIP 漫画。

数据默认保存在 `%APPDATA%\com.moread.desktop\`，可在设置中整体迁移。便携模式可在 exe 同目录放置空的 `moread.portable`，数据将写入 `MoReadData\`。

仓库内的 Inno Setup 脚本 `mrd.iss` 可选关联 EPUB / TXT / MOBI / AZW3 / FB2，并在卸载时清理 WebView2 缓存与旧插件残留，保留书库、笔记和设置；AI 密钥文件会随卸载删除，避免留下敏感信息。

程序未做代码签名。若 Windows 提示「已保护你的电脑」，选择「更多信息 → 仍要运行」。

## 三 构建

需要 Rust nightly（`x86_64-pc-windows-msvc`）、Visual Studio 2022 Build Tools（MSVC 与 Windows SDK）及 WebView2 Runtime。

```powershell
git clone https://github.com/zherunh/MoRead.git
cd MoRead/MoRead

# 开发运行
cargo run

# 发布构建
cargo +nightly-x86_64-pc-windows-msvc build --release
```

产物为 `target\release\MoRead.exe`。发布配置已开启体积优化、LTO、单代码生成单元、`panic = "abort"` 与 strip，单文件保持在 10 MB 量级。

GNU 工具链亦可构建，但 exe 会依赖同目录的 `WebView2Loader.dll`，不适合单文件分发。

## 四 结构

```text
MoRead/
├─ src/
│  ├─ lib.rs         生命周期、托盘、全局快捷键、窗口与 AppState
│  ├─ commands.rs    Tauri command：导入、阅读、笔记、统计、同步、AI 网络代理
│  ├─ formats.rs     EPUB / TXT / Markdown / FB2 / HTML / PDF / CBZ 解析
│  ├─ model.rs       前后端共享的数据模型
│  ├─ store.rs       JSON 原子写入与进度分文件
│  ├─ btnd.rs        BetterTND 定位、直读与更新进程边界
│  ├─ dav.rs         WebDAV 同步
│  └─ fonts.rs       字体导入与兼容处理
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

文档库在仓库根目录 [`docs/`](docs/README.md)，包含快速上手与自定义 CSS。软件内「关于」「书架」「统计」「笔记」「摘录」「AI 问答」以及阅读快捷设置都提供「文档」入口，点击后用系统浏览器打开对应网页。

前端只负责渲染与交互。文件、解析、持久化和系统能力均经 `commands.rs` 进入 Rust。

导入时，`formats.rs` 按扩展名选择解析器，统一生成章节、目录、封面与资源，写入 `books/<id>/`；书库索引写入 `library.json`。阅读时按需取章节，最近一本正文留在内存缓存中。翻页只写 `progress.json`，设置、书库与统计分别落盘，避免反复序列化大文件。

前端不使用打包器。新增页面应使用原生 ES Module，并复用 `data-theme`、`data-mode` 与现有 CSS 变量，不写死颜色。

## 五 功能

- **三种界面**：新拟态（默认）、纸质、简约；各有明暗两态，强调色可自定义。
- **排版**：字号、行距、字距、段距、页边距、两端对齐、首字下沉；单栏 / 双栏、横排 / 竖排、简繁转换均可调。
- **奏折模式**：正文按段拆成竖排纸卷，滚轮向左翻下一张、向右翻上一张，不再上下滚动找文字。
- **按书保存**：字体、排版、翻页方式、阅读方向、阅读色与进度按书独立保存。
- **划线**：摘录、高亮、笔记、书签、目录与全书搜索；引用卡片提供新拟态、极简、复古、现代、墨韵五套样式，复制按钮会把卡片 PNG 直接写入系统图片剪贴板，浏览器拒绝时才保存 PNG。
- **书签与笔记页**：汇总全库划线、笔记、书签，支持类型 / 书籍筛选、搜索、跳回原文与删除。
- **摘录整理**：把全库划线、笔记与书签放到一张桌上，按书 / 类型 / 关键词筛选，复制为 Markdown、纯文本或 JSON，一键回到原文。
- **AI 问答**：官方侧边栏页面，支持 OpenAI、DeepSeek、Moonshot、智谱 GLM、硅基流动、本机 Ollama 与自定义 OpenAI 兼容服务；划词气泡可直接「问 AI」，可携带书籍信息、划线、书签与阅读时长。密钥保存在本机 `ai-config.json`，不进入设置备份。
- **阅读统计**：累计时长、今日、连续天数、次数、字数、近 30 天柱状图、7×12 时段热力图、书籍分布圆环与 Top 5。
- **阅读小窗**：独立浮动窗，可调底色、透明度、字号、字体、行距、段距与自动翻页。
- **系统托盘**：设置中可开关托盘；「关闭时后台运行」默认关闭，开启后关闭窗口才驻留托盘继续计时，关闭托盘则点关闭直接退出。
- **TXT 分章**：扩充中文章节、卷、上下部与英文 Volume/Chapter 规则；导入前可预览分章结果。
- **番茄书库**：只读定位 BetterTND，直接读取其下载目录；更新请求交由 BTND 执行，只结束墨悦自己拉起的进程。
- **WebDAV**：书库、进度、书签、笔记与统计可同步至用户自有网盘。
- **数据管理**：数据目录可迁移，缓存可清理，设置可导出与导入。

自定义样式见 [docs/guide/custom-css.md](docs/guide/custom-css.md)，快速上手见 [docs/guide/getting-started.md](docs/guide/getting-started.md)。

## 六 边界

- PDF 仅提取文字层，不渲染扫描版与复杂版式。
- CBR / RAR 需先解压或转为 CBZ；MOBI / AZW3 需先转为 EPUB。
- EPUB 使用白名单清洗 HTML，复杂 fixed-layout 排版可能被简化。
- 老板键依赖系统全局快捷键；被其他程序占用时需在设置中更换。
- 番茄书库只识别 `TomatoDesk.exe` 所在目录及 `downloads` 结构；目录改版后需重新定位。

## 七 许可

本项目以 Apache License 2.0 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

第三方依赖及随软件分发的第三方资源不适用 Apache-2.0，遵循各自授权。对外分发前请确认相应权利。

## 八 致谢

- [BetterTND](https://github.com/zherunh/BETTERNTD)：番茄书库下载与更新

---

<p align="center">「闭门即是深山，读书随处净土。」</p>
