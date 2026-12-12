# 横格纸 · `guanmei:notebook`

> 来自「官美」插件 · 源文件 `MoRead/src/builtin_plugins/guanmei/css/notebook.css`

一张暖白的横格纸：横线间距严格跟随行距，正文落在两条线之间，左侧有一道很浅的装订阴影。

## 视觉

| 项目 | 值 |
| --- | --- |
| 纸色 | `color-mix(in srgb, var(--surface) 82%, #FBF4E4)` |
| 横线 | `rgba(122, 92, 58, .18)` |
| 行距 | `calc(var(--read-lh) * 1em)` |
| 线宽 | 1px |
| 夜间横线 | `rgba(214, 188, 146, .13)` |

## 核心规则

```css
.reader .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #F6F1E7) 82%, #FBF4E4);
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(122, 92, 58, .18) calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(122, 92, 58, .18) calc(var(--read-lh, 1.9) * 1em)
  );
  background-size: 100% calc(var(--read-lh, 1.9) * 1em);
  background-position: 0 .12em;
  padding-inline: .9em;
  box-shadow: inset 26px 0 24px -26px rgba(122, 92, 58, .28);
}
```

- `background-size` 必须等于一个行高，否则平铺会累积误差。
- `background-position` 的 `.12em` 是把格线从字顶挪到字脚，避免压住笔画。
- `padding-inline` 让文字离纸边有一点呼吸，同时不影响竖排。

## 夜间

```css
.reader[data-read-mode="night"] .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #1E232C) 88%, #241F18);
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(214, 188, 146, .13) calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(214, 188, 146, .13) calc(var(--read-lh, 1.9) * 1em)
  );
}
```

夜间不是把纸变黑，而是换成“灯下旧纸”的低对比暖灰，避免纯黑底 + 亮线的割裂。

## 适合与不适合

- 适合：长篇、日记、笔记体、需要视觉行距参考的阅读。
- 不适合：大量图片、代码块、表格；横线会穿过非文字内容。
- 奏折模式下背景会随章节一起横向铺开，格线密度仍按行距计算。

## 自己改

```css
/* 线更淡 */
.reader .chapter-body {
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent calc(var(--read-lh) * 1em - 1px),
    rgba(122, 92, 58, .10) calc(var(--read-lh) * 1em - 1px),
    rgba(122, 92, 58, .10) calc(var(--read-lh) * 1em)
  );
}

/* 换成蓝黑墨水线 */
.reader .chapter-body {
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent calc(var(--read-lh) * 1em - 1px),
    rgba(52, 74, 96, .16) calc(var(--read-lh) * 1em - 1px),
    rgba(52, 74, 96, .16) calc(var(--read-lh) * 1em)
  );
}
```

改完如果线错位，优先检查 `background-size` 是否仍等于 `calc(var(--read-lh) * 1em)`。
