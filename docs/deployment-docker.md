# Deploy with Docker

The official image [`owenyoung/jant`](https://hub.docker.com/r/owenyoung/jant) runs Jant on Node.js. The official Compose file runs database migrations before starting the app; running the image standalone does not auto-migrate and refuses to start against an unmigrated database.

> To have an AI assistant run the setup on your server, send it: `Read https://jant.me/docs/install.md and help me set up a Jant site.` See [Install with an AI assistant](install.md).

## Prerequisites

- [Docker](https://docs.docker.com/engine/install/) and [Docker Compose](https://docs.docker.com/compose/install/)
- A random `AUTH_SECRET` (generate one with `openssl rand -base64 32`)

## Quick start with Docker Compose

Create a directory for config and data, then download the official Compose file and `.env` template:

```bash
mkdir jant-site && cd jant-site
curl -O https://raw.githubusercontent.com/jant-me/jant/main/compose.yml
curl -o .env https://raw.githubusercontent.com/jant-me/jant/main/.env.example
mkdir -p data
```

The container runs as UID `1000`. On Linux, grant ownership of `data/` before starting (not needed on Docker Desktop for macOS or Windows):

```bash
sudo chown 1000:1000 data
```

Set `AUTH_SECRET` in `.env`:

```env
AUTH_SECRET=<auth-secret>
```

Start the stack:

```bash
docker compose up -d
```

Open `http://127.0.0.1:3000` to create the admin account. To use a different host port, set `HOST_PORT=8080` in `.env`.

## Default Compose layout

`compose.yml` defines two services sharing `./data:/var/lib/jant`:

- **`jant-migrate`**: runs `jant migrate` on every `docker compose up`. If migrations fail, `jant` does not start.
- **`jant`**: the application container listening on port `3000`.

After startup, `./data/` contains:

- `jant.sqlite`: SQLite database
- `media/`: uploaded media files

Default environment values (override in `.env` if needed):

| Variable      | Default         | Source  | Purpose                               |
| ------------- | --------------- | ------- | ------------------------------------- |
| `HOST`        | `0.0.0.0`       | image   | Listen address inside the container   |
| `PORT`        | `3000`          | image   | Listen port inside the container      |
| `HOST_PORT`   | `3000`          | Compose | Published port on the host            |
| `DATA_DIR`    | `/var/lib/jant` | image   | Root directory for DB and local media |
| `TRUST_PROXY` | `true`          | Compose | Honor `X-Forwarded-*` headers         |
| `TZ`          | `UTC`           | Compose | Container time zone                   |

## Database

Jant selects the database driver from the `DATABASE_URL` scheme:

- `file:`: SQLite (default)
- `postgres:` or `postgresql:`: Postgres

### SQLite (default)

When `DATABASE_URL` is unset, Jant derives the SQLite path from `DATA_DIR`:

```env
DATA_DIR=/var/lib/jant
DATABASE_URL=file:/var/lib/jant/jant.sqlite
```

With the default volume mount, no database variables are needed in `.env`—the database is created at `./data/jant.sqlite`. Set `DATABASE_URL` explicitly only to use a custom path:

```env
DATABASE_URL=file:/var/lib/jant/custom.sqlite
```

### Switching to Postgres

Set a Postgres connection string in `.env`:

```env
DATABASE_URL=postgres://<user>:<password>@<host>:5432/<db>
```

SQLite is no longer used once switched, though local media continues to use `./data/media/` unless you also switch to S3.

## Media storage

By default, uploads are stored locally in `./data/media/`, which ties media files to the host disk. For long-running deployments, configure S3-compatible storage (AWS S3, Backblaze B2, MinIO, DigitalOcean Spaces, etc.):

```env
STORAGE_DRIVER=s3
S3_ENDPOINT=https://s3.us-east-1.amazonaws.com
S3_BUCKET=my-bucket
S3_REGION=us-east-1
S3_PUBLIC_URL=https://cdn.example.com
S3_ACCESS_KEY_ID=<access-key-id>
S3_SECRET_ACCESS_KEY=<secret-access-key>
```

See [Configuration § Storage](configuration.md#storage) for field details and CORS setup.

## Reverse proxy and public URL

`compose.yml` sets `TRUST_PROXY=true`, so standard reverse proxy setups (Caddy, Nginx, Traefik) work without extra variables.

Two cases require explicit configuration in `.env`:

- **Proxy does not forward `X-Forwarded-Host` / `X-Forwarded-Proto`**: set `SITE_ORIGIN=https://<your-domain>` so RSS, sitemap, exports, and auth callbacks use the right host.
- **Mounted under a subpath** (such as `example.com/blog`): set `SITE_PATH_PREFIX=/blog`. `SITE_ORIGIN` only accepts an origin (`scheme + host + port`) and fails startup if it contains a path.

See [Configuration](configuration.md) for all variables.

## Running with `docker run`

Without Compose, run migrations first, then start the container:

```bash
# Run migrations first
docker run --rm \
  -e AUTH_SECRET=<auth-secret> \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1 \
  jant migrate

# Start the app
docker run -d \
  --name jant \
  -p 3000:3000 \
  -e AUTH_SECRET=<auth-secret> \
  -e TRUST_PROXY=false \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1
```

Set `TRUST_PROXY=true` if running behind a reverse proxy.

## Headless admin setup

To initialize a site from scripts without the browser, run `jant setup` after migrations (reads the password from stdin):

```bash
printf '%s' "$OWNER_PASSWORD" | docker compose run --rm -T jant \
  jant setup --email you@example.com --password-stdin --site-name "My Blog"
```

`docker compose run` loads `.env` and mounts the data volume, so it targets the same SQLite or Postgres database as the app. `--language` defaults to `en` and `--time-zone` defaults to `UTC` (run `jant setup --help` for all flags). The command is idempotent—already-initialized sites are left untouched.

## Updating

Back up `./data` first (see [Backups](#backups)), then pull and restart:

```bash
docker compose pull
docker compose up -d
```

`jant-migrate` applies any new migrations before `jant` starts. If migrations fail, `jant` stays stopped. To pin a specific release, set `IMAGE=owenyoung/jant:<version>` in `.env`. See [Upgrading](upgrading.md) for 0.x upgrade notes.

## Common commands

```bash
docker compose logs -f       # follow logs
docker compose ps            # service status
docker compose down          # stop and remove containers
```

## Backups

Under the default SQLite + local storage setup, back up at least:

- `./data/jant.sqlite` (plus `jant.sqlite-wal` if the container did not stop cleanly)
- `./data/media/`

See [Backups and recovery](backups.md) for automated backup strategies.

## What's next

- [Configuration](configuration.md): environment variables and site settings
- [Writing and organizing](writing-and-organizing.md): posts, Threads, and Collections
- [Backups and recovery](backups.md): database and media backups
