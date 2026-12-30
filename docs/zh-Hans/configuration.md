# 配置

Jant 的配置来自两个地方：

- **环境变量**：控制基础设施、存储和运行时默认值
- **设置页面**：站点名称、外观、时区等可在线调整的选项

大多数单站点部署只需要设置一个变量：`AUTH_SECRET`，其余按需配置。

## 环境变量

设置位置：

- `wrangler.toml`：Cloudflare 的非敏感配置
- `.dev.vars`：本地 Cloudflare 密钥
- `.env` 或进程环境变量：Node 和 Docker 配置

Jant 启动时会校验所有环境变量：布尔开关只接受 `true` 或 `false`（不区分大小写），数字必须是允许范围内的整数，枚举值必须匹配限定选项。任何变量不合法都会阻止站点启动：Node 和 Docker 会退出并列出每个出错的变量；Cloudflare 会在所有请求（包括 `/readyz`）中返回列明这些变量的错误页。

### 必需项

所有运行时都必须设置：

| 变量          | 说明                                                                         |
| ------------- | ---------------------------------------------------------------------------- |
| `AUTH_SECRET` | better-auth 签名 session cookie 使用的密钥，至少 32 个字符。不要提交到版本库 |

- Cloudflare 本地开发：写入 `.dev.vars`
- Cloudflare 生产环境：通过 `npx wrangler secret put AUTH_SECRET` 设置为 Worker secret
- Node 和 Docker：写入 `.env` 或进程环境变量

### 公开 URL 和子路径

大多数情况下这两个变量都无需设置。Jant 默认从请求的 `Host` 自动推导 origin，并挂载在根路径下。

| 变量               | 说明                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `SITE_ORIGIN`      | 固定公开 origin，例如 `https://example.com`。用于 RSS、sitemap、导出和认证回调中生成的绝对 URL |
| `SITE_PATH_PREFIX` | 公开路径前缀，例如 `/blog`。作用于所有路由和静态资源路径                                       |

仅在以下场景需要设置：

- **站点位于反向代理之后，代理未正确传递 `Host`**：设置 `SITE_ORIGIN=https://example.com`
- **站点挂载在子路径下**（如 `example.com/blog`）：设置 `SITE_PATH_PREFIX=/blog`
- **需要显式固定主域名**

### Node 和 Docker

在 Node 和 Docker 下，Jant 通过 `DATABASE_URL` 的协议头判断数据库类型：

- `file:` 表示 SQLite
- `postgres:` 或 `postgresql:` 表示 Postgres

最小 SQLite 示例：

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=file:./data/jant.sqlite
```

最小 Postgres 示例：

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DBNAME
```

Node 和 Docker 常用变量：

| 变量                 | 默认值                                      | 说明                                                                         |
| -------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `DATA_DIR`           | `./data`，或 SQLite `DATABASE_URL` 所在目录 | 默认 SQLite 文件和本地媒体目录的基础路径                                     |
| `LOCAL_STORAGE_PATH` | `<DATA_DIR>/media`                          | 自定义本地媒体存储目录                                                       |
| `LOCAL_PUBLIC_URL`   | 未设置                                      | 由外部 Web 服务器直接托管媒体时的公开基地址；留空时通过 Jant `/media/*` 访问 |
| `HOST`               | 裸 Node 下为 `127.0.0.1`                    | `jant start` 绑定的监听地址                                                  |
| `PORT`               | `3000`                                      | `jant start` 绑定的监听端口                                                  |
| `TRUST_PROXY`        | `false`                                     | 是否信任反向代理的转发头，用于识别站点地址和客户端 IP                        |

官方 Docker 镜像默认将 `DATA_DIR` 设为 `/var/lib/jant`，Docker Compose 通常会将 `TRUST_PROXY` 设为 `true`。

### Feed 默认值（可选）

| 变量                        | 默认值     | 说明                                            |
| --------------------------- | ---------- | ----------------------------------------------- |
| `MAIN_RSS_FEED`             | `featured` | 控制 `/feed` 返回 `featured` 还是 `latest`      |
| `RSS_FEEDS_ENABLED`         | `true`     | 是否发布站点、归档和合集的 Atom feeds           |
| `RSS_PUBLISH_DELAY_SECONDS` | `300`      | 帖子和回复发布后等待多久进入 Jant 的 Atom feeds |

`MAIN_RSS_FEED` 默认设为 `featured`，使日常短记录留在站点上，不会自动推送到默认订阅源。

`RSS_PUBLISH_DELAY_SECONDS` 只影响 Jant 动态生成的 Atom feeds，帖子仍会立即显示在网页上。延迟时间用于给作者留出窗口，在阅读器抓取前修正错字或撤回。该变量接受 `0–7200` 的整数（设为 `0` 关闭延迟），也可在 Config Editor 中实时调整；重置运行时覆盖值后会回退到环境变量。由于 feed 响应会被缓存，实际延迟可能略长于设定值。

将 `RSS_FEEDS_ENABLED` 设为 `false` 后，所有正式和旧版 feed 地址均返回 `404`，页面中的自动发现链接和内置订阅入口也会隐藏。Worker 边缘缓存中已命中的响应最多保留 60 秒。

### Jant Discover（可选）

| 变量                | 默认值                         | 说明                                                   |
| ------------------- | ------------------------------ | ------------------------------------------------------ |
| `DISCOVER`          | `off`                          | 当前部署上站点的默认目录设置：`latest` 或 `off`        |
| `DISCOVER_PING_URL` | 你的控制平面，或 Jant 官方目录 | 开启收录时通知的目录地址；设为空字符串则不发送任何通知 |

Jant Discover 是 Jant 博客的公开目录。每个 Atom feed 都会声明站点是否参与收录，目录只收录带有该声明的站点；从未开启过该选项的站点不会出现在任何目录中。

`DISCOVER` 只是部署级默认值，而非强制规则。站点自身的「站点可见性」设置优先；在该设置未选择时，`NOINDEX=true` 也优先。自托管单个博客时保持默认即可；仅在运营多站点平台、希望旗下站点默认参与收录（除非作者主动关闭）时设为 `DISCOVER=latest`。关闭了 `RSS_FEEDS_ENABLED=false` 的站点没有 feed，一律视为 `off`。

`DISCOVER_PING_URL` 指定站点在开启收录时向哪个目录发送通知。留空时，带控制平面的部署会通知该控制平面，独立部署会通知 Jant 官方目录；设为自定义地址则发往该地址，设为空字符串则不发送。每次通知是一个携带 feed 地址的请求，在站点开启收录、重新开启或点击「提交我的站点」时触发，结果会记录日志并显示在「站点可见性」设置页中。

Feed 声明格式见 [Feed § Discover](feeds.md#discover)。

### 公开 API 访问（可选）

| 变量                 | 默认值 | 说明                                     |
| -------------------- | ------ | ---------------------------------------- |
| `PUBLIC_API_ENABLED` | `true` | 是否允许无需登录或 API 令牌读取公开 JSON |

设为 `false` 后，`/api/public/*` 对所有调用方返回 `404`，已认证客户端可改用 `/api/posts` 等接口。公开 HTML 页面、Markdown 视图（`Accept: text/markdown` 与 `/{path}.md`）、`/llms.txt` 和 `/search` 不受影响。

### 跨域 API 访问（可选）

| 变量           | 默认值 | 说明                                   |
| -------------- | ------ | -------------------------------------- |
| `CORS_ORIGINS` | `*`    | 允许浏览器从哪些来源调用 API，逗号分隔 |

`*` 允许任意来源；填写逗号分隔列表（如 `https://a.example,chrome-extension://<id>`）则仅放行指定来源；设为空值则关闭跨域访问。需要 session 或 API 令牌的端点仍要求认证。

### 频率限制（可选）

| 变量                        | 默认值 | 说明                                             |
| --------------------------- | ------ | ------------------------------------------------ |
| `RATE_LIMIT_SEARCH_PER_MIN` | `30`   | 未登录读者每分钟允许的搜索次数（`0` 表示不限制） |
| `RATE_LIMIT_ENABLED`        | `true` | 设为 `false` 关闭全部限速（搜索、登录与初始化）  |

搜索限速作用于 `/search` 页面和 `/api/public/search`，已登录作者和已认证的 `/api/search` 不受限制。超限时返回 `429` 和 `Retry-After` 响应头。

### Wander 与相关帖子（可选）

| 变量                 | 默认值                                                          | 说明                                                             |
| -------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| `EMBEDDING_BASE_URL` | —                                                               | OpenAI 兼容 embeddings 接口的 Base URL（自动拼接 `/embeddings`） |
| `EMBEDDING_API_KEY`  | —                                                               | Embeddings 接口的 Bearer Token（本地 Ollama 等免鉴权服务可留空） |
| `EMBEDDING_MODEL`    | `text-embedding-3-small`（HTTP）或 `@cf/baai/bge-m3`（Workers） | Embedding 模型名称                                               |

Wander 通过语义向量在 `/wander` 串联不同时间的帖子，并在单篇帖子底部展示最多 3 篇相关帖子。既可通过 `EMBEDDING_BASE_URL` 接入 OpenAI、OpenRouter、Ollama 等兼容接口，也可在 Cloudflare Workers 的 `wrangler.toml` 中绑定 `[ai]`；同时配置时以 `EMBEDDING_BASE_URL` 优先，都未配置时功能保持关闭。站点级访问范围（`Off` / `Only me` / `Everyone`）、相关帖子开关与存量索引在 **Settings → Wander** 中管理。

登录在 10 分钟内允许同一客户端 IP 尝试 20 次、同一账户尝试 10 次；初始化允许同一客户端 IP 提交 20 次。Cloudflare 上使用边缘节点报告的客户端 IP；Node 上使用连接地址，启用 `TRUST_PROXY=true` 时取 `X-Forwarded-For` 中的最后一个地址。

### 分页（可选）

| 变量                | 默认值           | 说明                        |
| ------------------- | ---------------- | --------------------------- |
| `PAGE_SIZE`         | `25`             | 时间线和 API 的默认分页大小 |
| `SEARCH_PAGE_SIZE`  | 继承 `PAGE_SIZE` | 仅覆盖搜索页分页大小        |
| `ARCHIVE_PAGE_SIZE` | 继承 `PAGE_SIZE` | 仅覆盖归档页分页大小        |

仅在搜索页或归档页需要与其他页面不同的分页数量时设置 `SEARCH_PAGE_SIZE` 或 `ARCHIVE_PAGE_SIZE`。三项均接受 `1–100` 的整数，也可在 Config Editor 中实时修改，环境变量保留为回退值。

### 归档布局（可选）

| 变量                     | 默认值 | 说明                                        |
| ------------------------ | ------ | ------------------------------------------- |
| `ARCHIVE_DEFAULT_LAYOUT` | `list` | `/archive` 默认打开的布局：`list` 或 `grid` |

`list` 按时间线展示完整帖子，与 Latest 和 Featured 一致；`grid` 展示网格视图。读者可在页面内切换布局，带 `?layout=` 参数的链接始终遵循链接中的布局。

旧写法 `?view=grid` 仍然有效：`/archive` 会将其重定向到 `?layout=`，已保存的自定义归档 URL 同时兼容两种写法。

### 默认外观（可选）

| 变量                 | 默认值    | 说明                             |
| -------------------- | --------- | -------------------------------- |
| `DEFAULT_THEME`      | `tufte`   | 站点未手动选择配色主题时的默认值 |
| `DEFAULT_FONT_THEME` | `classic` | 站点未手动选择字体主题时的默认值 |

在 **设置 → 外观** 中选定的主题优先级更高。

- 配色主题：`tufte`、`linen`、`frost`、`cotton`、`bone`、`parchment`、`dune`、`ink`、`slate`、`sage`、`clay`、`ember`、`paper`、`snow`、`espresso`
- 字体主题：`classic`、`tufte`、`system-sans`、`humanist-sans`、`modern-editorial`、`literary`、`geometric`

### 存储

默认存储驱动和支持的驱动取决于运行时：

| 运行时             | 默认值  | 支持的驱动    |
| ------------------ | ------- | ------------- |
| Cloudflare Workers | `r2`    | `r2`, `s3`    |
| Node 和 Docker     | `local` | `local`, `s3` |

Node 不支持 `r2`，Cloudflare Workers 不支持 `local`。

通过 `STORAGE_DRIVER` 环境变量切换驱动（如 `STORAGE_DRIVER=s3`）；未设置时使用各运行时的默认值。在 Node 和 Docker 下，`local` 起步最快，`s3` 更适合长期生产运行。

#### 本地存储（Node / Docker 下最快起步）

本地存储无需额外配置，适合本地测试和简单的单机部署。

默认路径：

- `DATA_DIR=./data`
- `LOCAL_STORAGE_PATH=<DATA_DIR>/media`

如需将媒体文件存放在其他目录：

```env
LOCAL_STORAGE_PATH=/absolute/path/to/jant-media
```

仅在由外部 Web 服务器直接托管这些文件时设置 `LOCAL_PUBLIC_URL`。

#### R2（默认）

Cloudflare Workers 默认使用 R2，通过 `wrangler.toml` 中的 `[[r2_buckets]]` 绑定配置。

| 变量            | 说明                       |
| --------------- | -------------------------- |
| `R2_PUBLIC_URL` | 直接对外提供媒体的公开 URL |

建议始终配置 `R2_PUBLIC_URL`。未设置时媒体仍可访问，但每次文件请求都会经由 Worker 代理。

```toml
[vars]
R2_PUBLIC_URL = "https://media.yourdomain.com"
```

#### S3 兼容存储

适用于 Node/Docker 长期生产部署、Cloudflare 与 Node 共用同一存储后端、接入 AWS S3 / Backblaze B2 / MinIO / DigitalOcean Spaces 等服务，或需要预签名 URL 浏览器直传的场景。

| 变量                   | 说明                       |
| ---------------------- | -------------------------- |
| `STORAGE_DRIVER`       | 设为 `s3`                  |
| `S3_ENDPOINT`          | S3 API 端点                |
| `S3_BUCKET`            | 存储桶名称                 |
| `S3_REGION`            | 存储桶区域（默认 `auto`）  |
| `S3_PUBLIC_URL`        | 上传文件对外访问的公开 URL |
| `S3_ACCESS_KEY_ID`     | 访问密钥（必须保密）       |
| `S3_SECRET_ACCESS_KEY` | 密钥（必须保密）           |

示例：

```toml
[vars]
STORAGE_DRIVER = "s3"
S3_ENDPOINT = "https://s3.us-east-1.amazonaws.com"
S3_BUCKET = "my-bucket"
S3_REGION = "us-east-1"
S3_PUBLIC_URL = "https://cdn.example.com"
```

`S3_ACCESS_KEY_ID` 和 `S3_SECRET_ACCESS_KEY` 应存放在密钥存储中，不要提交到版本库。

### 浏览器直传的 CORS

使用 `STORAGE_DRIVER=s3` 时，必须为实际发起上传的站点 origin 配置存储桶 CORS：

```json
[
  {
    "AllowedOrigins": ["https://your-site.example"],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": [
      "Content-Type",
      "Content-Disposition",
      "Cache-Control",
      "x-amz-checksum-sha256"
    ],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

如果从多个 origin 上传，请逐一列出。

### 图片变换（可选）

| 变量                  | 说明                   |
| --------------------- | ---------------------- |
| `IMAGE_TRANSFORM_URL` | 图片变换服务的基础 URL |

使用 Cloudflare 图片变换时，指向实际提供图片的域名并附加 `/cdn-cgi/image`：

```toml
[vars]
R2_PUBLIC_URL = "https://media.yourdomain.com"
IMAGE_TRANSFORM_URL = "https://media.yourdomain.com/cdn-cgi/image"
```

如果图片通过站点域名代理提供：

```toml
[vars]
IMAGE_TRANSFORM_URL = "https://yourdomain.com/cdn-cgi/image"
```

配置 Cloudflare 图片变换后，通过 API 或 MCP 上传的 HEIC 照片会转换为 JPEG。未配置或当月免费额度用完时，HEIC 照片会保存为供下载的文件。在 Cloudflare Workers 上，转换还需要配置 `R2_PUBLIC_URL` 或 `S3_PUBLIC_URL`。在编辑器中添加的照片由浏览器转换，不依赖这项配置。详见 [API 参考（英文）](../API.md#uploads)。

### 静态资源 CDN（可选）

| 变量             | 说明                                              |
| ---------------- | ------------------------------------------------- |
| `ASSET_BASE_URL` | 托管构建产物 JS/CSS 的绝对 URL（如独立 CDN 域名） |

默认情况下，Jant 从站点同源的 `/_assets/` 提供打包后的静态资源。仅在需要将静态资源部署到独立域名时设置 `ASSET_BASE_URL`：

```toml
[vars]
ASSET_BASE_URL = "https://cdn.yourdomain.com"
```

**该 CDN 必须允许跨域请求。** Jant 的客户端代码以 ES module（`<script type="module">`）加载，浏览器对跨域 module 脚本会强制执行 CORS 校验。如果 CDN 未返回 `Access-Control-Allow-Origin`，浏览器会拦截脚本导致站点无法初始化。

可二选一配置响应头：

**方案 A：允许任意来源（最简单）**

```text
Access-Control-Allow-Origin: *
```

构建产物均带内容哈希且可公开缓存，使用 `*` 是安全的，CDN 可为所有访客复用同一缓存副本。

**方案 B：限定为站点域名**

```text
Access-Control-Allow-Origin: https://yourdomain.com
Vary: Origin
```

适用于同一 CDN 为多个站点提供服务且希望按站点隔离的场景。必须附带 `Vary: Origin`，避免 CDN 把某一个来源的响应头缓存后返回给其他来源；如果 CDN 不支持按 `Origin` 区分缓存，请改用方案 A。

同源部署（未设置 `ASSET_BASE_URL`）不需要任何 CORS 配置。

#### Cloudflare R2 / S3（JSON CORS 规则）

若 CDN 为公开存储桶（R2 公开桶或 S3 + CloudFront）：

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

或限定到单个站点域名：

```json
[
  {
    "AllowedOrigins": ["https://yourdomain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

- R2：控制台 → 对应存储桶 → Settings → CORS policy → 粘贴 JSON
- S3：AWS 控制台 → 存储桶 → Permissions → Cross-origin resource sharing (CORS)，或运行 `aws s3api put-bucket-cors`

#### Caddy / nginx（反向代理 CDN）

```caddy
# Caddy
header /_assets/* Access-Control-Allow-Origin "*"
```

```nginx
# nginx
location /_assets/ {
    add_header Access-Control-Allow-Origin "*" always;
}
```

### Slug（可选）

| 变量             | 默认值 | 说明                                                 |
| ---------------- | ------ | ---------------------------------------------------- |
| `SLUG_ID_LENGTH` | `5`    | 无标题帖子自动生成随机 slug 的长度，范围 `3` 到 `32` |

### 统计（可选）

| 变量                | 默认值  | 说明                                                                                    |
| ------------------- | ------- | --------------------------------------------------------------------------------------- |
| `STATS_DAILY_LIMIT` | `20000` | 单日浏览计数上限，达到后暂停至次日恢复（`0` 表示不限制，Node 和 Docker 部署默认不限制） |

默认上限可避免高流量单日耗尽 Cloudflare 免费层 D1 的每日写入额度。详见[统计](stats.md)。

### 上传大小限制（可选）

| 变量                      | 默认值 | 说明                       |
| ------------------------- | ------ | -------------------------- |
| `UPLOAD_MAX_FILE_SIZE_MB` | `1024` | 非图片上传的最大体积（MB） |

图片有单独的更低限制，该设置主要作用于视频、音频和 PDF 上传。

### 内容摘要和 RSS 限制（可选）

| 变量                     | 默认值 | 说明                           |
| ------------------------ | ------ | ------------------------------ |
| `SUMMARY_MAX_PARAGRAPHS` | `5`    | 自动生成摘要的最大段落数       |
| `SUMMARY_MAX_CHARS`      | `500`  | 自动生成摘要的最大字符数       |
| `RSS_FEED_LIMIT`         | `50`   | 每个 RSS feed 包含的最大帖子数 |

三项均可在 Config Editor 中实时修改。允许范围：段落数 `1–50`，摘要字符数 `1–1500`，RSS 条目数 `1–200`。重置运行时覆盖值后会回退到环境变量。

### Telegram 机器人（可选）

通过向 Telegram 机器人发消息发布 Note。在 **Settings → Telegram** 绑定账户后，发给机器人的文本消息会直接发布为 Note。

| 变量                      | 默认值 | 说明                                                       |
| ------------------------- | ------ | ---------------------------------------------------------- |
| `TELEGRAM_BOT_TOKENS`     | _无_   | 托管机器人池的 `<bot_id>:<secret>` 令牌列表，逗号分隔      |
| `TELEGRAM_WEBHOOK_SECRET` | _无_   | 为机器人池中每个机器人注册 webhook 时共用的 `secret_token` |

两项均留空时使用自己的机器人：**Settings → Telegram** 会显示令牌输入框，保存时自动注册 webhook。

设置这两项时启用托管机器人池（用于托管服务或使用固定机器人的自托管站点）：令牌输入框隐藏，用户通过绑定码连接。第一个令牌作为主机器人，额外的令牌允许同一个 Telegram 账户绑定多个站点。

托管模式下（设置了 `HOSTED_CONTROL_PLANE_BASE_URL`），Node 服务器启动时会自动将池中机器人的 webhook 注册到控制平面域名。注册是幂等的，重启仅更新新增或配置偏移的机器人。

在 Cloudflare Workers 上部署或需注册到自定义 URL 时，手动执行：

```sh
jant telegram register-webhooks --url https://your-site.example
```

### 维护命令（可选）

| 变量                   | 默认值 | 说明                                    |
| ---------------------- | ------ | --------------------------------------- |
| `INTERNAL_ADMIN_TOKEN` | 未设置 | 维护命令与 `/api/internal/*` 校验的令牌 |

`jant search reindex`、`jant posts rebuild-html` 和 `jant uploads cleanup` 使用该令牌调用站点（见[命令行 § 维护](cli.md#维护)）。未设置时 `/api/internal/*` 返回 `404`。请使用足够长的随机值，不要提交到版本库。

### GitHub App（可选）

`GITHUB_APP_ID`、`GITHUB_APP_PRIVATE_KEY`、`GITHUB_APP_SLUG`、`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET` 和 `GITHUB_APP_WEBHOOK_SECRET` 用于将 GitHub 同步接入你自己的 GitHub App（替代 Personal Access Token）。详见[GitHub 同步](github-sync.md)。

### 托管服务

`SITE_RESOLUTION_MODE` 和 `HOSTED_CONTROL_PLANE_*` 变量用于多站点托管服务，自托管站点无需设置。这些变量在任何版本都可能变动，见[兼容性](compatibility.md)。

## Settings 页面设置

以下选项在初始化完成后可在 Jant 设置页中修改。每一项都可以通过同名环境变量预置初始值；在设置页保存的值优先于环境变量。首次初始化时，站点语言默认填入 `SITE_LANGUAGE`；仅在未设置 `TIME_ZONE` 时才采用浏览器时区。

| 设置                         | 用途                                    |
| ---------------------------- | --------------------------------------- |
| `SITE_NAME`                  | 站点显示名称                            |
| `SITE_DESCRIPTION`           | Meta description 和 feed description    |
| `SITE_LANGUAGE`              | 主要语言代码                            |
| `DASHBOARD_LANGUAGE`         | 后台界面语言                            |
| `TIME_ZONE`                  | 显示时区，例如 `UTC` 或 `Asia/Shanghai` |
| `MAIN_RSS_FEED`              | 决定 `/feed` 返回的内容                 |
| `ARCHIVE_DEFAULT_LAYOUT`     | `/archive` 默认布局                     |
| `PAGE_SIZE`                  | 默认每页条目数（`1–100`）               |
| `SEARCH_PAGE_SIZE`           | 每页搜索结果数（`1–100`）               |
| `ARCHIVE_PAGE_SIZE`          | 每页归档帖子数（`1–100`）               |
| `SUMMARY_MAX_PARAGRAPHS`     | 摘要段落数上限（`1–50`）                |
| `SUMMARY_MAX_CHARS`          | 摘要字符数上限（`1–1500`）              |
| `RSS_FEED_LIMIT`             | 每个 RSS feed 的帖子数（`1–200`）       |
| `RSS_PUBLISH_DELAY_SECONDS`  | Feed 发布延迟秒数（`0–7200`）           |
| `SITE_FOOTER`                | 自定义页脚文本                          |
| `SHOW_JANT_BRANDING_ON_HOME` | 是否在首页显示 Jant 品牌标识            |
| `NOINDEX`                    | 请求搜索引擎不要收录此站点              |
| `PUBLIC_API_ENABLED`         | 是否允许无登录或 API 令牌读取公开 JSON  |
| `RSS_FEEDS_ENABLED`          | 是否发布 Atom feeds 和内置订阅入口      |
| `DISCOVER`                   | 站点是否出现在 Jant Discover            |
| `STATS_ENABLED`              | 是否统计页面浏览，关闭即清除全部计数    |

多语言站点还包含 `ADDITIONAL_LANGUAGES` 和 `MULTILINGUAL_ENABLED` 两项设置。请通过 **Settings → Language** 管理，不要手动设置，以免与帖子标记的语言不一致（见[多语言内容](multilingual.md)）。

配色主题、字体主题、Custom CSS、头像等外观选项同样在设置页中管理。

### Config Editor

打开 **Settings → Advanced → Config Editor**（`/settings/config`），可以在同一页面搜索并修改运行时安全的设置项。布尔值和枚举修改后立即保存；文本和数字按 `Enter` 或失去焦点时保存，按 `Escape` 恢复为上次保存的值。内容语言和时区复用常规设置中的受限选项列表。点击 **Reset to default** 可清除数据库覆盖值，回退到环境变量或内置默认值（桌面端在悬停或聚焦时显示，触屏设备常驻显示）。

需要多行编辑、预览、文件上传或多步骤配置的设置——例如 `SITE_NAME`、`SITE_DESCRIPTION`、`SITE_FOOTER`、外观配置、自定义代码、GitHub 同步和 Telegram——在搜索结果中只展示只读状态并跳转到对应的专用设置页。简单的外观选项（配色主题、字体主题、明暗模式、页眉头像显示）也可以直接在 Config Editor 中重置。Config Editor 仅收录白名单内的运行时设置，不暴露部署基础设施、密钥、集成令牌、自定义代码和内部状态。

## 保留路径

以下顶层路径已被系统保留。帖子、合集和自定义 URL 的第一段路径都不能使用这些名称（不区分大小写）：`archive/2024` 和 `Archive` 不可用，`archives` 可用。

```text
featured, latest, signin, signout, setup, settings, dash, api, feed, search,
subscribe, archive, wander, media, pages, reset, collections, compose, preview,
new, static, assets, _assets, healthz, readyz, skill.md, robots.txt,
manifest.webmanifest, favicon.ico, apple-touch-icon.png, sites
```

`sitemap.xml` 及所有 `sitemap-*.xml` 同样保留。由于内容地址不会以 `_` 或 `.` 开头，第一段以 `_` 或 `.` 开头的路径（包括 `/.well-known/`）均归 Jant 使用。开启[多语言内容](multilingual.md)后，每个附加语言的前缀（如 `ja`）也会被保留。

## 配置文件

### wrangler.toml

将 Cloudflare 的非敏感配置写入 `wrangler.toml`：

```toml
name = "my-jant-site"
main = "index.js"

[vars]
SITE_ORIGIN = "https://myblog.com"
# SITE_PATH_PREFIX = "/blog"
# R2_PUBLIC_URL = "https://media.myblog.com"
# IMAGE_TRANSFORM_URL = "https://media.myblog.com/cdn-cgi/image"

[[d1_databases]]
binding = "DB"
database_name = "my-jant-site-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

[[r2_buckets]]
binding = "R2"
bucket_name = "my-jant-site-media"
```

### .env（Node 和 Docker）

Node 和 Docker 环境下，将配置写入 `.env` 或由进程管理器注入：

```env
AUTH_SECRET=your-32-plus-character-secret
SITE_ORIGIN=https://your-jant.example
DATABASE_URL=file:./data/jant.sqlite
# SITE_PATH_PREFIX=/blog
# TRUST_PROXY=true
```

`jant start` 和其他 `jant` 命令会读取当前目录下的 `.env`，进程环境中已存在的同名变量优先级更高。Docker Compose 通过 `env_file` 传入该文件。

| 变量            | 默认值 | 说明                                                     |
| --------------- | ------ | -------------------------------------------------------- |
| `JANT_ENV_FILE` | `.env` | 替代 `.env` 读取的文件路径，相对当前目录（为空则不读取） |

模板：[`.env.example`](https://github.com/jant-me/jant/blob/main/.env.example)。

### .dev.vars（本地开发）

将本地 Cloudflare 密钥写入 `.dev.vars`：

```env
AUTH_SECRET=your-32-plus-character-secret
DEV_API_TOKEN=local-debug-token
DEMO_EMAIL=debug@jant.test
DEMO_PASSWORD=jant-dev-debug-login
DEMO_MODE=false
```

`DEV_API_TOKEN`、`DEMO_EMAIL` 和 `DEMO_PASSWORD` 仅用于本地调试，不属于生产配置。这些变量与 `DEMO_MODE` 在任何版本都可能变动。

### Demo Mode

仅在公开共享的演示环境中启用 `DEMO_MODE=true`。

效果：

- 强制开启 `noindex`
- 禁用删除账户、修改密码及部分账户管理操作
- 仅设置 `DEMO_EMAIL` 或 `DEMO_PASSWORD` 不会自动开启演示模式

### 生产环境 Secrets

在 Cloudflare Workers 生产环境中，通过 Wrangler 或控制台设置密钥：

```bash
openssl rand -base64 32
npx wrangler secret put AUTH_SECRET
```

## 接下来

- [写作与内容组织](writing-and-organizing.md)：开始日常发布
- [主题定制](theming.md)：调整配色、字体与自定义 CSS
- [备份与恢复](backups.md)：做好长期运行备份
