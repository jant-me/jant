# Multilingual content

By default, a Jant site publishes in one language, set under **Settings → Language**.

To publish in multiple languages, enable **Multilingual content** on the same page and choose one primary language plus one or more additional languages.

The primary language stays at the site root (`/`). Each additional language gets a lowercase language-tag prefix for list pages and feeds (such as `/ja`, `/ja/archive`, `/ja/collections`, `/ja/{collection-slug}`). Individual posts always keep `/{slug}` without a language prefix so permalinks remain stable.

## URL prefixes

Example for a site with Simplified Chinese as primary, plus English and Japanese:

| Surface               | 简体中文       | English           | 日本語            |
| --------------------- | -------------- | ----------------- | ----------------- |
| Home                  | `/`            | `/en`             | `/ja`             |
| Latest                | `/latest`      | `/en/latest`      | `/ja/latest`      |
| Featured              | `/featured`    | `/en/featured`    | `/ja/featured`    |
| Archive               | `/archive`     | `/en/archive`     | `/ja/archive`     |
| Search                | `/search`      | `/en/search`      | `/ja/search`      |
| Collections directory | `/collections` | `/en/collections` | `/ja/collections` |
| Single Collection     | `/reading`     | `/en/reading`     | `/ja/reading`     |
| Main feed             | `/feed`        | `/en/feed`        | `/ja/feed`        |
| Post                  | `/hello`       | `/hello`          | `/hello`          |

A language prefix filters that view to posts in that language—`/en/archive` lists English posts, `/en/feed` serves English posts, and pagination stays within that language.

Two routing rules apply:

- **Primary language prefix**: requests to the primary language's prefix 301-redirect to `/` (for example, `/zh-hans` → `/`).
- **Non-reader routes**: admin pages, Collection editors, and post permalinks exist at a single site-wide path (for example, `/en/settings` returns 404).

## Enabling multilingual content

Open **Settings → Language → Multilingual content**, click **Turn on**, confirm the primary language, and add at least one additional language.

When saved:

- **Existing posts without a language are assigned the primary language.** This is a one-time backfill so the root view is not empty; the dialog shows how many posts will be updated. Posts written in other languages can be reassigned afterward from each post's menu.
- **Prefix conflicts are checked.** If a language prefix collides with an existing post or custom URL (for example, an existing `/en` post), enabling is blocked rather than shadowing that route.

Post URLs do not change, and multilingual mode can be turned off at any time.

## Selecting a language when publishing

Once multiple languages are active, the composer displays a language selector with each enabled language plus **Detect**.

Detection uses character-set heuristics rather than a statistical model:

- **Hangul and kana**: reliably identify Korean and Japanese.
- **Simplified vs. Traditional Chinese**: distinguished by variant-specific characters (a single sentence is usually enough). Text identical in both variants resolves automatically if only one variant is enabled, and remains manual if both are enabled.
- **Latin script**: identifies non-CJK text; resolves automatically if only one non-CJK language is enabled, otherwise stays manual.
- **Very short fragments**: fall back to the default language.

Detection only suggests languages enabled on the site and can always be overridden. Posts created via the API, Telegram bot, or MCP without an explicit `language` field run the same server-side detection.

Language is set per Thread: replies inherit the root post's language, and changing the language on any post in a Thread updates the entire Thread.

## Linking translations

Open a post's **⋯** menu and choose **Language**:

- **Change language**: update the language of the post and its Thread.
- **Write the {language} version**: open a new composer pre-linked to the current post while keeping the original visible.
- **Link a version you already wrote**: search eligible posts or paste a post URL directly. If a post cannot be linked, the dialog states which rule prevents it.
- **Other versions**: view or unlink already connected versions.

Linked posts form a **translation group** where all versions are equal peers (no designated original or direction). Unlinking one version leaves the rest connected.

Two constraints apply:

- At most one post per language in a translation group.
- Two posts already belonging to separate groups cannot be linked directly; unlink one side first.

Only Thread roots can be linked, since language belongs to the Thread.

### Reader behavior

- Posts with linked versions show **Also available in** with links to each version.
- The header language switcher moves to the matching list view in the target language, or on a post page, to that post's version in the target language (falling back to that language's homepage if none exists).
- Each language feed declares its own `xml:lang` and only emits posts in that language.
- Language views emit `<link rel="alternate" hreflang>` tags (including `x-default`), and `/sitemap.xml` includes the same translation groups. Both require an absolute site URL in [Configuration](configuration.md).

## Managing languages

After enabling multilingual mode, **Settings → Language** displays a language list:

- **Add a language**: immediately activates its prefix and adds it to the header switcher, even before any posts exist in it.
- **Change primary language**: swaps the root URLs and prefix in one step. Post permalinks stay unchanged, while `/feed` begins serving the new primary language.
- **Remove a language**: allowed only when zero posts use that language. If posts remain, Jant lists the count and links so you can reassign them first. After removal, the prefix returns 404.
- **Remove the last additional language**: disables multilingual mode in the same step (with confirmation). The same zero-post rule applies.

## Disabling multilingual content

Click **Turn off** on **Settings → Language**. Root URLs return to showing posts in all languages, and former language prefixes redirect to the root so existing links and feed subscriptions continue working.

Your language list and per-post language assignments are preserved, so re-enabling restores the previous setup without re-tagging posts.

Unlike turning the feature off, removing languages individually deletes them from the list so their prefixes return 404 rather than redirecting.

## Settings reference

| Setting                | Description                                            |
| ---------------------- | ------------------------------------------------------ |
| `SITE_LANGUAGE`        | Primary language served at `/`                         |
| `ADDITIONAL_LANGUAGES` | Additional languages under URL prefixes, in menu order |
| `MULTILINGUAL_ENABLED` | Enables per-language views                             |
| `DASHBOARD_LANGUAGE`   | Language of the admin dashboard                        |

The first three settings are managed through **Settings → Language** to keep site settings and post metadata consistent; they appear read-only in Config Editor with a link back to the Language page.

`DASHBOARD_LANGUAGE` only affects the signed-in interface. **Follow content language** keeps it synced with `SITE_LANGUAGE`.

## API

Language and translation operations are exposed over HTTP:

| Endpoint                                     | Purpose                                               |
| -------------------------------------------- | ----------------------------------------------------- |
| `PUT /api/posts/:id/language`                | Set the language of a post's Thread                   |
| `GET /api/posts/:id/translations`            | List versions linked to a post                        |
| `GET /api/posts/:id/translations/candidates` | Search posts eligible to link                         |
| `GET /api/posts/:id/translations/resolve`    | Resolve a post URL or explain why it cannot be linked |
| `POST /api/posts/:id/translations`           | Link another post into the translation group          |
| `DELETE /api/posts/:id/translations`         | Unlink a post from its translation group              |

Creating a post via the API accepts `language` and `translationOfId` (to join an existing group on creation). If `language` is omitted, server-side detection runs automatically. See [API reference](API.md#language-and-translations) for payloads.

## What's next

- [Writing and organizing](writing-and-organizing.md): formats, Threads, and Collections
- [Configuration](configuration.md): site settings and environment variables
- [API reference](API.md#language-and-translations): language and translation endpoints
