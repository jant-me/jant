# Jant

[English](README.md) · [简体中文](README.zh-Hans.md) · [Docs](https://jant.me/docs)

> Live demo: [demo.jant.me](https://demo.jant.me) (credentials pre-filled, resets daily)
>
> Live example: [www.owenyoung.com](https://www.owenyoung.com/)

Jant is a single-author personal blog built for lightweight, frequent publishing. It combines three native post formats (**Note**, **Link**, and **Quote**), **Threads** for connected thoughts, and **Collections** for organizing posts by topic — with everything hosted on your own domain and exportable as plain Markdown.

![Jant Home](https://jant-me-media.jant.me/assets/jant-home-800-0816.webp)

The name comes from _Jantelagen_ (the Law of Jante), a Nordic concept often summarized as "don't show off, don't compare."

Still weighing whether a personal blog is worth keeping? Read [Why blog today?](docs/why-blog.md).

## Deployment options

| Option                                                 | Best for                               | Cost                         |
| ------------------------------------------------------ | -------------------------------------- | ---------------------------- |
| **[Self-host on Cloudflare](docs/deployment.md)**      | Minimal maintenance with no server     | Usually within the free tier |
| **[Self-host with Docker](docs/deployment-docker.md)** | Running on your own server             | Your server cost             |
| **[Hosted Jant](docs/hosted.md)**                      | Skipping deployment and infrastructure | $10.46/year                  |

All three run the same open-source code. Move between them anytime with [Export and import](docs/export-and-import.md) or [GitHub Sync](docs/github-sync.md).

## Quick start

### Install with an AI assistant

Send this prompt to Claude Code, Codex, or another assistant that can run commands:

```text
Read https://jant.me/docs/install.md and help me set up a Jant site.
```

See [Install with an AI assistant](docs/install.md).

### Deploy on Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jant-me/jant-starter)

Or scaffold a project locally with the CLI:

```bash
npm create jant@latest my-site
cd my-site
npm run dev
```

Open `http://localhost:3000` to finish first-run setup, then run `npm run deploy` to provision D1 and R2 and deploy to Cloudflare Workers. Full guide: [Deploy on Cloudflare](docs/deployment.md).

### Deploy with Docker

- Image: [`owenyoung/jant`](https://hub.docker.com/r/owenyoung/jant)
- Guide: [Deploy with Docker](docs/deployment-docker.md)

### Use Hosted Jant

[jant.me](https://jant.me) runs the same open-source code with automatic HTTPS, custom domains, and managed media storage. See [Use Hosted Jant](docs/hosted.md).

## Key features

### Publishing and broadcasting are separate

Most blogs couple publishing with subscriber delivery: hitting publish pushes every entry straight to RSS and the homepage. Jant separates the two. Every post chooses its visibility (`Public`, `Hidden from Latest`, `Unlisted`, or `Private`), and an independent **Featured** flag decides what enters the default `/feed`. Everyday notes stay on the site without flooding subscribers.

### Fast, low-friction writing

Traditional blogs open onto a CMS form (title, excerpt, categories, tags, SEO, cover image). Jant's composer keeps publishing to a single step: titles are optional, any post can be extended into a Thread later, and **Note**, **Link**, and **Quote** are first-class formats rather than workarounds on one article template.

![Jant compose screen](https://jant-me-media.jant.me/assets/jant-compose-800-0816.webp)

### Bidirectional GitHub Sync

Every edit in Jant commits as Markdown to your GitHub repository, and edits pushed to GitHub sync back to the site. Each post retains a full Git history.

The synced repository is also a complete Hugo site with theme, config, and navigation that builds independently with `hugo build`:

- **File-based AI workflow**: coding agents can read, edit, and commit Markdown directly in Git.
- **Portable backup**: rebuild the site independently of Jant (media stays in object storage; see [Backups and recovery](docs/backups.md)).
- **Static fallback**: deploy the repository directly to Cloudflare Pages, GitHub Pages, or Netlify anytime.

See [GitHub Sync](docs/github-sync.md) and [Export and import](docs/export-and-import.md).

### Feature summary

- **Formats**: Note, Link, Quote, plus optional star ratings for books, films, podcasts, and articles
- **Organization**: Threads, curated Collections, rule-based Smart Collections, custom URLs with automatic `301` redirects
- **Visibility & feeds**: 4 visibility levels, separate Featured flag, Atom feeds per view/Collection/filter, Jant Discover support
- **Media**: images, video, audio, Markdown, documents, and code attachments
- **Multilingual**: per-language URL prefixes, feeds, language switcher, and linked post translations
- **Appearance & analytics**: built-in color and font themes, Custom CSS, code injection, lightweight privacy-first Stats
- **AI & automation**: HTTP JSON API, MCP (`/api/mcp` with OAuth 2.1 and Bearer tokens), `/skill.md`, `/llms.txt`, native Markdown views (`/{path}.md` and `Accept: text/markdown`), Telegram bot publishing
- **Data ownership**: bidirectional GitHub Sync and one-shot Hugo static site export

## Documentation

### Get started

- [Why blog today?](docs/why-blog.md)
- [Introduction](docs/overview.md)
- [Getting started](docs/getting-started.md)
- [Install with an AI assistant](docs/install.md)

### Run your site

- [Deploy on Cloudflare](docs/deployment.md)
- [Deploy with Docker](docs/deployment-docker.md)
- [Use Hosted Jant](docs/hosted.md)
- [Configuration](docs/configuration.md)
- [Command line](docs/cli.md)
- [Upgrading](docs/upgrading.md)

### Use your site

- [Writing and organizing](docs/writing-and-organizing.md)
- [Multilingual content](docs/multilingual.md)
- [Feeds](docs/feeds.md)
- [Stats](docs/stats.md)
- [GitHub Sync](docs/github-sync.md)
- [Theming](docs/theming.md)
- [Code injection](docs/code-injection.md)

### Data and integration

- [Export and import](docs/export-and-import.md)
- [Backups and recovery](docs/backups.md)
- [Automation and API](docs/automation-and-api.md)

### Reference

- [FAQ](docs/faq.md)
- [Compatibility](docs/compatibility.md)
- [API Reference](docs/API.md)
- [Reading a Jant feed](docs/feed-reading.md)

## Development

Jant uses [mise](https://mise.jdx.dev/) to manage development toolchains and tasks:

```bash
git clone https://github.com/jant-me/jant.git
cd jant
mise install
pnpm install
mise run dev
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow.

## License

AGPL-3.0-or-later
