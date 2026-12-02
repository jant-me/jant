# 升级

## 升级前

先备份数据库和媒体文件（见[备份与恢复](backups.md)）。从 0.x 版本升级的站点，先完成[从 0.x 升级](#从-0x-升级)中的检查项。

## 用 AI 助手升级

本页同时提供纯 Markdown 版本（`https://jant.me/docs/upgrading.md`）。在站点项目目录中向 Claude Code、Codex 等支持执行命令的 AI 助手发送：

```text
阅读 https://jant.me/docs/upgrading.md 并帮我把当前 Jant 站点升级到最新版本。先检查当前部署方式和版本，提醒我做好备份，若从 0.x 升级则逐项核对迁移清单，部署前向我确认。
```

## 升级步骤

### Cloudflare

```bash
npm install @jant/core@latest
```

提交 `package.json` 与 lockfile 并推送到 `main`，或直接运行 `npm run deploy`。

### Docker Compose

```bash
docker compose pull
docker compose up -d
```

### Docker（不使用 Compose）

拉取新镜像、执行迁移，再用新镜像重建应用容器：

```bash
docker pull owenyoung/jant:1
docker run --rm -e AUTH_SECRET=<auth-secret> -v "$(pwd)/data:/var/lib/jant" owenyoung/jant:1 jant migrate
```

### Node

安装新版 `@jant/core`，执行 `jant migrate`，再重启 `jant start`。

### Jant 托管

托管版自动升级，无需手动操作。

## 从 0.x 升级

### 所有站点

核对以下环境变量：

- `NOINDEX` 等布尔开关只接受 `true` 或 `false`（不再接受 `1` 或 `yes`）。
- `RATE_LIMIT_DISABLED=true` 改为 `RATE_LIMIT_ENABLED=false`。
- `SITE_ORIGIN` 仅填 origin（如 `https://example.com`），子路径移至 `SITE_PATH_PREFIX`。
- `CORS_ORIGINS` 留空表示关闭跨域访问；如需允许全部来源，删除该行。

此前在 Discover 中仅开启「精选收录」的站点，升级后该开关会被关闭；如需继续收录，在 **设置 → 常规** 重新勾选「允许我的博客出现在 Jant Discover 中」。

原有路径为 `/subscribe` 的帖子，升级后该路径将由内建订阅页接管。

### Cloudflare 站点

在升级 `@jant/core` 的同一次提交中，同步更新部署 workflow 与 `AGENTS.md`：

```bash
curl -fsSL -o .github/workflows/deploy.yml https://raw.githubusercontent.com/jant-me/jant-starter/main/.github/workflows/deploy.yml
curl -fsSL -o AGENTS.md https://raw.githubusercontent.com/jant-me/jant-starter/main/AGENTS.md
rm -rf .agents/skills .claude/skills
```

使用 pnpm 或 Yarn 时，从同包管理器新建的模板项目中复制对应 workflow。

在 `wrangler.toml` 顶部（第一个 `[section]` 之前）添加 `keep_vars = true`，并核对 Cloudflare 控制台中的环境变量是否完整。

### Docker 与 Node

- 不使用 Compose 且位于反向代理后方时，设置 `TRUST_PROXY=true`。
- 将 `.env.node` 重命名为 `.env`。

### 自定义 CSS

| 以前                  | 现在                      |
| --------------------- | ------------------------- |
| `--site-elevated-bg`  | `--site-page-bg`          |
| `--site-nav-hover-bg` | `--site-subtle-bg`        |
| `--search-mark-*`     | `--site-search-mark-*`    |
| `--content-max-width` | `--layout-body-max-width` |
| `--content-gap`       | `--site-feed-rhythm`      |

`data-page` 已移至 `<body>`，原连写的选择器需改为后代选择器：`[data-page="post"] article[data-post]`。

### 脚本与 API

| 以前                                 | 现在                           |
| ------------------------------------ | ------------------------------ |
| `jant export`                        | `jant db export`               |
| `jant import-site`                   | `jant site import`             |
| `jant site export <url>`             | `jant site export --url <url>` |
| `jant site export --directory <dir>` | `--output <dir>`               |
| `/api/upload/:id`                    | `/api/media/:id`               |
| `GET /api/public/posts`（列表）      | `GET /api/public/threads`      |

`GET /api/search` 需携带 API token，`nextCursor` 需原样回传。0.8 至 0.11 的完整 API 变更见[发布说明](https://github.com/jant-me/jant/releases)。
