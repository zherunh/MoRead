# 朗读

> 内置插件 `read-aloud` · 1.0.0 · 权限 `reader` `library` `ui` `storage` `css`

用 Windows 本地语音朗读当前章节。不调用云端 TTS，正文不上传。

## 使用

1. 在书架打开一本书，进入阅读页。
2. 打开「插件 → 朗读」。
3. 选择音色与语速，点「开始朗读」。

朗读会按句推进，当前句高亮并自动滚动到列表中间。点任意一句可以从那一句重新开始；章末会停下，不自动翻章。

## 音色与语速

- 音色来自系统语音包。列表优先显示中文音色，再列其他语言。
- 没有中文音色时，在 Windows「设置 → 时间和语言 → 语音」里添加。
- 语速 0.7×–1.6×，选择会存入插件数据目录。
- 朗读中改音色或语速，会从当前句重新开始。

## 数据与隐私

| 项目 | 说明 |
| --- | --- |
| 正文 | 只通过 `api.books.chapterText()` 读入内存，不写盘、不上传 |
| 语音 | 使用 `window.speechSynthesis`，由系统离线合成 |
| 设置 | 只保存 `rate` 与 `voice` 到 `plugin-data/read-aloud.json` |

## 限制

- 纯图片章节没有可朗读文字，会显示空态。
- 系统未安装语音包时可能没有声音；此时换一个音色，或安装语音包。
- 部分 WebView2 版本的暂停/继续由系统语音实现，行为可能略有差异。
- 单章最多取 600 句，避免超长章节卡顿。

## 相关 API

- `api.books.chapterText(id, index)`
- `api.reader.context()`
- `api.storage.get/set`
- `api.ui.registerPage`
- `api.css.inject`
