# 代码注入

代码注入用于在站点中嵌入第三方 HTML、CSS 或脚本（如评论、外部统计和自定义字体），位置在 **Settings → 高级 → 代码注入**。

提供两个注入位置：

| 位置     | 插入点         | 适用场景                                     |
| -------- | -------------- | -------------------------------------------- |
| 网站头部 | `</head>` 之前 | 统计脚本、自定义 `<meta>` 标签、字体、样式表 |
| 网站页脚 | `</body>` 之前 | 评论组件、聊天插件、延迟加载脚本             |

注入内容会原样输出到站点每个页面：

- 脚本拥有完整的浏览器上下文权限（cookie、`localStorage`、表单输入），只嵌入可信来源。
- 标签未闭合会破坏页面结构，保存后建议检查浏览器控制台。
- 头部脚本可能拖慢首屏渲染，非关键脚本放在**网站页脚**。

## 用 AI 生成注入代码

本页同时提供纯 Markdown 版本（`https://jant.me/docs/code-injection.md`），可以直接交给 AI 按 Jant 的挂载插槽（`[data-post-end]`）、Thread 的 canonical 路径和头尾位置规范生成代码。

向 Claude、ChatGPT、Claude Code 或 Codex 发送类似提示词（按需替换要接入的服务）：

```text
阅读 https://jant.me/docs/code-injection.md 并为我的 Jant 博客生成接入 <评论 / 统计 / 字体服务> 的注入代码。只在帖子页显示的组件挂载到 [data-post-end]，评论按 canonical 路径关联 Thread，并说明应粘贴到网站头部还是网站页脚。
```

将生成的代码粘贴到 **Settings → 高级 → 代码注入** 对应位置保存即可。如果 AI 助手已通过站点的 `/skill.md` 和 API 令牌连接，也可以直接由它更新设置。

## giscus（GitHub Discussions 评论）

在 [giscus.app](https://giscus.app) 配置时，将 **Page ↔ Discussions Mapping** 设为 `Discussion title contains a specific term`，term 填任意占位值（下方脚本会动态覆盖）。记下生成的 `data-repo`、`data-repo-id`、`data-category` 和 `data-category-id`。

将以下代码粘贴到**网站页脚**：

```html
<script>
  (function () {
    var slot = document.querySelector("[data-post-end]");
    if (!slot) return;

    var canonical = document.querySelector('link[rel="canonical"]');
    var term = canonical
      ? new URL(canonical.href, location.origin).pathname
      : location.pathname;

    var s = document.createElement("script");
    s.src = "https://giscus.app/client.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.setAttribute("data-repo", "OWNER/REPO");
    s.setAttribute("data-repo-id", "R_xxx");
    s.setAttribute("data-category", "Announcements");
    s.setAttribute("data-category-id", "DIC_xxx");
    s.setAttribute("data-mapping", "specific");
    s.setAttribute("data-term", term);
    s.setAttribute("data-strict", "1");
    s.setAttribute("data-reactions-enabled", "1");
    s.setAttribute("data-input-position", "bottom");
    s.setAttribute("data-theme", "preferred_color_scheme");
    s.setAttribute("data-lang", "zh-CN");
    slot.appendChild(s);
  })();
</script>
```

说明：

- `[data-post-end]` 插槽自动对齐正文栏宽，且仅出现在帖子详情页。
- `term` 读取 `<link rel="canonical">` 而非 `location.pathname`，保证同一条 Thread 的所有回复链接对应同一个 Discussion。
- `data-mapping="specific"` 配合 `data-strict="1"` 关闭模糊匹配，避免不同 Thread 混到同一个 Discussion。
- `data-theme="preferred_color_scheme"` 自动跟随浅色 / 深色模式。

提交第一条评论时，GitHub 会自动以 canonical 路径为标题创建对应 Discussion。

## Disqus

将以下代码粘贴到**网站页脚**，并把 `YOUR-SHORTNAME` 替换为你的 Disqus shortname：

```html
<script>
  (function () {
    var slot = document.querySelector("[data-post-end]");
    if (!slot) return;

    var canonical = document.querySelector('link[rel="canonical"]');
    var canonicalUrl = canonical ? canonical.href : location.href;
    var canonicalPath = new URL(canonicalUrl, location.origin).pathname;

    var thread = document.createElement("div");
    thread.id = "disqus_thread";
    slot.appendChild(thread);

    window.disqus_config = function () {
      this.page.url = canonicalUrl;
      this.page.identifier = canonicalPath;
    };

    var s = document.createElement("script");
    s.src = "https://YOUR-SHORTNAME.disqus.com/embed.js";
    s.setAttribute("data-timestamp", String(+new Date()));
    s.async = true;
    document.head.appendChild(s);
  })();
</script>
```

`page.identifier` 使用 canonical 路径，保证同一条 Thread 内的所有子链接共用同一组评论。

## 网站统计

Jant 内置页面浏览量统计（见[统计](stats.md)）。如需独立访客、地域、设备等指标，可将第三方统计代码放入**网站头部**。

**Plausible**：

```html
<script
  defer
  data-domain="yoursite.com"
  src="https://plausible.io/js/script.js"
></script>
```

**Umami**：

```html
<script
  defer
  src="https://YOUR-UMAMI-HOST/script.js"
  data-website-id="YOUR-WEBSITE-ID"
></script>
```

**Google Analytics 4**：

```html
<script
  async
  src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX"
></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    dataLayer.push(arguments);
  }
  gtag("js", new Date());
  gtag("config", "G-XXXXXXXXXX");
</script>
```

将 `G-XXXXXXXXXX` 替换为 GA4 后台 **管理 → 数据流** 中的 Measurement ID。GA4 会写入跨会话 Cookie；如希望免 Cookie 统计，优先选用 Plausible 或 Umami。

Jant 为服务端渲染多页应用，无需额外配置 SPA 路由事件。若只想统计公开页面并跳过 `/settings`，可在加载前加条件判断：

```html
<script>
  if (!location.pathname.startsWith("/settings")) {
    var s = document.createElement("script");
    s.defer = true;
    s.src = "https://plausible.io/js/script.js";
    s.setAttribute("data-domain", "yoursite.com");
    document.head.appendChild(s);
  }
</script>
```

## 自定义字体

在**网站头部**加载 Google Fonts 或自托管字体样式表：

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  rel="stylesheet"
  href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Source+Serif+4:wght@400;600&display=swap"
/>
```

再到 **Settings → Custom CSS** 中覆盖排版变量：

```css
:root {
  --font-body: "Inter", sans-serif;
  --font-heading: "Source Serif 4", serif;
}
```

完整变量见[主题定制 § 排版变量](theming.md#排版变量)。

## 接下来

- [主题定制](theming.md)：CSS 变量与排版变量
- [常见问题](faq.md)：评论、多语言与 SEO
