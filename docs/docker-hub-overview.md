# Jant

Jant is a self-hosted, single-author personal blog for Notes, Links, Quotes, Threads, and Collections.

The official Docker image is `owenyoung/jant` (Node runtime). The official Compose file runs database migrations and data backfills before starting the app; the image on its own exits if the database has unapplied migrations.

> To have an AI assistant run the setup on your server, send it: `Read https://jant.me/docs/install.md and help me set up a Jant site.`

## Quick Start with Docker Compose

Download the official Compose and environment template files:

```bash
curl -O https://raw.githubusercontent.com/jant-me/jant/main/compose.yml
curl -o .env https://raw.githubusercontent.com/jant-me/jant/main/.env.example
mkdir -p data/media
```

The container runs as UID `1000`. On Linux, grant ownership of the data directory first:

```bash
sudo chown -R 1000:1000 data
```

Set `AUTH_SECRET` in `.env`, then start Jant:

```bash
docker compose up -d
```

Open `http://127.0.0.1:3000` to finish setup.

## Run the Official Image Directly

Use `docker run` when running a single container without Compose. Run migrations first, and again after every image upgrade:

```bash
docker run --rm \
  -e AUTH_SECRET=<auth-secret> \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1 \
  jant migrate

docker run -d \
  --name jant \
  -p 3000:3000 \
  -e AUTH_SECRET=<auth-secret> \
  -e TRUST_PROXY=false \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1
```

Set `TRUST_PROXY=true` when the container sits behind Caddy, Nginx, Traefik, or another reverse proxy you control.

## Pin a Version

Use an exact image tag for repeatable deployments:

```bash
IMAGE=owenyoung/jant:<version> docker compose up -d
```

## Required Configuration

- `AUTH_SECRET` — required (at least 32 characters; generate with `openssl rand -base64 32`)
- `SITE_ORIGIN` — optional; sets canonical URLs for RSS, sitemaps, and auth callbacks
- `SITE_PATH_PREFIX` — optional; mount Jant under a subpath such as `/blog`

## Data Storage

The image stores data under `/var/lib/jant` inside the container. With the default Compose file, that maps to `./data` on the host:

- `./data/jant.sqlite`
- `./data/media/`

## Documentation

- Full Docker deployment guide: https://jant.me/docs/deployment-docker
- Configuration reference: https://jant.me/docs/configuration
- Upgrading: https://jant.me/docs/upgrading
- Backups and recovery: https://jant.me/docs/backups
- Export and import: https://jant.me/docs/export-and-import
- Source repository: https://github.com/jant-me/jant
