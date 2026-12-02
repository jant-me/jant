# 命令行

`jant` 命令随 `@jant/core` 一起安装。在 Jant 项目目录中用 `npx jant <命令>` 运行；Docker 镜像中 `jant` 已在 `PATH` 里。`jant --help` 列出所有公开命令，`jant <命令> --help` 列出单个命令的选项，`jant --version` 打印已安装的版本。传入未知选项时会报错并指明该选项。选项必须写在命令名之后：写 `jant migrate --remote`，不要写 `jant --remote migrate`（后者会被拒绝）。

本页列出的命令和选项只在大版本中改动。`jant` 还包含少量未列在 `--help` 中的内部构建和运维命令，它们在任何版本都可能变动。

## 命令怎么连到站点

命令通过两种方式连接站点。

**直接读写数据库。** `migrate`、`reset-password`、`db export` 和 `site snapshot` 系列命令直接读写数据库，通过以下选项指定目标数据库：

| 选项           | 用途                                                   |
| -------------- | ------------------------------------------------------ |
| `--local`      | 本地 D1，即 `npm run dev` 使用的数据库                 |
| `--remote`     | `wrangler.toml` 中的 D1 数据库                         |
| `--node`       | Node 运行时的数据库，来自 `DATABASE_URL` 或 `DATA_DIR` |
| `--config`     | Wrangler 配置文件（默认 `wrangler.toml`）              |
| `--env`        | Wrangler 环境名                                        |
| `--database`   | D1 绑定名（默认 `DB`）                                 |
| `--persist-to` | 本地 D1 状态目录                                       |

不传运行时选项时，设置了 `DATABASE_URL` 或 `DATA_DIR` 就使用 Node 运行时，否则使用本地 D1。当前目录下的 `.env` 会先被读取，详见 [`.env` 文件](configuration.md#envnode-和-docker)。

如果一个数据库中包含多个站点（托管环境），需指明目标站点：`--site` 传站点 key 或 ID，`--host` 传域名（子路径站点配合 `--path-prefix`），或用 `--url` 传完整 URL。多站点场景下的 `--site`、`--host` 和 `--path-prefix` 服务于托管环境，任何版本都可能变动。

**通过 HTTP。** `site export`、`site import` 和维护命令调用站点 API，可在任何能访问站点的机器上运行，用 `--url` 指定目标站点。`site export` 和 `site import` 使用在 **Settings → API Tokens** 生成的 API 令牌（通过 `JANT_API_TOKEN` 或 `--token` 传入）。维护命令使用服务端的 `INTERNAL_ADMIN_TOKEN`（通过该环境变量或 `--token` 传入）；省略 `--url` 时，从环境变量或 `wrangler.toml` 读取 `SITE_ORIGIN` 和 `SITE_PATH_PREFIX`。由于维护命令调用 `/api/internal/*`，需使用与服务端相同的 Jant 版本运行。

## 初始化与运行

### `jant setup`

无需打开浏览器即可创建管理员账户和站点，效果与 `/setup` 引导页相同。密码从标准输入读取。已完成初始化的站点不会被改动，因此每次启动都运行也是安全的。仅支持单站点 Node 运行时。

```bash
printf '%s' "$OWNER_PASSWORD" | npx jant setup --email owner@example.com --password-stdin
```

| 选项               | 用途                                          |
| ------------------ | --------------------------------------------- |
| `--email`          | 管理员登录邮箱（必填）                        |
| `--password-stdin` | 从标准输入读取管理员密码（必填）              |
| `--site-name`      | 站点名称                                      |
| `--language`       | 站点发布语言，BCP 47 标签（默认 `en`）        |
| `--time-zone`      | 站点 IANA 时区（默认 `UTC`）                  |
| `--site-id`        | 使用指定 ID 创建站点，不随机生成              |
| `--node`           | 即使未设置 `DATABASE_URL`，也使用 Node 运行时 |

### `jant start`

启动 Node.js 服务器。不接受命令行选项，所有配置来自环境变量（见[配置](configuration.md)）。存在未执行的数据库迁移时会直接退出并提示先运行 `jant migrate`。

### `jant migrate`

执行待应用的数据库迁移和数据回填。`jant deploy` 和 Docker Compose 会自动运行该命令。

| 选项                                                                               | 用途                                    |
| ---------------------------------------------------------------------------------- | --------------------------------------- |
| `--local`、`--remote`、`--node`、`--config`、`--env`、`--database`、`--persist-to` | 目标数据库，见[上文](#命令怎么连到站点) |

### `jant deploy`

先执行远端数据库迁移，再用对应的静态资源目录部署到 Cloudflare Workers。`--` 之后的参数原样传给 `wrangler deploy`。使用 Wrangler 的 `--dry-run` 时需同时传入 `--skip-migrate`（因为迁移在 Wrangler 启动前执行），且首次部署不支持 `--dry-run`。

用 `create-jant` 创建的项目在首次部署时，D1 的 `database_id` 仍为 `"local"`，命令会自动完成 Cloudflare 资源准备：尚未登录时引导登录 Wrangler，按 `wrangler.toml` 中的名称创建 D1 数据库和 R2 存储桶（已存在则直接复用），并将数据库 ID 写回 `wrangler.toml`。如果 Worker 尚未配置 `AUTH_SECRET`，会自动生成并随部署一并设置。部署失败时 `database_id` 会重置回 `"local"`，下次运行可接着继续。在非交互式脚本中运行时，如果未登录或存在多个 Cloudflare 账户，命令会中止并提示需要配置的变量。

`--ci` 用于自动化环境（如 `create-jant` 项目自带的 GitHub workflow）。当 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 均未设置时，命令会跳过部署且不报错，以免使用其他方式部署的仓库在 CI 中失败。它不会执行首次部署：若 `database_id` 仍为 `"local"` 会直接中止，因为首次部署写回的 ID 无法在 CI 中提交。在 GitHub Actions 中，跳过或中止原因也会写入运行摘要。

| 选项             | 用途                                        |
| ---------------- | ------------------------------------------- |
| `--config`、`-c` | Wrangler 配置文件（默认 `wrangler.toml`）   |
| `--env`、`-e`    | Wrangler 环境名                             |
| `--output`、`-o` | 子路径站点的发布目录（默认 `dist/public`）  |
| `--path-prefix`  | 覆盖配置中的 `SITE_PATH_PREFIX`             |
| `--database`     | 迁移使用的 D1 绑定名（默认 `DB`）           |
| `--skip-migrate` | 部署时不执行迁移                            |
| `--ci`           | 自动化部署模式（如 GitHub Actions），见上文 |

### `jant reset-password`

输出一个 15 分钟内有效的一次性密码重置令牌。

| 选项                                                                               | 用途                                    |
| ---------------------------------------------------------------------------------- | --------------------------------------- |
| `--local`、`--remote`、`--node`、`--config`、`--env`、`--database`、`--persist-to` | 目标数据库，见[上文](#命令怎么连到站点) |
| `--site`、`--host`、`--path-prefix`、`--url`                                       | 数据库包含多个站点时指明目标站点        |

## 迁移与备份内容

各命令的适用场景见[导出与导入](export-and-import.md)。

### `jant site export`

将站点导出为 Hugo 站点，输出为 ZIP 压缩包或目录。

```bash
npx jant site export --url https://your-site.example --output ./jant-site-export.zip
```

| 选项              | 用途                                                    |
| ----------------- | ------------------------------------------------------- |
| `--url`           | 站点 URL（必填）                                        |
| `--output`、`-o`  | 输出 `.zip` 路径或空目录（默认 `jant-site-export.zip`） |
| `--pull-media`    | 将导出引用的媒体下载到 `static/media/`（默认开启）      |
| `--no-pull-media` | 保留媒体的原始 URL                                      |
| `--token`         | API 令牌（覆盖 `JANT_API_TOKEN`）                       |

### `jant site import`

将 Hugo 站点导出（目录或 ZIP）导入一个空的目标站点。

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --dry-run
```

| 选项                  | 用途                                              |
| --------------------- | ------------------------------------------------- |
| `--url`               | 站点 URL（必填）                                  |
| `--path`              | 导出目录或 ZIP（默认 `jant-site-export.zip`）     |
| `--dry-run`           | 仅读取并校验导出内容，不请求目标站点              |
| `--skip-remote-media` | 保持帖子正文中的绝对图片 URL 原样，不重新下载上传 |
| `--token`             | API 令牌（覆盖 `JANT_API_TOKEN`）                 |

### `jant site pull-media`

下载已有导出引用的媒体，并将导出改写为指向本地副本。

| 选项             | 用途                                             |
| ---------------- | ------------------------------------------------ |
| `--path`         | 导出 ZIP 或目录（默认 `jant-site-export.zip`）   |
| `--output`、`-o` | `--path` 为 ZIP 时的输出路径（默认覆盖输入文件） |

### `jant site snapshot export`

导出站点快照：包含数据库记录（保留内部 ID 和存储 key）及其引用的媒体文件。快照用于站点备份与恢复，不用于在不同部署方式之间迁移内容。

| 选项                                                                               | 用途                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `--output`、`-o`                                                                   | 输出目录或 `.zip` 路径（默认 `jant-site-snapshot`）       |
| `--force`                                                                          | 覆盖已存在的输出路径                                      |
| `--skip-objects`                                                                   | 跳过存储文件（目标存储已拥有相同存储 key 时使用）         |
| `--bucket`、`--bucket-binding`                                                     | 源 R2 存储桶，按名称或 Wrangler 绑定指定（默认绑定 `R2`） |
| `--local`、`--remote`、`--node`、`--config`、`--env`、`--database`、`--persist-to` | 目标数据库，见[上文](#命令怎么连到站点)                   |
| `--site`、`--host`、`--path-prefix`、`--url`                                       | 数据库包含多个站点时指明目标站点                          |

### `jant site snapshot import`

将快照恢复到站点，替换帖子、合集、导航、媒体和自定义 URL。账户和 API 令牌会保留。

```bash
npx jant site snapshot import --path ./jant-site-snapshot.zip --replace
```

| 选项                                                                               | 用途                                                        |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `--path`                                                                           | 快照目录或 ZIP（默认当前目录）                              |
| `--replace`                                                                        | 确认替换站点现有内容（必填）                                |
| `--remap-site`                                                                     | 将快照的站点 ID 和存储 key 改写为目标站点对应的值           |
| `--allow-missing-objects`                                                          | 快照中缺少数据库引用的存储文件时仍继续导入                  |
| `--bucket`、`--bucket-binding`                                                     | 目标 R2 存储桶，按名称或 Wrangler 绑定指定（默认绑定 `R2`） |
| `--local`、`--remote`、`--node`、`--config`、`--env`、`--database`、`--persist-to` | 目标数据库，见[上文](#命令怎么连到站点)                     |
| `--site`、`--host`、`--path-prefix`、`--url`                                       | 数据库包含多个站点时指明目标站点                            |

### `jant db export`

将整个数据库导出为一个 SQL 文件。

| 选项                                                                               | 用途                                    |
| ---------------------------------------------------------------------------------- | --------------------------------------- |
| `--output`、`-o`                                                                   | 输出 SQL 文件（默认 `jant-export.sql`） |
| `--local`、`--remote`、`--node`、`--config`、`--env`、`--database`、`--persist-to` | 目标数据库，见[上文](#命令怎么连到站点) |

## 维护

以下命令使用 `INTERNAL_ADMIN_TOKEN` 调用站点，均分批执行，可安全重复运行。

### `jant search reindex`

根据存储的帖子正文重建全文搜索索引。

| 选项                | 用途                                        |
| ------------------- | ------------------------------------------- |
| `--url`             | 站点 URL                                    |
| `--limit`           | 每批处理的帖子数（默认 50，最多 500）       |
| `--once`            | 仅执行一批后退出                            |
| `--token`           | 内部管理令牌（覆盖 `INTERNAL_ADMIN_TOKEN`） |
| `--config`、`--env` | 用于读取 `SITE_ORIGIN` 的 Wrangler 配置     |

### `jant posts rebuild-html`

按当前渲染格式重建每篇帖子存储的 HTML。即使不重建，页面仍能正常渲染旧帖子；执行重建可避免每次访问时重复转换。

| 选项                | 用途                                        |
| ------------------- | ------------------------------------------- |
| `--url`             | 站点 URL                                    |
| `--site`            | 多站点服务器上的站点 key 或 ID              |
| `--limit`           | 每批处理的帖子数（默认 50，最多 100）       |
| `--dry-run`         | 仅报告变更范围，不实际写入                  |
| `--once`            | 仅执行一批后退出                            |
| `--token`           | 内部管理令牌（覆盖 `INTERNAL_ADMIN_TOKEN`） |
| `--config`、`--env` | 用于读取 `SITE_ORIGIN` 的 Wrangler 配置     |

### `jant uploads cleanup`

清理已过期的上传会话，并彻底删除已过[回收期](backups.md#已删除媒体的回收期)的已删除媒体。命令会连续分批执行，直到全部清理完成。

| 选项                | 用途                                        |
| ------------------- | ------------------------------------------- |
| `--url`             | 站点 URL                                    |
| `--limit`           | 每批处理的会话数（默认 20，最多 200）       |
| `--once`            | 仅执行一批后退出                            |
| `--token`           | 内部管理令牌（覆盖 `INTERNAL_ADMIN_TOKEN`） |
| `--config`、`--env` | 用于读取 `SITE_ORIGIN` 的 Wrangler 配置     |

### `jant telegram register-webhooks`

为 `TELEGRAM_BOT_TOKENS` 中的每个机器人注册 webhook。适用场景见[Telegram 机器人](configuration.md#telegram-机器人可选)。

| 选项    | 用途                                                                     |
| ------- | ------------------------------------------------------------------------ |
| `--url` | 站点公开 URL（默认读取环境变量中的 `SITE_ORIGIN` 和 `SITE_PATH_PREFIX`） |
