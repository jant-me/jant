# 使用 Docker 部署

官方镜像 [`owenyoung/jant`](https://hub.docker.com/r/owenyoung/jant) 运行 Node.js 版 Jant。官方 Compose 文件会在启动应用前自动执行数据库迁移；单独运行镜像不会迁移，并在数据库未迁移时拒绝启动。

> 如需交给 AI 助手在服务器上完成部署，向 Claude Code、Codex 等发送：`阅读 https://jant.me/docs/install.md 并帮我部署一个 Jant 站点。`

## 前置条件

- [Docker](https://docs.docker.com/engine/install/) 与 [Docker Compose](https://docs.docker.com/compose/install/)
- 一个随机的 `AUTH_SECRET`（可用 `openssl rand -base64 32` 生成）

## 使用 Docker Compose 快速开始

创建站点目录并下载官方 Compose 文件和环境变量模板：

```bash
mkdir jant-site && cd jant-site
curl -O https://raw.githubusercontent.com/jant-me/jant/main/compose.yml
curl -o .env https://raw.githubusercontent.com/jant-me/jant/main/.env.example
mkdir -p data
```

容器内进程以 UID `1000` 运行。Linux 主机需先将 `data` 目录归属设为 `1000:1000`，否则无法创建数据库（macOS 和 Windows 的 Docker Desktop 无需此步）：

```bash
sudo chown 1000:1000 data
```

在 `.env` 中填入生成的 `AUTH_SECRET`：

```env
AUTH_SECRET=<auth-secret>
```

启动服务：

```bash
docker compose up -d
```

访问 `http://127.0.0.1:3000` 创建管理员账号。如端口冲突，在 `.env` 中设置 `HOST_PORT=8080`。

## 默认 Compose 结构

`compose.yml` 启动两个共享 `./data:/var/lib/jant` 数据卷的服务：

- **`jant-migrate`**：每次 `docker compose up` 时执行 `jant migrate`；迁移失败时 `jant` 不会启动。
- **`jant`**：应用容器，监听容器内 `3000` 端口。

启动后，宿主机 `./data/` 目录下会生成：

- `jant.sqlite`：SQLite 数据库
- `media/`：上传的媒体文件

镜像与 Compose 预设的默认值（需要时在 `.env` 中覆盖）：

| 变量          | 默认值          | 来源    | 作用                     |
| ------------- | --------------- | ------- | ------------------------ |
| `HOST`        | `0.0.0.0`       | 镜像    | 容器内监听地址           |
| `PORT`        | `3000`          | 镜像    | 容器内监听端口           |
| `HOST_PORT`   | `3000`          | Compose | 映射到宿主机的端口       |
| `DATA_DIR`    | `/var/lib/jant` | 镜像    | 数据库和本地媒体的根目录 |
| `TRUST_PROXY` | `true`          | Compose | 信任 `X-Forwarded-*` 头  |
| `TZ`          | `UTC`           | Compose | 容器时区                 |

## 数据库

Jant 根据 `DATABASE_URL` 的协议头选择驱动：

- `file:`：SQLite（默认）
- `postgres:` 或 `postgresql:`：Postgres

### SQLite（默认）

`DATABASE_URL` 留空时，Jant 自动基于 `DATA_DIR` 拼接路径，等同于：

```env
DATA_DIR=/var/lib/jant
DATABASE_URL=file:/var/lib/jant/jant.sqlite
```

因此默认 Compose 无需配置数据库环境变量，数据库会自动创建在宿主机的 `./data/jant.sqlite`。仅在需要自定义路径时显式设置：

```env
DATABASE_URL=file:/var/lib/jant/custom.sqlite
```

### 切换到 Postgres

在 `.env` 中设置 Postgres 连接串：

```env
DATABASE_URL=postgres://<user>:<password>@<host>:5432/<db>
```

切换后不再读写 SQLite 文件，但除非同时配置 S3，本地媒体仍存放在 `./data/media/`。

## 媒体存储

默认使用本地存储（`./data/media/`），但媒体会与应用主机绑定，迁移或重建时需要一并搬运。长期运行建议使用 S3 兼容存储（AWS S3、Backblaze B2、MinIO、DigitalOcean Spaces 等）：

```env
STORAGE_DRIVER=s3
S3_ENDPOINT=https://s3.us-east-1.amazonaws.com
S3_BUCKET=my-bucket
S3_REGION=us-east-1
S3_PUBLIC_URL=https://cdn.example.com
S3_ACCESS_KEY_ID=<access-key-id>
S3_SECRET_ACCESS_KEY=<secret-access-key>
```

字段说明与 CORS 配置见[配置 § 存储](configuration.md#存储)。

## 反向代理与公开 URL

Compose 默认开启 `TRUST_PROXY=true`，常规反向代理配置（Caddy、Nginx、Traefik）无需额外调整。

以下两种情况需在 `.env` 中显式配置：

- **反向代理未正确转发 `X-Forwarded-Host` / `X-Forwarded-Proto`**：设置 `SITE_ORIGIN=https://<your-domain>`，保证 RSS、sitemap、导出和登录回调使用正确域名。
- **挂载在子路径下**（如 `example.com/blog`）：设置 `SITE_PATH_PREFIX=/blog`。`SITE_ORIGIN` 仅接受 origin（scheme + host + port），带路径会导致启动失败。

完整变量见[配置](configuration.md)。

## 直接使用 `docker run`

不用 Compose 时，先执行迁移再启动应用容器：

```bash
# 先执行迁移
docker run --rm \
  -e AUTH_SECRET=<auth-secret> \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1 \
  jant migrate

# 启动应用
docker run -d \
  --name jant \
  -p 3000:3000 \
  -e AUTH_SECRET=<auth-secret> \
  -e TRUST_PROXY=false \
  -v "$(pwd)/data:/var/lib/jant" \
  owenyoung/jant:1
```

若部署在反向代理后方，将 `TRUST_PROXY` 设为 `true`。

## 命令行初始化管理员

在自动化脚本中不经过浏览器初始化时，可在迁移后运行 `jant setup`（密码从标准输入读取）：

```bash
printf '%s' "$OWNER_PASSWORD" | docker compose run --rm -T jant \
  jant setup --email you@example.com --password-stdin --site-name "My Blog"
```

`docker compose run` 会自动加载 `.env` 和数据卷，对 SQLite 与 Postgres 同样生效。`--language` 默认 `en`，`--time-zone` 默认 `UTC`，全部选项见 `jant setup --help`。该命令具有幂等性，已初始化的站点不会被修改。

## 更新站点

先备份 `./data`（见[备份](#备份)），然后拉取镜像并重启：

```bash
docker compose pull
docker compose up -d
```

每次 `up` 都会先运行 `jant-migrate` 应用新迁移，失败时 `jant` 不会启动。如需固定版本，在 `.env` 中设置 `IMAGE=owenyoung/jant:<version>`。0.x 升级说明见[升级](upgrading.md)。

## 常用命令

```bash
docker compose logs -f       # 查看实时日志
docker compose ps            # 查看服务状态
docker compose down          # 停止并移除容器
```

## 备份

默认 SQLite + 本地存储配置下，完整备份至少包含：

- `./data/jant.sqlite`（容器异常退出时需一并包含同目录的 `jant.sqlite-wal`）
- `./data/media/`

详见[备份与恢复](backups.md)。

## 接下来

- [配置](configuration.md)：环境变量与站点设置
- [写作与内容组织](writing-and-organizing.md)：帖子、Thread 与 Collection
- [备份与恢复](backups.md)：数据库与媒体备份策略
