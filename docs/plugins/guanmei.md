# 官美

> 插件 id：`guanmei` · 版本：`1.0.0` · 权限：`ui` `css` `storage`

官美是一套纸面与分享卡样式：三张阅读纸（横格、点阵、网格），三套引用卡（宣纸、墨夜、苔痕）。

它不修改 DOM，只把包内 CSS 写进墨悦的 **CSS 库**，再由你选择启用哪一套。

---

## 1. 安装与启用

1. 「插件」页确认「官美」已启用。
2. 打开「官美 → 官美」页面。
3. 点「写入 CSS 库」。六套样式会以 `guanmei:*` 为 id 写入。
4. 阅读纸面：点卡片上的「应用到阅读器」，或到「设置 → 阅读 → CSS 库」选择。
5. 引用卡：选中正文 → 引用卡片 → 在弹窗里切换 `宣纸 / 墨夜 / 苔痕`。

首次启用时插件会自动写入一次；如果之后清空了 CSS 库，再点一次「写入 CSS 库」即可。

---

## 2. 三张阅读纸

| 名称 | CSS id | 观感 | 适合 |
| --- | --- | --- | --- |
| 横格纸 | `guanmei:notebook` | 暖白纸、棕色横线，行距与格线同步 | 长篇、笔记体、日记 |
| 点阵纸 | `guanmei:dot-grid` | 米灰底、22px 细点 | 散文、诗、轻阅读 |
| 方格纸 | `guanmei:grid` | 稿纸格，横深纵浅 | 摘抄、对照阅读、学习 |

三套都使用 `--read-lh` / `--read-size` / `--read-gap`，所以你调整字号、行距、段距时格线会跟着变，不会错位。

### 2.1 横格纸的实现

```css
.reader .page-window {
  background-image: repeating-linear-gradient(
    to bottom,
    transparent 0,
    transparent calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(122, 92, 58, .18) calc(var(--read-lh, 1.9) * 1em - 1px),
    rgba(122, 92, 58, .18) calc(var(--read-lh, 1.9) * 1em)
  );
  background-size: 100% calc(var(--read-lh, 1.9) * 1em);
  background-position: 0 .12em;
}
```

横线间距 = 行高；`background-position` 微调 0.12em，让字落在格线之间而不是压在线上。纸面必须挂在整页容器 `.page-window` 上：`.chapter-body` 在分栏/翻页时会被切成分片，背景只跟着文字块走，段落之间会露白。

### 2.2 点阵纸

```css
background-image: radial-gradient(circle at 1px 1px, rgba(96, 104, 116, .22) 1px, transparent 1.2px);
background-size: 22px 22px;
```

点阵密度用 `background-size` 控制；想更密就改 `16px 16px`。

### 2.3 方格纸

```css
background-image:
  linear-gradient(to right, rgba(104, 112, 126, .10) 1px, transparent 1px),
  linear-gradient(to bottom, rgba(104, 112, 126, .17) 1px, transparent 1px);
background-size: 28px 28px;
```

纵线浅、横线深，接近稿纸的视觉层次。

### 2.4 夜间

三套都在 `.reader[data-read-mode="night"]` 下换成低对比的深色纸，不会出现“白纸突然发亮”。

---

## 3. 三套引用卡

引用卡是选中文字后生成的分享图，样式挂在 `.quote-card.qt-*` 上。

| 名称 | 主题类 | 观感 |
| --- | --- | --- |
| 宣纸 | `qt-paper` | 暖白宣纸、朱砂引号与小印 |
| 墨夜 | `qt-night` | 深墨底、细金线 |
| 苔痕 | `qt-eye` | 低饱和静绿、细褐线 |

三套共用 `quote-cards.css`，所以只要启用任意一套 `guanmei:quote-*`，三套主题都会可用；在引文卡弹窗里切换主题即可。

### 3.1 结构

```html
<div class="quote-card qt-paper">
  <div class="qc-mark">“</div>
  <div class="qc-text">摘录正文</div>
  <div class="qc-rule"></div>
  <div class="qc-meta">书名 · 作者</div>
  <div class="qc-brand">墨悦 MoRead</div>
</div>
```

### 3.2 自定义

想换成自己的纸色，只改背景与文字色，不动字号和间距：

```css
.quote-card.qt-paper {
  background: radial-gradient(120% 90% at 15% 0%, #FFF8EA, #EAD8B8);
  color: #3A2B1C;
}
```

导出图片由阅读器负责，样式只影响画面；尺寸建议保持 4:3 或 3:4，避免长文被裁切。

---

## 4. 与自定义 CSS 的关系

- 官美写入的是普通 CSS 预设，和手写自定义 CSS 共用同一个 `<style>` 通道。
- 同一时间只能启用一套 CSS 预设；启用官美会替换当前预设，但不会删除其他预设。
- 如果你自己写了 `.page-window` 背景，官美的背景可能被覆盖；用更高优先级或停用其中一套。
- 插件停用不会自动删除已写入的预设；需要到设置里手动移除，避免“停用了但样式还在”。

---

## 5. 卸载

「插件 → 官美 → 卸载」会删除插件文件与插件存储，但 **CSS 库里的六套预设会保留**。如果不想保留：

1. 设置 → 阅读 → CSS 库；
2. 逐条移除 `官美 · …`；
3. 或直接清空自定义 CSS。

这样设计是为了避免卸载插件时误删你正在用的阅读样式。
