# GitHub Sync

GitHub Sync mirrors your posts as Markdown files in a GitHub repository and pulls content edits made on GitHub back into Jant. Every change produces a Git commit, giving your site full version history and a local Markdown copy that AI coding tools can read and edit directly.

## How it works

Jant is the source of truth:

- **Jant → GitHub**: creating, editing, or deleting a post pushes the corresponding Markdown file (with YAML front matter) to your repository. Thread replies are stored as nested files under the root post directory. Media files stay at their storage URLs and are not copied into the repository.
- **GitHub → Jant**: pushing an edit to a managed Markdown file triggers a webhook. Jant matches the post by front matter `slug` and updates its content fields. Adding or deleting `.md` files on GitHub never creates or deletes posts in Jant, preventing accidental site wipeouts.

All posts—including drafts and private posts—are pushed to the repository. Drafts and private posts carry `draft: true` so Hugo skips them during builds, but anyone with read access to the repository can read their files.

Commits made by Jant include the `[jant-sync]` tag and are ignored by the webhook to prevent sync loops. Settings, navigation, Collections, and themes are not modified by webhooks.

## Connecting

### Personal Access Token

Use this method on deployments without a configured GitHub App. Create a GitHub **fine-grained personal access token** at [github.com/settings/tokens?type=beta](https://github.com/settings/tokens?type=beta), scoped to the target repository with two permissions:

| Permission   | Access     | Purpose                        |
| ------------ | ---------- | ------------------------------ |
| **Contents** | Read/Write | Read and write Markdown files  |
| **Webhooks** | Read/Write | Auto-register the push webhook |

1. Create a GitHub repository (make it private if you have drafts or private posts).
2. Open **Settings → Site → GitHub Sync**.
3. Paste the token and enter the repository as `owner/repo`.
4. Click **Connect**.

Jant validates the token, saves the config, and registers the push webhook automatically.

### GitHub App

Available when the deployment has a GitHub App configured; Jant issues short-lived credentials on demand with no personal token required.

1. Open **Settings → Site → GitHub Sync**.
2. Click **Install GitHub App**, authorize on GitHub if prompted, and choose which repositories the App can access.
3. Back in Jant, select the target repository and click **Connect**.

Each GitHub account holds one App installation shared across any Jant sites connected to it (each site still syncs its own repository). Subsequent sites open the repository picker directly; use **Install on another account** to connect a different GitHub account.

## Full sync

Jant runs a full push automatically after connecting. You can trigger one anytime under **Settings → Site → GitHub Sync → Sync Now**.

### Paths managed by Jant

These paths are overwritten on every full sync, and stale files inside them are removed (for example, deleting a post removes its bundle):

- `content/**`: posts, Collections, sections
- `themes/jant/**`: packaged Jant Hugo theme (layouts and static assets)
- `data/jant.toml`: navigation, branding, Collections directory
- `hugo.toml`: site config (including `theme = "jant"`)
- `.gitignore`, `README.md`: generated scaffolding
- `.jant-sync`: sync ownership marker

`wrangler.jsonc` is written once if missing (defaulting its Worker name to the repository name) and left untouched afterward, so manual Worker name changes persist. See [Deploying to Cloudflare Workers](export-and-import.md#deploying-to-cloudflare-workers).

All other repository paths are untouched. To customize the Hugo output, add root-level `layouts/<name>.html`, `static/<name>`, or custom files in `data/` (other than `data/jant.toml`)—do not edit `themes/jant/**` directly. See [Export and import](export-and-import.md) for the Hugo layout.

## Incremental sync and background processing

Once connected, each post mutation in Jant runs asynchronously in the background without blocking the UI:

- **Create or update root post**: writes `content/{slug}/_index.md`
- **Create or update reply**: writes `content/{root-slug}/{reply-slug}/index.md`
- **Delete**: removes the matching bundle

**Settings → Site → GitHub Sync** displays **Syncing…** while a push is in flight, **Last synced** once complete, and any error directly on the status card. Rapid edits coalesce: if another change arrives before the current push finishes, Jant queues one follow-up push with the latest state so commits never race or drop edits.

## Editing on GitHub

Edit any managed Markdown file on GitHub (or locally and push). The webhook matches the post by front matter `slug` (unmatched files are skipped) and updates:

- `body` (Markdown below the front matter)
- `title`
- `link_url` (Link posts)
- `source_name`, `source_url` (Link and Quote attribution)
- `quote_text` (Quote posts)
- `rating`

### Conflicts and `slug`

- **Last-write-wins**: webhooks overwrite the post directly without merging. Avoid editing the same post in Jant and on GitHub simultaneously.
- **Do not edit `slug`**: `slug` is the matching key; changing it causes the webhook to skip the file. Change post URLs in Jant instead.

## Disconnecting

Open **Settings → Site → GitHub Sync** and click **Disconnect**. Jant removes the webhook and clears its sync config without deleting the repository or its files.

## File format

Synced files use the same Hugo-compatible Markdown and flat YAML front matter as [Site Export](export-and-import.md).

Root post (`content/{slug}/_index.md`):

```markdown
---
title: "Hello World"
date: 2025-01-15T12:00:00Z
slug: hello-world
type: post
format: note
status: published
visibility: public
---

Post body goes here.
```

Thread reply (`content/{root-slug}/{reply-slug}/index.md`):

```markdown
---
title: ""
date: 2025-01-15T13:00:00Z
slug: reply-abc
type: post
build:
  render: never
  list: local
format: note
status: published
visibility: public
---

Reply content goes here.
```

## Limits

- One repository per site.
- Media attachments are referenced by URL rather than committed; text attachments are not synced.
- GitHub API rate limit is 5,000 requests/hour per authenticated user. A full sync of 1,000 posts uses roughly 1,000 requests; incremental syncs use 1–2 requests each.

## Self-hosting: configure a GitHub App

For administrators enabling the GitHub App connect flow on a self-hosted deployment (site authors only need [Connecting](#connecting) above).

Set these environment variables:

| Variable                    | Required | Description                                                                                                                                                  |
| --------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GITHUB_APP_ID`             | Yes      | Numeric App ID from the GitHub App settings page                                                                                                             |
| `GITHUB_APP_PRIVATE_KEY`    | Yes      | PKCS#8 PEM private key (`\n` escapes expand automatically for single-line storage)                                                                           |
| `GITHUB_APP_SLUG`           | Yes      | App slug from `github.com/apps/<slug>`, used to build install URLs                                                                                           |
| `GITHUB_APP_CLIENT_ID`      | No       | Client ID (distinct from App ID). Recommended with `GITHUB_APP_CLIENT_SECRET` so Jant can look up existing App installations on the author's GitHub accounts |
| `GITHUB_APP_CLIENT_SECRET`  | No       | Client secret paired with `GITHUB_APP_CLIENT_ID`                                                                                                             |
| `GITHUB_APP_WEBHOOK_SECRET` | No       | Secret for the App-level webhook at `/api/github-sync/app-webhook` (also accepted as a fallback on `/api/github-sync/webhook` alongside the per-site secret) |

### Creating the GitHub App

Open **Settings → Developer settings → GitHub Apps → New GitHub App** (user or organization account):

1. **Homepage URL**: your Jant site URL
2. **Redirect URI** (under **Identifying and authorizing users**): `https://<your-jant-site>/settings/github-sync/app/callback`
3. **Request user authorization (OAuth) during installation**: unchecked
4. **Setup URL (optional)**: same as Redirect URI
5. **Redirect on update**: checked
6. **Webhook**: check **Active**, set URL to `https://<your-jant-site>/api/github-sync/app-webhook`, and set **Secret** to `GITHUB_APP_WEBHOOK_SECRET` (keeps installation state synced on uninstall/suspension; per-repo push webhooks are still registered automatically)
7. **Repository permissions**: `Contents: Read & write`, `Metadata: Read-only`, `Webhooks: Read & write`
8. **Subscribe to events**: `Push`, `Installation`, `Installation repositories`
9. **Where can this GitHub App be installed**: "Only on this account"
10. Generate a private key (PKCS#8 PEM) and client secret, and copy the App ID and Client ID

## What's next

- [Theming](theming.md): customize site appearance
- [Export and import](export-and-import.md): Hugo export and migration
- [Backups and recovery](backups.md): complete backup strategy
- [Configuration](configuration.md): environment variables reference
