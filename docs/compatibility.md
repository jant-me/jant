# Compatibility

Jant makes three levels of compatibility promise. Some things keep working in every release, including major releases. Some change only in a major release, accompanied by upgrade notes. Everything else can change in any release. Starting from 1.0, version numbers follow [semantic versioning](https://semver.org/).

## Kept in every release

| Surface               | What is kept                                                                             | Reference                                           |
| --------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Upgrades              | A site upgrades in place to any later version                                            | [Upgrading](#upgrading)                             |
| Exports and snapshots | A site export or snapshot from 0.7.0 or later imports into that release or any later one | [Export and import](export-and-import.md)           |
| Addresses             | Post and Collection URLs, custom URLs and their redirects, and archive query parameters  | [Writing and organizing](writing-and-organizing.md) |
| Feeds                 | Every feed address, and each entry's `<id>` and `<jant:id>`                              | [Feeds](feeds.md)                                   |

Older address spellings also keep working, including links and feed subscriptions such as `?hasMedia=1`, `?visibility=latest_hidden`, and `/feed/latest`. New links emit the current spelling.

An entry's `<id>` is the post's address, so it changes when the address changes; [Feeds](feeds.md) lists which actions change it. `<jant:id>` never changes.

No release adds a top-level path that overrides an address your content already uses. First path segments starting with `_` or `.` are reserved for Jant (content addresses always start with a letter or digit), so new system routes go there: `/_assets` and `/__sso` already use `_`, and `/.well-known/` is reserved for standard discovery routes. Any new top-level path outside those prefixes yields to existing content if your site already uses that path.

## Changed only in a major release

| Surface        | What is covered                                                                                                                                                | Reference                                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| HTTP API       | Endpoints, request and response fields, and behavior, except `/api/internal/*`                                                                                 | [API Reference](API.md)                     |
| MCP            | Tool names and parameters at `/api/mcp`, and the protocol versions it accepts: a minor release can add a version, only a major release drops one               | [Automation and API](automation-and-api.md) |
| Feed contents  | The Atom elements and the `https://jant.me/ns` extension, as documented                                                                                        | [Reading a Jant feed](feed-reading.md)      |
| Command line   | The commands listed by `jant --help` and their options                                                                                                         | [Command line](cli.md)                      |
| Configuration  | Environment variables and settings, the values they accept (including theme IDs), reserved paths, and the layout of `DATA_DIR` (`jant.sqlite` and `media/`)    | [Configuration](configuration.md)           |
| Export format  | Site export front-matter fields (except those marked theme-only) and `data/jant.toml`                                                                          | [Export and import](export-and-import.md)   |
| Docker         | The `owenyoung/jant` image name, `/var/lib/jant` (with `jant.sqlite` and `media/`), and the `jant-migrate` service                                             | [Deploy with Docker](deployment-docker.md)  |
| JavaScript     | `createApp` from `@jant/core`, taking no arguments and returning an object whose `fetch` serves the site                                                       | —                                           |
| Project layout | The paths inside `@jant/core` read by a `create-jant` project's `wrangler.toml` (`dist/client` and `src/db/migrations`), and its binding names (`DB` and `R2`) | [Deploy to Cloudflare](deployment.md)       |

A major release that changes any of these documents what to update in its upgrade notes. It may deprecate the old form in a prior minor release, but is not required to.

One minor release made an exception. 1.7.0 swapped the two links on a Link post's feed entry: `alternate` is now the post and `related` the external URL. The old order was a mistake that sent readers off the blog when they clicked a title, and a major release would have kept the fix from Docker sites pinned to `owenyoung/jant:1`. [Reading a Jant feed](feed-reading.md) describes how to read both.

Additions ship in minor releases: new endpoints, fields, options, feed elements, settings, and new values for closed-set fields such as a post's `format` or an error's `code`. Clients should ignore unrecognized fields or elements, treat an unrecognized `format` as `note`, and handle an unrecognized error `code` by its HTTP status.

Requests are equally tolerant: the HTTP API and MCP ignore unrecognized request fields and parameters, so a client written for a newer release still works against an older server unless it depends on the new field. The one exception is a Smart Collection's `selection`, where an unknown condition returns `400`, since ignoring it would match more posts than requested.

## Not promised

These can change in any release. Jant keeps them stable when practical and notes any change in the release notes:

- The CSS variables, data attributes, and classes listed in [Theming](theming.md).
- Default values. A minor release can change a default such as `PAGE_SIZE`, noting the change and the setting that restores the prior value. Exceptions: `PUBLIC_API_ENABLED`, `MAIN_RSS_FEED`, `RSS_FEEDS_ENABLED`, and `CORS_ORIGINS` change defaults only in a major release, because they govern what public addresses return.
- The return payload of an MCP tool (its name and parameters are covered above).
- The internal structure of a post's `body` (the editor's document format) and the HTML in `bodyHtml`. Use `bodyMarkdown` to read and write post content.
- An error's `details` (other than `rejectedKeys` on the settings endpoint) and the wording of `error`. The presence of `error` and `code`, and the meaning of each code, are covered above.
- The TypeScript types published by `@jant/core`, including `createApp`'s types.
- The exported site's Hugo templates and partials.

These can change in any release without notice:

- `/api/internal/*`, which connects core to the hosted service (both ship together).
- Undocumented endpoints, fields, and parameters, even when returned in responses (such as `/api/palette`, which backs the dashboard command palette).
- `SITE_RESOLUTION_MODE` and `HOSTED_CONTROL_PLANE_*` (used by the hosted service), plus `--site`, `--host`, and `--path-prefix` when selecting one site from a multi-site database.
- `DEV_API_TOKEN` and `DEMO_*` variables, used for local debugging and the public demo.
- Commands omitted from `jant --help` (build and operations tooling).
- Running `search reindex`, `uploads cleanup`, or `posts rebuild-html` against a server on a different Jant version. They call `/api/internal/*`, so run them with the same version as the server.
- Everything in `@jant/core` outside `createApp`, including `@jant/core/i18n` and modules under `src/`.
- Undocumented CSS custom properties and classes, and the HTML structure around documented theming hooks.
- Front-matter fields marked theme-only in [Export and import](export-and-import.md).
- The database schema. Migrations may alter tables and columns in any release; read and modify data through the API, CLI, or export.
- Interface copy and translations.

## Upgrading

See [Upgrading](upgrading.md) for deployment-specific steps.

- A site upgrades in place to any later version, including across skipped versions: migrations run in order on deploy.
- Migrations only move forward. To return to an earlier version, restore a backup taken before the upgrade; see [Backups and recovery](backups.md).
- If a site export uses a newer format version than the target Jant supports, or a snapshot comes from a newer Jant release, import stops before writing anything and asks you to upgrade `@jant/core`. The format version increments whenever `site import` begins reading new data, so an older Jant never imports a newer export while silently dropping fields.
- A snapshot restores only into the same database kind (SQLite/D1 or Postgres). To move between SQLite and Postgres, use `site export` and `site import`.
- Fixes ship in the latest release only.
- Hosted sites are upgraded automatically by the service.
