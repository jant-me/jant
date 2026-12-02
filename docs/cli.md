# Command line

The `jant` command ships with `@jant/core`. Inside a Jant project directory, run it with `npx jant <command>`; in the Docker image, `jant` is on `PATH`. `jant --help` lists all public commands, `jant <command> --help` prints a command's options, and `jant --version` prints the installed version. Unknown options are rejected with a single-line error naming the flag. Put options after the command name: `jant migrate --remote`, not `jant --remote migrate` (which is rejected).

The commands and options on this page change only in a major release. `jant` also includes a few internal build and operations commands omitted from `--help`; those can change in any release.

## How a command reaches the site

Commands connect to a site in one of two ways.

**Directly through the database.** `migrate`, `reset-password`, `db export`, and the `site snapshot` commands read or write the database directly. Target selection options:

| Option         | Use                                                            |
| -------------- | -------------------------------------------------------------- |
| `--local`      | Local D1, the database `npm run dev` uses                      |
| `--remote`     | The D1 database in `wrangler.toml`                             |
| `--node`       | The Node runtime's database, from `DATABASE_URL` or `DATA_DIR` |
| `--config`     | Wrangler config file (default: `wrangler.toml`)                |
| `--env`        | Wrangler environment name                                      |
| `--database`   | D1 binding name (default: `DB`)                                |
| `--persist-to` | Local D1 state directory                                       |

With no runtime flag, a command uses the Node runtime when `DATABASE_URL` or `DATA_DIR` is set, and local D1 otherwise. `.env` in the current directory is loaded first; see [the `.env` file](configuration.md#env-node-and-docker).

When a database holds multiple sites (the hosted setup), specify the target site with `--site` (site key or ID), `--host` (hostname, plus `--path-prefix` for a subpath site), or `--url`. Multi-site uses of `--site`, `--host`, and `--path-prefix` serve the hosted setup and can change in any release.

**Over HTTP.** `site export`, `site import`, and the maintenance commands call the site's API, so they can run from any machine that can reach it. Specify the site with `--url`. `site export` and `site import` take an API token from **Settings → API Tokens** via `JANT_API_TOKEN` or `--token`. Maintenance commands take the server's `INTERNAL_ADMIN_TOKEN` via that variable or `--token`, and fall back to `SITE_ORIGIN` and `SITE_PATH_PREFIX` from the environment or `wrangler.toml` when `--url` is omitted. Because maintenance commands call `/api/internal/*`, run them with the same Jant version as the server.

## Set up and run

### `jant setup`

Creates the owner account and site without a browser, matching the `/setup` flow. Reads the password from standard input. If setup has already completed, the command leaves the site unchanged, so running it on every startup is safe. Single-site Node runtime only.

```bash
printf '%s' "$OWNER_PASSWORD" | npx jant setup --email owner@example.com --password-stdin
```

| Option             | Use                                                    |
| ------------------ | ------------------------------------------------------ |
| `--email`          | Owner sign-in email (required)                         |
| `--password-stdin` | Read the owner password from standard input (required) |
| `--site-name`      | Site name                                              |
| `--language`       | Publishing language as a BCP 47 tag (default: `en`)    |
| `--time-zone`      | Site IANA time zone (default: `UTC`)                   |
| `--site-id`        | Create the site with this ID instead of generating one |
| `--node`           | Use the Node runtime even if `DATABASE_URL` is unset   |

### `jant start`

Starts the Node.js server. Takes no options; all settings come from the environment (see [Configuration](configuration.md)). Exits with a prompt to run `jant migrate` if pending migrations exist.

### `jant migrate`

Applies pending database migrations and data backfills. `jant deploy` and Docker Compose run this automatically.

| Option                                                                             | Use                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `--local`, `--remote`, `--node`, `--config`, `--env`, `--database`, `--persist-to` | Target database; see [above](#how-a-command-reaches-the-site) |

### `jant deploy`

Applies remote migrations, then deploys to Cloudflare Workers with the appropriate static asset directory. Arguments after `--` are passed through to `wrangler deploy`. Using Wrangler's `--dry-run` also requires `--skip-migrate` (since migrations run before Wrangler starts) and is not supported on the first deploy.

On the first deploy of a `create-jant` project (when D1 `database_id` is still `"local"`), the command provisions Cloudflare resources automatically: it signs in to Wrangler if needed, creates the D1 database and R2 buckets named in `wrangler.toml` (reusing any that already exist), and writes the database ID back into `wrangler.toml`. If the Worker has no `AUTH_SECRET`, it generates one and deploys with it. If the deploy fails, `database_id` resets to `"local"` so the next run resumes cleanly. In non-interactive runs, missing credentials or multiple Cloudflare accounts stop the command and print what to set.

`--ci` is for automated runs such as the GitHub workflow shipped in `create-jant` projects. When neither `CLOUDFLARE_API_TOKEN` nor `CLOUDFLARE_ACCOUNT_ID` is set, it skips deployment without failing so repositories deployed another way stay green. It refuses first-time deploys when `database_id` is still `"local"`, because CI cannot commit the generated ID. On GitHub Actions, skip and stop reasons are also written to the step summary.

| Option           | Use                                                           |
| ---------------- | ------------------------------------------------------------- |
| `--config`, `-c` | Wrangler config file (default: `wrangler.toml`)               |
| `--env`, `-e`    | Wrangler environment name                                     |
| `--output`, `-o` | Publish directory for a subpath site (default: `dist/public`) |
| `--path-prefix`  | Override `SITE_PATH_PREFIX` from config                       |
| `--database`     | D1 binding name for migrations (default: `DB`)                |
| `--skip-migrate` | Deploy without running migrations                             |
| `--ci`           | Automated deploy mode (e.g., GitHub Actions); see above       |

### `jant reset-password`

Prints a one-time password reset token that expires in 15 minutes.

| Option                                                                             | Use                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `--local`, `--remote`, `--node`, `--config`, `--env`, `--database`, `--persist-to` | Target database; see [above](#how-a-command-reaches-the-site) |
| `--site`, `--host`, `--path-prefix`, `--url`                                       | Target site when the database holds multiple sites            |

## Move and back up content

See [Export and import](export-and-import.md) for when to use each command.

### `jant site export`

Exports a site as a Hugo project into a ZIP archive or directory.

```bash
npx jant site export --url https://your-site.example --output ./jant-site-export.zip
```

| Option            | Use                                                                     |
| ----------------- | ----------------------------------------------------------------------- |
| `--url`           | Site URL (required)                                                     |
| `--output`, `-o`  | Output `.zip` path or empty directory (default: `jant-site-export.zip`) |
| `--pull-media`    | Download referenced media into `static/media/` (default: on)            |
| `--no-pull-media` | Keep original media URLs                                                |
| `--token`         | API token (overrides `JANT_API_TOKEN`)                                  |

### `jant site import`

Imports a Hugo site export (directory or ZIP) into an empty target site.

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --dry-run
```

| Option                | Use                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------- |
| `--url`               | Site URL (required)                                                                   |
| `--path`              | Export directory or ZIP (default: `jant-site-export.zip`)                             |
| `--dry-run`           | Read and validate the export without contacting the site                              |
| `--skip-remote-media` | Keep absolute image URLs in post bodies as-is instead of downloading and re-uploading |
| `--token`             | API token (overrides `JANT_API_TOKEN`)                                                |

### `jant site pull-media`

Downloads media referenced by an existing export and rewrites the export to point to the local copies.

| Option           | Use                                                                    |
| ---------------- | ---------------------------------------------------------------------- |
| `--path`         | Export ZIP or directory (default: `jant-site-export.zip`)              |
| `--output`, `-o` | Output path when `--path` is a ZIP (default: overwrite the input file) |

### `jant site snapshot export`

Exports a snapshot containing database rows (with internal IDs and storage keys) and their referenced media files. Snapshots are for backing up and restoring a site, not for migrating across setups.

| Option                                                                             | Use                                                                  |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `--output`, `-o`                                                                   | Output directory or `.zip` path (default: `jant-site-snapshot`)      |
| `--force`                                                                          | Overwrite an existing output path                                    |
| `--skip-objects`                                                                   | Omit storage files when the target already holds the same keys       |
| `--bucket`, `--bucket-binding`                                                     | Source R2 bucket by name or Wrangler binding (default binding: `R2`) |
| `--local`, `--remote`, `--node`, `--config`, `--env`, `--database`, `--persist-to` | Target database; see [above](#how-a-command-reaches-the-site)        |
| `--site`, `--host`, `--path-prefix`, `--url`                                       | Target site when the database holds multiple sites                   |

### `jant site snapshot import`

Restores a snapshot into a site, replacing posts, Collections, navigation, media, and custom URLs. Accounts and API tokens are preserved.

```bash
npx jant site snapshot import --path ./jant-site-snapshot.zip --replace
```

| Option                                                                             | Use                                                                               |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `--path`                                                                           | Snapshot directory or ZIP (default: current directory)                            |
| `--replace`                                                                        | Confirm replacing existing site content (required)                                |
| `--remap-site`                                                                     | Rewrite the snapshot's site ID and storage keys to match the target site          |
| `--allow-missing-objects`                                                          | Continue importing even if referenced storage files are missing from the snapshot |
| `--bucket`, `--bucket-binding`                                                     | Destination R2 bucket by name or Wrangler binding (default binding: `R2`)         |
| `--local`, `--remote`, `--node`, `--config`, `--env`, `--database`, `--persist-to` | Target database; see [above](#how-a-command-reaches-the-site)                     |
| `--site`, `--host`, `--path-prefix`, `--url`                                       | Target site when the database holds multiple sites                                |

### `jant db export`

Dumps the entire database to a SQL file.

| Option                                                                             | Use                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `--output`, `-o`                                                                   | Output SQL file (default: `jant-export.sql`)                  |
| `--local`, `--remote`, `--node`, `--config`, `--env`, `--database`, `--persist-to` | Target database; see [above](#how-a-command-reaches-the-site) |

## Maintenance

These commands call the site using `INTERNAL_ADMIN_TOKEN`. Each runs in batches and is safe to re-run.

### `jant search reindex`

Rebuilds the full-text search index from stored post bodies.

| Option              | Use                                                     |
| ------------------- | ------------------------------------------------------- |
| `--url`             | Site URL                                                |
| `--limit`           | Posts per batch (default: 50, max: 500)                 |
| `--once`            | Run a single batch and exit                             |
| `--token`           | Internal admin token (overrides `INTERNAL_ADMIN_TOKEN`) |
| `--config`, `--env` | Wrangler config to read `SITE_ORIGIN` from              |

### `jant posts rebuild-html`

Rebuilds stored post HTML using the current renderer format. Pages still render older posts correctly without this; rebuilding avoids re-rendering on read.

| Option              | Use                                                     |
| ------------------- | ------------------------------------------------------- |
| `--url`             | Site URL                                                |
| `--site`            | Site key or ID on a multi-site server                   |
| `--limit`           | Posts per batch (default: 50, max: 100)                 |
| `--dry-run`         | Report what would change without writing                |
| `--once`            | Run a single batch and exit                             |
| `--token`           | Internal admin token (overrides `INTERNAL_ADMIN_TOKEN`) |
| `--config`, `--env` | Wrangler config to read `SITE_ORIGIN` from              |

### `jant uploads cleanup`

Removes expired upload sessions and permanently deletes media past its [recycle window](backups.md#deleted-media-recycle-window). Runs sequentially in batches until everything is cleared.

| Option              | Use                                                     |
| ------------------- | ------------------------------------------------------- |
| `--url`             | Site URL                                                |
| `--limit`           | Sessions per batch (default: 20, max: 200)              |
| `--once`            | Run a single batch and exit                             |
| `--token`           | Internal admin token (overrides `INTERNAL_ADMIN_TOKEN`) |
| `--config`, `--env` | Wrangler config to read `SITE_ORIGIN` from              |

### `jant telegram register-webhooks`

Registers a webhook for each bot in `TELEGRAM_BOT_TOKENS`. See [Telegram bot](configuration.md#telegram-bot-optional) for when this is needed.

| Option  | Use                                                                                     |
| ------- | --------------------------------------------------------------------------------------- |
| `--url` | Site public URL (defaults to `SITE_ORIGIN` and `SITE_PATH_PREFIX` from the environment) |
