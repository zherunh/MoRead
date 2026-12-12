# 方格纸 · `guanmei:grid`

> 来自「官美」插件 · 源文件 `MoRead/src/builtin_plugins/guanmei/css/grid.css`

稿纸格：纵线浅、横线深，28px 一格，适合摘抄、对照阅读和学习笔记。

## 视觉

| 项目 | 值 |
| --- | --- |
| 纸色 | `#F8F3E9` |
| 纵线 | `rgba(104, 112, 126, .10)` |
| 横线 | `rgba(104, 112, 126, .17)` |
| 格距 | `28px × 28px` |
| 夜间纸色 | `#1B2027` |
| 夜间纵线 | `rgba(190, 202, 220, .08)` |
| 夜间横线 | `rgba(190, 202, 220, .14)` |

## 核心规则

```css
.reader .page-window {
  background-color: #F8F3E9;
  background-image:
    linear-gradient(to right, rgba(104, 112, 126, .10) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(104, 112, 126, .17) 1px, transparent 1px);
  background-size: 28px 28px;
}
```

- 两个 `linear-gradient` 分别画纵线和横线，顺序不能反：后写的横线会盖在纵线上。
- 纸面挂在整页容器 `.page-window`，不要挂 `.chapter-body`：分栏/翻页时正文容器会被切成分片，背景只落在文字块上，段落之间会露白。
- 横线比纵线深，接近真实稿纸的视觉重量。

## 夜间

```css
html[data-mode="dark"] .reader .page-window {
  background-color: #1B2027;
  background-image:
    linear-gradient(to right, rgba(190, 202, 220, .08) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(190, 202, 220, .14) 1px, transparent 1px);
}
```

夜间的纵线要更淡，否则会形成“铁窗”感。规则只挂在 `html[data-mode="dark"]`（应用整体夜间）；只切本书夜间主题时保持日间纸色，避免深色纸配深色字。

## 适合与不适合

- 适合：摘抄、古文、学习资料、需要对齐的短行。
- 不适合：长段落（格子会强化“字块”，读久容易累）；图片多的书。
- 奏折模式下方格会随整页横向重复，视觉上像一册稿本。

## 自己改

```css
/* 更像田字格：格距小一点，线深一点 */
.reader .page-window {
  background-size: 22px 22px;
  background-image:
    linear-gradient(to right, rgba(104, 112, 126, .22) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(104, 112, 126, .34) 1px, transparent 1px);
}

/* 只保留横线，去掉纵线 */
.reader .page-window {
  background-image: linear-gradient(to bottom, rgba(104, 112, 126, .28) 1px, transparent 1px);
}
```
