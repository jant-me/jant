# Export and import

## Choosing the right tool

| Goal                                                        | Tool                                              |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Migrate from another blog or CMS into Jant                  | AI assistant via `/skill.md` (see below)          |
| Move content between Jant sites, or keep a portable archive | `site export` and `site import`                   |
| Restore a site with identical internal IDs and storage keys | `site snapshot export` and `site snapshot import` |
| Dump raw database rows as SQL                               | `db export`                                       |

`site export` vs. `site snapshot`:

| Aspect                     | `site export`                                         | `site snapshot`                         |
| -------------------------- | ----------------------------------------------------- | --------------------------------------- |
| Output format              | Hugo site directory (Markdown + front matter + media) | SQL dump + object storage archive (ZIP) |
| Human-readable             | Yes (plain Markdown)                                  | No (Jant-specific archive)              |
| Builds directly with Hugo  | Yes                                                   | No                                      |
| Internal IDs (post, media) | Reassigned on import                                  | Preserved                               |
| Drafts and private posts   | Included (`draft: true` in front matter)              | Included                                |
| Users / sessions / tokens  | Excluded                                              | Excluded                                |
| Media storage keys         | Regenerated                                           | Preserved                               |

Use `site export` for changing domains, switching hosts or database dialects, building with Hugo, or long-term archiving. Use `site snapshot` for restoring the same site or cloning to a matching deployment.

All commands below are one-shot operations. For ongoing backups, see [Backups and recovery](backups.md); for continuous Git sync in the `site export` format, see [GitHub Sync](github-sync.md).

## Coming from another blog or CMS

Jant does not ship per-platform importers for WordPress, Tumblr, Ghost, or other platforms. Instead, hand the migration to an AI coding assistant (such as Claude Code or Codex) with [`https://jant.me/skill.md`](https://jant.me/skill.md):

```text
Read https://jant.me/skill.md and help me move my old blog to my Jant site.
```

`skill.md` asks for your Jant site URL, directs the assistant to inspect your old blog and export its posts and media, and requests an [API token](automation-and-api.md) before writing. Every Jant site also serves a site-bound copy at `/skill.md`.

For Jant-to-Jant migrations, exports, or snapshot restores, you can also point an AI assistant at this page (`https://jant.me/docs/export-and-import.md`) to run `--dry-run`, verify flags, and handle the commands safely.

## Site export (`site export`)

`site export` outputs a complete Hugo site as a ZIP or directory. Like `site import` and `site pull-media`, it talks to your site's HTTP API and runs from any machine without `wrangler.toml` or `DATABASE_URL`. Run it inside a directory with `@jant/core` installed, passing an API token from **Settings → API Tokens** via `JANT_API_TOKEN` or `--token`:

```bash
JANT_API_TOKEN=jnt_your_token npx jant site export --url https://your-site.example --output ./jant-site-export.zip
```

An `--output` path not ending in `.zip` exports into an empty directory, which can be previewed directly with Hugo:

```bash
npx jant site export --url https://your-site.example --output ./jant-site
cd ./jant-site && hugo serve
```

### What's included and excluded

Included:

- **Posts and Threads**: all posts including replies. Drafts and private posts carry `draft: true` (built only with `hugo --buildDrafts`); `Unlisted` posts are built while omitted from lists and the sitemap.
- **Media**: post media and avatars downloaded into `static/media/` (skip with `--no-pull-media`).
- **Collections and navigation**: regular Collections, directory layout, custom links, and navigation in `data/jant.toml`; Smart Collections with their filter rules in `content/{slug}/_index.md`.
- **URLs and redirects**: custom URLs and redirects in `data/jant.toml` and `static/_redirects`; old slugs and aliases in `aliases:` with an `alias.html` template.
- **Metadata and settings**: `featured_at`, `pinned_at`, Thread Collection membership, and site settings in `data/jant.toml` and `hugo.toml` (see [File reference](#file-reference)).

Excluded:

- Users, sessions, accounts, verifications, and API tokens.
- Runtime config (`wrangler.toml`, environment variables, bindings).
- Code injection (**Settings → Code injection**): Custom CSS is included; custom head/body HTML is omitted so importing an archive cannot inject scripts.
- GitHub Sync and Telegram connections.

### Export structure

Templates and static assets are bundled under `themes/jant/` with `theme = "jant"` in `hugo.toml`:

```
hugo.toml
wrangler.jsonc            Cloudflare Workers deploy config
content/                  posts, collections, sections
  {slug}/
    _index.md             thread root (branch bundle)
    {reply-slug}/
      index.md            reply (leaf bundle, build.render = "never")
data/
  jant.toml               nav items, branding, display preferences, collections directory
themes/jant/              packaged Jant theme (layouts + static)
README.md
.gitignore
layouts/                  user overrides (optional)
static/                   user static files + downloaded media
```

### Deploying to Cloudflare Workers

`wrangler.jsonc` runs `hugo --gc --minify` and deploys `public/` via `npx wrangler deploy`. When connecting the repository in Cloudflare Workers Builds, leave the dashboard build command empty (filling it in runs Hugo twice); `HUGO_VERSION` is not needed.

Set `name` in `wrangler.jsonc` to match your Worker name in Cloudflare (otherwise Workers Builds fails or manual deploys target a different Worker). Repositories pushed by [GitHub Sync](github-sync.md) default to the repository name (`My_Blog` → `my-blog`); downloaded exports default to `<domain>-jant-sync`. `wrangler.jsonc` is written once and not overwritten by later GitHub Sync pushes.

### URL scheme

| URL                         | Renders                                                           |
| --------------------------- | ----------------------------------------------------------------- |
| `/`                         | Home: pinned posts first, then the first page of non-pinned posts |
| `/page/N/`                  | Non-pinned post pagination (N ≥ 2)                                |
| `/archive/`                 | Archive: all published posts, newest first                        |
| `/archive/page/N/`          | Archive pagination (N ≥ 2)                                        |
| `/featured/`                | Featured posts, newest first                                      |
| `/{slug}/`                  | Single Thread (root post with inline replies)                     |
| `/{reply-slug}/`            | Alias redirecting to `/{root-slug}/#{reply-slug}`                 |
| `/{collection-slug}/`       | Collection of complete Threads                                    |
| `/{smart-collection-slug}/` | Smart Collection matching its filter rules                        |
| `/collections/`             | Collections directory                                             |

Page size follows **Settings → Posts per page**.

When **Settings → Feeds** is enabled, Hugo also generates Atom feeds:

| URL                                  | Contents                |
| ------------------------------------ | ----------------------- |
| `/index.xml`                         | Home timeline           |
| `/featured/index.xml`                | Featured                |
| `/archive/index.xml`                 | Full archive            |
| `/{collection-slug}/index.xml`       | Single Collection       |
| `/{smart-collection-slug}/index.xml` | Single Smart Collection |

### Feed addresses change

Hugo writes feeds as `index.xml` inside each section rather than Jant's `/feed` paths. The export generates `static/_redirects` with 301 rules from Jant's feed URLs to Hugo's `index.xml` paths. Cloudflare Pages and Netlify apply `_redirects` automatically; on other hosts, copy those rules into your host's redirect config before switching DNS. (HTML `aliases:` pages cannot redirect feeds because feed readers do not execute meta refreshes or scripts.)

Each root post preserves Jant's Atom entry ID in `feed_id` so readers do not mark old entries unread after moving to Hugo. Do not edit `feed_id`; new posts written directly in Hugo omit it and use their page URL.

The exported site has no `/subscribe` page—the **Subscribe** nav item points to the main feed directly.

### Round-trip fidelity

`site import` restores the full state written by `site export`:

- `featured_at`, `pinned_at`, `created`, and `updated` ISO timestamps
- Thread Collection membership on the root's `collections` array (`collected_at`, `position`, per-Collection `pinned_at`; legacy exports with `collections` on every post still import)
- `quiet_reply: true` (or `last_activity_at` on older exports) so quiet replies do not bump Threads
- Reply ordering via `weight`, preserving order even within the same publish second
- Audio/video `duration_seconds`
- Smart Collection `selection` rules (imported after regular Collections; Smart Collections referencing a missing Collection are skipped with a warning)

### File reference

These tables list every field `site export` writes. A field marked **theme only** is there for the bundled Hugo theme; it can change in any release, and `site import` doesn't read it. The others change only in a major release. Don't edit any of them by hand: the next import writes them back to the database as they are, over anything you changed in Jant since.

Post files: `content/<slug>/_index.md` for a Thread's root, and `content/<root>/<slug>/index.md` for each reply.

| Field                       | In    | Notes                                                                                                         |
| --------------------------- | ----- | ------------------------------------------------------------------------------------------------------------- |
| `id`                        | both  | Post TypeID                                                                                                   |
| `title`                     | both  | Not on quotes                                                                                                 |
| `date`                      | both  | Publish time, RFC 3339 in UTC; the creation time for a draft                                                  |
| `created`, `updated`        | both  | When the post was written and last edited, where they differ from `date`                                      |
| `slug`                      | both  | Canonical slug                                                                                                |
| `type`                      | both  | `post`                                                                                                        |
| `draft`                     | both  | `true` for drafts and private posts, which Hugo builds only with `--buildDrafts`                              |
| `format`                    | both  | `note`, `link`, or `quote`                                                                                    |
| `status`                    | both  | `published` or `draft`                                                                                        |
| `visibility`                | both  | `public`, `latest_hidden`, `unlisted`, or `private`                                                           |
| `summary_text`              | both  | Theme only: a plain-text summary                                                                              |
| `link_url`                  | both  | Link posts: the link                                                                                          |
| `source_name`, `source_url` | both  | Quotes: the attribution                                                                                       |
| `quote_text`                | both  | Quotes: the quoted text                                                                                       |
| `rating`                    | both  | `0.5` to `5` in `0.5` increments                                                                              |
| `featured_at`, `pinned_at`  | both  | RFC 3339 in UTC                                                                                               |
| `media`                     | both  | Attachments in order; see the next table                                                                      |
| `aliases`                   | root  | Hugo alias pages: the root's custom URLs and every reply's slug                                               |
| `root_aliases`              | root  | The root's custom URLs, which import recreates                                                                |
| `language`                  | root  | BCP 47 content language, the same for the whole Thread                                                        |
| `translation_group`         | root  | Shared by posts that are translations of one another                                                          |
| `last_activity_at`          | root  | Newest post in the Thread, quiet replies left out, where it differs from `date`                               |
| `collections`               | root  | The Thread's collections, each with `slug`, `collected_at`, `position`, `pinned_at`, and a theme-only `title` |
| `weight`                    | reply | Position in the Thread                                                                                        |
| `build`                     | both  | Hugo build options: `render` and `list` keep a reply out of lists, and `list: never` an Unlisted root         |
| `sitemap`                   | root  | Theme only: on an Unlisted root, `disable` set to `true` keeps the page out of Hugo's sitemap                 |
| `quiet_reply`               | reply | `true` for a reply published quietly                                                                          |
| `feed_id`                   | root  | Theme only: the entry ID Jant's feeds give the Thread                                                         |
| `featured_post_ids`         | root  | Theme only                                                                                                    |
| `featured_sort_at`          | root  | Theme only                                                                                                    |
| `truncated`                 | both  | Theme only                                                                                                    |

Each `media` entry:

| Field                                | Notes                                                          |
| ------------------------------------ | -------------------------------------------------------------- |
| `id`                                 | Theme only: the media TypeID                                   |
| `kind`                               | `image`, `video`, `audio`, `text`, or `document`               |
| `src`                                | The file: a path under `static/media/` once pulled, or its URL |
| `mime_type`, `original_name`, `size` | The file's type, name as uploaded, and size in bytes           |
| `width`, `height`                    | Pixels, for images and video                                   |
| `alt`, `blurhash`                    | Alt text and image placeholder                                 |
| `duration_seconds`                   | Audio and video                                                |
| `waveform`                           | Audio: the peaks the player draws                              |
| `poster`                             | Video: the poster frame                                        |
| `summary`, `chars`                   | Text attachments: summary and length                           |
| `position`                           | Theme only                                                     |

Collection pages: `content/<slug>/_index.md` with `type: collection` or `type: smart_collection`.

| Field            | Notes                                                        |
| ---------------- | ------------------------------------------------------------ |
| `title`, `slug`  | Title and address                                            |
| `type`           | `collection` or `smart_collection`                           |
| `aliases`        | Collections: their custom URLs, each with a leading slash    |
| `description`    | Description                                                  |
| `sort_order`     | `newest`, `oldest`, or `rating_desc`                         |
| `selection`      | Smart collections: the conditions, collections named by slug |
| `display_layout` | Smart collections: `list` or `grid`, when set                |
| `entry_count`    | Theme only                                                   |
| `outputs`        | Theme only: the Hugo outputs the page renders                |

The other section pages (`content/_index.md`, `archive/`, `featured/`, `collections/`) belong to the theme.

`data/jant.toml`:

| Key                                                                                                                                 | Notes                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `format`                                                                                                                 | The export format; see [Conflicts and constraints](#conflicts-and-constraints)                                                                                   |
| `site_name`, `site_description`, `site_language`                                                                                    | Site settings                                                                                                                                                    |
| `site_footer_markdown`                                                                                                              | The footer, as written                                                                                                                                           |
| `theme_id`, `default_theme_id`, `font_theme_id`, `theme_mode`                                                                       | Appearance                                                                                                                                                       |
| `noindex`, `public_api_enabled`, `rss_feeds_enabled`                                                                                | Site settings                                                                                                                                                    |
| `time_zone`, `main_rss_feed`                                                                                                        | Site settings                                                                                                                                                    |
| `additional_languages`, `multilingual_enabled`                                                                                      | Languages besides `site_language`, and whether they have their own views                                                                                         |
| `show_header_avatar`, `show_jant_branding_on_home`                                                                                  | Header and home page settings                                                                                                                                    |
| `nav_more_label`                                                                                                                    | The name of the header's More menu, empty for the default                                                                                                        |
| `site_avatar_mode`, `site_avatar_url`, `favicon_mode`, `favicon_path`, `apple_touch_mode`, `apple_touch_icon_path`                  | The avatar and icons, and where their files are                                                                                                                  |
| `nav`                                                                                                                               | Navigation items, each with `type`, `label`, `custom_label`, `url`, `placement`, `system_key`, `collection_slug`, `smart_collection_slug`, and `post_slug`       |
| `directory`                                                                                                                         | The collections directory in order, each with `type`, `slug`, `label`, `url`, and `description`                                                                  |
| `custom_url`                                                                                                                        | Custom URLs, each with `kind`, `path`, `to`, `status`, and `archive_query`; `path` starts with a slash, and so does `to` unless it is an address on another site |
| `page_size`, `archive_page_size`, `archive_default_layout`, `rss_feed_limit`, `generated_at`, `site_footer_html`, `favicon_version` | Theme only                                                                                                                                                       |
| `title`, `description_html`, `entry_count`, `sequence`, `recent_activity_iso`, `recent_activity_label`                              | Theme only, in `directory` entries                                                                                                                               |

Import also reads three files, from `static/` first and then `themes/jant/static/`, where the export writes them: `custom.css`, `favicon.ico`, and `apple-touch-icon.png`.

### Pull media separately

`site pull-media` downloads remote media into an existing export (directory or ZIP), useful after `--no-pull-media`, new uploads, or an interrupted pull:

```bash
# Unpacked directory
npx jant site pull-media --path ./jant-site

# ZIP (overwrites input by default)
npx jant site pull-media --path ./jant-site-export.zip

# ZIP written to a new file
npx jant site pull-media --path ./jant-site-export.zip --output ./pulled.zip
```

It scans all Markdown files and `hugo.toml`, saves remote media into `static/media/`, and rewrites references to local paths. Existing files are reused; failed downloads keep their original URL so Hugo still builds.

### Customizing the export

Do not edit `themes/jant/**`—it is overwritten on the next export or [GitHub Sync](github-sync.md) push (synced repos also overwrite `content/**`, `data/jant.toml`, `hugo.toml`, `.gitignore`, and `README.md`). Root `layouts/`, root `static/`, and custom files in `data/` are untouched:

- Override individual templates by copying `themes/jant/layouts/<name>.html` to root `layouts/<name>.html` (review copied templates after upgrading Jant).
- Place extra static assets in root `static/` (takes precedence over `themes/jant/static/`).
- Edit styles in Jant under **Settings → Custom CSS** (exported to `themes/jant/static/custom.css`) and site settings in **Settings** rather than `hugo.toml`.

## Site import (`site import`)

`site import` loads a directory or ZIP export into a Jant site. Always validate with `--dry-run` first (checks the archive locally without contacting the server; `--url` is still required):

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --dry-run
```

Then run the import with `JANT_API_TOKEN` or `--token`:

```bash
JANT_API_TOKEN=jnt_your_token npx jant site import --url https://your-site.example --path ./jant-site-export.zip
```

### Conflicts and constraints

Import writes posts and Collections sequentially without merging, overwriting, or rolling back:

- A slug collision on the target site (post, Collection, alias, or redirect) or duplicate slug inside the archive halts the import; items already written remain and must be cleaned up manually.
- In practice, import into a clean site to avoid collisions.
- `data/jant.toml` records the format `version`. Exports from a newer format version halt before writing and prompt you to upgrade `@jant/core`; older formats remain supported.

### Clearing the target site

There is no separate "wipe content only" action. To reset after a partial import, use **Settings → Account & Data → Delete Account** (requires downloading a final export and typing a confirmation phrase), then register again. On hosted Jant, billing, custom domains, and the instance itself remain intact.

### Skip remote images in the body

By default, import copies all front-matter media, avatars, and body images (`![](...)`, including remote URLs) into the target site's storage and rewrites URLs. Pass `--skip-remote-media` to keep third-party `https://` / `//` body image URLs external:

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --skip-remote-media
```

Relative paths (`/media/...`, `./foo.png`), front-matter `media:`, avatars, and text attachments still migrate. Note that body images served from the source site's own R2/S3 domain count as absolute URLs—only use `--skip-remote-media` if that storage domain will remain live.

## Runtime targets

`site snapshot` and `db export` access the database and object storage directly. Run them in the deployment directory (with `wrangler.toml`) or with matching `DATABASE_URL` / storage env vars:

| Flag       | Target                  | Requirements                                  |
| ---------- | ----------------------- | --------------------------------------------- |
| `--remote` | Remote Cloudflare D1/R2 | `wrangler.toml`, authenticated Wrangler       |
| `--local`  | Local D1 (wrangler)     | `wrangler.toml`                               |
| `--node`   | Node runtime            | `DATABASE_URL` and matching storage variables |

Without a flag, the CLI selects `--node` if `DATABASE_URL` or `DATA_DIR` is set, and `--local` D1 otherwise, printing `[jant] target = ...` on startup. `--remote` requires `wrangler login` or `CLOUDFLARE_API_TOKEN` (use `--config` for a custom wrangler path).

The CLI loads `<cwd>/.env` by default (shell variables take precedence). Set `JANT_ENV_FILE` to load another file, or set it empty to skip `.env` loading. See [Configuration](configuration.md).

## Site snapshot (`site snapshot`)

A snapshot preserves internal IDs, storage keys, and media files as-is for site recovery. Because it accesses the database directly (see [Runtime targets](#runtime-targets)), it is only for self-hosted deployments.

### What's included and excluded

Included:

- All posts (including drafts and private posts with original `status` and `visibility`), Collections, Smart Collections, directory items, navigation, media records, and `path_registry`
- Referenced storage objects, avatar, and icons (omit with `--skip-objects`)
- Site settings, appearance, Custom CSS, visibility flags, and [multilingual](multilingual.md) settings/links

Excluded:

- Users, sessions, accounts, verifications, and API tokens (register a new admin account after importing)
- Runtime config (`wrangler.toml`, env vars), Code injection head/body HTML, and GitHub Sync / Telegram connections

Archive layout:

```
jant-site-snapshot.zip
├── meta.json                  // { format, version, dialect, jant, schema, site }
├── db.sql                     // full SQL, including favicon.ico base64
└── objects/<storage-key>/...  // media files, avatar, and icons
```

### Export a snapshot

```bash
# Auto-detected target (local D1 or Node)
npx jant site snapshot export --output ./jant-site-snapshot.zip

# Node runtime (SQLite or Postgres)
DATABASE_URL=postgres://... npx jant site snapshot export --node --output ./jant-site-snapshot.zip

# Remote Cloudflare D1
npx jant site snapshot export --remote --config ./wrangler.toml --output ./jant-site-snapshot.zip
```

### Skip media file download

When source and target share the same R2 or S3 bucket, pass `--skip-objects` to export only `meta.json` and `db.sql`:

```bash
npx jant site snapshot export --output ./jant-site-snapshot.zip --skip-objects
```

Every key referenced in `db.sql` must already exist in target storage, and you must pass `--allow-missing-objects` on import.

### Import a snapshot

Snapshot import requires `--replace`. It wipes and reloads content tables (`post`, `collection`, `smart_collection`, `nav_item`, `collection_directory_item`, `thread_collection`, `media`, `path_registry`) and snapshot settings while keeping auth tables intact.

Media uploads into the target's configured storage (for example, R2 → S3 or local disk). Import supports snapshot v2 and v1, refuses snapshots from a newer `@jant/core` version, and requires a matching database `dialect` (SQLite/D1 vs. Postgres—use `site export` / `site import` to switch dialects).

```bash
# Auto-detected target
npx jant site snapshot import --path ./jant-site-snapshot.zip --replace

# Remote Cloudflare D1
npx jant site snapshot import --remote --config ./wrangler.toml --path ./jant-site-snapshot.zip --replace
```

### Allow missing objects

Preflight verifies every `storage_key` and `poster_key` in `db.sql` against `objects/` and aborts if any are missing. Pass `--allow-missing-objects` when objects already live in shared target storage (missing keys are still printed to stderr):

```bash
npx jant site snapshot import \
  --path ./jant-site-snapshot.zip \
  --replace \
  --allow-missing-objects
```

## Database export (`db export`)

`db export` dumps raw SQL rows without schema or media—useful for inspection or supplemental SQL dumps, not a complete backup (see [Backups and recovery](backups.md) and [Node + Postgres](backups.md#node--postgres)):

```bash
# Auto-detected target
npx jant db export --output ./jant-export.sql

# Node runtime
DATABASE_URL=postgres://... npx jant db export --node --output ./jant-export.sql

# Remote Cloudflare D1
npx jant db export --remote --config ./wrangler.toml --output ./jant-remote.sql
```

## What's next

- [Backups and recovery](backups.md): complete backup and recovery plan
- [GitHub Sync](github-sync.md): continuous Markdown sync with GitHub
- [Automation and API](automation-and-api.md): scripting and agent integration
- [API Reference](API.md)
