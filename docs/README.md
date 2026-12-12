# 墨悦 MoRead · 文档库

> 版本 **0.17Beta** · 一个不打扰的本地阅读器。

这里收集墨悦的使用说明、样式手册与插件开发资料。所有文档都随源码放在仓库里，和版本一起更新。

## 从哪里开始

| 文档 | 适合谁 | 内容 |
| --- | --- | --- |
| [快速上手](guide/getting-started.md) | 第一次使用 | 导入第一本书、阅读界面、主题与快捷键 |
| [自定义 CSS](guide/custom-css.md) | 想让阅读页更好看 | 变量、选择器、纸面与引用卡片样式 |
| [插件开发](guide/plugins.md) | 想写插件 | manifest、生命周期、宿主 API、权限、打包与安全 |
| [Vela 同步](plugins/vela-sync.md) | 有小米 Vela 手表 | 弦电子书同步桥、协议、冲突处理 |
| [官美](plugins/guanmei.md) | 喜欢纸面质感 | 横格 / 点阵 / 网格、三套引用卡 |
| [AI 问答](plugins/ai-reader.md) | 想和书对话 | 服务商配置、上下文范围、隐私说明 |
| [朗读](plugins/read-aloud.md) | 想听书 | 系统语音、逐句高亮、音色与语速 |
| [阅读目标](plugins/daily-goal.md) | 想养成习惯 | 每日时长、连续天数、七日完成度 |
| [环境音](plugins/ambient.md) | 需要背景声 | 雨声 / 咖啡馆 / 炉火 / 夜风合成 |
| [摘录整理](plugins/excerpt-export.md) | 想导出笔记 | 全库汇总、筛选、Markdown / JSON |
| [横格纸](css/notebook.md) | 样式作者 | `guanmei:notebook` 的实现与变量 |
| [点阵纸](css/dot-grid.md) | 样式作者 | `guanmei:dot-grid` 的实现与变量 |
| [网格纸](css/grid.md) | 样式作者 | `guanmei:grid` 的实现与变量 |
| [引用分享卡](css/quote-card.md) | 样式作者 | 三套引文卡主题与导出尺寸 |

## 安装包

墨悦提供 Windows 桌面版（Rust + Tauri 2 + WebView2）。安装包不放在文档库，请在仓库 Release 或项目主页获取。

## 反馈

- 仓库：[github.com/zherunh/MoRead](https://github.com/zherunh/MoRead)
- 插件问题请附上：插件 id、版本、墨悦版本、复现步骤与错误提示。
- 样式问题请附上：完整 CSS、主题（纸质 / 简约 / 夜读）、横排或竖排、是否奏折模式。

## 文档约定

- 文档中的路径均相对仓库根目录。
- 代码块中的 `...` 表示省略，不是可执行语法。
- 涉及插件 API 的字段一律使用 camelCase，与前端运行时一致；Rust 侧会自动转换下划线命名。
