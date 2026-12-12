# 引用分享卡 · `guanmei:quote-*`

> 来自「官美」插件 · 源文件 `MoRead/src/builtin_plugins/guanmei/css/quote-cards.css`
>
> 预设 id：`guanmei:quote-paper` / `guanmei:quote-night` / `guanmei:quote-eye`

选中正文 → 引用卡片，会弹出一张可切换主题的卡片。官美为它准备了三套纸色：宣纸、墨夜、苔痕。

三套共用同一份 CSS，启用任意一套即可在弹窗里切换三种主题。

---

## 1. 卡片结构

```html
<div class="quote-card qt-paper" id="quoteCard">
  <div class="qc-mark">“</div>
  <div class="qc-text">
    <p>摘录第一段</p>
    <p>摘录第二段</p>
  </div>
  <div class="qc-meta"><span>书名</span><em>作者</em></div>
  <div class="qc-rule"></div>
  <div class="qc-brand">墨悦 · MOREAD</div>
</div>
```

| 类名 | 作用 |
| --- | --- |
| `.quote-card` | 卡片主体，宽度由弹窗与导出逻辑控制 |
| `.qt-paper` / `.qt-night` / `.qt-eye` | 三套主题 |
| `.qc-mark` | 左上角大引号 |
| `.qc-text` | 摘录正文，按自然段拆 `<p>` |
| `.qc-meta` | 书名与作者 |
| `.qc-rule` | 分隔线 |
| `.qc-brand` | 页脚品牌 |

---

## 2. 三套主题

### 2.1 宣纸 · `qt-paper`

```css
.quote-card.qt-paper {
  background: radial-gradient(120% 90% at 15% 0%, #FBF2DE 0%, #F3E6CC 58%, #EAD8B8 100%);
  color: #3A2B1C;
  border: 1px solid rgba(122, 84, 44, .28);
  padding: 40px 36px 28px;
}
.quote-card.qt-paper .qc-mark { color: #B3402D; }
.quote-card.qt-paper .qc-text {
  font-family: "Source Han Serif SC", "Songti SC", SimSun, serif;
  font-size: 19.5px;
  line-height: 2;
  letter-spacing: .035em;
}
```

右下角有一枚「官美」朱砂小印，用 `::after` 画，竖向排版并轻微旋转，像盖上去的。

### 2.2 墨夜 · `qt-night`

```css
.quote-card.qt-night {
  background: radial-gradient(100% 80% at 85% 0%, #2A3038 0%, #171B21 62%, #101318 100%);
  color: #E8E1D2;
  border: 1px solid rgba(196, 166, 110, .35);
}
.quote-card.qt-night .qc-mark { color: #C9A86A; }
```

深墨底、细金线，适合夜间阅读后直接分享，不会在信息流里发白刺眼。

### 2.3 苔痕 · `qt-eye`

```css
.quote-card.qt-eye {
  background: linear-gradient(160deg, #EEF2E6, #D8E2C9);
  color: #2C3527;
  border: 1px solid rgba(74, 96, 60, .22);
}
```

低饱和静绿，适合散文、自然笔记和植物类书籍。

---

## 3. 字号与导出

| 场景 | 建议 |
| --- | --- |
| 手机阅读 | 正文 18–20px，行高 1.9–2.0 |
| 社交平台 | 卡片宽 430–520px，正文不超过 6 行 |
| 长摘录 | 换行分段；超过 8 段建议拆成两张 |
| 引用古诗 | 可用竖排，但需要自己加 `writing-mode: vertical-rl` |

阅读器目前提供两种复制：

- **复制文字**：纯文本，含书名、作者与章节。
- **复制卡片（富文本）**：复制一段带内联样式的 HTML，粘贴到支持富文本的编辑器；不支持富文本的环境会降级为纯文本。

> 富文本复制是 HTML，不是图片。需要图片时请用系统截图；卡片的渐变、印章等伪元素在部分编辑器中不会保留。

---

## 4. 自定义

只改纸色，不动排版：

```css
.quote-card.qt-paper {
  background: radial-gradient(120% 90% at 15% 0%, #FFF9EC, #E8D5B4);
  color: #352718;
}
```

换印章文字：

```css
.quote-card.qt-paper::after {
  content: "你的名字";
  letter-spacing: .06em;
}
```

去掉印章：

```css
.quote-card.qt-paper::after { display: none; }
```

调整导出宽度（会影响长文换行）：

```css
.quote-wrap { --quote-w: 480px; }
```

---

## 5. 已知限制

- 富文本复制不包含 `::before` / `::after` 装饰（引号光晕、印章、纸纹），只保留背景、文字色、字体、分隔线等内联样式。
- 卡片样式选择器里的 `.reader` 规则会作用于弹窗背后的阅读页；写自定义卡片 CSS 时请只选择 `.quote-card`。
- 深色主题下切到「宣纸」仍然是暖白卡，这是主题本身的设计，不随界面夜间模式反转。
