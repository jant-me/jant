# Deploy on Cloudflare

Cloudflare is the recommended host for self-hosted Jant. Two setup paths are supported:

- **One-click deploy**: deploy via the button below in about 5 minutes; Cloudflare creates the GitHub repo, D1 database, and R2 bucket automatically.
- **Local development first, then deploy**: scaffold and run locally with `create-jant`, then deploy via Wrangler.

After deploying, bind a custom domain and enable R2 public access so media does not proxy through the Worker.

> To self-host on your own server instead, see [Deploy with Docker](deployment-docker.md).
>
> To have an AI assistant run the setup, send it: `Read https://jant.me/docs/install.md and help me set up a Jant site.` See [Install with an AI assistant](install.md).

## Placeholder conventions

Replace `<...>` values with your own:

| Placeholder      | Meaning                                                 |
| ---------------- | ------------------------------------------------------- |
| `<github-user>`  | GitHub username                                         |
| `<repo>`         | Repository name created by one-click deploy             |
| `<project>`      | Worker name (one-click deploy defaults to `my-site`)    |
| `<account>`      | Cloudflare subdomain prefix assigned after deploy       |
| `<your-domain>`  | Custom domain                                           |
| `<media-domain>` | R2 media subdomain (for example, `media.<your-domain>`) |

## Prerequisites

- **Cloudflare account**: sign in at [dash.cloudflare.com](https://dash.cloudflare.com/).
- **GitHub account**: required for one-click deploy ([github.com](https://github.com/)).
- **R2 enabled**: open the [R2 dashboard](https://dash.cloudflare.com/?to=/:account/r2) and click **Enable R2** before deploying (skipping this fails with `uses R2 which is only available with an R2 subscription`). Free tier includes 10 GB storage and 1 million reads/month.
- **Custom domain** (recommended): DNS managed on the same Cloudflare account.
- **Local deploy path only**: [Node.js](https://nodejs.org/) 24+ and `git`.

## One-click deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jant-me/jant-starter)

Clicking the button creates the GitHub repo, D1 database, and R2 bucket, then runs the initial deploy.

### Form fields

| Field                      | Setting                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Git account**            | Select your GitHub account (click **New GitHub Connection** on first use).                                               |
| **Project name**           | Defaults to `my-site`; used as both `<project>.<account>.workers.dev` and the GitHub repo name. Change it before deploy. |
| **D1 database**            | Keep **Create new** with the default name.                                                                               |
| **Database location hint** | Pick the region closest to most of your readers. See [Enable D1 read replication](#3-enable-d1-read-replication).        |
| **R2 bucket**              | Keep **Create new** with the default name.                                                                               |
| **AUTH_SECRET**            | Keep the generated value or provide a 32+ byte random string for session signing. Do not change it after going live.     |

Wait to create the admin account until after binding your custom domain in [Before going live](#before-going-live), so your session does not break when switching domains.

### Clone locally (recommended)

Clone the generated repository if you want to manage `wrangler.toml` in Git, customize code, or upgrade locally (pushing to `main` redeploys automatically):

```bash
git clone git@github.com:<github-user>/<repo>.git
cd <repo>
npm install
```

All steps in the next section can also be completed in the Cloudflare dashboard without cloning.

## Before going live

Complete these steps before creating your admin account.

### 1. Bind a custom domain

1. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) and select your Worker.
2. Go to **Settings → Domains & Routes → Add**.
3. Enter `<your-domain>`.

When the domain uses the same Cloudflare account, DNS records and TLS certificates are provisioned automatically (usually within 1–2 minutes).

### 2. Configure R2 public access

Without `R2_PUBLIC_URL`, uploaded images and videos are proxied through the Worker, consuming Worker quota.

**Connect a custom domain to R2:**

1. Open the [R2 dashboard](https://dash.cloudflare.com/?to=/:account/r2) and select your bucket.
2. Go to **Settings → Public access → Custom Domains → Connect Domain**.
3. Enter a subdomain such as `media.<your-domain>`.
4. Once status changes from `Initializing` to `Active`, copy the Public URL (`https://<media-domain>`, no trailing slash). Do not use `r2.dev` in production (it is rate-limited).

If status stays on `Initializing`, remove any conflicting DNS record for that subdomain in Cloudflare DNS.

**Set `R2_PUBLIC_URL` on the Worker** using either option:

- **Dashboard**: [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → Worker → **Settings → Variables and Secrets → Add** (`R2_PUBLIC_URL` = `https://<media-domain>`). Because `wrangler.toml` sets `keep_vars = true`, subsequent deploys preserve dashboard variables.
- **`wrangler.toml`**:

  ```toml
  [vars]
  R2_PUBLIC_URL = "https://<media-domain>"
  ```

  Push to `main` or run `npm run deploy`.

Verify by checking an uploaded image's `<img src>`: it should point to `https://<media-domain>/...`.

### 3. Enable D1 read replication

Without read replication, every D1 read query travels to the database's single region. Measured from Tokyo against a Western North America D1 primary:

| Read replication | Single query | Home page |
| ---------------- | ------------ | --------- |
| Off              | ~125 ms      | ~1.0 s    |
| On               | ~20 ms       | ~0.4 s    |

Read replication places read-only replicas across Cloudflare's regions at no extra charge (D1 still bills by rows read and written).

1. Open [D1](https://dash.cloudflare.com/?to=/:account/workers/d1) and select your database.
2. Go to **Settings → Enable Read Replication** (or set `read_replication.mode = "auto"` via API per Cloudflare's [read replication guide](https://developers.cloudflare.com/d1/best-practices/read-replication/)).

No `wrangler.toml` change is needed—Jant already uses the D1 Sessions API. Writes and signed-in author requests always start on the primary so stale replicas cannot log you out.

You can measure single-query latency by comparing `/healthz` (no DB) against `/readyz` (one D1 query) over a reused connection:

```bash
curl -s -o /dev/null -w '%{url_effective}  %{time_total}s\n' 'https://<your-domain>/{healthz,healthz,readyz,readyz,readyz}'
```

Subtract the second `healthz` from the fastest `readyz` to estimate one D1 round trip from your location.

### 4. Enable automatic image resizing (optional)

With [Image Transformations](https://developers.cloudflare.com/images/transform-images/), Jant requests responsive image sizes instead of full-resolution originals, and converts HEIC photos uploaded through the API to JPEG. The first 5,000 transformations per month are free (~$0.50 per 1,000 after).

> Requires the R2 custom domain from step 2.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), select your domain.
2. Go to **Images → Transformations** and toggle the domain **On**.
3. Set `IMAGE_TRANSFORM_URL` on the Worker (same method as `R2_PUBLIC_URL`):

```text
https://<media-domain>/cdn-cgi/image
```

## Initialize the admin account

Open `https://<your-domain>` and complete the setup screen (admin email, password, and site name). See [Configuration](configuration.md) for additional settings.

## Local development first, then deploy

Scaffold a project locally:

```bash
npm create jant@latest jant-site
cd jant-site
```

`pnpm create jant@latest jant-site` and `yarn create jant@latest jant-site` also work; pass `.` to scaffold in the current directory. `create-jant` installs dependencies, initializes git if needed, generates `.dev.vars` with a local `AUTH_SECRET`, and creates a `wrangler.toml` wired for D1 and R2.

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to finish local setup. Override the port with `PORT=8787 npm run dev`.

### Deploy to Cloudflare

Ensure R2 is enabled first (see [Prerequisites](#prerequisites)), then run:

```bash
npm run deploy
```

`npm run deploy` runs `jant deploy`. On a new project (`database_id = "local"` in `wrangler.toml`), the first run automatically:

1. Runs `wrangler login` if you are not signed in.
2. Prompts for a Cloudflare account if you have more than one, saving `account_id` to `wrangler.toml`.
3. Creates (or reuses) D1 database `<project>-db` and R2 bucket `<project>-media`, writing `database_id` into `wrangler.toml`.
4. Generates and uploads a production `AUTH_SECRET` secret if none exists (separate from `.dev.vars`; do not change it after launch).

Every deploy then applies D1 migrations and backfills, and uploads the Worker and static assets. Commit the updated `wrangler.toml` (with its real `database_id`), then finish [Before going live](#before-going-live).

If the first deploy fails partway through, `database_id` resets to `"local"` and re-running `npm run deploy` reuses any created resources.

To pin the D1 database to a specific region before the first deploy, create it manually (`wnam`, `enam`, `weur`, `eeur`, `apac`, or `oc`) while leaving `database_id = "local"` in `wrangler.toml`:

```bash
npx wrangler d1 create <project>-db --location weur
```

## Advanced configuration

### Automatic deploys via GitHub Actions

Projects created by `create-jant` include `.github/workflows/deploy.yml`, which runs `jant deploy --ci`. After running `npm run deploy` once locally and committing `wrangler.toml`, add two repository secrets under **Settings → Secrets and variables → Actions** to deploy on every push to `main`:

- `CF_ACCOUNT_ID`: [Cloudflare dashboard](https://dash.cloudflare.com/) → any Worker or Pages project → right sidebar **Account ID**.
- `CF_API_TOKEN`: [API Tokens](https://dash.cloudflare.com/profile/api-tokens) → **Create Token** → **Edit Cloudflare Workers** template (covers Worker deploy, D1, and R2), scoped to your account and zone. Copy it immediately.

Without these secrets, the workflow skips deployment without failing. For one-click deploy repos, do not add these secrets—Cloudflare already deploys on push, so adding them deploys twice.

### Deploying under a subpath

To host Jant under a subpath such as `<your-domain>/blog`:

1. Set `SITE_PATH_PREFIX` in `wrangler.toml` (assets are built under `/blog/_assets/*`):

   ```toml
   [vars]
   SITE_PATH_PREFIX = "/blog"
   ```

2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), select your domain → **Workers Routes → Add route**, set `<your-domain>/blog*`, and select your Worker.

`SITE_ORIGIN` accepts only an origin (`scheme + host + port`); any subpath must go in `SITE_PATH_PREFIX`. See [Configuration § Public URL and subpath](configuration.md#public-url-and-subpath).

## Upgrade

Run `npm install @jant/core@latest`, then push to `main` or run `npm run deploy`. See [Upgrading](upgrading.md) for backup steps and 0.x upgrade notes.

## Common errors

- `uses R2 which is only available with an R2 subscription`: R2 is not enabled. Enable it in the [R2 dashboard](https://dash.cloudflare.com/?to=/:account/r2).
- `Authentication error [code: 10000]`: not logged in or token expired. Run `npx wrangler login`.
- `database_id "..." is invalid`: `database_id` in `wrangler.toml` does not match a database in this account. Reset it to `"local"` and run `npm run deploy`.
- `A worker with this name already exists`: change `name` at the top of `wrangler.toml`.
- Custom domain SSL stuck on pending: remove the conflicting DNS record for that subdomain in Cloudflare DNS.

## What's next

- [Configuration](configuration.md): environment variables and site settings
- [Writing and organizing](writing-and-organizing.md): posts, Threads, and Collections
- [Backups and recovery](backups.md): scheduled D1 and R2 backups
