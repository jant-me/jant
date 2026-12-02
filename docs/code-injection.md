# Code injection

Code injection embeds external HTML, CSS, or scripts—such as comments, analytics, and custom fonts—under **Settings → Advanced → Code Injection**.

Two slots are available:

| Slot        | Inserted before | Typical use                                         |
| ----------- | --------------- | --------------------------------------------------- |
| Site Header | `</head>`       | Analytics, custom `<meta>` tags, fonts, stylesheets |
| Site Footer | `</body>`       | Comments, chat widgets, deferred scripts            |

Injected HTML is rendered verbatim on every page:

- Scripts have full access to the browser context (cookies, `localStorage`, form inputs). Only embed trusted sources.
- Malformed tags can break page layout; check the browser console after saving.
- Header scripts can delay first paint; place non-critical scripts in **Site Footer**.

## Generate code snippets with AI

This page is also served as raw Markdown at `https://jant.me/docs/code-injection.md`, so an AI assistant can follow Jant's exact mount slot (`[data-post-end]`), canonical URL handling for Threads, and header/footer placement rules.

Send a prompt like this to Claude, ChatGPT, Claude Code, or Codex (replace the requirement with whatever service you are embedding):

```text
Read https://jant.me/docs/code-injection.md and write a Site Footer snippet for my Jant blog to embed <comment / analytics / widget service>. Mount post-only widgets into [data-post-end], use the canonical path for Threads, and tell me which slot (Site Header or Site Footer) to paste it into.
```

Paste the result into **Settings → Advanced → Code Injection** and save. If your coding agent is already connected via your site's `/skill.md` and an API token, it can update the setting directly.

## giscus (GitHub Discussions comments)

On [giscus.app](https://giscus.app), set **Page ↔ Discussions Mapping** to "Discussion title contains a specific term" with any placeholder term (the script below sets it dynamically). Copy the generated `data-repo`, `data-repo-id`, `data-category`, and `data-category-id` values.

Paste into **Site Footer**:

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
    s.setAttribute("data-lang", "en");
    slot.appendChild(s);
  })();
</script>
```

How it works:

- `[data-post-end]` mounts comments inside the post column and only exists on post pages.
- `term` uses `<link rel="canonical">` rather than `location.pathname`, so every reply URL in a Thread maps to the same Discussion.
- `data-mapping="specific"` with `data-strict="1"` disables fuzzy matching so separate Threads never merge into one Discussion.
- `data-theme="preferred_color_scheme"` tracks light and dark mode automatically.

A Discussion is created automatically on GitHub once the first comment is posted.

## Disqus

Paste into **Site Footer** and replace `YOUR-SHORTNAME` with your Disqus shortname:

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

Using the canonical path for `page.identifier` ensures all reply URLs in a Thread share one comment thread.

## Site analytics

Jant includes built-in page view counts (see [Stats](stats.md)). Add an external analytics script in **Site Header** if you also want unique visitors, geography, or device metrics.

**Plausible**:

```html
<script
  defer
  data-domain="yoursite.com"
  src="https://plausible.io/js/script.js"
></script>
```

**Umami**:

```html
<script
  defer
  src="https://YOUR-UMAMI-HOST/script.js"
  data-website-id="YOUR-WEBSITE-ID"
></script>
```

**Google Analytics 4**:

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

Replace `G-XXXXXXXXXX` with your Measurement ID from GA4 **Admin → Data Streams**. Unlike Plausible and Umami, GA4 sets cookies for cross-session tracking.

Because Jant is server-rendered, standard pageview tracking works without extra SPA configuration. To exclude `/settings` pages (or your own signed-in visits), guard the script before injecting it:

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

## Custom fonts

Load Google Fonts or self-hosted stylesheets in **Site Header**:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  rel="stylesheet"
  href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Source+Serif+4:wght@400;600&display=swap"
/>
```

Then assign them to Jant's typography variables under **Settings → Custom CSS**:

```css
:root {
  --font-body: "Inter", sans-serif;
  --font-heading: "Source Serif 4", serif;
}
```

See [Theming § Typography variables](theming.md#typography-variables) for the full list.

## What's next

- [Theming](theming.md): CSS and typography variables
- [FAQ](faq.md): comments, multilingual sites, and SEO
