# Theming

Site appearance can be customized at three levels:

1. **Color theme**: **Settings → Color Theme**
2. **Font theme**: **Settings → Font Theme**
3. **Custom CSS**: **Settings → Custom CSS**

Every built-in color theme includes both light and dark palettes. Custom CSS loads after the active theme, so you only need to override the variables or selectors you want to change.

## Code theme

Under **Settings → Color Theme**, choose between GitHub (default), Solarized, and Monochrome (violet shades). Changes save automatically, and code blocks follow the site's light or dark mode.

Add a language tag after the opening backticks (such as `js`, `python`, `html`, or `bash`) to enable highlighting. Existing posts with supported language tags update automatically; blocks without a supported tag render as plain code.

## Customize with AI

This page is also served as raw Markdown at `https://jant.me/docs/theming.md`, so an AI assistant can read Jant's exact variables and dark-mode selectors directly.

Send a prompt like this to Claude, ChatGPT, Claude Code, or Codex (adjust the style description or attach a reference screenshot):

```text
Read https://jant.me/docs/theming.md and https://jant.me/skill.md, and update the Custom CSS for my Jant blog at https://example.com: warm paper background, serif body text, subtle link underlines, supporting both light and dark modes. Apply it directly if you can; otherwise give me the CSS to paste.
```

Replace `https://example.com` with your Jant blog address before sending. Assistants that can make HTTP or MCP requests follow [`https://jant.me/skill.md`](https://jant.me/skill.md) (or your site's own `/skill.md`) to read and update `CUSTOM_CSS` through the Settings API; otherwise paste the generated CSS into **Settings → Custom CSS** and save.

## Color variables

Color variables are organized in two layers:

- **Core palette** (`--primary`, `--background`, etc.): site-wide base colors.
- **Site-specific colors** (`--site-*`): derived from the core palette by default so you can adjust reading surfaces without changing global UI controls.

Most palette colors come in background/foreground pairs.

### Core palette

| Variable                 | Controls                                          |
| ------------------------ | ------------------------------------------------- |
| `--background`           | Page background                                   |
| `--foreground`           | Main text color                                   |
| `--primary`              | Brand / primary action color (buttons, active UI) |
| `--primary-foreground`   | Text on primary-colored elements                  |
| `--secondary`            | Secondary buttons and badges                      |
| `--secondary-foreground` | Text on secondary elements                        |
| `--muted`                | Subtle backgrounds (hover states, badges)         |
| `--muted-foreground`     | Secondary text (dates, captions, placeholders)    |
| `--accent`               | Hover/focus backgrounds (menus, nav items)        |
| `--accent-foreground`    | Text on accent backgrounds                        |
| `--card`                 | Card background                                   |
| `--card-foreground`      | Text on cards                                     |
| `--popover`              | Dropdown and popover background                   |
| `--popover-foreground`   | Text in popovers                                  |
| `--destructive`          | Destructive actions and error states              |
| `--success`              | Success indicators                                |
| `--border`               | Borders and dividers                              |
| `--input`                | Input field borders                               |
| `--ring`                 | Focus ring color                                  |

### Site-specific colors

Built-in themes set `--site-accent` independently; when overriding only the core palette, `--site-accent` falls back to `--primary`.

| Variable                        | Default                              | Controls                                                                                                       |
| ------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `--site-accent`                 | `var(--primary)`                     | Editorial accent: quote marks, Thread connector dots, link card tint, hover and focus rings                    |
| `--site-page-bg`                | `var(--background)`                  | Page background and surfaces sitting on it                                                                     |
| `--site-subtle-bg`              | `var(--accent)`                      | Subtle fill for navigation hover, feed cards, and code blocks                                                  |
| `--site-text-primary`           | `var(--foreground)`                  | Primary text                                                                                                   |
| `--site-text-secondary`         | `var(--muted-foreground)`            | Secondary and caption text                                                                                     |
| `--site-divider`                | `var(--border)`                      | Content dividers                                                                                               |
| `--site-threadline`             | `var(--border)`                      | Thread connector lines                                                                                         |
| `--site-reading-body`           | Derived from `--site-text-primary`   | Post detail body text (set directly by built-in themes, so overriding `--foreground` alone will not change it) |
| `--site-reading-caption`        | Derived from text colors             | Captions and footnotes on post pages                                                                           |
| `--site-content-link`           | `inherit`                            | Link text inside posts                                                                                         |
| `--site-content-link-hover`     | `var(--site-text-primary)`           | Link text on hover                                                                                             |
| `--site-content-link-underline` | Derived from `--site-text-secondary` | Link underline                                                                                                 |
| `--site-footnote-text`          | `var(--site-reading-caption)`        | Footnote text in the wide-screen rail                                                                          |
| `--site-footnote-marker`        | Derived from `--site-text-secondary` | Footnote numbers in the rail                                                                                   |
| `--site-search-mark-bg`         | Built-in yellow                      | Search result highlight background                                                                             |
| `--site-search-mark-color`      | Built-in dark text                   | Search result highlight text                                                                                   |
| `--site-highlight-bg`           | `var(--site-search-mark-bg)`         | Post highlight (`==text==`) background                                                                         |
| `--site-highlight-color`        | `var(--site-search-mark-color)`      | Post highlight text                                                                                            |
| `--site-callout-rail`           | Derived from `--site-text-secondary` | Line beside a callout                                                                                          |
| `--site-callout-label`          | `var(--site-reading-meta)`           | Callout title                                                                                                  |
| `--site-callout-warning`        | Built-in amber                       | Title and line of a Warning callout                                                                            |
| `--site-callout-caution`        | Built-in red                         | Title and line of a Caution callout                                                                            |

### Example: custom primary and site accent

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

See [Dark mode](#dark-mode) for why both dark rules are needed.

### Example: colored Thread connectors

```css
:root {
  --site-threadline: oklch(0.8 0.05 250);
}
```

## Typography variables

| Variable              | Default                      | Controls                                                        |
| --------------------- | ---------------------------- | --------------------------------------------------------------- |
| `--font-body`         | System sans-serif            | Body text and inputs                                            |
| `--font-heading`      | Editorial serif stack        | Post titles and `h1`–`h6`                                       |
| `--font-site-title`   | Editorial serif stack        | Site header title                                               |
| `--font-ui`           | System sans-serif            | Buttons, navigation, labels, badges (unaffected by font themes) |
| `--font-serif`        | System serif + Noto fallback | Serif accent text                                               |
| `--font-blockquote`   | `inherit`                    | Blockquote font family (defaults to body font)                  |
| `--font-mono`         | System monospace             | Code blocks                                                     |
| `--type-body-size`    | Content body text size       | Post body size; footnote references and code scale from it      |
| `--type-footnote-ref` | `75%` of content body text   | Inline footnote reference size                                  |
| `--fw-regular`        | 400                          | Body text weight                                                |
| `--fw-medium`         | 500                          | Labels and active nav weight                                    |
| `--fw-semibold`       | 600                          | Headings and buttons weight                                     |

Selecting a font theme under **Settings → Font Theme** updates `--font-heading`, `--font-body`, and related weights while keeping `--font-ui` on system sans-serif. Any variable can still be overridden in Custom CSS.

To load external fonts (such as Google Fonts), add the stylesheet via [Code injection](code-injection.md#custom-fonts) and reference the font family here.

### Example: lighter font weights

```css
:root {
  --fw-medium: 400;
  --fw-semibold: 500;
}
```

## Layout variables

| Variable                   | Default  | Controls                                                         |
| -------------------------- | -------- | ---------------------------------------------------------------- |
| `--layout-body-max-width`  | `1088px` | Maximum width of the page frame (header, content, footer)        |
| `--layout-reading-measure` | `35rem`  | Reading column width below `1024px`                              |
| `--site-feed-rhythm`       | `4.4rem` | Vertical spacing between posts in lists and above the first post |
| `--layout-sidenote-width`  | `50%`    | Wide-screen footnote rail width                                  |
| `--layout-sidenote-gap`    | `10%`    | Gap between prose and footnote rail                              |

### Example: wider content area

On wide screens, the reading column scales with `--layout-body-max-width`. Below `1024px`, the frame narrows to `--layout-reading-measure` and centers.

```css
:root {
  --layout-body-max-width: 1280px;
}
```

### Footnotes and sidenotes

Footnotes render as superscript links in the body with an ordered endnote list at the bottom of the post. On post pages and public lists, each post container is measured independently: when a container is at least `56rem` wide and the notes fit without overflowing, a client script moves the endnotes into a right-hand sidenote rail. Narrow containers, print, non-JS clients, and older browsers keep bottom endnotes.

Customize rail geometry and colors with theme tokens:

```css
:root {
  --layout-sidenote-width: 42%;
  --layout-sidenote-gap: 8%;
  --type-footnote-ref: calc(var(--type-body-size) * 0.75);
  --site-footnote-text: var(--site-reading-caption);
  --site-footnote-marker: var(--site-text-secondary);
}
```

In rail mode, backlink arrows are visually hidden (while remaining in the DOM for assistive technology and keyboard focus). Target `.footnote-endnotes`, `.footnote-list`, `.footnote`, `.footnote-ref`, `.footnote-backlinks`, and `.footnote-backref` in CSS; do not style or parse generated fragment IDs, which may change between releases.

### Callouts

A callout (`> [!NOTE]`) is `.callout` with a `.callout-title` inside, and `data-callout` holds its type: `note`, `tip`, `important`, `warning`, or `caution`. The element is a `<section>`, or a `<details>` when the callout is collapsible, so select by class. For example, to give Tip its own color:

```css
.callout[data-callout="tip"] {
  border-left-color: oklch(0.6 0.1 150);
}

.callout[data-callout="tip"] > .callout-title {
  color: oklch(0.5 0.1 150);
}
```

## Media and avatars

| Variable          | Default  | Controls                      |
| ----------------- | -------- | ----------------------------- |
| `--media-radius`  | `0.5rem` | Image and video border radius |
| `--avatar-size`   | `28px`   | Header avatar size            |
| `--avatar-radius` | `50%`    | Avatar border radius          |

## Data attributes

Use these data attributes to scope custom CSS selectors:

| Attribute            | Element           | Values                                                                                              |
| -------------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| `data-theme`         | `<html>`          | Active color theme ID (`tufte`, `linen`, `frost`, …)                                                |
| `data-theme-mode`    | `<html>`          | `auto`, `light`, `dark`                                                                             |
| `data-page`          | `<body>`          | `home`, `post`, `search`, `archive`, `wander`, `collection`, `collections`, `featured`, `subscribe` |
| `data-post`          | `<article>`       | Present on every post                                                                               |
| `data-format`        | `<article>`       | `note`, `link`, `quote`                                                                             |
| `data-post-slug`     | `<article>`       | Post slug                                                                                           |
| `data-post-pinned`   | `<article>`       | Present on pinned posts                                                                             |
| `data-post-featured` | `<article>`       | Present on Featured posts                                                                           |
| `data-feed`          | Feed container    | Wraps the post list                                                                                 |
| `data-authenticated` | `<body>`          | Present when signed in                                                                              |
| `data-post-end`      | After a post page | Empty mount slot after the post for [code injection](code-injection.md) (such as comments)          |

Four inner markers target sections inside a post: `data-post-body` (post body or Quote commentary), `data-post-quote` (quoted text), `data-post-meta` (date and Collections), and `data-post-media` (attachments).

Posts in feeds, post pages, and Collections carry all attributes and markers above. Search results carry only the `<article>` attributes; archive grid tiles carry only `data-post` and `data-format`.

### Example: dividers on the home page only

```css
[data-page="home"] [data-post] {
  border-bottom: 1px solid var(--border);
  padding-bottom: 1.5rem;
}
```

### Example: style by format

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

### Example: highlight pinned posts

```css
[data-post-pinned] {
  background: var(--muted);
  border-radius: 8px;
  padding: 1rem;
}
```

## Dark mode

`data-theme-mode` on `<html>` reflects whether the site is set to `auto` (follow system preference), `light`, or `dark`. Because dark mode can activate either explicitly or via system preference, dark overrides require two matching rules:

```css
:root {
  --site-threadline: oklch(0.8 0.05 250);
}

/* Site set to dark */
:root[data-theme-mode="dark"] {
  --site-threadline: oklch(0.45 0.05 250);
}

/* System set to dark, site not forced to light */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme-mode="light"]) {
    --site-threadline: oklch(0.45 0.05 250);
  }
}
```

Keep the exact selectors above so specificity matches the built-in theme (a bare `:root` inside the media query has lower specificity and will not override built-in dark values).

## Notes

- **Prefer variables over selectors**: the variables, data attributes, and footnote and callout classes on this page are the public theming hooks (changes are noted in release notes; see [Compatibility](compatibility.md)). Other custom properties and class names in Jant's stylesheets are internal and may change without notice.
- **Color tuning**: `oklch()` works well for maintaining consistent contrast—keep `--primary` saturated for controls, use a softer `--site-accent` for quotes and Thread connectors, and tune links with `--site-content-link`.
- **Check both modes**: any variable overridden only in `:root` also applies in dark mode if neither the theme nor Jant sets a dark value for it.

## What's next

- [Code injection](code-injection.md): external fonts, analytics, and comments
- [Export and import](export-and-import.md): site migration and archiving
