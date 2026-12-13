# 引用分享卡 · 五套内置 CSS

> 0.17Beta 起引用卡片是阅读器内置功能。选中正文 → 气泡里的引号按钮即可打开预览，五套样式无需安装插件。

## 1. 共同结构

```html
<div class="quote-card qs-retro">
  <div class="qc-mark">“</div>
  <div class="qc-text"><p>正文段落</p></div>
  <div class="qc-meta"><span>书名</span><em>作者</em><small>章节</small></div>
  <div class="qc-rule"></div>
</div>
```

卡片固定包含**书名、作者、正文**。作者为空时显示「佚名」。0.17Beta 已移除所有品牌水印，`.qc-brand` 不再存在。

## 2. 五套样式

| 类名 | 名称 | 气质 | 适合 |
| --- | --- | --- | --- |
| `.qs-neu` | 新拟态 | 冷灰蓝、双向柔和阴影、大圆角 | 界面截图、产品笔记 |
| `.qs-minimal` | 极简 | 白底细边框、等宽小字 meta、留白多 | 长文摘录、文档 |
| `.qs-retro` | 复古 | 米黄渐变、双线边框、虚线分隔 | 旧书、诗话、手账 |
| `.qs-modern` | 现代 | 深蓝到青灰渐变、白字、大圆角 | 社交平台、封面图 |
| `.qs-ink` | 墨韵 | 宣纸底、左侧朱砂竖线、楷体引号 | 古文、书法、传统文化 |

核心变量（实际定义在 `ui/css/views.css`）：

```css
.quote-card.qs-neu {
  background: #E9EEF4;
  color: #2A3442;
  border-radius: 30px;
  box-shadow: 16px 16px 34px #C7D0DB, -14px -14px 32px #FFFFFF;
}
.quote-card.qs-minimal {
  background: #FFFFFF;
  color: #1D1E20;
  border: 1px solid #E6E2DC;
  border-radius: 3px;
  box-shadow: none;
}
.quote-card.qs-retro {
  background: linear-gradient(145deg, #F7ECD4, #EAD7B4);
  color: #3B2B1E;
  border: 1px solid #C9A97A;
  border-radius: 5px;
}
.quote-card.qs-modern {
  background: linear-gradient(135deg, #172554, #2B5C8A 58%, #4E8A9A);
  color: #F7FBFF;
  border-radius: 26px;
}
.quote-card.qs-ink {
  background: linear-gradient(160deg, #F4EFE3, #E8DFCB);
  color: #29251F;
  border-left: 6px solid #A33A2B;
  border-radius: 0 8px 8px 0;
}
```

## 3. 复制与导出

- **复制卡片图片**：用 Canvas 按当前样式重绘 2× PNG，再写入系统图片剪贴板；可直接粘贴到微信、飞书、Word 等。
- 如果 WebView 或系统策略不允许写图片剪贴板，会自动下载 PNG，并提示已保存。
- **复制文字**：只复制引文、书名、作者与章节的纯文本。
- **保存 PNG**：不经过剪贴板，直接保存图片文件。

## 4. 自定义

想改某套样式，建议在自己的 CSS 库中覆盖对应 `.qs-*` 规则，而不是改 `views.css`。PNG 导出会读取卡片的计算样式，但背景渐变、圆角、边框、文字色、字体与内边距需要保持在卡片本身上，才能被 Canvas 正确重绘。

不要重新加入品牌字样或二维码水印；分享卡只保留书名、作者、正文与必要的章节信息。
