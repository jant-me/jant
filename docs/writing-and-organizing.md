# Writing and organizing

Jant has one content unit: the post. A post uses one of three formats (Note, Link, or Quote) and can include attachments and a 0.5–5 rating. Posts chained sequentially form a Thread; Threads grouped by topic form a Collection.

## Post formats

### Note

For your own writing—short notes, journal entries, or long essays.

The title is optional. When provided, Jant generates the URL slug from the title; otherwise it generates a short random string.

### Link

For sharing an external URL with optional commentary.

The URL and title are required; commentary is optional.

### Quote

For citing a passage or line from another source.

The quoted text is required; the author and source URL are optional. Quotes render in a dedicated typographic style.

## Collapsible sections and callouts

Type `/` in the editor and choose **Collapsible Section** or **Callout**. The picker in the block's top-right corner sets whether a section starts open and which kind of callout it is. In the title, `Enter` moves to the body, and `Backspace` at the very start removes the block and keeps its content.

The same blocks work wherever Jant reads Markdown, including paste, the API, and GitHub Sync:

```markdown
<details>
<summary>Packing list</summary>

Any **Markdown** works here.

</details>

> [!WARNING]
> The last bus leaves at 22:00.
```

- **Collapsible sections** use `<details>` with a `<summary>` title. Write `<details open>` to start it open. Sections can contain other sections. Other attributes on the tag are dropped.
- **Callouts** use the [GitHub alert](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#alerts) syntax with one of five types: `NOTE`, `TIP`, `IMPORTANT`, `WARNING`, or `CAUTION`, in either case. Any other type stays an ordinary quote.
- As in Obsidian, text after the type is a custom title (`> [!TIP] Before you go`). A `-` right after the bracket makes the callout collapsible and starts it collapsed; `+` starts it open (`> [!NOTE]- Spoiler`).

Collapsed content is included in search and feeds, and left out of plain-text excerpts such as link previews.

## Attachments

Posts support attachments, which can be reordered by dragging:

- **Media attachments**: images, video, audio, and documents such as PDFs.
- **Text attachments**: standalone Markdown blocks for content that does not belong inline (such as full code listings, transcripts, or long excerpts).

## Ratings

A post can carry an optional 0.5–5 rating (in half-star increments) for books, films, albums, or other rated items. Ratings appear on both post pages and list views.

## Publish settings

Publishing controls live in two places:

- **Publish settings** (beside the **Publish** button): sets visibility (`Public`, `Hidden from Latest`, `Unlisted`, or `Private`, shared across the Thread), plus **Save as draft** and **Drafts**.
- **Date and link** (top right of each post, showing `Now · /…` by default): sets the publish time and slug for that individual post. Appears on hover on desktop and stays visible on narrow screens.

### Published on

Posts use the current time by default. When backfilling older content, open **Date and link** and set **Published on** to an earlier date; Latest and `/archive` sort by publish time.

Leave it blank to use the current time. Future dates are rejected—Jant does not schedule posts.

### Custom link

By default, a post's slug is generated from its title. **Custom link** under **Date and link** lets you set a custom slug before publishing (for example, `/hello`). Leave it blank for an automatic slug.

Only use this before publishing. **Changing the slug after publication makes the old URL return 404** with no automatic redirect. To change the URL of an already published post, use [Custom URLs](#custom-urls), which 301-redirects the old address.

### Publish before uploads finish

You can publish, or save an edit, while images and other files are still uploading. The text is saved first, and the files follow:

- **New posts and Threads** wait as a draft and are published when every file is up. If a file fails to upload, the post stays in **Drafts** without it.
- **Edits to a published post** show the new text at once, with the files the post already had. New and removed files take effect together when the uploads finish.

Uploads run in the open page, so keep it open until the result appears. If the page closes early, open the post, or the composer for a new one, in the same browser within seven days: unsaved changes and finished uploads come back, and files that were still uploading need to be added again.

If a file has already failed when you publish or save a draft, Jant asks first. Choose **Keep editing** to retry or remove it, or **Publish without them** or **Save without them** to leave it out.

### Preview a draft

After saving a draft, open **Drafts** and choose **… → Preview**. Jant opens `/preview/{slug}` in a new tab with the same rendering as a published page and a draft status banner at the top.

Preview URLs require sign-in and are never indexed or cached.

## Threads

A Thread chains multiple posts in chronological order: start with a root post, then click **Reply** at the bottom of the post page to append subsequent posts.

Every post in a Thread shares the root post's visibility (`Public`, `Hidden from Latest`, `Unlisted`, or `Private`). Featured status is independent—any reply can be marked Featured without featuring the root post.

On list pages and in feeds, a Thread renders as one card. Threads of up to six posts display in full. Longer Threads show the root post, the first two replies, and the last three replies (newest at the bottom), collapsing the middle into an "N more posts" link that opens the first hidden post. The Thread's own page always shows every post.

## Share a post as an image

On any published non-Private post, open **… → Share as image** (the same menu includes **Copy link**, and visitors see both options).

Jant renders the post using your site's fonts and colors along with the site name, URL, and a QR code linking to the post. The card matches the timeline summary with up to four images; documents, audio, and text attachments are listed by name, and posts taller than one phone screen fade out at the bottom. For a post inside a Thread, the root post and next post appear dimmed above and below, with the post's position beside the date (for example, `6 / 7`).

On mobile, press and hold the image to save. On desktop, use **Download**, or **Copy image** and **Share…** where supported by the browser.

## Collections

A Collection groups Threads under a dedicated page and feed at `/{slug}`. A Thread can belong to multiple Collections; its root post and all replies share the same Collection membership.

Common uses include ongoing topic series, reading or watching lists, and status pages such as `/now`. For rule-based Collections that update automatically, see [Smart Collections](#smart-collections).

Multiple Collections can be combined in a single URL:

- `/collections/reading+movies`
- `/collections/notes+links+quotes`

A combined view:

- Shows the union of Threads across the listed Collections
- Deduplicates Threads that belong to more than one listed Collection
- Displays each matching Thread in full with all published replies
- Supports feeds at `/collections/{slug1}+{slug2}/feed`

## Smart Collections

A Smart Collection populates itself from filter rules (such as "all Quotes" or "Notes with images from 2024"). New posts that match the rules are included automatically.

To visitors it behaves like any Collection: it lives at `/{slug}` with a title, description, post list, and feed. A summary line below the post count shows its active rules and links to `/archive` with the same filters applied for further narrowing.

Create one from **Collections → ⋯ → New Smart Collection**. The dialog shows a live match count as you edit conditions.

Each condition can be added once; multi-choice conditions match any selected value within that row. Across rows, **Match** selects whether posts must satisfy **All** conditions (AND, default) or **Any** condition (OR):

| Condition    | Matches                                                         |
| ------------ | --------------------------------------------------------------- |
| `Collection` | Threads in one or more Collections                              |
| `Format`     | One or more of Note, Link, Quote                                |
| `Title`      | Titled or untitled posts                                        |
| `Year`       | Posts published in one or more calendar years                   |
| `Media`      | Posts with any attachment, none, or attachments of chosen kinds |
| `Replies`    | Threads with replies, or single posts                           |
| `Visibility` | One or more of Public, Featured, and Hidden from Latest         |

Saving with no conditions is allowed and matches all posts.

### Differences from regular Collections

|                        | Collection        | Smart Collection    |
| ---------------------- | ----------------- | ------------------- |
| Membership             | Selected manually | Determined by rules |
| Pin a Thread inside it | Yes               | No                  |
| Manual reordering      | Yes               | No                  |
| Sort order             | Configurable      | Configurable        |
| Layout                 | —                 | List or grid        |
| Listed in Collections  | Yes               | Yes                 |
| Allowed in navigation  | Yes               | Yes                 |

Because membership is rule-based, Smart Collections do not appear in the Collection picker when composing a post.

### Visibility and access

Smart Collections are always public. The `Visibility` condition only accepts `Public`, `Featured`, and `Hidden from Latest`, so the page never returns 404 to visitors.

Per-post visibility still applies: visitors only see posts they are allowed to view, while you may see a higher count when signed in. If you need a private filtered view for yourself, filter `/archive` and bookmark that URL.

## Make a standalone page (About)

Jant has no separate "page" type—a standalone page is a Note set to **Hidden from Latest**:

1. Create a Note titled `About` and write the page content.
2. Set visibility to **Hidden from Latest** so it stays off the homepage and out of `/feed` while remaining reachable by URL.

The page is published at `/about` (derived from the title). Add `/about` to your site menu under **Settings → Appearance → Navigation**.

Any Note with headings (`#`, `##`, `###`) shows a hover link beside each heading to copy its anchor URL. When a Note spans at least two viewports and contains at least five headings, Jant automatically generates a table of contents (a collapsed bar in the left margin on wide screens that expands on hover, and a floating button in the bottom-right corner on narrow or touch screens).

## Visibility and curation

### Publishing states

Posts have five states:

- **`Public`**: listed on the homepage (Latest), `/archive`, search, and Collections.
- **`Hidden from Latest`**: omitted from the homepage, still publicly accessible by link, `/archive`, search, and Collections.
- **`Unlisted`**: accessible only by direct link; omitted from all public lists. See [Share a post by link](#share-a-post-by-link).
- **`Private`**: visible only when signed in.
- **`Draft`**: unpublished, visible only when signed in.

### Share a post by link

Set a post to **Unlisted** and share its URL directly. Anyone with the link can open it. It is excluded from Latest, `/archive`, search, feeds, the sitemap, and public Collection views, and includes `noindex` metadata for search engines. When signed in, you still see it across the site.

- To revoke access, switch the post to **Private** (the URL returns 404).
- To rotate the link and invalidate the old one, change its **Custom link** (the old address returns 404). Any [Custom URL](#custom-urls) continues resolving until deleted.
- An Unlisted post can belong to a Collection, where only you see it while signed in.

### Featured

Marking a post **Featured** places it on `/featured` and includes its Thread in the default `/feed`. Each Thread appears only once on `/featured` and in `/featured/feed`, even if multiple posts in it are marked Featured.

- `/featured` groups Featured posts by Thread and orders Threads by the newest Featured post's publish time.
- The Featured feed is always at `/featured/feed`.
- The main `/feed` points to either Featured (default) or Latest.

### Why the default feed is Featured

Jant separates publishing to your site from broadcasting to RSS subscribers. `Public` posts appear on your homepage and archive without entering the default `/feed`; only posts marked `Featured` go out to subscribers. This lets you publish everyday notes and links freely without flooding readers' feeds.

To include all homepage posts in `/feed`, set `MAIN_RSS_FEED=latest` (`Hidden from Latest` posts remain excluded).

### Default behavior at a glance

Assuming the default `MAIN_RSS_FEED=featured`:

| Post state            | Direct URL | Latest | `/archive` | `/search`  | Default `/feed` | Collection |
| --------------------- | ---------- | ------ | ---------- | ---------- | --------------- | ---------- |
| `Public` and Featured | Yes        | Yes    | Yes        | Yes        | Yes             | Yes        |
| `Public`              | Yes        | Yes    | Yes        | Yes        | No              | Yes        |
| `Hidden from Latest`  | Yes        | No     | Yes        | Yes        | No              | Yes        |
| `Unlisted`            | Yes        | No     | Login only | Login only | No              | Login only |
| `Private`             | Login only | No     | Login only | Login only | No              | Login only |
| `Draft`               | No         | No     | No         | No         | No              | No         |

### Exceptions to access limits

Two areas behave differently when a post is made `Private`, `Draft`, or `Unlisted`:

- **Attachments**: uploaded files have direct URLs under `/media/` that do not require sign-in. The URLs are long and random, so they cannot be guessed, but any file URL shared while a post was public remains accessible after the post becomes private. Deleting the attachment removes it; copies already cached by browsers or CDNs can persist for up to a year.
- **Sitemap**: `/sitemap.xml` drops posts made `Private` or `Unlisted` within a few minutes. On sites with more than 500 posts, older sitemap pages are cached for up to a day.

## URLs and browse pages

Site routes:

- Post: `/{slug}`
- Text attachment standalone page: `/{slug}/text/{attachment-id}`
- Collection: `/{slug}`
- Combined Collection view: `/collections/{slug1}+{slug2}+{slug3}`
- Search: `/search`
- Archive: `/archive`
- Featured: `/featured`

Feeds (see [Feeds](feeds.md) for full details):

- `/feed`: configured main feed
- `/latest/feed`: homepage Latest posts (excludes `Hidden from Latest`)
- `/featured/feed`: Featured Threads (one entry per Thread)
- `/archive/feed`: all public posts including `Hidden from Latest`, supporting all [archive filters](#archive-filters)
- `/{slug}/feed`: single Collection feed
- `/collections/{slug1}+{slug2}/feed`: combined Collection feed

Every page includes feed autodiscovery links in `<head>`. Collection and Archive pages list their own feed first—including active filters—so subscribing from a page matches what that page displays.

All Atom feeds apply a five-minute publication delay by default: new posts and replies appear on the site immediately and enter feeds five minutes later, leaving time for quick edits before readers fetch them. See [Configuration § Feed defaults](configuration.md#feed-defaults-optional).

### Markdown views

Every public page also serves a plain Markdown version with YAML frontmatter by appending `.md` to its path, or by sending `Accept: text/markdown`:

- Post or Collection: `/{slug}.md` (for example, `/sources.md`)
- Lists: `/latest.md`, `/featured.md`, `/archive.md`, `/collections.md`
- Site overview: `/llms.txt`

Existing custom URLs take precedence over `.md` routes. On any post, **… → Copy as Markdown** copies the same Markdown output directly.

### Archive filters

`/archive` and `/archive/feed` accept the same query parameters. By default, a post must match all specified parameters; add `match=any` to match any of them. The filter UI writes these parameters directly into the URL, so filtered views can be bookmarked or subscribed to.

| Parameter    | Values                                                                                  | Selects                                                                                   |
| ------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `match`      | `all`, `any`                                                                            | Require every condition (`all`, default), or match any one condition (`any`)              |
| `collection` | Collection slugs, comma-separated                                                       | Threads in any of these Collections                                                       |
| `format`     | `note`, `link`, `quote` (one or comma-separated)                                        | Posts in any of these formats                                                             |
| `title`      | `any`, `none`                                                                           | Posts with a title, or without one                                                        |
| `year`       | Calendar years, such as 2024 or 2024,2025                                               | Posts published in those years; with `sort=updated`, Threads last active in those years   |
| `media`      | `any`, `none`, or kinds, comma-separated: `image`, `video`, `audio`, `text`, `document` | Posts with any attachment, none, or one of these kinds                                    |
| `replies`    | `any`, `none`                                                                           | Threads with replies, or single posts                                                     |
| `visibility` | `public`, `featured`, `hidden`, `unlisted`, `private` (one or comma-separated)          | Posts in any of these states; `unlisted` and `private` only while signed in               |
| `sort`       | `published`, `updated`                                                                  | Order and month headings by publication (default), or by activity, quiet replies included |
| `layout`     | `list`, `grid`                                                                          | Page layout; ignored by feeds                                                             |
| `page`       | Page number                                                                             | Pagination offset; ignored by feeds                                                       |

Older parameter spellings remain supported. The archive page redirects them to the current form, and feeds parse them directly:

- `hasTitle`, `hasMedia`, and `hasReplies` with `1` or `0` map to `title`, `media`, and `replies` with `any` or `none`.
- `visibility=latest_hidden` maps to `visibility=hidden`, and `visibility=all` disables the visibility filter.
- `view` maps to `layout`.

### Collection order

Collection pages, combined Collection views, and Smart Collection pages accept two parameters:

| Parameter | Values                       | Selects                                                                                                                  |
| --------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `sort`    | `newest`, `oldest`, `rating` | Sort order; uses the Collection's default if omitted. `rating` requires at least two rated Threads, otherwise falls back |
| `page`    | Page number                  | Pagination offset                                                                                                        |

`sort=rating_desc` maps to `rating`, and `sort=updated` maps to `newest`.

## Custom URLs

Manage custom paths and redirects under **Settings → Advanced → Custom URLs** (`/settings/custom-urls`). Three rule types are supported:

- **Post**: assigns a new canonical path to a post and 301-redirects the original slug.
- **Collection**: assigns a new canonical path to a Collection and 301-redirects the original slug.
- **Redirect**: redirects any path to another path or external URL.

Paths created with the retired **Archive** type continue to work; see [Custom archive views (retired)](#custom-archive-views-retired).

### Setting a custom path for a post or Collection

Open **Settings → Advanced → Custom URLs** and click **New Custom URL**:

- **Path**: the public path without a leading `/` (for example, `blog/my-post`)
- **Type**: `Post` or `Collection`
- **Target Slug**: the target post or Collection slug

The first custom URL becomes the canonical address (used in permalinks, feeds, and `og:url`). All other addresses—the original slug, additional custom URLs, and case variants—301-redirect to it. This is the recommended way to preserve original URLs when migrating from another platform.

### Custom archive views (retired)

The former `Archive` custom URL type mapped a short path to a raw archive query string. [Smart Collections](#smart-collections) replace it with a rule builder, title, description, and feed.

Existing archive custom URLs keep working permanently. To convert one to a Smart Collection, note its query string (for example, `/archive?format=note&title=none`), delete the custom URL to free the path, and create a Smart Collection at the same path with matching rules. Paths filtering on `Unlisted` or `Private` have no Smart Collection equivalent and can stay as they are.

### Redirect rules

- **Path**: old path to match
- **Type**: `Redirect`
- **Destination**: local path (`/new-path`) or full external URL (`https://...`)
- **Redirect Type**: `301` (permanent; search engines update their index) or `302` (temporary; search engines keep the original URL)

### Editing a slug directly

To change a published URL without breaking links, use a **Post** or **Collection** custom URL instead. Editing the slug directly in the editor does not redirect the old path—it returns 404 unless you add a manual 301 redirect under **Settings → Advanced → Custom URLs**.

### Reserved paths

Top-level paths used by Jant (such as `archive`, `feed`, and `search`) cannot be used as custom paths. See [Configuration § Reserved paths](configuration.md#reserved-paths) for the full list.

The `/preview` prefix is reserved for authenticated draft previews. Any pre-existing post or custom URL at `/preview` or below `/preview/` stays in the database but returns 404; edit it manually if you need a new public path.

### Allowed characters

Custom paths can contain letters and digits in any language, non-ASCII punctuation, and `-`, `.`, `_`, `~`, and `/`. For example, `posts/你好，世界` is valid. Spaces and other ASCII symbols (such as `?`, `#`, `%`, `&`, and `+`) are not allowed, and a path can't start with `-`, `.`, `_`, or `~`. Uppercase letters are saved as lowercase.

You can type a path as it reads or paste it percent-encoded (`posts/%E4%BD%A0%E5%A5%BD`). Links, feeds, and the sitemap always use the percent-encoded form, which browsers show as the original characters.

Slugs still use only lowercase `a-z`, digits, and hyphens. To give a post or Collection a non-ASCII address, add a custom URL.

## Quick entry point

Visit `/new` to jump straight to the composer (handy as a browser bookmark). If you are not signed in, Jant redirects you to sign in and then returns to `/new`.

## What's next

- [Multilingual content](multilingual.md): publishing in multiple languages
- [GitHub Sync](github-sync.md): bidirectional Markdown sync with GitHub
- [Theming](theming.md): built-in themes and custom CSS
