# Upgrading

## Before upgrading

Back up your database and media first (see [Backups and recovery](backups.md)). If upgrading from a 0.x release, review [Upgrading from 0.x](#upgrading-from-0x) before deploying.

## Upgrade with an AI assistant

This page is also served as raw Markdown at `https://jant.me/docs/upgrading.md`. If you use an AI coding tool that can run commands (such as Claude Code or Codex), open your site directory and send:

```text
Read https://jant.me/docs/upgrading.md and help me upgrade this Jant site to the latest version. Check which deployment method and current version I am on first, remind me to back up, handle any 0.x migration steps if needed, and confirm before deploying.
```

## Upgrade steps

### Cloudflare

```bash
npm install @jant/core@latest
```

Commit `package.json` and the lockfile, then push to `main` or run `npm run deploy`.

### Docker Compose

```bash
docker compose pull
docker compose up -d
```

### Docker (without Compose)

Pull the new image, run migrations, then recreate the app container from the new image:

```bash
docker pull owenyoung/jant:1
docker run --rm -e AUTH_SECRET=<auth-secret> -v "$(pwd)/data:/var/lib/jant" owenyoung/jant:1 jant migrate
```

### Node

Install the new `@jant/core`, run `jant migrate`, then restart `jant start`.

### Hosted Jant

Hosted sites upgrade automatically.

## Upgrading from 0.x

### All deployments

Check these environment variables:

- Boolean flags such as `NOINDEX` require `true` or `false` (not `1` or `yes`).
- `RATE_LIMIT_DISABLED=true` is now `RATE_LIMIT_ENABLED=false`.
- `SITE_ORIGIN` accepts only an origin (such as `https://example.com`); move any subpath to `SITE_PATH_PREFIX`.
- An empty `CORS_ORIGINS` disables cross-origin access; remove the line to allow all origins.

If your site previously used Discover in Featured-only mode, upgrading disables Discover; re-enable **Allow Jant Discover to list my site** under **Settings → General** if you want to remain listed.

Any existing post at `/subscribe` is superseded by the built-in Subscribe page.

### Cloudflare sites

In the same commit as the `@jant/core` upgrade, replace the deploy workflow and `AGENTS.md`:

```bash
curl -fsSL -o .github/workflows/deploy.yml https://raw.githubusercontent.com/jant-me/jant-starter/main/.github/workflows/deploy.yml
curl -fsSL -o AGENTS.md https://raw.githubusercontent.com/jant-me/jant-starter/main/AGENTS.md
rm -rf .agents/skills .claude/skills
```

For pnpm or Yarn projects, copy the matching workflow from a freshly scaffolded project using the same package manager.

Add `keep_vars = true` near the top of `wrangler.toml` (before the first `[section]`), then confirm your Cloudflare dashboard variables are still intact.

### Docker and Node

- Without Compose behind a reverse proxy, set `TRUST_PROXY=true`.
- Rename `.env.node` to `.env`.

### Custom CSS

| Before                | Now                       |
| --------------------- | ------------------------- |
| `--site-elevated-bg`  | `--site-page-bg`          |
| `--site-nav-hover-bg` | `--site-subtle-bg`        |
| `--search-mark-*`     | `--site-search-mark-*`    |
| `--content-max-width` | `--layout-body-max-width` |
| `--content-gap`       | `--site-feed-rhythm`      |

`data-page` now lives on `<body>`, so compound selectors need a descendant space: `[data-page="post"] article[data-post]`.

### Scripts and API

| Before                               | Now                            |
| ------------------------------------ | ------------------------------ |
| `jant export`                        | `jant db export`               |
| `jant import-site`                   | `jant site import`             |
| `jant site export <url>`             | `jant site export --url <url>` |
| `jant site export --directory <dir>` | `--output <dir>`               |
| `/api/upload/:id`                    | `/api/media/:id`               |
| `GET /api/public/posts` (list)       | `GET /api/public/threads`      |

`GET /api/search` requires an API token, and `nextCursor` must be passed back opaque as returned. See the 0.8–0.11 [release notes](https://github.com/jant-me/jant/releases) for all API changes.
