# Backups and recovery

A complete Jant backup covers **both the database and media storage**. Without the database, posts, Collections, settings, and media metadata are lost; without media storage, the binary files referenced by those records are lost.

Backup scope:

- **Content**: `post`, `collection`, `nav_item`, `path_registry`, media records
- **Configuration**: `site_setting`
- **Auth**: `user`, `session`, `account`, `api_token`, `verification`
- **Binary**: uploaded media files (local disk or S3-compatible bucket)

For CLI flags and archive formats, see [Export and import](export-and-import.md).

## Back up or restore with an AI assistant

This page is also served as raw Markdown at `https://jant.me/docs/backups.md`. To have an AI coding tool (such as Claude Code or Codex) run a backup, write a scheduled backup script, or walk through a restore, open your site directory and send:

```text
Read https://jant.me/docs/backups.md and help me back up (or restore) this Jant site. Detect my deployment setup first (Cloudflare, Docker, or Node/Postgres/S3), make sure both the database and media are covered, and ask for confirmation before running any destructive command (--replace, rm, dropdb, or service stop).
```

## Deleted media recycle window

When media is deleted (manually, via orphan cleanup, or by deleting a post), the database row is removed and the original storage key is freed immediately so the URL returns 404 right away.

- **S3-compatible storage (including R2 via S3 API)**: objects are moved to an internal `trash/` key recorded in `storage_purge` and permanently deleted after a **30-day retention window** by `jant uploads cleanup`. Objects can be recovered from `trash/` during those 30 days.
- **R2 Workers binding and local disk**: deletion is immediate with no recycle window.

This only guards against accidental deletion for 30 days—it does not replace full backups and does not apply to full-site teardown.

## Choosing the right tool

| Goal                                        | Tool                                            |
| ------------------------------------------- | ----------------------------------------------- |
| Move content between Jant sites             | `site export` / `site import`                   |
| Restore exact IDs and storage keys          | `site snapshot export` / `site snapshot import` |
| Recover from production infrastructure loss | Database backup + media backup                  |

Commands below auto-detect the runtime by default. In production, pass `--remote` or `--node` explicitly (see [Export and import § Runtime targets](export-and-import.md#runtime-targets)).

## Site snapshot

Snapshots are portable across deployments:

```bash
mkdir -p backups
npx jant site snapshot export --output ./backups/jant-site-snapshot-$(date +%F).zip
npx jant site snapshot export --remote --config ./wrangler.toml --output ./backups/jant-site-snapshot-$(date +%F).zip
```

For Node + Postgres, pass `--node` explicitly:

```bash
DATABASE_URL=postgres://... npx jant site snapshot export --node --output ./backups/jant-site-snapshot-$(date +%F).zip
```

Restoring requires `--replace` to prevent accidental overwrites:

```bash
npx jant site snapshot import --path ./backups/jant-site-snapshot-2026-03-30.zip --replace
npx jant site snapshot import --remote --config ./wrangler.toml --path ./backups/jant-site-snapshot-2026-03-30.zip --replace
```

`--replace` wipes and reloads content tables (`post`, `collection`, `nav_item`, `collection_directory_item`, `thread_collection`, `media`, `path_registry`) without touching auth tables (`user`, `session`, `api_token`, etc.). See [Export and import § Site snapshot](export-and-import.md#site-snapshot-site-snapshot) for `--skip-objects` and `--allow-missing-objects`.

## Docker and Node

### Docker Compose (default layout)

Default data paths are `data/jant.sqlite` and `data/media/`. Stop the stack before archiving so SQLite flushes `jant.sqlite-wal` cleanly, and include `jant.sqlite*` in case any WAL file remains:

```bash
docker compose down
mkdir -p backups
tar -czf ./backups/jant-full-$(date +%F).tar.gz data/jant.sqlite* data/media
docker compose up -d
```

Remove existing data before restoring so stale files in `data/media/` or a leftover `jant.sqlite-wal` cannot corrupt the restored database:

```bash
docker compose down
rm -rf data/jant.sqlite* data/media
tar -xzf ./backups/jant-full-2026-03-30.tar.gz
docker compose up -d
```

### Node + SQLite + local media

Stop the process manager, then archive `DATA_DIR` (default `./data`) and `LOCAL_STORAGE_PATH` (default `<DATA_DIR>/media`), including all `jant.sqlite*` files:

```bash
set -a; source .env; set +a
mkdir -p backups
tar -czf "./backups/jant-full-$(date +%F).tar.gz" \
  "${DATA_DIR:-./data}"/jant.sqlite* \
  "${LOCAL_STORAGE_PATH:-${DATA_DIR:-./data}/media}"
```

If `DATABASE_URL` points to a custom SQLite path, archive that file along with its `-wal` file. Delete the database file and its `-wal`/`-shm` files before restoring.

### Node + Postgres

```bash
set -a; source .env; set +a
mkdir -p backups
pg_dump "$DATABASE_URL" > ./backups/jant-db-$(date +%F).sql
```

If using local media storage, back up `LOCAL_STORAGE_PATH` separately:

```bash
tar -czf ./backups/jant-media-$(date +%F).tar.gz data/media
```

Before restoring, stop Jant and ensure the target database is empty (`dropdb && createdb` if needed):

```bash
psql "$DATABASE_URL" < ./backups/jant-db-2026-03-30.sql
```

### Node + S3-compatible storage

Back up the database and object bucket separately. Jant reads `S3_*` variables while AWS CLI uses `AWS_*` or `~/.aws/credentials`, so configure AWS CLI credentials or `--profile` independently:

```bash
set -a; source .env; set +a
mkdir -p backups

# Database
pg_dump "$DATABASE_URL" > ./backups/jant-db-$(date +%F).sql

# Objects (AWS S3)
aws s3 sync "s3://$S3_BUCKET" "./backups/media-$(date +%F)/"

# Objects (S3-compatible, e.g. R2, B2, MinIO)
aws s3 sync "s3://$S3_BUCKET" "./backups/media-$(date +%F)/" \
  --endpoint-url "$S3_ENDPOINT" \
  --profile your-s3-compatible-profile
```

To restore objects from a local copy:

```bash
aws s3 sync "./backups/media-2026-03-30/" "s3://$S3_BUCKET"
```

When bucket versioning or cross-region replication is enabled, prefer restoring directly in the storage console rather than syncing from a local copy.

## Cloudflare Workers

Use both layers for D1 + R2 deployments:

1. **Off-platform exports**: schedule SQL and snapshot exports via `--remote` (requires `wrangler login` or `CLOUDFLARE_API_TOKEN`):

   ```bash
   mkdir -p backups
   npx jant db export --remote --config ./wrangler.toml --output ./backups/jant-db-$(date +%F).sql
   npx jant site snapshot export --remote --config ./wrangler.toml --output ./backups/jant-site-snapshot-$(date +%F).zip
   ```

2. **In-platform recovery**: D1 Time Travel for point-in-time database restore, plus R2 lifecycle/replication policies.

`db export` produces raw SQL rows only; `site snapshot export` bundles content and referenced objects.

## Recovery checklist

### Cloudflare

1. **Database**:
   - Within D1's Time Travel window: `npx wrangler d1 time-travel restore <db> --timestamp=<time>`.
   - From a snapshot: `npx jant site snapshot import --remote --replace`.
   - From a `db export` SQL file (contains rows without schema):
     1. Create an empty database: `npx wrangler d1 create <db>-restored` and update `database_id` in `wrangler.toml`.
     2. Create tables with `npx jant migrate --remote` using the matching `@jant/core` version.
     3. Import rows: `npx wrangler d1 execute <db>-restored --remote --file=./backups/jant-db-<date>.sql`.
     4. Redeploy the Worker so it binds to the new database.
2. **Media**: restore missing objects from R2 versioning or offline backup.
3. **Redeploy**: only needed if D1 or R2 bindings in `wrangler.toml` changed.
4. **Verify**: check the homepage, Collections, media URLs, and Settings.

### Docker or Node

1. Stop Jant.
2. Clear old data and restore the database (`tar -xzf` or `psql`).
3. Restore local media or S3 objects.
4. Start Jant.
5. Verify posts, Collections, uploads, and feeds.

Test a full restore into a clean environment at least once to confirm your backup files are usable.

## What's next

- [Export and import](export-and-import.md): export/import flags and archive layout
- [Automation and API](automation-and-api.md): scripting and scheduling tasks
- [GitHub Sync](github-sync.md): continuous Git backup of post Markdown
