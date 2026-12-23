# 兼容性

Jant 的兼容性承诺分三档：一部分在每个版本中保持可用（包括大版本）；一部分只在大版本中改动，并附带升级说明；其余部分在任何版本都可能变动。从 1.0 起，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## 每个版本都保持可用

| 范围       | 保持的内容                                                     | 参考                                        |
| ---------- | -------------------------------------------------------------- | ------------------------------------------- |
| 升级       | 站点可以原地升级到之后的任何版本                               | [升级](#升级)                               |
| 导出与快照 | 0.7.0 及之后的站点导出或快照，都能导入同一版本或之后的任何版本 | [导出与导入](export-and-import.md)          |
| 地址       | 帖子和合集的 URL、自定义 URL 及其重定向、归档页的查询参数      | [写作与内容组织](writing-and-organizing.md) |
| Feed       | 每个 feed 地址，以及每个条目的 `<id>` 和 `<jant:id>`           | [Feed](feeds.md)                            |

地址的旧写法也一直保持可用，包括链接和 feed 订阅，例如 `?hasMedia=1`、`?visibility=latest_hidden` 和 `/feed/latest`。新生成的链接使用当前写法。

条目的 `<id>` 就是帖子的地址，地址变化时随之变化；哪些操作会改变地址见 [Feed](feeds.md)。`<jant:id>` 永远不变。

任何版本都不会加入占用已有内容地址的顶层路径。第一段以 `_` 或 `.` 开头的路径保留给 Jant（内容地址始终以字母或数字开头），新系统路径都放在这里：`_` 已用于 `/_assets` 和 `/__sso`，`/.well-known/` 留给标准发现路径。其他位置新增的顶层路径不会覆盖已有内容：如果你的站点已经占用了该路径，原有内容优先。

## 只在大版本里改动

| 范围       | 覆盖的内容                                                                                                                              | 参考                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| HTTP API   | 接口、请求与响应字段及其行为，`/api/internal/*` 除外                                                                                    | [API 参考（英文）](../API.md)                |
| MCP        | `/api/mcp` 的工具名和参数，以及它接受的协议版本：次版本可以新增，只有大版本才会去掉                                                     | [自动化与 API](automation-and-api.md)        |
| Feed 内容  | 文档写明的 Atom 元素和 `https://jant.me/ns` 扩展                                                                                        | [读取 Jant feed（英文）](../feed-reading.md) |
| 命令行     | `jant --help` 列出的命令及其选项                                                                                                        | [命令行](cli.md)                             |
| 配置       | 环境变量和设置项、它们的取值（包括主题 ID）、保留路径，以及 `DATA_DIR` 中的 `jant.sqlite` 和 `media/`                                   | [配置](configuration.md)                     |
| 导出格式   | 站点导出的 front matter 字段（标为「仅主题」的除外）和 `data/jant.toml`                                                                 | [导出与导入](export-and-import.md)           |
| Docker     | `owenyoung/jant` 镜像名、`/var/lib/jant` 数据目录及其中的 `jant.sqlite` 和 `media/`，以及 `jant-migrate` 服务                           | [使用 Docker 部署](deployment-docker.md)     |
| JavaScript | `@jant/core` 的 `createApp`：不接受参数，返回一个用 `fetch` 响应请求的对象                                                              | —                                            |
| 项目结构   | `create-jant` 项目的 `wrangler.toml` 读取的 `@jant/core` 内部路径 `dist/client` 和 `src/db/migrations`，以及它声明的绑定名 `DB` 和 `R2` | [部署到 Cloudflare](deployment.md)           |

大版本改动其中任何一项时，会在升级说明中写明需要调整的内容。旧形式可能先在某个次版本中标为弃用，但不作强制要求。

次版本有过一次例外：1.7.0 对调了链接帖在 feed 条目里的两个地址，`alternate` 现在是帖子，`related` 是外部链接。原来的写法是个错误，读者点标题会直接离开博客；如果放到大版本再改，固定使用 `owenyoung/jant:1` 的 Docker 站点就收不到这次修正。两种写法怎么读，见[读取 Jant feed（英文）](../feed-reading.md)。

新增能力在次版本中发布，包括新接口、字段、选项、feed 元素、设置项，以及固定集合字段的新取值（例如帖子的 `format` 或错误的 `code`）。客户端应忽略不认识的字段和元素，把不认识的 `format` 当作 `note`，遇到不认识的错误 `code` 按 HTTP 状态码处理。

服务端对请求同样宽容：HTTP API 和 MCP 会忽略请求中不认识的字段和参数，因此面向新版本编写的客户端，只要不依赖新字段，在旧版服务端上也能运行。唯一例外是智能合集的 `selection`：未知条件会返回 `400`，因为忽略未知条件会导致该页面暴露超出预期的帖子。

## 不作承诺

以下内容在任何版本都可能变动。Jant 会尽量保持稳定，并在改动时于发布说明中标注：

- [主题定制](theming.md)中列出的 CSS 变量、数据属性和 class。
- 默认值。次版本可能改动默认值（例如 `PAGE_SIZE`），并在发布说明中写明恢复旧行为的设置项。例外是 `PUBLIC_API_ENABLED`、`MAIN_RSS_FEED`、`RSS_FEEDS_ENABLED` 和 `CORS_ORIGINS`：它们的默认值直接影响公开地址的返回结果，因此只在大版本中改动。
- MCP 工具的返回结果（工具名和参数属于上一档）。
- 帖子 `body` 的内部结构（编辑器自身的文档格式）以及 `bodyHtml` 中的 HTML。读写帖子请使用 `bodyMarkdown`。
- 错误响应中的 `details`（设置接口的 `rejectedKeys` 除外）以及 `error` 文案。错误包含 `error` 和 `code` 以及各 `code` 的含义属于上一档。
- `@jant/core` 发布的 TypeScript 类型，包括 `createApp` 的类型。
- 导出站点的 Hugo 模板和 partial。

以下内容在任何版本都可能变动，不另行通知：

- `/api/internal/*`。该路径连接 core 与托管服务，两者同步发布。
- 参考文档未写明的接口、字段和参数，即使响应中包含它们（例如为后台命令面板提供数据的 `/api/palette`）。
- 托管服务使用的 `SITE_RESOLUTION_MODE` 和 `HOSTED_CONTROL_PLANE_*` 变量，以及在多站点数据库中指定单个站点时使用的命令行选项 `--site`、`--host` 和 `--path-prefix`。
- 本地调试和公开演示站使用的 `DEV_API_TOKEN` 和 `DEMO_*` 变量。
- `jant --help` 未列出的构建与运维命令。
- 用与服务端不同版本的 Jant 运行 `search reindex`、`uploads cleanup` 或 `posts rebuild-html`。它们调用 `/api/internal/*`，需与服务端保持同一版本。
- `@jant/core` 中除 `createApp` 之外的所有导出，包括 `@jant/core/i18n` 和 `src/` 下的模块。
- 主题定制页未列出的 CSS 自定义属性和 class，以及文档化钩子周围的 HTML 结构。
- [导出与导入](export-and-import.md)中标为「仅主题」的 front matter 字段。
- 数据库结构。迁移可能在任何版本中改动表和列；请通过 API、命令行或导出读写数据。
- 界面文案与翻译。

## 升级

各部署方式的具体升级步骤见[升级](upgrading.md)。

- 站点可以原地升级到之后的任何版本，支持跨版本升级：部署时按顺序执行迁移。
- 迁移只能向前。如需回退到旧版本，请恢复升级前的备份，见[备份与恢复](backups.md)。
- 当站点导出格式高于当前 Jant 支持的版本，或快照来自更新的 Jant 版本时，导入会在写入任何数据之前中止并提示先升级 `@jant/core`。每当 `site import` 支持读取新数据，格式版本号就会递增，确保旧版 Jant 不会在导入时静默丢弃不认识的内容。
- 快照只能恢复到同一种数据库：SQLite（含 D1）或 Postgres。跨数据库迁移请使用 `site export` 和 `site import`。
- 问题修复只发布在最新版本中。
- 托管站点由服务自动升级。
