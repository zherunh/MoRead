# 自定义 CSS 书写规范

> 适用版本：0.17Beta 及以后。旧版 `MoRead/docs/CUSTOM-CSS.md` 已迁到本页，旧位置不再维护。

「设置 → 阅读 → 自定义 CSS」里的内容会写进一个 `<style id="userCss">`，在墨悦自带样式之后加载，因此**同优先级下你的规则会覆盖默认值**。它同时作用于界面与阅读页。

这篇文档只讲一件事：怎样写，既能改到你想改的地方，又不会把阅读器弄坏。

---

## 1. 三条硬规则

1. **只写覆盖，不写结构。** 不新增节点、不改 `innerHTML`、不用 `@import` 引入外部整站样式。
2. **不动正文可读性。** 不要给 `.chapter-body` 设 `display:none`、`visibility:hidden`、`height:0`、`color:transparent`，也不要把 `font-size` 写到 `0`。
3. **不写本地绝对路径。** 图片、字体请用 https 外链，或用应用内已有资源（`./assets/...`）。

> 自定义 CSS 不做语法校验。写错时浏览器会静默丢弃那一条规则，表现是「改了没反应」，而不是报错。

---

## 2. 作用范围与选择器

### 2.1 全局（界面 + 阅读页）

| 选择器 | 指什么 |
| --- | --- |
| `:root` | 设计变量所在处，改这里影响全局 |
| `.app` | 整个应用外壳 |
| `.titlebar` | 顶部标题栏 |
| `.rail` | 左侧导航栏 |
| `.dock` | 窄窗 / 竖屏下的底部导航 |
| `.view` | 每个页面的内容容器 |
| `.panel` | 卡片（设置、统计、同步都在用） |
| `.book-card` | 书架里的书卡 |
| `.hero` | 书架顶部「继续阅读」大卡 |
| `.nt-item` | 笔记页的一条记录 |
| `.ee-row` | 摘录页的一条记录 |
| `.ai-panel` / `.ai-msg` | AI 问答页的配置卡与消息 |
| `.st-hero` / `.st-bars` / `.st-heat` | 统计页的概览、柱状图、热力图 |

### 2.2 阅读页

| 选择器 | 指什么 |
| --- | --- |
| `.reader` | 阅读器根节点，`data-mode`（scroll / paged / memorial）、`data-writing`（horizontal / vertical）、`data-columns` 都挂在这里 |
| `.page-window` | 整页纸面容器，背景纹理应挂在这里 |
| `.chapter` | 一节正文的容器 |
| `.chapter-head` | 章节抬头（章号、卷名、标题） |
| `.chapter-head h1` | 章节标题 |
| `.ch-kicker` | 标题上方的小字（真实章号） |
| `.ch-vol` | 卷名 |
| `.chapter-body` | 正文 |
| `.chapter-body p` | 正文段落 |
| `.reader-foot` | 底部翻页栏 |
| `.toc-item.volume` | 目录里的卷条 |

纸面、横格、点阵这类**整页背景请挂 `.page-window`**。不要挂 `.chapter-body`：分栏或翻页时正文容器会被切成分片，背景只跟着文字块走，段落之间会露出白带。

竖排相关规则请**始终加限定**，否则会串到横排：

```css
.reader[data-writing="vertical"] .chapter-body p {
  /* 只影响竖排 */
}
```

奏折模式同样是独立状态：

```css
.reader[data-mode="memorial"] .chapter-body > p {
  /* 只影响奏折 */
}
```

---

## 3. 推荐的改法：先改变量

绝大多数外观差异都能靠变量完成，改一个变量比覆盖十条属性安全。

### 3.1 全局变量

| 变量 | 作用 | 默认（新拟态） |
| --- | --- | --- |
| `--bg` | 应用底色 | `#E7EAF0` |
| `--surface` | 卡片表面 | `#E7EAF0` |
| `--sunken` | 凹陷区域（输入框、进度槽） | `#E2E6EE` |
| `--ink` | 主文字 | `#2E3644` |
| `--ink-2` | 次级文字 | `#596377` |
| `--faint` | 弱文字 | `#8C95A6` |
| `--line` | 分隔线 | `rgba(92,106,128,.14)` |
| `--accent` | 主题色 | `#6C79F0` |
| `--accent-soft` | 主题色 14% 柔光 | 随主题色 |
| `--accent-glow` | 主题色光晕 | 随主题色 |
| `--r-card` | 卡片圆角 | `24px` |
| `--r-ctl` | 控件圆角 | `15px` |
| `--sh-out` | 凸起外阴影 | 双面柔光 |
| `--sh-in` | 凹陷内阴影 | 双面柔光 |

> 主题色建议直接用设置里的取色器，不要用 CSS 覆盖 `--accent`：取色器会同时推导 `--accent-soft` / `--accent-glow` / `--accent-ink`。

### 3.2 阅读页变量

这些变量由「阅读设置」写入 `.reader` 的行内样式，覆盖时要写在 `.reader` 上才会被继承：

| 变量 | 作用 |
| --- | --- |
| `--read-size` | 正文字号 |
| `--read-lh` | 行距倍数 |
| `--read-ls` | 字距（em） |
| `--read-gap` | 段间距（em） |
| `--read-margin` | 页边距（px） |
| `--read-font` | 正文字体栈 |
| `--read-align` | 对齐方式 |
| `--read-bg` | 阅读页底色 |
| `--read-brightness` | 阅读页亮度 |
| `--blue-light` | 蓝光滤镜强度 |
| `--sheet-w` | 奏折模式下每张纸的宽度（只读，由运行时写入） |

例：想让正文更松、但不动设置里的数值（只对当前自定义样式生效）：

```css
.reader {
  --read-lh: 2.15;
  --read-ls: .035em;
}
```

---

## 4. 常见示例

### 4.1 关掉首字下沉

```css
.chapter-body > p:first-of-type::first-letter {
  float: none;
  font-size: inherit;
  line-height: inherit;
  margin: 0;
  color: inherit;
}
```

### 4.2 正文改用更细的分隔线而不是段距

```css
.chapter-body p {
  margin-bottom: .4em;
  padding-bottom: .4em;
  border-bottom: 1px solid color-mix(in srgb, var(--ink) 6%, transparent);
}
```

### 4.3 竖排：加大栏间距、标题右对齐

```css
.reader[data-writing="vertical"] .chapter {
  column-gap: 3.2em;
}
.reader[data-writing="vertical"] .chapter-head h1 {
  text-align: start;
  letter-spacing: .12em;
}
```

### 4.4 奏折：换一种纸色与折痕

```css
.reader[data-mode="memorial"] .chapter {
  background-color: #F2E6CC;
  background-image: repeating-linear-gradient(
    to left,
    transparent 0 calc(var(--sheet-w) - 28px),
    rgba(120, 88, 48, .11) calc(var(--sheet-w) - 28px) calc(var(--sheet-w) - 22px),
    transparent calc(var(--sheet-w) - 22px) var(--sheet-w)
  );
}
```

### 4.5 书架更密（每行多放一本）

```css
.book-grid {
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 16px;
}
```

### 4.6 统计热力图换配色

0.17Beta 的类名是 `.st-heat-cell`：

```css
.st-heat-cell.l1 { background: color-mix(in srgb, var(--accent) 18%, var(--sunken)); }
.st-heat-cell.l2 { background: color-mix(in srgb, var(--accent) 38%, var(--sunken)); }
.st-heat-cell.l3 { background: color-mix(in srgb, var(--accent) 62%, var(--sunken)); }
.st-heat-cell.l4 { background: color-mix(in srgb, var(--accent) 88%, var(--sunken)); }
```

### 4.7 小窗不需要自定义 CSS

阅读小窗是独立窗口，有自己的样式表（`ui/css/mini.css`）与设置项，不会读取这里的自定义 CSS。要改小窗，用「设置 → 阅读小窗」或小窗里的齿轮。

---

## 5. 书写格式

- 一行一条声明，规则之间空一行；用 `/* … */` 写注释。
- 支持标准 CSS3：变量、`color-mix()`、`clamp()`、`aspect-ratio`、`@media`、`@supports`。
- 不支持 SCSS / Less 语法（嵌套、`@mixin`、`$var`）、不支持 `@import`。
- `!important` 只在覆盖第三方内联样式时使用，并在注释里写明原因。
- 建议按「全局 → 阅读页 → 窄窗」分段，方便以后删。

```css
/* ===== 全局 ===== */
:root { --r-card: 20px; }

/* ===== 阅读页 ===== */
.reader { --read-lh: 2.05; }

/* ===== 窄窗 ===== */
@media (max-width: 620px) {
  .hero { padding: 16px; }
}
```

---

## 6. 调试

1. 改完立刻生效，不需要重启；设置会自动保存。
2. 如果「完全没反应」，先检查选择器是否写错层级（例如把 `.chapter-body p` 写成了 `.chapter p`）。
3. 如果「整个界面错位」，把自定义 CSS 清空，逐段加回来定位。
4. 需要看真实 DOM 时，可在 `tauri.conf.json` 的开发配置里打开 devtools；发布版默认关闭。

---

## 7. 兼容性承诺

以下选择器与变量在 0.17.x 内保持稳定，升级不会改名：

`--bg` `--surface` `--sunken` `--ink` `--ink-2` `--faint` `--line` `--accent` `--accent-soft` `--accent-glow` `--r-card` `--r-ctl` `--sh-out` `--sh-in`
`.app` `.titlebar` `.rail` `.dock` `.view` `.panel` `.book-card` `.hero`
`.reader` `.chapter` `.chapter-head` `.chapter-body` `.chapter-body p` `.reader-foot`
`--read-size` `--read-lh` `--read-ls` `--read-gap` `--read-margin` `--read-font`
`.pl-card` `.nt-item` `.st-hero` `.st-bars` `.st-heat`

其余类名属于实现细节，可能在小版本里调整；依赖它们时请加注释，升级后回归一次。
