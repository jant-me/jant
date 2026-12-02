# Feeds

Every list page on a Jant site has an Atom feed at `<page-path>/feed` (for example, `/archive` → `/archive/feed`, `/reading` → `/reading/feed`). Readers can copy common feed URLs from `/subscribe`, or use the feed icons on the Collections directory and filtered archive views.

To disable feeds completely, turn them off under **Settings → General**. All feed endpoints stop resolving, `/subscribe` is disabled, and feed links are removed from navigation.

## Site-wide feeds

| Feed     | Address          | Contents                                                          |
| -------- | ---------------- | ----------------------------------------------------------------- |
| Main     | `/feed`          | Points to Featured or Latest, configured under Settings → General |
| Latest   | `/latest/feed`   | Published posts, excluding `Hidden from Latest`                   |
| Featured | `/featured/feed` | Posts marked Featured                                             |
| All      | `/archive/feed`  | All published posts, including `Hidden from Latest`               |

Changing **Main RSS feed** changes what `/feed` serves for all subscribers. `/latest/feed` and `/featured/feed` always keep their fixed meaning.

`/archive/feed` is the only feed that includes `Hidden from Latest` posts.

## Collection feeds

| Feed                 | Address                   |
| -------------------- | ------------------------- |
| Single Collection    | `/{collection}/feed`      |
| Smart Collection     | `/{collection}/feed`      |
| Combined Collections | `/collections/{a+b}/feed` |

A combined feed returns the union of the listed Collections, joined with `+` (for example, `/collections/reading+cooking/feed`).

`/collections` has no feed because it lists Collections rather than posts.

## Filtered archive feeds

`/archive/feed` accepts the same query parameters as `/archive`. Filtering the page updates the feed icon beside the post count with those parameters.

| Parameter    | Example                            | Effect                                           |
| ------------ | ---------------------------------- | ------------------------------------------------ |
| `collection` | `/archive/feed?collection=reading` | Posts in that Collection                         |
| `year`       | `/archive/feed?year=2025`          | Posts from that year                             |
| `format`     | `/archive/feed?format=quote`       | Notes, Links, or Quotes                          |
| `sort`       | `/archive/feed?sort=updated`       | Order by recent activity instead of publish time |

By default, `/archive/feed` sorts by publish time. Adding `?sort=updated` sorts by latest activity instead, so new replies move older Threads back to the top.

`?format=` also works on `/latest/feed`, but has no effect on `/feed` or `/featured/feed`.

For the full list of supported parameters, see [Writing and organizing § Archive filters](writing-and-organizing.md#archive-filters).

## Shared behavior

- **Entry limit**: 50 entries by default, configurable via `RSS_FEED_LIMIT` (1–200). Any feed also accepts `?limit=` for one-off reads up to 500 (for example, `/latest/feed?limit=200`); non-positive or non-integer values are ignored.
- **Publication delay**: posts enter feeds 5 minutes after publishing by default, leaving time for quick edits. Configure with `RSS_PUBLISH_DELAY_SECONDS` (`0` disables the delay).
- **Non-public posts**: `Unlisted`, `Private`, and `Draft` posts never appear in any feed.
- **Threads**: each Thread is emitted as a single entry with its replies included in the body.
- **Post format**: each entry declares its format via `<jant:format>quote</jant:format>` in the `https://jant.me/ns` namespace (Threads use the root post's format). Readers that do not support the namespace ignore it.
- **Post ID**: each entry includes `<jant:id>pst_…</jant:id>` alongside `<id>`. While `<id>` is derived from the post URL and changes if the slug, custom URL, domain, or `SITE_PATH_PREFIX` changes, `<jant:id>` never changes.

For the full extension specification (including Thread and attachment markup), see [Reading a Jant feed](feed-reading.md).

## Feeds and languages

On multilingual sites, every feed is also available under each non-primary language prefix (`/ja/feed`, `/ja/archive/feed`, `/ja/reading/feed`). Each contains only posts in that language and sets `xml:lang` accordingly; the primary language uses unprefixed paths. See [Multilingual content](multilingual.md).

## Discover

[Jant Discover](https://jant.me/discover) is a public directory of Jant blogs. Its homepage lists Featured posts, and its Links and Quotes views list Link and Quote posts, all sorted chronologically and linking back to the source blogs.

Participation is opt-in under **Settings → General → Site visibility** (or on the final step of initial setup). Sites are not listed by default. Demo sites, sites with `RSS_FEEDS_ENABLED=false`, and sites with `NOINDEX=true` (until explicitly opted in) are excluded regardless of the toggle.

Enabling Discover sends your feed URL—and nothing else—to the directory. Re-enabling Discover or clicking **Announce my site** sends it again; opting in during setup sends it immediately. By default, announcements go to the control plane managing the deployment, or to Jant's directory for standalone sites. Override with `DISCOVER_PING_URL`, or set it empty to disable announcements.

To remove a post from Discover, remove it from the source feed (unmark Featured, set `Hidden from Latest`, switch to `Unlisted` or `Private`, or revert to `Draft`). Directories pick up the change on the next feed fetch, or via the status endpoint for older posts no longer in the feed.

Listing criteria, publishing delays, and feed categorization are determined by the directory itself.

### What your feed declares

Every Atom feed includes the site's Discover setting in its header:

```xml
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:jant="https://jant.me/ns" xml:lang="en">
  <title>A blog</title>
  <link href="https://example.com/" rel="alternate"/>
  <link href="https://example.com/latest/feed" rel="self"/>
  <jant:discover feed="https://example.com/latest/feed" featured="https://example.com/featured/feed" status="https://example.com/api/discover/posts">latest</jant:discover>
</feed>
```

Rules for directory consumers:

- The namespace URI is `https://jant.me/ns` (a fixed identifier, not a fetchable URL); the prefix name is arbitrary.
- The element text is `latest` (public posts may be indexed) or `none` (do not index); ignore other values.
- `feed` (present only when `latest`) is the absolute URL to poll. Only honor URLs on the same origin as the declaring feed.
- `featured` (present alongside `feed` when `latest`) is the absolute URL of the site's Featured feed, subject to the same-origin rule. Older feeds without this attribute serve the Featured feed at `/featured/feed` alongside `/latest/feed`.
- `status` (present whenever `feed` is) is the absolute URL for querying post status (see [Asking about posts](#asking-about-posts)), subject to the same-origin rule. On multilingual sites it includes `?lang=`.
- **An absent element is not `none`.** It may indicate an older Jant version, a broken template, or a domain change. Directories should stop listing feeds missing the element after a grace period (30 days on `jant.me`) and resume once it returns.
- `none` means stop listing immediately (used for both opted-out sites and sites that never opted in).

On multilingual sites, each language feed lists the other language feeds using `hreflang` links so directories can discover every language from any single feed.

Feeds are cached for 1 minute, so setting changes take effect on the next uncached fetch. Directories should track posts by `<jant:id>` rather than `<id>`, since `<id>` changes when a post's URL changes.

### Asking about posts

Because feeds only include recent entries and hidden or unfeatured posts still return HTTP 200 at their permalinks, directories can check older posts via the `status` endpoint:

```
GET https://example.com/api/discover/posts?id=pst_01jpyx3m7gw4w3h7m4bknq0v1d&id=pst_01jpyx5bq4e0c9t2wq0h6gk3r8
```

```json
{
  "posts": [
    {
      "id": "pst_01jpyx3m7gw4w3h7m4bknq0v1d",
      "latest": true,
      "featured": false
    },
    {
      "id": "pst_01jpyx5bq4e0c9t2wq0h6gk3r8",
      "latest": false,
      "featured": false
    }
  ]
}
```

- `latest` indicates whether the post appears in the Latest feed; `featured` indicates whether its Thread appears in the Featured feed (including the publication delay).
- Both fields return `false` for deleted, `Unlisted`, `Private`, `Draft`, or unknown IDs.
- Accepts up to 50 `<jant:id>` values per request and returns results in the requested order.
- Active only while Discover is enabled. Controlled by the Discover setting rather than `PUBLIC_API_ENABLED`.
