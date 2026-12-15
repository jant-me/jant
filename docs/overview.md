# Introduction

> Jant is open source under AGPL-3.0-or-later. Source code is on [GitHub](https://github.com/jant-me/jant); report issues in [Issues](https://github.com/jant-me/jant/issues).

Jant is a single-author open-source blog built for keeping long posts, short notes, links, and quotes in one place.

![Jant Home](https://jant-me-media.jant.me/assets/jant-home-800-0816.webp)

Live demo: [demo.jant.me](https://demo.jant.me). Open [Sign in](https://demo.jant.me/signin) under the `More` menu to try it. Demo credentials are pre-filled and data resets daily.

## Content model

Everything in Jant is a post. A post can be a Note (your own writing), a Link (a shared URL with optional commentary), or a Quote (cited text with optional author and source). Titles are optional. Posts can carry media or text attachments and a 0.5–5 rating.

Posts can be chained sequentially into a Thread or grouped by topic into Collections. Each Collection has its own page and feed. See [Writing and organizing](writing-and-organizing.md).

## Publishing and distribution

Publishing to your site and broadcasting to subscribers are separate. Every post has one of four visibility levels:

- **Public** (default): shown on the homepage timeline (Latest) and `/archive`.
- **`Hidden from Latest`**: omitted from the homepage, still reachable by direct link, `/archive`, and any Collection it belongs to.
- **Unlisted**: accessible only by direct link; excluded from the homepage, `/archive`, search, and feeds.
- **Private**: visible only when signed in.

Separately, any public post can be marked **Featured** to appear on `/featured` and go out through the main RSS feed (`/feed`).

## Writing interface

Composing happens directly on the homepage rather than in a separate backend form. The body uses a Markdown editor with `/` commands.

Common actions have keyboard shortcuts: press `n` anywhere for a new Note (`l` for Link, `q` for Quote) and `Cmd + K` to search. On a post page, press `e` to edit, `f` to toggle Featured, and `c` to edit Collections.

![Jant compose screen](https://jant-me-media.jant.me/assets/jant-compose-800-0816.webp)

## Data and integrations

- **Bidirectional GitHub Sync**: edits in Jant commit as Markdown to a GitHub repository, and commits to that repository sync back to the site. The repository is a complete Hugo site you can build independently (media files stay in object storage and are [backed up separately](backups.md)). See [GitHub Sync](github-sync.md).
- **Hugo static site export**: export the entire site as a standard Hugo directory at any time for migration or offline archiving. See [Export and import](export-and-import.md).
- **API and MCP**: HTTP JSON API and `/api/mcp` endpoint for scripts, scheduled jobs, and AI agents. See [Automation and API](automation-and-api.md).
- **Multilingual and theming**: per-post translations, dedicated language homepages, built-in color and font themes, custom CSS, and code injection. See [Multilingual content](multilingual.md) and [Theming](theming.md).

## About Jant

Jant comes from _Jantelagen_ (the Law of Jante), a Nordic concept often summarized as "don't show off, don't compare." Jant follows that principle as a standalone personal publishing tool without followers, likes, or algorithmic feeds.

For the broader rationale behind independent blogging, see [Why blog today?](why-blog.md).

## Quick start

- **Hosted Jant**: sign up at [jant.me](https://jant.me/signup) to create a site with managed deployment, upgrades, and backups. See [Use Hosted Jant](hosted.md).
- **Self-hosted**: runs on Cloudflare Workers (usually $0 within the free tier) or Docker. See [Getting started](getting-started.md) for manual setup, or send this to an AI assistant that can run commands (such as Claude Code or Codex):

  ```text
  Read https://jant.me/docs/install.md and help me set up a Jant site.
  ```
