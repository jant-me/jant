# 主题定制

站点外观支持三层定制：

1. **颜色主题**：**Settings → Color Theme**
2. **字型主题**：**Settings → Font Theme**
3. **自定义 CSS**：**Settings → Custom CSS**

所有内建颜色主题均包含浅色和深色配色。自定义 CSS 在内建主题之后加载，只需覆盖需要调整的变量或选择器。

## 代码主题

在 **Settings → Color Theme** 中可切换 GitHub（默认）、Solarized 和单色（深浅紫色）三种代码高亮主题，选择后自动保存，并随站点浅色 / 深色模式切换。

在围栏代码块的开头反引号后加上语言标记（如 `js`、`python`、`html`、`bash`）即可启用高亮；已有帖子中带受支持语言标记的代码块会自动生效，未标记或不支持的语言显示为普通代码。

## 用 AI 定制样式

本页同时提供纯 Markdown 版本（`https://jant.me/docs/theming.md`），可以直接交给 AI 生成符合 Jant 规范的自定义 CSS。

向 Claude、ChatGPT、Claude Code 或 Codex 发送类似提示词（按需替换风格描述，也可以附上参考截图）：

```text
阅读 https://jant.me/docs/theming.md 和 https://jant.me/skill.md，帮我修改 Jant 博客 https://example.com 的 Custom CSS：整体偏纸质杂志风格，背景更暖、正文用衬线体、链接下划线更克制，同时兼容浅色和深色模式。如果能直接应用请引导我授权并修改，否则给我完整 CSS 粘贴。
```

发送前将 `https://example.com` 替换为你的 Jant 博客地址。支持发起 HTTP 或 MCP 请求的 AI 助手会按 [`https://jant.me/skill.md`](https://jant.me/skill.md)（或你站点的 `/skill.md`）通过 Settings API 读取并更新 `CUSTOM_CSS`；否则将生成的 CSS 粘贴到 **Settings → Custom CSS** 保存即可生效。

## 颜色变量

颜色变量分两层：

- **核心色盘**（`--primary`、`--background` 等）：整站基础配色。
- **站点专用颜色**（`--site-*`）：默认从核心色盘派生，用于微调阅读区样式而不影响全局控件。

大多数色盘变量成对出现（背景色与对应的前景文字色）。

### 核心色盘

| 变量                     | 作用                               |
| ------------------------ | ---------------------------------- |
| `--background`           | 页面背景                           |
| `--foreground`           | 主文本颜色                         |
| `--primary`              | 品牌与主操作色（按钮、选中态 UI）  |
| `--primary-foreground`   | 主色元素上的文本颜色               |
| `--secondary`            | 次级按钮、徽章                     |
| `--secondary-foreground` | 次级元素上的文本颜色               |
| `--muted`                | 浅背景（hover 状态、徽章）         |
| `--muted-foreground`     | 次级文本（日期、说明、占位符）     |
| `--accent`               | hover / focus 背景（菜单、导航项） |
| `--accent-foreground`    | accent 背景上的文本颜色            |
| `--card`                 | 卡片背景                           |
| `--card-foreground`      | 卡片内文本颜色                     |
| `--popover`              | 下拉菜单 / 浮层背景                |
| `--popover-foreground`   | 浮层内文本颜色                     |
| `--destructive`          | 危险操作与错误状态                 |
| `--success`              | 成功状态提示                       |
| `--border`               | 边框和分隔线                       |
| `--input`                | 输入框边框                         |
| `--ring`                 | 焦点环颜色                         |

### 站点专用颜色

内建主题会单独设置 `--site-accent`；仅覆盖核心色盘时，`--site-accent` 回退到 `--primary`。

| 变量                            | 默认值                          | 作用                                                                     |
| ------------------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| `--site-accent`                 | `var(--primary)`                | 阅读区强调色：引号、Thread 连接点、链接卡片底色、hover 与焦点环          |
| `--site-page-bg`                | `var(--background)`             | 页面背景及承载其上的区块                                                 |
| `--site-subtle-bg`              | `var(--accent)`                 | 导航 hover、信息流卡片与代码块的浅底色                                   |
| `--site-text-primary`           | `var(--foreground)`             | 主文本                                                                   |
| `--site-text-secondary`         | `var(--muted-foreground)`       | 次级 / 说明文本                                                          |
| `--site-divider`                | `var(--border)`                 | 内容分隔线                                                               |
| `--site-threadline`             | `var(--border)`                 | Thread 连接线                                                            |
| `--site-reading-body`           | 由 `--site-text-primary` 派生   | 帖子详情页正文（内建主题直接设置了该变量，仅改 `--foreground` 不会生效） |
| `--site-reading-caption`        | 由文字颜色派生                  | 帖子详情页的图注和脚注                                                   |
| `--site-content-link`           | `inherit`                       | 帖子正文内的链接文字                                                     |
| `--site-content-link-hover`     | `var(--site-text-primary)`      | 链接悬停文字                                                             |
| `--site-content-link-underline` | 由 `--site-text-secondary` 派生 | 链接下划线                                                               |
| `--site-footnote-text`          | `var(--site-reading-caption)`   | 宽屏侧栏脚注文字                                                         |
| `--site-footnote-marker`        | 由 `--site-text-secondary` 派生 | 宽屏侧栏脚注编号                                                         |
| `--site-search-mark-bg`         | 内置黄底                        | 搜索结果高亮背景                                                         |
| `--site-search-mark-color`      | 内置深字                        | 搜索结果高亮文字                                                         |
| `--site-highlight-bg`           | `var(--site-search-mark-bg)`    | 帖子高亮（`==文字==`）背景                                               |
| `--site-highlight-color`        | `var(--site-search-mark-color)` | 帖子高亮文字                                                             |
| `--site-callout-rail`           | 由 `--site-text-secondary` 派生 | 提示框左侧的细线                                                         |
| `--site-callout-label`          | `var(--site-reading-meta)`      | 提示框标题                                                               |
| `--site-callout-warning`        | 内置琥珀色                      | Warning 提示框的标题和细线                                               |
| `--site-callout-caution`        | 内置红色                        | Caution 提示框的标题和细线                                               |

### 示例：自定义主色和站点强调色

```css
:root {
  --primary: oklch(0.48 0.08 255);
  --primary-foreground: oklch(0.98 0 0);
  --site-accent: oklch(0.56 0.06 240);
}

:root[data-theme-mode="dark"] {
  --primary: oklch(0.79 0.06 255);
  --primary-foreground: oklch(0.19 0.01 255);
  --site-accent: oklch(0.74 0.07 240);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme-mode="light"]) {
    --primary: oklch(0.79 0.06 255);
    --primary-foreground: oklch(0.19 0.01 255);
    --site-accent: oklch(0.74 0.07 240);
  }
}
```

两条深色规则的作用见[深色模式](#深色模式)。

### 示例：自定义 Thread 连接线颜色

```css
:root {
  --site-threadline: oklch(0.8 0.05 250);
}
```

## 排版变量

| 变量                  | 默认值                 | 作用                                       |
| --------------------- | ---------------------- | ------------------------------------------ |
| `--font-body`         | 系统 sans-serif        | 正文、输入框                               |
| `--font-heading`      | 衬线组合               | 帖子标题、`h1`–`h6`                        |
| `--font-site-title`   | 衬线组合               | 页头站点标题                               |
| `--font-ui`           | 系统 sans-serif        | 按钮、导航、标签、徽章（不受字型主题影响） |
| `--font-serif`        | 系统 serif + Noto 回退 | 衬线强调文本                               |
| `--font-blockquote`   | `inherit`              | 引用块字体，默认跟随正文字体               |
| `--font-mono`         | 系统 monospace         | 代码块                                     |
| `--type-body-size`    | 正文字号               | 帖子正文字号；脚注引用和代码按此比例换算   |
| `--type-footnote-ref` | 正文字号的 `75%`       | 行内脚注引用字号                           |
| `--fw-regular`        | 400                    | 正文字重                                   |
| `--fw-medium`         | 500                    | 标签、当前导航字重                         |
| `--fw-semibold`       | 600                    | 标题、按钮字重                             |

在 **Settings → Font Theme** 切换字型主题时，`--font-heading`、`--font-body` 和相关字重会同步变更，`--font-ui` 保持系统无衬线字体不变。以上变量均可在 Custom CSS 中进一步覆盖。

如需使用 Google Fonts 等外部字体，先通过[代码注入](code-injection.md#自定义字体)加载字体文件，再在 Custom CSS 中指向新字体。

### 示例：更细的字重

```css
:root {
  --fw-medium: 400;
  --fw-semibold: 500;
}
```

## 布局变量

| 变量                       | 默认值   | 作用                                 |
| -------------------------- | -------- | ------------------------------------ |
| `--layout-body-max-width`  | `1088px` | 页面框架（页头、正文、页脚）最大宽度 |
| `--layout-reading-measure` | `35rem`  | 视口窄于 `1024px` 时的阅读栏宽度     |
| `--site-feed-rhythm`       | `4.4rem` | 列表页帖子间距及首条帖子上方间距     |
| `--layout-sidenote-width`  | `50%`    | 宽屏下脚注侧栏宽度                   |
| `--layout-sidenote-gap`    | `10%`    | 正文与脚注侧栏间距                   |

### 示例：加宽内容区

宽屏下阅读栏宽度按 `--layout-body-max-width` 等比扩展；窄于 `1024px` 时框架收窄至 `--layout-reading-measure` 并居中。

```css
:root {
  --layout-body-max-width: 1280px;
}
```

### 脚注与侧注

脚注在 HTML 中以正文上标链接和文末有序尾注列表呈现。详情页与公开时间线会按每篇帖子的实际容器宽度判断：容器达到 `56rem` 且不会明显溢出时，客户端脚本自动将尾注移至右侧栏；窄容器、打印、禁用 JavaScript 环境及旧浏览器则保持底部尾注。

通过以下变量可调整侧栏比例与配色：

```css
:root {
  --layout-sidenote-width: 42%;
  --layout-sidenote-gap: 8%;
  --type-footnote-ref: calc(var(--type-body-size) * 0.75);
  --site-footnote-text: var(--site-reading-caption);
  --site-footnote-marker: var(--site-text-secondary);
}
```

侧栏模式在视觉上隐藏返回箭头，但保留在 HTML 中供底部尾注、辅助技术和键盘焦点使用。自定义样式请使用 `.footnote-endnotes`、`.footnote-list`、`.footnote`、`.footnote-ref`、`.footnote-backlinks` 和 `.footnote-backref`；不要依赖自动生成的片段 ID，其格式可能随版本变化。

### 提示框

提示框（`> [!NOTE]`）的 class 是 `.callout`，标题是其中的 `.callout-title`，`data-callout` 是类型：`note`、`tip`、`important`、`warning` 或 `caution`。元素通常是 `<section>`，可收起时是 `<details>`，选择器请用 class。例如给 Tip 单独配色：

```css
.callout[data-callout="tip"] {
  border-left-color: oklch(0.6 0.1 150);
}

.callout[data-callout="tip"] > .callout-title {
  color: oklch(0.5 0.1 150);
}
```

## 媒体与头像

| 变量              | 默认值   | 作用            |
| ----------------- | -------- | --------------- |
| `--media-radius`  | `0.5rem` | 图片 / 视频圆角 |
| `--avatar-size`   | `28px`   | 页头头像尺寸    |
| `--avatar-radius` | `50%`    | 头像圆角        |

## 数据属性（data attributes）

自定义 CSS 选择器可使用以下数据属性定位页面或元素：

| 属性                 | 元素                 | 取值                                                                                                |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------- |
| `data-theme`         | `<html>`             | 当前配色主题 ID（`tufte`、`linen`、`frost` …）                                                      |
| `data-theme-mode`    | `<html>`             | `auto`、`light`、`dark`                                                                             |
| `data-page`          | `<body>`             | `home`, `post`, `search`, `archive`, `wander`, `collection`, `collections`, `featured`, `subscribe` |
| `data-post`          | `<article>`          | 每篇帖子均有                                                                                        |
| `data-format`        | `<article>`          | `note`, `link`, `quote`                                                                             |
| `data-post-slug`     | `<article>`          | 帖子 slug                                                                                           |
| `data-post-pinned`   | `<article>`          | 置顶帖子带有                                                                                        |
| `data-post-featured` | `<article>`          | Featured 帖子带有                                                                                   |
| `data-feed`          | 信息流容器           | 包裹帖子列表                                                                                        |
| `data-authenticated` | `<body>`             | 登录后带有                                                                                          |
| `data-post-end`      | 帖子详情页的帖子之后 | 帖子后的空插槽，供[代码注入](code-injection.md)挂载评论等组件                                       |

帖子内部另有四个区域标记：`data-post-body`（正文或引用帖评论）、`data-post-quote`（引用正文）、`data-post-meta`（日期与合集）、`data-post-media`（附件）。

信息流、帖子详情页和合集中的帖子包含上述全部属性和标记；搜索结果仅带 `<article>` 属性；归档网格卡片仅带 `data-post` 和 `data-format`。

### 示例：仅在首页加分隔线

```css
[data-page="home"] [data-post] {
  border-bottom: 1px solid var(--border);
  padding-bottom: 1.5rem;
}
```

### 示例：按格式区分样式

```css
[data-post-quote] {
  font-family: var(--font-serif);
  font-style: italic;
}

[data-format="link"] {
  border-left: 3px solid var(--site-accent);
  padding-left: 1rem;
}
```

### 示例：高亮置顶帖子

```css
[data-post-pinned] {
  background: var(--muted);
  border-radius: 8px;
  padding: 1rem;
}
```

## 深色模式

`<html>` 上的 `data-theme-mode` 标明站点模式为 `auto`（跟随系统）、`light` 或 `dark`。由于深色模式既可能手动开启也可能由系统触发，深色变量覆盖需同时写两条规则：

```css
:root {
  --site-threadline: oklch(0.8 0.05 250);
}

/* 站点设为深色 */
:root[data-theme-mode="dark"] {
  --site-threadline: oklch(0.45 0.05 250);
}

/* 系统为深色，且站点未固定为浅色 */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme-mode="light"]) {
    --site-threadline: oklch(0.45 0.05 250);
  }
}
```

保持上述选择器写法以匹配内建主题的优先级；如果在 media query 中只写 `:root`，优先级偏低，无法覆盖内建主题的深色值。

## 注意事项

- **优先覆盖变量，再写选择器**：本页列出的变量、数据属性，以及脚注和提示框的 class 为公开定制接口，变动会在发布说明中标注（见[兼容性](compatibility.md)）。样式表中的其余自定义属性与 class 属于内部实现，可能随版本调整。
- **配色建议**：使用 `oklch()` 更容易控制明度与对比度；常见搭配为 `--primary` 保持饱和用于按钮，`--site-accent` 取柔和色调用于引号与 Thread 连线，正文链接通过 `--site-content-link` 调整。
- **同时检查浅色与深色**：仅在 `:root` 中覆盖的变量，若主题未单独指定深色值，也会一并作用于深色模式。

## 接下来

- [代码注入](code-injection.md)：外部字体、统计与评论组件
- [导出与导入](export-and-import.md)：站点迁移与归档
