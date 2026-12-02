# Reading a Jant feed

Jant's Atom feed carries enough structure to redraw the site's own timeline: each entry's post format, the timeline-truncated text, attachments with dimensions, and the full shape of a thread. Hand this page (or its raw Markdown at `https://jant.me/docs/feed-reading.md`) to whoever builds the consumer — an app, a directory, a script, or an AI assistant rendering the feed.

This page documents what arrives in a feed and how to parse it; feed addresses and settings are in [Feeds](feeds.md). The elements and attributes documented here change only in a major release. New ones can appear in minor releases, so ignore any element or attribute you do not recognize.

## Namespaces

| Prefix  | URI                             | Carries                               |
| ------- | ------------------------------- | ------------------------------------- |
| —       | `http://www.w3.org/2005/Atom`   | Standard Atom elements                |
| `jant`  | `https://jant.me/ns`            | Post ID and format, threads, Discover |
| `media` | `http://search.yahoo.com/mrss/` | Attachment metadata                   |

Each extension namespace is declared only when the feed emits elements or attributes in it (for `jant`, that is every served feed, because each carries `<jant:discover>`). Namespace URIs are fixed identifiers, not URLs to fetch, and their prefixes are arbitrary — always match on the URI.

An Atom reader that ignores both extensions still gets a valid feed. Everything Jant adds is either an element in its own namespace or an attribute on a Media RSS element.

## The feed

| Element                             | Read it for                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `title`                             | The site name and feed name (e.g. `Jant - Latest posts`) so a reader's sidebar groups feeds from the same site |
| `author/name`                       | The site name alone. Read the blog's name here rather than parsing `title`                                     |
| `subtitle`                          | The site description (may be empty)                                                                            |
| `icon`                              | The site avatar                                                                                                |
| `link[@rel="alternate"]`            | The web page this feed represents (such as the homepage)                                                       |
| `link[@rel="self"]`                 | This feed's own URL, including any active filters                                                              |
| `link[@rel="alternate"][@hreflang]` | The same feed in the site's other languages                                                                    |
| `id`                                | This feed's canonical address                                                                                  |
| `updated`                           | The newest entry's `updated` timestamp — never the response time, so an unchanged feed stays unchanged         |
| `@xml:lang`                         | The feed's content language                                                                                    |
| `jant:discover`                     | The site's Jant Discover setting; see [Feeds § Discover](feeds.md#discover)                                    |

## One entry

```xml
<entry>
  <title></title>
  <link href="https://ex.com/roasting-again" rel="alternate"/>
  <id>https://ex.com/roasting-again</id>
  <jant:id>pst_01jpyx3m7gw4w3h7m4bknq0v1d</jant:id>
  <published>2026-03-19T09:00:00.000Z</published>
  <updated>2026-03-19T09:00:00.000Z</updated>
  <jant:format>note</jant:format>
  <category term="coffee" scheme="https://ex.com/collections" label="Coffee"
            jant:page="https://ex.com/coffee"/>
  <media:content url="https://ex.com/m/beans.jpg" type="image/jpeg" medium="image"
                width="1600" height="1200">
    <media:description type="plain">Roasted beans cooling on a tray</media:description>
  </media:content>
  <summary type="html"><![CDATA[<p>Roasting again.</p>]]></summary>
  <content type="html"><![CDATA[<p>Roasting again.</p>
<div data-post-media>…</div>]]></content>
</entry>
```

| Element                  | Count | Read it for                                                                                                                                                                                   |
| ------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | 1     | The post's permalink, so it changes if the URL changes. Always the permalink — even on a Link post whose `alternate` points to an external URL                                                |
| `jant:id`                | 1     | The post's stable ID. Unlike `id`, it survives slug changes, custom URL additions/removals, domain changes, and `SITE_PATH_PREFIX` changes — key on this to deduplicate a post                |
| `title`                  | 1     | The post title. **Empty, not absent**, on untitled Notes and all Quotes                                                                                                                       |
| `link[@rel="alternate"]` | 1     | Primary target: the external URL for Link posts, the permalink for everything else                                                                                                            |
| `link[@rel="related"]`   | 0–1   | Link posts only: the post's permalink, since `alternate` points to the external URL                                                                                                           |
| `link[@rel="enclosure"]` | 0–n   | Non-image attachments for plain Atom parsers. Images are omitted because `<content>` already displays them                                                                                    |
| `published` / `updated`  | 1     | `published` is when the post was published. `updated` is the latest of publish time, edit time, latest reply in its Thread, and (in a Collection feed) when the Thread joined that Collection |
| `jant:format`            | 1     | `note`, `link`, or `quote` — the entry's format (the root post's format in a thread). Minor releases may add formats; treat unrecognized values as `note`                                     |
| `jant:icon`              | 0–1   | Link posts only: the linked site's favicon                                                                                                                                                    |
| `jant:thread`            | 0–1   | Present when the entry is a thread; absent for a standalone post                                                                                                                              |
| `jant:truncated`         | 0–1   | Present when `<summary>` was truncated (show a "read more" cue). In a thread, each row's `truncated` identifies which post was cut. Never present on a Quote                                  |
| `category`               | 0–n   | Collections. `@term` is the slug, `@label` is the title, `@jant:page` is the absolute URL. `@scheme` is the site's collections directory; categories with other schemes are not Collections   |
| `media:thumbnail`        | 0–1   | A Link post's preview image, suitable for a card or grid                                                                                                                                      |
| `media:content`          | 0–n   | One per attachment, with dimensions and duration                                                                                                                                              |
| `summary`                | 0–1   | Post text as rendered in the site's timeline                                                                                                                                                  |
| `content`                | 1     | The full post page HTML                                                                                                                                                                       |

A Quote's attribution is not stored in `<title>` — it appears inside the text as a `<figure>` with a `<figcaption>`. Star ratings appear inline in the text as `★★★★☆ 4/5`.

## Two renderings

Jant renders every post in two forms: shortened in the timeline, and complete on its own page. Each feed entry carries both:

- **`<summary>`** holds the text shown in the timeline — truncated at the same boundary, with Quote attribution, star rating, and thread folding applied. Contains no media attachments and no Link preview image.
- **`<content>`** holds the complete post page, including attachments.

Both are HTML wrapped in CDATA with absolute URLs. Render them as HTML rather than stripping tags.

`<summary>` is present whenever the entry has any text, even when that text is the entire post. **An absent `<summary>` means the post has no text** (for example, a photo with no caption). Use `summary ?? ""` for timeline text, and rely on `jant:truncated` — never a length comparison against `<content>` — to decide whether to show a "read more" link.

Quotes are never truncated: neither the quoted passage nor the author's commentary is cut in the timeline, so a Quote entry never carries `jant:truncated` and its `<summary>` and `<content>` contain the same text.

To render a timeline view, read `<summary>`, not `<content>`.

## Threads

A thread arrives as a single entry containing the root post and its replies, keeping readers free of disconnected fragments. `<content>` holds the entire chain; `<summary>` folds it the same way the site's timeline does: the root, the first two replies, a gap link representing any omitted middle posts, and the last three replies with the newest shown in full. Up to six posts render directly, so threads of six or fewer posts arrive unfolded.

```xml
<jant:thread posts="4" hidden="2" gap="https://ex.com/r1" latest="https://ex.com/r3">
  <jant:post href="https://ex.com/dialing-in" format="note" published="2026-03-14T09:00:00.000Z"/>
  <jant:post href="https://ex.com/r1" format="link" published="2026-03-15T09:00:00.000Z"
             title="The AeroPress guide" url="https://other.example/aeropress"
             thumbnail="https://ex.com/m/prev.jpg" icon="https://ex.com/m/icon.png"/>
  <jant:post href="https://ex.com/r2" format="quote" published="2026-03-16T09:00:00.000Z"/>
  <jant:post href="https://ex.com/r3" format="note" published="2026-03-17T09:00:00.000Z"
             title="Got it" truncated="true"/>
</jant:thread>
```

| Attribute | Meaning                                                             |
| --------- | ------------------------------------------------------------------- |
| `posts`   | Total posts in the thread, including the root                       |
| `hidden`  | Number of middle posts folded away in `<summary>`                   |
| `gap`     | Permalink of the first hidden post (present only when `hidden > 0`) |
| `latest`  | Permalink of the newest reply (shown in full in `<summary>`)        |

`<jant:thread>` contains one `<jant:post>` row per post in chronological thread order. `gap`, `latest`, and every `media:content/@jant:post` reference a `href` from these rows.

| Row attribute | Count | Notes                                                                      |
| ------------- | ----- | -------------------------------------------------------------------------- |
| `href`        | 1     | The post's permalink                                                       |
| `format`      | 1     | `note`, `link`, or `quote` for this specific post                          |
| `published`   | 1     | This post's publish timestamp                                              |
| `title`       | 0–1   | Absent when untitled, and always absent on Quotes                          |
| `url`         | 0–1   | Link posts only: external target URL                                       |
| `thumbnail`   | 0–1   | Link posts only: preview image URL                                         |
| `icon`        | 0–1   | Link posts only: linked site favicon URL                                   |
| `folded`      | 0–1   | `"true"` when omitted behind the fold; absent when rendered in `<summary>` |
| `truncated`   | 0–1   | `"true"` when `<summary>` truncated this post's block                      |

**Read reply metadata from `<jant:post>`, not from the `<entry>`.** Entry-level elements describe the root post: `<jant:format>` stays `note` even if the newest reply is a Quote, and `<title>` and `link[@rel="alternate"]` do not reflect titled or Link replies. The root also has its own `<jant:post>` row, so consumers can iterate all rows uniformly.

Each `<jant:post>` row carries metadata (links, title, timestamp, `format`, `truncated`) — never the body text, which lives in `<summary>` and `<content>`.

**Check `folded` instead of testing whether a post appears in `<summary>`.** An unfolded post with no text (such as a captionless photo) produces no HTML block and no tail marker in `<summary>`. Assuming absence from `<summary>` means folded will drop that post's attachments.

**`truncated` on a row means `<summary>` cut that post's text block.** Any unfolded post can carry it. On a folded post behind the gap, absence of `truncated` means it was not rendered in `<summary>`, not that it arrived in full. The entry-level `<jant:truncated/>` summarizes truncation for the whole card and is the only form used on standalone posts.

Inside both `<summary>` and `<content>`, each post's HTML block **ends** with a dated permalink marker:

```xml
<p>Dialing in a new bag.</p>
<p><small><a href="https://ex.com/dialing-in" class="u-url"><time class="dt-published"
   datetime="2026-03-14T09:00:00.000Z">Mar 14, 2026</time></a></small></p>
<hr/>
<p><small><a href="https://ex.com/r1">2 more posts</a></small></p>
```

Each marker closes the preceding block and identifies its post (root included), allowing consumers to split one HTML field into per-post blocks. The markup uses microformats2 classes (`u-url`, `dt-published`), and an `<a>` wrapping a `<time datetime>` remains recognizable even if `class` attributes are stripped.

A post with no text emits no block and no marker. A standalone post carries no marker because `<published>` already dates it.

A reply's title and a Link reply's source line sit inside a `<header>` element within its block (the root's live in `<title>` and `link[@rel="alternate"]`). Render the `<header>` as provided, or strip it and rebuild the header from the `<jant:post>` row (which also includes `thumbnail` and `icon`).

**Do not split posts on `<hr/>`.** `<hr/>` appears between thread posts, but it also separates a Quote from commentary and can be written by the author in Markdown.

## Attachments

Attachments appear in three places, each serving a different consumer:

**`<content>`** embeds each post's attachments inside a `<div data-post-media>` next to that post's text. This is the only place attachments appear interleaved in thread order.

**`<media:content>`** provides structured metadata: `type`, `medium`, `fileSize`, `width`, `height`, `duration`, `<media:title>` (filename), `<media:description>` (alt text or text-file excerpt), and a nested `<media:thumbnail>` when a separate still image exists (a video poster or resized image variant).

- `@jant:post` identifies which post owns the attachment. Present on every attachment in a thread (including the root); omitted on standalone posts.
- **Attachments from folded posts are included.** An entry's `<media:content>` list covers the entire thread. If `@jant:post` points to a folded row (neither root nor `latest`), the file belongs to a post behind the gap — decide whether to display or hide it.
- `@jant:page` gives the click destination when it differs from `@url` — used for text attachments whose raw `@url` triggers a download while their page lives at `/{slug}/text/{attachment-id}`. Resolve click targets as `jant:page ?? url`.
- `medium` uses Media RSS's fixed vocabulary, so anything that is not an image, audio, or video has `medium="document"`.

**`<link rel="enclosure">`** serves plain Atom parsers. Images are omitted (since `<content>` already displays them full size), while audio, video, and document attachments are enclosed — similar to how podcast feeds enclose audio without enclosing show-note images.

Do not join `<media:content>` to `<content>` by URL: a text attachment's link in `<content>` points to its rendered page (`@jant:page`), not the raw file `@url`.

## Rendering a timeline

```text
permalink = entry/id
title     = entry/title                // omit heading when empty
text      = entry/summary ?? ""        // HTML; render it
media     = entry/media:content[]      // document order
tags      = entry/category[]
readMore  = entry/jant:truncated exists
thread    = entry/jant:thread          // absent on standalone posts
```

To draw a thread as separate cards, split `text` on the dated permalink markers and attach each post's files by matching `@jant:post`. Each block's permalink matches a `<jant:post>` row, which supplies that post's format and link metadata. Unmatched files belong to folded posts; showing them is up to your UI. Because `hidden` is numeric, you can localize the gap label in your own UI.

Layout is up to the consumer. To reproduce Jant's justified media strip, compute widths from `<media:content>` dimensions: images and videos are `rowHeight * aspectRatio` wide, all other attachments render as `3:4` cards, and only images and videos determine row height.

## What the feed does not carry

- **Numeric star ratings.** Ratings appear inside the HTML text as `★★★★☆ 4/5`.
- **Character counts for text attachments.** Media RSS has no slot for character count; `fileSize` is in bytes.
- **Attachments interleaved inside `<summary>`.** `<summary>` contains text only. If you want media interleaved between thread posts, either position `<media:content>` items per post yourself or render `<content>`, where each `<div data-post-media>` is already in place.
- **Frozen UI strings.** Labels like `▶ Watch video` or `2 more posts` are rendered in the site's display language and may change. Build your own gap label from `hidden` on `<jant:thread>` rather than matching display text.
- **Static Hugo exports.** A site exported via `site export` generates its own Hugo feed with less metadata. Consume the live served feed when you depend on this contract.
