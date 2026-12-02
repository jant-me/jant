# 备份与恢复

完整的 Jant 备份必须**同时包含数据库和媒体存储**。只备份数据库会丢失上传的媒体文件；只备份媒体会丢失帖子、合集、配置和元数据。

完整备份覆盖四层数据：

- **内容**：`post`、`collection`、`nav_item`、`path_registry`、媒体记录
- **配置**：`site_setting`
- **认证**：`user`、`session`、`account`、`api_token`、`verification`
- **文件**：上传的媒体文件本身（本地目录或 S3 兼容存储桶）

导出/导入命令的完整参数与归档格式见[导出与导入](export-and-import.md)。

## 用 AI 助手备份与恢复

本页同时提供纯 Markdown 版本（`https://jant.me/docs/backups.md`）。在站点项目目录中向 Claude Code、Codex 等支持执行命令的 AI 助手发送：

```text
阅读 https://jant.me/docs/backups.md 并帮我备份（或恢复）当前 Jant 站点，或编写定时备份脚本。先识别我的部署方式（Cloudflare、Docker 或 Node / Postgres / S3），确保同时覆盖数据库和媒体文件；执行任何破坏性操作（如 --replace、rm、dropdb 或停止服务）前先向我确认。
```

## 已删除媒体的回收期

删除媒体（手动删除、草稿孤立文件清理或随帖子删除）时，数据库记录会被移除且原始存储 key 立即释放，原 URL 立刻返回 404。

- **支持服务端复制的对象存储（S3 兼容存储，含通过 S3 API 访问的 Cloudflare R2）**：文件会先移入内部 `trash/` 前缀并记录在 `storage_purge` 表中，保留 **30 天** 后由 `jant uploads cleanup` 物理删除；30 天内可从 `trash/` 恢复。
- **R2 Workers binding 与本地磁盘**：立即物理删除，无回收期。

回收期只用于防范 30 天内的误删，不能替代完整备份，也不适用于整站删除。

## 工具选择

| 需求                     | 使用                                            |
| ------------------------ | ----------------------------------------------- |
| 跨 Jant 站点迁移内容     | `site export` / `site import`                   |
| 按原样恢复 ID 与存储 key | `site snapshot export` / `site snapshot import` |
| 应对生产环境故障与丢数   | 数据库备份 + 媒体备份                           |

下文命令默认自动推导运行环境；生产环境请显式传入 `--remote` 或 `--node`（见[导出与导入 § 运行环境](export-and-import.md#运行环境)）。

## 站点快照（`site snapshot`）

快照与底层部署解耦，可跨环境恢复：

```bash
mkdir -p backups
npx jant site snapshot export --output ./backups/jant-site-snapshot-$(date +%F).zip
npx jant site snapshot export --remote --config ./wrangler.toml --output ./backups/jant-site-snapshot-$(date +%F).zip
```

Node + Postgres 部署应显式传 `--node`：

```bash
DATABASE_URL=postgres://... npx jant site snapshot export --node --output ./backups/jant-site-snapshot-$(date +%F).zip
```

恢复时必须显式传 `--replace`，防止误覆盖：

```bash
npx jant site snapshot import --path ./backups/jant-site-snapshot-2026-03-30.zip --replace
npx jant site snapshot import --remote --config ./wrangler.toml --path ./backups/jant-site-snapshot-2026-03-30.zip --replace
```

`--replace` 会清空并重写目标库中的内容表（`post`、`collection`、`nav_item`、`collection_directory_item`、`thread_collection`、`media`、`path_registry`），不动 `user`、`session`、`api_token` 等认证表。`--skip-objects`、`--allow-missing-objects` 等选项见[导出与导入 § 站点快照](export-and-import.md#站点快照site-snapshot)。

## Docker 与 Node

### Docker Compose（默认布局）

默认数据路径为 `data/jant.sqlite` 与 `data/media/`。备份前先停服务，让 SQLite 将 `jant.sqlite-wal` 合并入主文件，并打包所有 `jant.sqlite*`：

```bash
docker compose down
mkdir -p backups
tar -czf ./backups/jant-full-$(date +%F).tar.gz data/jant.sqlite* data/media
docker compose up -d
```

恢复前先清空旧数据，避免残留媒体文件或旧 `jant.sqlite-wal` 损坏恢复后的数据库：

```bash
docker compose down
rm -rf data/jant.sqlite* data/media
tar -xzf ./backups/jant-full-2026-03-30.tar.gz
docker compose up -d
```

### Node + SQLite + 本地媒体

停止进程管理器后，归档 `DATA_DIR`（默认 `./data`）和 `LOCAL_STORAGE_PATH`（默认 `<DATA_DIR>/media`），包含全部 `jant.sqlite*` 文件：

```bash
set -a; source .env; set +a
mkdir -p backups
tar -czf "./backups/jant-full-$(date +%F).tar.gz" \
  "${DATA_DIR:-./data}"/jant.sqlite* \
  "${LOCAL_STORAGE_PATH:-${DATA_DIR:-./data}/media}"
```

若 `DATABASE_URL` 指定了自定义 SQLite 路径，备份该文件及其同目录的 `-wal` 文件；恢复前同样先删除原库及 `-wal`、`-shm` 文件。

### Node + Postgres

```bash
set -a; source .env; set +a
mkdir -p backups
pg_dump "$DATABASE_URL" > ./backups/jant-db-$(date +%F).sql
```

若媒体仍在本地，单独备份 `LOCAL_STORAGE_PATH`：

```bash
tar -czf ./backups/jant-media-$(date +%F).tar.gz data/media
```

恢复前停止 Jant，并确保目标库为空（必要时先执行 `dropdb && createdb`）：

```bash
psql "$DATABASE_URL" < ./backups/jant-db-2026-03-30.sql
```

### Node + S3 兼容存储

数据库与对象存储分别备份。Jant 使用 `S3_*` 环境变量，AWS CLI 使用 `AWS_*` 或 `~/.aws/credentials`，两者不共用，需单独配置凭据或 `--profile`：

```bash
set -a; source .env; set +a
mkdir -p backups

# 数据库
pg_dump "$DATABASE_URL" > ./backups/jant-db-$(date +%F).sql

# 对象（AWS S3）
aws s3 sync "s3://$S3_BUCKET" "./backups/media-$(date +%F)/"

# 对象（S3 兼容服务，如 R2、B2、MinIO）
aws s3 sync "s3://$S3_BUCKET" "./backups/media-$(date +%F)/" \
  --endpoint-url "$S3_ENDPOINT" \
  --profile your-s3-compatible-profile
```

从本地副本反向恢复：

```bash
aws s3 sync "./backups/media-2026-03-30/" "s3://$S3_BUCKET"
```

如果存储桶已开启版本控制或跨区域复制，优先通过对象存储控制台还原，本地 sync 仅作离线补充。

## Cloudflare Workers

D1 + R2 部署建议同时配置两层备份：

1. **平台外副本**：定期通过 `--remote` 导出 SQL 和快照（需已执行 `wrangler login` 或设置 `CLOUDFLARE_API_TOKEN`）：

   ```bash
   mkdir -p backups
   npx jant db export --remote --config ./wrangler.toml --output ./backups/jant-db-$(date +%F).sql
   npx jant site snapshot export --remote --config ./wrangler.toml --output ./backups/jant-site-snapshot-$(date +%F).zip
   ```

2. **平台内恢复**：利用 D1 Time Travel 按时间点回滚，并为 R2 配置生命周期或跨桶复制策略。

`db export` 仅导出数据行 SQL，`site snapshot export` 包含内容与引用对象。

## 恢复清单

### Cloudflare

1. **数据库**：
   - 在 D1 Time Travel 窗口内：执行 `npx wrangler d1 time-travel restore <db> --timestamp=<time>`。
   - 使用快照：执行 `npx jant site snapshot import --remote --replace`。
   - 使用 `db export` 的 SQL 文件（仅含数据行，不含建表语句）：
     1. 新建空库：`npx wrangler d1 create <db>-restored`，并将 `database_id` 写入 `wrangler.toml`。
     2. 用导出时同版本的 `@jant/core` 执行 `npx jant migrate --remote` 建表。
     3. 导入数据：`npx wrangler d1 execute <db>-restored --remote --file=./backups/jant-db-<date>.sql`。
     4. 重新部署 Worker 以切换到新数据库。
2. **媒体**：从 R2 版本控制或离线备份补齐缺失对象。
3. **重新部署**：仅在 `wrangler.toml` 中的 D1 或 R2 绑定有变更时需要。
4. **验证**：检查首页、合集页、媒体 URL 与设置页。

### Docker 或 Node

1. 停止 Jant。
2. 清理旧数据并恢复数据库（`tar -xzf` 或 `psql`）。
3. 恢复本地媒体或 S3 对象。
4. 启动 Jant。
5. 验证帖子、合集、上传与 feed。

建议至少在干净环境中完整演练一次恢复流程，确认备份文件可用。

## 接下来

- [导出与导入](export-and-import.md)：命令参数与归档格式
- [自动化与 API](automation-and-api.md)：定时任务与脚本自动化
- [GitHub 同步](github-sync.md)：帖子 Markdown 的持续 Git 备份
