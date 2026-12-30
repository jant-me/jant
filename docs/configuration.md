# Configuration

Jant configuration comes from two places:

- **Environment variables**: infrastructure, storage, and runtime defaults
- **Settings page**: site name, appearance, time zone, and other options changed online

Most single-site installations only need one variable: `AUTH_SECRET`. Everything else is optional.

## Environment variables

Where to set them:

- `wrangler.toml` for non-sensitive Cloudflare values
- `.dev.vars` for local Cloudflare secrets
- `.env` or process environment variables for Node and Docker

Jant validates environment variables at startup. Boolean flags accept `true` or `false` (case-insensitive), numeric variables must be whole numbers within their allowed range, and enum variables must match an allowed value. Any invalid value prevents the site from serving: Node and Docker exit listing each invalid variable, and Cloudflare returns a diagnostic page listing them on every request (including `/readyz`).

### Required

Every runtime requires this variable:

| Variable      | Description                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET` | Secret used by better-auth to sign session cookies. At least 32 characters. Do not commit to version control. |

- Cloudflare local development: place in `.dev.vars`
- Cloudflare production: set as a Worker secret with `npx wrangler secret put AUTH_SECRET`
- Node and Docker: place in `.env` or process environment variables

### Public URL and subpath

Most deployments do not need either variable. By default, Jant derives the origin from the request host and serves at the root path.

| Variable           | Description                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `SITE_ORIGIN`      | Fixed public origin, e.g. `https://example.com`. Used for absolute URLs in RSS, sitemaps, exports, and auth callbacks. |
| `SITE_PATH_PREFIX` | Public path prefix, e.g. `/blog`. Applies to all routes and static asset paths.                                        |

Set these only when:

- **The site sits behind a reverse proxy that does not forward `Host` accurately**: set `SITE_ORIGIN=https://example.com`
- **The site is mounted under a subpath** (e.g. `example.com/blog`): set `SITE_PATH_PREFIX=/blog`
- **You want to pin the canonical domain explicitly**

### Node and Docker

Under Node and Docker, Jant selects the database driver from the `DATABASE_URL` scheme:

- `file:` uses SQLite
- `postgres:` or `postgresql:` uses Postgres

Minimal SQLite example:

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=file:./data/jant.sqlite
```

Minimal Postgres example:

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DBNAME
```

Common Node and Docker variables:

| Variable             | Default                                               | Description                                                                                   |
| -------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `DATA_DIR`           | `./data`, or the directory of a SQLite `DATABASE_URL` | Base directory for default SQLite and local media paths                                       |
| `LOCAL_STORAGE_PATH` | `<DATA_DIR>/media`                                    | Override the local media directory                                                            |
| `LOCAL_PUBLIC_URL`   | unset                                                 | Public base URL when media is served outside Jant; leave unset to serve via Jant's `/media/*` |
| `HOST`               | `127.0.0.1` on bare Node                              | Bind address for `jant start`                                                                 |
| `PORT`               | `3000`                                                | Bind port for `jant start`                                                                    |
| `TRUST_PROXY`        | `false`                                               | Trust forwarded headers from a reverse proxy for the site address and client IP               |

The official Docker image defaults `DATA_DIR` to `/var/lib/jant`, and Docker Compose setups typically set `TRUST_PROXY=true`.

### Feed defaults (optional)

| Variable                    | Default    | Description                                                     |
| --------------------------- | ---------- | --------------------------------------------------------------- |
| `MAIN_RSS_FEED`             | `featured` | Controls what `/feed` returns: `featured` or `latest`           |
| `RSS_FEEDS_ENABLED`         | `true`     | Publishes site, archive, and Collection Atom feeds              |
| `RSS_PUBLISH_DELAY_SECONDS` | `300`      | Wait before published posts and replies enter Jant's Atom feeds |

`MAIN_RSS_FEED` defaults to `featured` so short everyday notes stay on the site without automatically going out to the default subscriber feed.

`RSS_PUBLISH_DELAY_SECONDS` affects only Jant's dynamic Atom feeds — posts appear on the site immediately. The delay gives you a short window to fix typos or unpublish before feed readers fetch new content. It accepts an integer from `0` to `7200` seconds (`0` disables the delay) and can also be changed at runtime in Config Editor; resetting a runtime override falls back to the environment variable. Feed response caching may make the observed delay slightly longer than the configured minimum.

Setting `RSS_FEEDS_ENABLED=false` makes canonical and legacy feed URLs return `404` and hides built-in feed discovery links and navigation items. A cached response in the Worker edge cache may remain visible for up to 60 seconds.

### Jant Discover (optional)

| Variable            | Default                                     | Description                                                               |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `DISCOVER`          | `off`                                       | Default directory setting for sites on this deployment: `latest` or `off` |
| `DISCOVER_PING_URL` | Your control plane, or Jant's own directory | Directory endpoint notified on opt-in; set empty to disable pings         |

Jant Discover is a public directory of Jant blogs. Every Atom feed declares whether the site participates, and directories list only sites with that declaration — sites where Discover was never turned on stay out of all directories.

`DISCOVER` sets the deployment default, not a hard override. A site's own Site visibility setting takes precedence, as does `NOINDEX=true` while Site visibility is unset. Leave `DISCOVER` at its default when self-hosting a single blog; set `DISCOVER=latest` only when running a multi-site deployment whose sites should be listed unless an author opts out. Sites with `RSS_FEEDS_ENABLED=false` always resolve to `off` because they have no feed.

`DISCOVER_PING_URL` sets which directory receives opt-in announcements. Left unset, a deployment with a control plane notifies that control plane, and standalone deployments notify Jant's directory. Set it to a custom URL or an empty string to send no pings. Each ping is a single request carrying the site's feed address, sent when a site opts in, re-opts in, or when the author clicks **Announce my site**; results are logged and shown under Site visibility settings.

See [Feeds § Discover](feeds.md#discover) for the feed declaration format.

### Public API access (optional)

| Variable             | Default | Description                                                    |
| -------------------- | ------- | -------------------------------------------------------------- |
| `PUBLIC_API_ENABLED` | `true`  | Allows published content to be read without a session or token |

When set to `false`, `/api/public/*` returns `404` to every caller; authenticated clients can use `/api/posts` and other authenticated endpoints instead. Public HTML pages, Markdown views (`Accept: text/markdown` and `/{path}.md`), `/llms.txt`, and `/search` remain available.

### Cross-origin API access (optional)

| Variable       | Default | Description                                                     |
| -------------- | ------- | --------------------------------------------------------------- |
| `CORS_ORIGINS` | `*`     | Origins allowed to call the API from a browser, comma-separated |

`*` allows any origin. A comma-separated list such as `https://a.example,chrome-extension://<id>` restricts cross-origin requests to those origins, and an empty value disables cross-origin access. Endpoints that require a session or API token still enforce authentication.

### Rate limits (optional)

| Variable                    | Default | Description                                                        |
| --------------------------- | ------- | ------------------------------------------------------------------ |
| `RATE_LIMIT_SEARCH_PER_MIN` | `30`    | Searches a signed-out reader can make per minute (`0` disables it) |
| `RATE_LIMIT_ENABLED`        | `true`  | Set to `false` to disable all rate limits (search, sign-in, setup) |

The search limit applies to `/search` and `/api/public/search`; the signed-in author and authenticated `/api/search` are not limited. Requests over the limit receive `429` with a `Retry-After` header.

### Wander and related posts (optional)

| Variable             | Default                                                        | Description                                                                    |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `EMBEDDING_BASE_URL` | —                                                              | Base URL for an OpenAI-compatible embeddings endpoint (`/embeddings` appended) |
| `EMBEDDING_API_KEY`  | —                                                              | Bearer token for the embeddings endpoint (optional for local providers)        |
| `EMBEDDING_MODEL`    | `text-embedding-3-small` (HTTP) or `@cf/baai/bge-m3` (Workers) | Embedding model identifier                                                     |

Wander connects posts by meaning on `/wander` and shows up to three related posts below single posts. Configure either an OpenAI-compatible endpoint via `EMBEDDING_BASE_URL` (OpenAI, OpenRouter, Ollama, or any compatible provider) or a Cloudflare Workers AI `[ai]` binding in `wrangler.toml`. When both are present, `EMBEDDING_BASE_URL` takes precedence. With neither configured, Wander stays off. Site-level visibility (`Off`, `Only me`, or `Everyone`), related posts, and archive indexing are managed under **Settings → Wander**.

Sign-in allows 20 attempts per client IP and 10 per account within 10 minutes; setup allows 20 submissions per client IP. On Cloudflare, the client IP comes from the edge request header; on Node, it uses the socket address, or the last address in `X-Forwarded-For` when `TRUST_PROXY=true`.

### Pagination (optional)

| Variable            | Default              | Description                              |
| ------------------- | -------------------- | ---------------------------------------- |
| `PAGE_SIZE`         | `25`                 | Default page size for timelines and APIs |
| `SEARCH_PAGE_SIZE`  | inherits `PAGE_SIZE` | Override search pagination only          |
| `ARCHIVE_PAGE_SIZE` | inherits `PAGE_SIZE` | Override archive pagination only         |

Set `SEARCH_PAGE_SIZE` or `ARCHIVE_PAGE_SIZE` only when search or archive needs a different page size from the rest of the site. All three accept integers from `1` to `100` and can be changed at runtime in Config Editor; the environment variables remain the fallback values.

### Archive layout (optional)

| Variable                 | Default | Description                                    |
| ------------------------ | ------- | ---------------------------------------------- |
| `ARCHIVE_DEFAULT_LAYOUT` | `list`  | Layout `/archive` opens with: `list` or `grid` |

`list` shows full posts matching Latest and Featured; `grid` shows the tile layout. Readers can switch layouts on the page, and links containing `?layout=` always honor their query parameter.

The older `?view=grid` parameter still works: `/archive` redirects it to `?layout=`, and saved custom archive URLs read both spellings.

### Default appearance (optional)

| Variable             | Default   | Description                                    |
| -------------------- | --------- | ---------------------------------------------- |
| `DEFAULT_THEME`      | `tufte`   | Color theme for a site that has not picked one |
| `DEFAULT_FONT_THEME` | `classic` | Font theme for a site that has not picked one  |

Any theme selected in **Settings → Appearance** takes precedence.

- Color themes: `tufte`, `linen`, `frost`, `cotton`, `bone`, `parchment`, `dune`, `ink`, `slate`, `sage`, `clay`, `ember`, `paper`, `snow`, `espresso`
- Font themes: `classic`, `tufte`, `system-sans`, `humanist-sans`, `modern-editorial`, `literary`, `geometric`

### Storage

Default and supported storage drivers depend on the runtime:

| Runtime            | Default | Supported drivers |
| ------------------ | ------- | ----------------- |
| Cloudflare Workers | `r2`    | `r2`, `s3`        |
| Node and Docker    | `local` | `local`, `s3`     |

Node does not support `r2`, and Cloudflare Workers does not support `local`.

Switch drivers with `STORAGE_DRIVER` (for example, `STORAGE_DRIVER=s3`). When unset, Jant uses the runtime default. On Node and Docker, `local` is fastest to set up, while `s3` is generally better for long-term production use.

#### Local storage (fastest start for Node / Docker)

Local storage works with no extra configuration and suits local testing or simple single-server setups.

Defaults:

- `DATA_DIR=./data`
- `LOCAL_STORAGE_PATH=<DATA_DIR>/media`

To store media files elsewhere:

```env
LOCAL_STORAGE_PATH=/absolute/path/to/jant-media
```

Set `LOCAL_PUBLIC_URL` only if an external web server serves those files directly.

#### R2 (default)

Cloudflare Workers uses R2 by default, configured via the `[[r2_buckets]]` binding in `wrangler.toml`.

| Variable        | Description                           |
| --------------- | ------------------------------------- |
| `R2_PUBLIC_URL` | Public URL that serves media directly |

Setting `R2_PUBLIC_URL` is strongly recommended. Without it, media still loads, but every file request is proxied through the Worker.

```toml
[vars]
R2_PUBLIC_URL = "https://media.yourdomain.com"
```

#### S3-compatible storage

Use S3-compatible storage for long-term Node/Docker deployments, a shared backend across Cloudflare and Node, services like AWS S3 / Backblaze B2 / MinIO / DigitalOcean Spaces, or presigned browser direct uploads.

| Variable               | Description                                |
| ---------------------- | ------------------------------------------ |
| `STORAGE_DRIVER`       | Set to `s3`                                |
| `S3_ENDPOINT`          | S3 API endpoint                            |
| `S3_BUCKET`            | Bucket name                                |
| `S3_REGION`            | Bucket region (default: `auto`)            |
| `S3_PUBLIC_URL`        | Public URL where uploaded files are served |
| `S3_ACCESS_KEY_ID`     | Access key (keep secret)                   |
| `S3_SECRET_ACCESS_KEY` | Secret key (keep secret)                   |

Example:

```toml
[vars]
STORAGE_DRIVER = "s3"
S3_ENDPOINT = "https://s3.us-east-1.amazonaws.com"
S3_BUCKET = "my-bucket"
S3_REGION = "us-east-1"
S3_PUBLIC_URL = "https://cdn.example.com"
```

Store `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in secrets storage; never commit them to version control.

### CORS for browser direct uploads

When using `STORAGE_DRIVER=s3`, configure bucket CORS to allow uploads from your site's origin:

```json
[
  {
    "AllowedOrigins": ["https://your-site.example"],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": [
      "Content-Type",
      "Content-Disposition",
      "Cache-Control",
      "x-amz-checksum-sha256"
    ],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

If you upload from multiple origins, list each one explicitly.

### Image transformations (optional)

| Variable              | Description                                   |
| --------------------- | --------------------------------------------- |
| `IMAGE_TRANSFORM_URL` | Base URL for the image transformation service |

For Cloudflare Image Transformations, point this at the domain serving your images followed by `/cdn-cgi/image`:

```toml
[vars]
R2_PUBLIC_URL = "https://media.yourdomain.com"
IMAGE_TRANSFORM_URL = "https://media.yourdomain.com/cdn-cgi/image"
```

When images are proxied through your site domain:

```toml
[vars]
IMAGE_TRANSFORM_URL = "https://yourdomain.com/cdn-cgi/image"
```

With Cloudflare Image Transformations set up, HEIC photos uploaded through the API or MCP are converted to JPEG. Without it, or once the monthly free quota is used up, they are stored as files to download. On Cloudflare Workers, the conversion also needs `R2_PUBLIC_URL` or `S3_PUBLIC_URL`. Photos added in the editor are converted in the browser and don't need this setting. See [Uploads](API.md#uploads).

### Static asset CDN (optional)

| Variable         | Description                                                    |
| ---------------- | -------------------------------------------------------------- |
| `ASSET_BASE_URL` | Absolute URL serving built JS/CSS assets (e.g. a separate CDN) |

By default, Jant serves bundled assets from the site's own origin under `/_assets/`. Set `ASSET_BASE_URL` only when hosting those assets on a separate domain:

```toml
[vars]
ASSET_BASE_URL = "https://cdn.yourdomain.com"
```

**The CDN must allow cross-origin requests.** Jant loads its client bundle as ES modules (`<script type="module">`), and browsers enforce CORS on cross-origin module scripts. Without `Access-Control-Allow-Origin`, the browser blocks the bundle and the site will not initialize.

Choose one of two header policies:

**Option A — allow any origin (simplest):**

```text
Access-Control-Allow-Origin: *
```

Bundle files are content-hashed and publicly cacheable, so `*` is safe and lets the CDN serve one cached copy to every visitor.

**Option B — restrict to your site origin:**

```text
Access-Control-Allow-Origin: https://yourdomain.com
Vary: Origin
```

Use this when one CDN serves multiple sites that should stay isolated. `Vary: Origin` is required so the CDN does not cache one origin's header for another caller; if your CDN does not support varying by `Origin`, use Option A.

Same-origin deployments (with `ASSET_BASE_URL` unset) need no CORS setup.

#### Cloudflare R2 / S3 (JSON CORS rules)

For a public bucket (R2 public bucket, or S3 + CloudFront):

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

Or restricted to one origin:

```json
[
  {
    "AllowedOrigins": ["https://yourdomain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

- R2: Dashboard → your bucket → Settings → CORS policy → paste JSON
- S3: AWS Console → bucket → Permissions → Cross-origin resource sharing (CORS), or `aws s3api put-bucket-cors`

#### Caddy / nginx (reverse-proxied CDN)

```caddy
# Caddy
header /_assets/* Access-Control-Allow-Origin "*"
```

```nginx
# nginx
location /_assets/ {
    add_header Access-Control-Allow-Origin "*" always;
}
```

### Slug (optional)

| Variable         | Default | Description                                                            |
| ---------------- | ------- | ---------------------------------------------------------------------- |
| `SLUG_ID_LENGTH` | `5`     | Length of auto-generated random slugs for untitled posts (`3` to `32`) |

### Stats (optional)

| Variable            | Default | Description                                                                                                                  |
| ------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `STATS_DAILY_LIMIT` | `20000` | Daily view count cap before counting pauses until the next day (`0` disables the limit, which is the default on Node/Docker) |

The default cap keeps busy days within Cloudflare's free-tier D1 write quota. See [Stats](stats.md).

### Upload size limits (optional)

| Variable                  | Default | Description                             |
| ------------------------- | ------- | --------------------------------------- |
| `UPLOAD_MAX_FILE_SIZE_MB` | `1024`  | Maximum size for non-image uploads (MB) |

Images have separate, lower limits; this setting mainly applies to video, audio, and PDF uploads.

### Content summaries and RSS limits (optional)

| Variable                 | Default | Description                                    |
| ------------------------ | ------- | ---------------------------------------------- |
| `SUMMARY_MAX_PARAGRAPHS` | `5`     | Maximum paragraphs in auto-generated summaries |
| `SUMMARY_MAX_CHARS`      | `500`   | Maximum characters in auto-generated summaries |
| `RSS_FEED_LIMIT`         | `50`    | Maximum number of posts included in RSS feeds  |

All three can also be changed at runtime in Config Editor. Allowed ranges: paragraphs `1–50`, summary characters `1–1500`, RSS items `1–200`. Resetting a runtime override restores the environment variable value.

### Telegram bot (optional)

Publish Notes by messaging a Telegram bot. After connecting an account under **Settings → Telegram**, text messages sent to the bot are published as Notes.

| Variable                  | Default | Description                                                               |
| ------------------------- | ------- | ------------------------------------------------------------------------- |
| `TELEGRAM_BOT_TOKENS`     | _none_  | Comma-separated `<bot_id>:<secret>` tokens for a managed bot pool         |
| `TELEGRAM_WEBHOOK_SECRET` | _none_  | Shared `secret_token` used when registering webhooks for bots in the pool |

Leave both unset to bring your own bot: **Settings → Telegram** displays a bot token field and registers the webhook automatically when you save.

Set them to run a managed bot pool (for hosted deployments or a self-hosted setup with fixed bots): the token field is hidden and users connect with a binding code. The first token is the primary bot; additional tokens allow one Telegram account to connect to multiple sites.

In hosted mode (`HOSTED_CONTROL_PLANE_BASE_URL` set), the Node server registers pool webhooks on startup against the control-plane host. Registration is idempotent and only updates bots that are newly added or out of sync.

On Cloudflare Workers or when registering against a custom URL, run:

```sh
jant telegram register-webhooks --url https://your-site.example
```

### Maintenance commands (optional)

| Variable               | Default | Description                                                  |
| ---------------------- | ------- | ------------------------------------------------------------ |
| `INTERNAL_ADMIN_TOKEN` | unset   | Token accepted by maintenance commands and `/api/internal/*` |

`jant search reindex`, `jant posts rebuild-html`, and `jant uploads cleanup` authenticate with this token (see [Command line § Maintenance](cli.md#maintenance)). When unset, `/api/internal/*` returns `404`. Use a long random string and keep it out of version control.

### GitHub App (optional)

`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and `GITHUB_APP_WEBHOOK_SECRET` configure GitHub Sync with your own GitHub App instead of a personal access token. See [GitHub Sync](github-sync.md).

### Hosted service

`SITE_RESOLUTION_MODE` and the `HOSTED_CONTROL_PLANE_*` variables configure multi-site hosted deployments. Leave them unset on self-hosted sites. These variables may change in any release; see [Compatibility](compatibility.md).

## Settings page options

These options can be changed in Jant's Settings pages after setup. Each can also be seeded from an environment variable of the same name; values saved in Settings take precedence over environment variables. During initial setup, the site language defaults to `SITE_LANGUAGE`, and the time zone defaults to the browser's time zone only when `TIME_ZONE` is unset.

| Setting                      | What it does                                     |
| ---------------------------- | ------------------------------------------------ |
| `SITE_NAME`                  | Site display name                                |
| `SITE_DESCRIPTION`           | Meta description and feed description            |
| `SITE_LANGUAGE`              | Primary language code                            |
| `DASHBOARD_LANGUAGE`         | Private dashboard language                       |
| `TIME_ZONE`                  | Display time zone, e.g. `UTC` or `Asia/Shanghai` |
| `MAIN_RSS_FEED`              | What `/feed` returns                             |
| `ARCHIVE_DEFAULT_LAYOUT`     | Layout `/archive` opens with                     |
| `PAGE_SIZE`                  | Default items per page (`1–100`)                 |
| `SEARCH_PAGE_SIZE`           | Search results per page (`1–100`)                |
| `ARCHIVE_PAGE_SIZE`          | Archive posts per page (`1–100`)                 |
| `SUMMARY_MAX_PARAGRAPHS`     | Summary paragraph limit (`1–50`)                 |
| `SUMMARY_MAX_CHARS`          | Summary character limit (`1–1500`)               |
| `RSS_FEED_LIMIT`             | Posts included in each RSS feed (`1–200`)        |
| `RSS_PUBLISH_DELAY_SECONDS`  | Feed publication delay in seconds (`0–7200`)     |
| `SITE_FOOTER`                | Custom footer text                               |
| `SHOW_JANT_BRANDING_ON_HOME` | Show or hide Jant branding on the home page      |
| `NOINDEX`                    | Ask search engines not to index the site         |
| `PUBLIC_API_ENABLED`         | Allow JSON reads without a session or API token  |
| `RSS_FEEDS_ENABLED`          | Publish Atom feeds and built-in feed links       |
| `DISCOVER`                   | Whether the site appears in Jant Discover        |
| `STATS_ENABLED`              | Count page views; turning off deletes all counts |

Multilingual sites also store `ADDITIONAL_LANGUAGES` and `MULTILINGUAL_ENABLED`. Manage both through **Settings → Language** rather than setting them manually, so they stay consistent with post language tags (see [Multilingual content](multilingual.md)).

Color theme, font theme, custom CSS, avatar, and other visual options are also configured under Settings.

### Config Editor

Open **Settings → Advanced → Config Editor** (`/settings/config`) to search and edit runtime-safe settings in one place. Booleans and enums save immediately; text and number fields save on `Enter` or blur (`Escape` reverts to the last saved value). Content language and time zone use the same validated option lists as General settings. Click **Reset to default** to clear a database override and fall back to the environment variable or built-in default (shown on hover/focus on desktop, always visible on touch devices).

Settings that need multi-line editing, previews, file uploads, or multi-step flows — such as `SITE_NAME`, `SITE_DESCRIPTION`, `SITE_FOOTER`, appearance controls, custom code, GitHub Sync, and Telegram — appear in search as read-only status rows that link directly to their dedicated Settings pages. Simple appearance options (theme, font theme, theme mode, header-avatar visibility) can also be reset directly from Config Editor. Only allowlisted runtime settings appear here; deployment infrastructure, credentials, integration tokens, custom code, and internal state are never exposed.

## Reserved paths

These top-level paths are reserved. No post, Collection, or custom URL can use any of them as its first segment (case-insensitive): `archive/2024` and `Archive` are reserved, while `archives` is allowed.

```text
featured, latest, signin, signout, setup, settings, dash, api, feed, search,
subscribe, archive, wander, media, pages, reset, collections, compose, preview,
new, static, assets, _assets, healthz, readyz, skill.md, robots.txt,
manifest.webmanifest, favicon.ico, apple-touch-icon.png, sites
```

`sitemap.xml` and `sitemap-*.xml` are also reserved. Because content addresses never start with `_` or `.`, any first segment beginning with `_` or `.` (including `/.well-known/`) belongs to Jant. When [multilingual content](multilingual.md) is enabled, each additional language prefix (such as `ja`) is reserved as well.

## Config files

### wrangler.toml

Store non-sensitive Cloudflare configuration in `wrangler.toml`:

```toml
name = "my-jant-site"
main = "index.js"

[vars]
SITE_ORIGIN = "https://myblog.com"
# SITE_PATH_PREFIX = "/blog"
# R2_PUBLIC_URL = "https://media.myblog.com"
# IMAGE_TRANSFORM_URL = "https://media.myblog.com/cdn-cgi/image"

[[d1_databases]]
binding = "DB"
database_name = "my-jant-site-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

[[r2_buckets]]
binding = "R2"
bucket_name = "my-jant-site-media"
```

### .env (Node and Docker)

For Node and Docker, put variables in `.env` or inject them through your process manager:

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=file:./data/jant.sqlite
# SITE_PATH_PREFIX=/blog
# TRUST_PROXY=true
```

`jant start` and other `jant` commands load `.env` from the current directory, with existing process environment variables taking precedence. Docker Compose passes the file via `env_file`.

| Variable        | Default | Description                                                                          |
| --------------- | ------- | ------------------------------------------------------------------------------------ |
| `JANT_ENV_FILE` | `.env`  | Path to load instead of `.env`, relative to the current directory (empty loads none) |

Template: [`.env.example`](https://github.com/jant-me/jant/blob/main/.env.example).

### .dev.vars (local development)

Store local Cloudflare secrets in `.dev.vars`:

```env
AUTH_SECRET=your-32-plus-character-secret
DEV_API_TOKEN=local-debug-token
DEMO_EMAIL=debug@jant.test
DEMO_PASSWORD=jant-dev-debug-login
DEMO_MODE=false
```

`DEV_API_TOKEN`, `DEMO_EMAIL`, and `DEMO_PASSWORD` are local debugging helpers and are not used in production. These variables and `DEMO_MODE` can change in any release.

### Demo Mode

Enable `DEMO_MODE=true` only on a publicly shared demo instance.

Effects:

- Forces `noindex` on
- Disables account deletion, password changes, and certain account-management actions
- Setting `DEMO_EMAIL` or `DEMO_PASSWORD` alone does not enable demo mode

### Production secrets

On Cloudflare Workers, set production secrets through Wrangler or the Cloudflare Dashboard:

```bash
openssl rand -base64 32
npx wrangler secret put AUTH_SECRET
```

## What's next

- [Writing and organizing](writing-and-organizing.md) — start publishing content
- [Theming](theming.md) — customize colors, fonts, and CSS
- [Backups and recovery](backups.md) — set up regular backups
