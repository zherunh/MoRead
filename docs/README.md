# 墨悦 MoRead · 文档库

> 版本 **1.17** · 一个不打扰的本地阅读器。

这里收集墨悦的使用说明与样式手册。所有文档都随源码放在仓库里，和版本一起更新。当前版本包含 Windows 桌面版、Android 手机版与 Android Pad 定制版；AI 问答与摘录整理已内置在软件中。

## 从哪里开始

| 文档 | 适合谁 | 内容 |
| --- | --- | --- |
| [快速上手](guide/getting-started.md) | 第一次使用 | 导入第一本书、阅读界面、AI 问答、摘录与快捷键 |
| [自定义 CSS](guide/custom-css.md) | 想让阅读页更好看 | 变量、选择器、纸面与引用卡片样式 |
| [AI 问答与摘录](guide/ai-and-excerpts.md) | 想和书对话 / 整理笔记 | 服务商配置、上下文范围、隐私说明、摘录导出 |
| [横格纸](css/notebook.md) | 样式作者 | 横格纸的实现与变量 |
| [点阵纸](css/dot-grid.md) | 样式作者 | 点阵纸的实现与变量 |
| [网格纸](css/grid.md) | 样式作者 | 网格纸的实现与变量 |
| [引用分享卡](css/quote-card.md) | 样式作者 | 五套引文卡主题与图片导出 |
| [v1.17 发布说明](releases/v1.17.md) | 所有用户 | 新增 macOS / iOS / iOS HD、动效增强、下载资产与校验值 |
| [v1.10 发布说明](releases/v1.10.md) | 所有用户 | 历史版本发布说明 |

## 安装包

墨悦提供 Windows 桌面版（Rust + Tauri 2 + WebView2）、Android 手机版（`com.moread.android`）与 Android Pad 定制版（`com.moread.pad`）。安装包不放在文档库，请在仓库 Release 或项目主页获取；Android 版工程与构建脚本分别位于 `MoRead_Android/` 与 `MoRead_Android_Pad/`。

## 反馈

- 仓库：[github.com/zherunh/MoRead](https://github.com/zherunh/MoRead)
- 样式问题请附上：完整 CSS、主题（纸质 / 简约 / 夜读）、横排或竖排、是否奏折模式。
- AI 请求问题请附上：服务商、模型名、HTTP 状态码与错误提示。不要在反馈里贴出完整 API Key。

## 文档约定

- 文档中的路径均相对仓库根目录。
- 代码块中的 `...` 表示省略，不是可执行语法。
- 示例 CSS 使用当前版本的变量与选择器；升级后可先备份再调整。
