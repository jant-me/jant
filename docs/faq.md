# FAQ

## General

### Is Jant open source?

Yes. The full source is on [GitHub](https://github.com/jant-me/jant). Hosted and self-hosted sites run the same code; there are no hosted-only features.

### Why the name Jant?

From _Jantelagen_ (the Law of Jante), a Nordic concept roughly meaning "do not think you are anything special." See [Introduction § About Jant](overview.md#about-jant).

### Is multi-author supported?

No. Multi-author publishing requires roles, review workflows, attribution, and notifications, which would push Jant toward a full CMS. If you need multi-author support, use WordPress or Ghost.

### Are comments supported?

Jant has no built-in comments. To add comments, embed a third-party widget such as giscus or Disqus through [Code injection](code-injection.md).

## Writing, feeds, and appearance

### Does Jant have standalone pages (like an About page)?

There is no separate page type. Set a Note titled `About` to **Hidden from Latest** so it stays off the homepage while remaining reachable at its direct URL. Jant generates the slug from the title (`/about` by default); to use another path, open the `Now · /…` control at the top right of the post and set **Custom link**. See [Writing and organizing § Make a standalone page](writing-and-organizing.md#make-a-standalone-page-about).

### How do I share a post only with people who have the link?

Set the post to **Unlisted** in **Publish settings**. Anyone with the URL can open it, and it does not appear on Latest, `/archive`, search, feeds, or the sitemap. See [Writing and organizing § Share a post by link](writing-and-organizing.md#share-a-post-by-link).

### How do I publish a post with a past date?

Open the `Now · /…` control at the top right of the post in the composer and set **Published on** to an earlier date. The post is ordered into the timeline at that date, which is useful when backfilling older writing. You can pick today or earlier; Jant does not schedule future posts. See [Writing and organizing § Publish settings](writing-and-organizing.md#publish-settings).

### How do I give a post a custom URL?

Before publishing, open the `Now · /…` control at the top right of the post and fill in **Custom link**. To change the URL of an already published post without breaking existing links, use **Settings → Advanced → Custom URLs** instead — it sets up a `301` redirect from the old address. See [Writing and organizing § Custom URLs](writing-and-organizing.md#custom-urls).

### Can deleted posts be recovered?

No. Deletion is permanent: the post row, its paths, and its attachment media are removed together (inline media embedded in the body is left untouched). Deleting a Thread root also removes the Thread's Collection memberships; deleting only a reply keeps the Thread's memberships intact. The UI asks for confirmation before deleting.

### Why does `/feed` default to Featured instead of Latest?

Jant separates publishing to the site from broadcasting to subscribers. Defaulting `/feed` to Featured lets you post short everyday notes without flooding subscriber feeds. To switch back to publishing everything to `/feed`, change **Settings → General → Feeds → Main RSS feed** to Latest. The three feeds (`/featured/feed`, `/latest/feed`, `/archive/feed`) each cover a distinct slice. See [Writing and organizing § Why the default feed is Featured](writing-and-organizing.md#why-the-default-feed-is-featured).

### Why doesn't a newly published post appear in RSS right away?

New posts and replies wait five minutes before entering Atom feeds. They appear on the site immediately; only feed delivery waits, giving you time to fix typos or unpublish before feed readers fetch them.

Feed caching and each reader's polling interval can add further delay. To adjust or disable the wait, change `RSS_PUBLISH_DELAY_SECONDS` in **Settings → Advanced → Config Editor** to an integer from `0` to `7200` (`0` disables the delay). See [Configuration § Feed defaults](configuration.md#feed-defaults-optional).

### Is multi-language supported?

Yes. **Settings → Language** contains three independent controls:

- **Content language**: the site's default publishing language, used for `<html lang>` and feed `<language>` metadata.
- **Multilingual content**: when enabled, each language gets its own URL prefix, homepage, archive, and feed, plus a header switcher and linked translations between posts. See [Multilingual content](multilingual.md).
- **Dashboard language**: the language of your admin interface (English, Simplified Chinese, and Traditional Chinese; other values fall back to English).

### Can I customize the theme or appearance?

Jant provides three layers of customization: built-in color themes, built-in type styles, and Custom CSS. Custom CSS overrides CSS variables directly with no theme fork or restart. See [Theming](theming.md) for the variable reference.

### Is there a media upload size limit?

Non-image files default to 1024 MB and can be adjusted with `UPLOAD_MAX_FILE_SIZE_MB`. See [Configuration § Upload size limits](configuration.md#upload-size-limits-optional).

## Hosting, deployment, and upgrades

### Self-hosted or hosted — which should I choose?

| Your situation                                     | Pick                                        |
| -------------------------------------------------- | ------------------------------------------- |
| Want near-zero cost and don't mind a short setup   | [Cloudflare self-hosting](deployment.md)    |
| Already run your own server with Docker experience | [Docker self-hosting](deployment-docker.md) |
| Prefer not to manage deployment or infrastructure  | [Hosted Jant](hosted.md)                    |

All three run the same code. Moving between hosted and self-hosted in either direction uses [Export and import](export-and-import.md).

### Cloudflare or Docker — which should I choose?

Both run the same code. Cloudflare fits personal sites that want minimal maintenance on the free tier. Docker fits users who already run a server, want Postgres, or prefer local disk storage. If neither is familiar, pick Cloudflare. See [Deploy to Cloudflare](deployment.md) and [Docker self-hosting](deployment-docker.md).

### Is the Cloudflare free tier really enough?

For a typical personal blog, yes. Cloudflare Workers' free tier includes 100,000 requests per day, and R2 includes 10 GB of storage and 1 million Class A operations per month. Make sure you configure `R2_PUBLIC_URL`; without it, every image request passes through the Worker and uses the free quota much faster. See [Deploy to Cloudflare § Before going live](deployment.md#before-going-live).

### SQLite or Postgres — which should I choose (Docker deployment)?

For a single server, SQLite is sufficient and keeps backups to a single file. If you already run Postgres infrastructure, use Postgres. Switch between them via the scheme of `DATABASE_URL` (`file:` or `postgres:`). See [Configuration § Node and Docker](configuration.md#node-and-docker).

### How do I set up a custom domain?

- **Hosted**: Dashboard → select your site → **Domains** → Add, then follow the DNS instructions. TLS certificates are provisioned and renewed automatically.
- **Cloudflare self-hosting**: Workers & Pages → your Worker → Settings → Domains & Routes → Add. See [Deploy to Cloudflare § Bind a custom domain](deployment.md#1-bind-a-custom-domain).
- **Docker self-hosting**: point your reverse proxy at the container.

### Can I host under a subpath (e.g., `example.com/blog`)?

Yes. Set `SITE_PATH_PREFIX=/blog`. On Cloudflare, also route `yourdomain.com/blog*` to the Worker under Workers Routes. See [Deploy to Cloudflare § Deploying under a subpath](deployment.md#deploying-under-a-subpath).

### Why is hosted priced at $10.46/year?

$10.46 is Cloudflare's annual `.com` domain registration and renewal price. The price sits in a sweet spot: low enough to renew for years without thinking twice, while covering the infrastructure costs so the hosted service stays sustainable.

### What if the hosted plan's 10 GB of media storage isn't enough?

Email [support@jant.me](mailto:support@jant.me) to arrange additional storage.

### How do I upgrade to a new version?

- **Hosted**: upgraded automatically.
- **Cloudflare**: run `npm install @jant/core@latest && npm run deploy` (migrations run during deploy).
- **Docker**: run `docker compose pull && docker compose up -d` (migrations run before the app starts).

Back up before upgrading. See [Upgrading](upgrading.md) for deployment-specific steps and 0.x migration notes.

### Will upgrading within 1.x break anything?

Everything promised in [Compatibility](compatibility.md) stays compatible across all 1.x releases. Breaking changes to the second compatibility tier wait for 2.0 and include upgrade notes. See [Upgrading](upgrading.md).

## Data, migration, sync, and automation

### Can I take my content with me?

Yes, in two ways:

- [`site export`](export-and-import.md#site-export-site-export) — exports your site as a standard Hugo directory or ZIP that you can preview locally with `hugo serve`.
- [GitHub sync](github-sync.md) — continuously syncs posts as Markdown into your own Git repository, which is also a complete Hugo site.

### Can I migrate between hosted and self-hosted?

Yes, in both directions. Use `site export` → `site import`: export the source site to a ZIP, then import it into an empty target site. Both commands run over the HTTP API, work on hosted and self-hosted sites, and preserve slugs and URLs. See [Export and import](export-and-import.md).

Do not use `site snapshot` for hosted migrations. Snapshots require direct database and object-storage access, which hosted does not expose; use snapshots only when both ends are self-hosted and you want to preserve internal IDs and storage keys.

### How do I move my old blog into Jant (WordPress, Tumblr, etc.)?

Jant does not ship a fixed importer because every platform exports differently. Once your Jant site is running, send this prompt to an AI assistant that can run local commands (such as Claude Code or Codex):

```text
Read https://jant.me/skill.md and help me move my old blog to my Jant site.
```

The assistant walks through exporting the old blog, requesting an API token, and importing posts and media. See [Export and import § Coming from another blog or CMS](export-and-import.md#coming-from-another-blog-or-cms).

### Can I migrate back to WordPress or Ghost?

There is no built-in exporter for WordPress or Ghost, but `site export` outputs standard Markdown with YAML front matter, which an AI assistant or short script can convert to WordPress WXR or Ghost JSON.

### I deleted a file on GitHub — why isn't it deleted in Jant?

File deletions on GitHub are ignored by design to prevent accidental data loss. Delete posts from the Jant UI; the next sync removes the corresponding bundle from the repository. See [GitHub sync § Editing on GitHub](github-sync.md#editing-on-github).

### Can I create a new post by adding a `.md` file on GitHub?

No. The GitHub → Jant direction only updates existing posts matched by `slug` in front matter. Creating and deleting posts goes through the Jant UI or API.

### Can AI agents publish posts?

Yes. Jant supports three entry points:

- **HTTP JSON API**: the default (`POST /api/posts` with a Bearer token) for scripts, scheduled jobs, and integrations.
- **MCP** (`/api/mcp`): for clients that speak the MCP tool-calling protocol, authenticated via OAuth 2.1 or a Bearer token.
- **Agent skill** (`skill.md`): give any AI assistant [`https://jant.me/skill.md`](https://jant.me/skill.md), or your site's own `/skill.md` for a site-bound automation guide.

Projects created with `create-jant` include `AGENTS.md` and `examples/agent-content-automation/`. See [Automation and API](automation-and-api.md). With [GitHub sync](github-sync.md) enabled, coding agents can also edit existing posts directly as Markdown in Git.

## Security, recovery, and support

### I forgot my password. How do I get back in?

On a self-hosted site, run `jant reset-password` against the site's database. It prints a one-time path such as `/reset?token=…`; open it on your site within 15 minutes to set a new password.

- Cloudflare (in your project directory): `npx jant reset-password --remote` (omitting `--remote` targets the local development database).
- Docker (next to `compose.yml`): `docker compose exec jant jant reset-password`.

See [Command line](cli.md) for all options.

### What happens if I change `AUTH_SECRET`?

Every active session is invalidated immediately and all signed-in sessions must sign in again. Do not rotate `AUTH_SECRET` in production unless you suspect a leak. Generate a replacement with `openssl rand -base64 32`.

### Where can I send feedback or get support?

- [GitHub Issues](https://github.com/jant-me/jant/issues) — bug reports and feature requests
- Email [support@jant.me](mailto:support@jant.me) — hosted account questions
- Jant WeChat author group (Chinese) — QR code on the [contact page](https://jant.me/contact)

## What's next

- [Introduction](overview.md) — what Jant does and how it is organized
- [Getting started](getting-started.md) — choose a deployment path
- [Writing and organizing](writing-and-organizing.md) — start publishing after setup
