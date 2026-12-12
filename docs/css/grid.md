# 方格纸 · `guanmei:grid`

> 来自「官美」插件 · 源文件 `MoRead/src/builtin_plugins/guanmei/css/grid.css`

稿纸格：纵线浅、横线深，1.4em 一格，适合摘抄、对照阅读和学习笔记。

## 视觉

| 项目 | 值 |
| --- | --- |
| 纸色 | `color-mix(in srgb, var(--surface) 88%, #F8F3E9)` |
| 纵线 | `rgba(104, 112, 126, .16)` |
| 横线 | `rgba(104, 112, 126, .28)` |
| 格距 | `1.4em × 1.4em` |
| 夜间横线 | `rgba(206, 198, 180, .12)` |

## 核心规则

```css
.reader .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #F6F1E7) 88%, #F8F3E9);
  background-image:
    linear-gradient(to right, rgba(104, 112, 126, .16) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(104, 112, 126, .28) 1px, transparent 1px);
  background-size: 1.4em 1.4em;
}
```

- 两个 `linear-gradient` 分别画纵线和横线，顺序不能反：后写的横线会盖在纵线上。
- 格距用 `em`，字号变大时格子跟着变大，保持“一个字一格”的比例。
- 横线比纵线深，接近真实稿纸的视觉重量。

## 夜间

```css
.reader[data-read-mode="night"] .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #1E232C) 90%, #1C2026);
  background-image:
    linear-gradient(to right, rgba(206, 198, 180, .07) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(206, 198, 180, .12) 1px, transparent 1px);
}
```

夜间的纵线要更淡，否则会形成“铁窗”感。

## 适合与不适合

- 适合：摘抄、古文、学习资料、需要对齐的短行。
- 不适合：长段落（格子会强化“字块”，读久容易累）；图片多的书。
- 奏折模式下每段是一张竖纸，方格会随纸张横向重复，视觉上像一册稿本。

## 自己改

```css
/* 更像田字格：格距小一点，线深一点 */
.reader .chapter-body {
  background-size: 1.2em 1.2em;
  background-image:
    linear-gradient(to right, rgba(104, 112, 126, .22) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(104, 112, 126, .34) 1px, transparent 1px);
}

/* 只保留横线，去掉纵线 */
.reader .chapter-body {
  background-image: linear-gradient(to bottom, rgba(104, 112, 126, .28) 1px, transparent 1px);
}
```
