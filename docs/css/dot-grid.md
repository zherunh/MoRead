# 点阵纸 · `guanmei:dot-grid`

> 来自「官美」插件 · 源文件 `MoRead/src/builtin_plugins/guanmei/css/dot-grid.css`

米灰底、细点阵。点距 12px，点很小，远看像纸的纹理，近看才有格。

## 视觉

| 项目 | 值 |
| --- | --- |
| 纸色 | `color-mix(in srgb, var(--surface) 86%, #F5F1E8)` |
| 点色 | `rgba(96, 104, 116, .30)` |
| 点径 | 1px |
| 点距 | 12px × 12px |
| 夜间点色 | `rgba(206, 198, 180, .16)` |

## 核心规则

```css
.reader .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #F6F1E7) 86%, #F5F1E8);
  background-image: radial-gradient(
    circle at 1px 1px,
    rgba(96, 104, 116, .30) 1px,
    transparent 1.2px
  );
  background-size: 12px 12px;
}
```

- `circle at 1px 1px` 让点落在格子左上角，平铺后不会出现半点。
- `transparent 1.2px` 比 `1px` 多 0.2px，是给抗锯齿留的过渡，避免点边缘发虚。
- 点距用 `background-size` 控制，不要改 `radial-gradient` 里的坐标，否则接缝会错位。

## 密度

| 想要 | `background-size` |
| --- | --- |
| 密 | `10px 10px` |
| 默认 | `12px 12px` |
| 疏 | `16px 16px` |
| 很疏 | `22px 22px` |

## 夜间

```css
.reader[data-read-mode="night"] .chapter-body {
  background-color: color-mix(in srgb, var(--surface, #1E232C) 90%, #1B1F26);
  background-image: radial-gradient(
    circle at 1px 1px,
    rgba(206, 198, 180, .16) 1px,
    transparent 1.2px
  );
}
```

夜间点阵不要用纯白，纯白会在 OLED 屏上形成“星点”，读久了累。

## 适合与不适合

- 适合：散文、诗、短篇、轻阅读；需要纸感但不想被横线约束。
- 不适合：需要严格行距参考的校对场景；点阵不提供行线。
- 与图片共存良好，点阵不会像横格那样穿过图片。

## 自己改

```css
/* 蓝灰点 */
.reader .chapter-body {
  background-image: radial-gradient(
    circle at 1px 1px,
    rgba(70, 92, 112, .24) 1px,
    transparent 1.2px
  );
}

/* 只给横排用，避免竖排点阵在窄列里太密 */
.reader[data-writing="horizontal"] .chapter-body {
  background-size: 14px 14px;
}
```
