# 自动化与 API

Jant 提供 HTTP JSON API、MCP 接口以及内置的 agent 发现文件，供脚本、定时任务和 AI 助手读写站点内容。完整的请求体、响应结构和字段定义见 [API 参考（英文）](../API.md)。

用 `create-jant` 生成的项目自带 `AGENTS.md`（把 agent 指向站点的 `/skill.md`、`npx jant --help` 和本文档）以及 `examples/agent-content-automation/README.md`（可直接运行的 curl 示例）。

## 选择接口

- **HTTP JSON API**：默认选择，适合脚本、定时任务、外部系统集成和批量写入。
- **MCP**（`/api/mcp` 和 `/api/public/mcp`）：适合本身已支持 MCP 工具调用协议、希望把 Jant 暴露成一组工具的客户端。
- **通过 `skill.md` 接入 AI 助手**：把 [`https://jant.me/skill.md`](https://jant.me/skill.md)（或你站点自带的 `/skill.md`）交给 AI 助手，它会通过 HTTP 或 MCP 读取、发布、整理、定制外观或迁移内容。迁移旧博客见[导出与导入](export-and-import.md#从别的博客或-cms-迁移过来)。
- **本机 CLI**：用于初始化、迁移、部署、重置密码、快照和数据库导出（`setup`、`migrate`、`deploy`、`reset-password`、`site export`、`site import`、`site snapshot`、`db export`）。其中 `site export` 和 `site import` 通过 API 令牌调用站点 HTTP API，其余命令直接读写数据库。详见[命令行](cli.md)。

## 接入 AI 助手

如果想让编程或写作助手帮你发帖、整理合集、调整外观设置或编写自动化脚本，可以直接把 [`https://jant.me/skill.md`](https://jant.me/skill.md) 交给它：

```text
请先阅读 https://jant.me/skill.md 并帮我写一个向我的 Jant 站点发帖的脚本。执行任何写入操作前先向我确认。
```

`skill.md` 会在发请求前先确认你的站点地址；每个 Jant 站点也会自动提供绑定自身域名的 `/skill.md`。如果要编写自定义 HTTP 集成，也可以同时附上 `https://jant.me/docs/automation-and-api.md` 和 `https://jant.me/docs/API.md`。

每个 Jant 站点也会自动提供以下机器可读的发现端点：

- `/skill.md`：绑定当前站点的 agent 操作指南
- `/llms.txt`：站点概览和机器可读端点索引
- `/{path}.md` 和 `Accept: text/markdown`：公开页面的 Markdown 视图
- `/.well-known/agent-skills/index.json` 和 `/.well-known/api-catalog`：标准发现清单

## HTTP API

### 签发令牌

1. 登录站点，进入 **Settings → API Tokens**。
2. 点击 **New Token** 并填写易于辨认的名称，方便日后排查或撤销。
3. 复制以 `jnt_` 开头的字符串。令牌只会显示一次，丢失后只能删除旧条目并重新签发。

在同一页面删除令牌即可撤销，立即生效。目前所有令牌均为站点级完整读写权限，暂不支持细粒度作用域或过期时间。

本地开发可以直接使用 `packages/core/.dev.vars` 中的 `DEV_API_TOKEN`，用法相同。

### 认证

在请求头中附带令牌：

```text
Authorization: Bearer jnt_...
```

以下公开读端点默认无需令牌：

- `GET /api/public/threads`
- `GET /api/public/threads/:slug`
- `GET /api/public/threads/:slug/posts`
- `GET /api/public/posts/:slug`
- `GET /api/public/collections`
- `GET /api/public/collections/:slug`
- `GET /api/public/search`
- `POST /api/public/mcp`

设置 `PUBLIC_API_ENABLED=false` 后，`/api/public/*` 会对所有调用方返回 `404`。公开 HTML 页面、Markdown 视图（`Accept: text/markdown` 与 `/{path}.md`）、`/llms.txt` 和 `/search` 不受影响。

### 常用端点

| 端点                      | 方法                      | 用途                                                                                 |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| `/api/posts`              | GET / POST / PUT / DELETE | 列出、读取、创建、更新和删除帖子                                                     |
| `/api/threads`            | GET                       | 列出 Thread、读取单个 Thread 及分页读取其中的帖子，包含草稿和私密 Thread             |
| `/api/public/threads`     | GET                       | 公开读取 Thread（默认为首页列表，支持归档筛选条件，无需令牌）                        |
| `/api/public/posts`       | GET                       | 按 slug 公开读取一篇已发布帖子（无需令牌）。获取帖子列表请使用 `/api/public/threads` |
| `/api/public/collections` | GET                       | 公开读取合集、智能合集和合集目录结构（无需令牌）                                     |
| `/api/public/search`      | GET                       | 全文搜索已发布的公开帖子（无需令牌，受 `RATE_LIMIT_SEARCH_PER_MIN` 限速）            |
| `/api/public/mcp`         | POST                      | 匿名只读 MCP JSON-RPC，用于读取公开 Thread、合集和搜索                               |
| `/api/upload`             | POST                      | 单次请求 multipart 上传，每次一个文件，脚本首选                                      |
| `/api/media`              | GET / PUT / DELETE        | 列出、读取、修改 alt 文本、设置视频封面以及删除已上传文件                            |
| `/api/uploads`            | POST → PUT → POST         | 三步分片上传会话，适用于大文件或不稳定网络                                           |
| `/api/attachments`        | GET                       | 按 id 获取附件原始内容                                                               |
| `/api/collections`        | GET / POST / PUT / DELETE | 管理合集                                                                             |
| `/api/smart-collections`  | GET / POST / PUT / DELETE | 管理智能合集（按规则动态匹配成员）                                                   |
| `/api/settings`           | GET / PUT                 | 读取和更新站点设置                                                                   |
| `/api/search`             | GET                       | 全文搜索已发布的帖子，包含私密帖子                                                   |
| `/api/mcp`                | POST                      | 已认证的 MCP JSON-RPC（`initialize`、`ping`、`tools/list`、`tools/call`）            |

`/api/upload` 和 `/api/uploads` 是两个不同的端点：前者单次请求完成单个文件的 multipart 上传，后者是 `init → part → complete` 三步分片会话。默认使用 `/api/upload`，只有大文件或网络不稳定时才换用 `/api/uploads`。

### 基础示例

大多数内容自动化只需要跑通三个调用：发帖、上传媒体和更新设置。

发布一条 note：

```bash
curl -X POST "$JANT_URL/api/posts" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "format": "note",
    "bodyMarkdown": "Hello from curl."
  }'
```

更多字段（如 `collectionIds`、`publishedAt`、`slug`、`pinned`、`featured`）见 [API 参考（英文）](../API.md#create-a-post)。`examples/agent-content-automation/` 中还提供了 `quote` 帖子和设置更新的完整样例。

上传图片：

```bash
curl -X POST "$JANT_URL/api/upload" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -F "file=@./path/to/photo.webp;type=image/webp" \
  -F "alt=封面图"
```

更新站点设置：

```bash
curl -X PUT "$JANT_URL/api/settings" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d @./examples/agent-content-automation/site-settings.json
```

### 错误响应

`/api` 下的所有失败请求都会返回固定结构的 JSON：

```json
{
  "error": "human readable message",
  "code": "ERROR_CODE",
  "details": {
    "formErrors": [],
    "fieldErrors": { "title": ["..."] }
  }
}
```

`details` 仅在 `400` 校验失败时出现，列出未通过校验的字段。常见状态码：

| 状态 | `code`                      | 含义与处理                                 |
| ---- | --------------------------- | ------------------------------------------ |
| 400  | `VALIDATION_ERROR`          | 请求体校验失败，按 `details` 修正          |
| 401  | `UNAUTHORIZED`              | 令牌缺失或失效，重新签发并更新环境变量     |
| 403  | `FORBIDDEN`                 | 令牌有效，但无权访问该资源                 |
| 404  | `NOT_FOUND`                 | 资源不存在                                 |
| 409  | `CONFLICT` 等               | 状态冲突（如 slug 重复、托管媒体配额超限） |
| 500  | `EXTERNAL_SERVICE_ERROR` 等 | 服务端错误，可重试；持续失败请保留请求详情 |

### 速率限制

已认证的 API 路由没有硬性限速。[配置](configuration.md)中的 `RATE_LIMIT_SEARCH_PER_MIN` 仅作用于 `/search` 页面和 `/api/public/search`，不限制已认证的 `/api/search`。

Cloudflare Workers 单实例并发有限，批量写入时请按顺序调用，必要时在请求之间留出短暂间隔。如果后续为已认证路由增加限速，会返回 `429` 和 `Retry-After` 响应头。

## MCP 接口

Jant 通过 HTTP JSON-RPC 提供 MCP 接口：

- **路径**：`/api/mcp`（已认证作者工具）和 `/api/public/mcp`（当 `PUBLIC_API_ENABLED=true` 时提供的匿名只读工具）。
- **认证**：支持 OAuth 2.1（`/.well-known/oauth-protected-resource` → `/_/oauth/authorize`，授权后会生成一条可在 **Settings → API Tokens** 撤销的令牌）、`Authorization: Bearer jnt_...`，以及同源浏览器扩展复用的 session cookie。
- **协议头**：`MCP-Protocol-Version: 2025-06-18`。省略该请求头时默认按此版本处理，传入其他版本返回 `400`。
- **方法**：`initialize`、`ping`、`tools/list`、`tools/call`。

MCP 工具覆盖帖子、Thread、媒体、附件、合集、设置和搜索，行为与对应的 HTTP 端点一致。导航、自定义 URL、智能合集、合集目录、在合集中置顶 Thread、译文、头像和图标上传以及导出仅支持 HTTP。具体工具名称与入参结构可通过 `tools/list` 获取。

最小初始化请求：

```bash
curl -X POST "$JANT_URL/api/mcp" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "MCP-Protocol-Version: 2025-06-18" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'
```

## 接下来

- [API 参考（英文）](../API.md)：完整端点、字段和错误格式
- [命令行](cli.md)：本机初始化、部署、迁移与备份命令
- [常见问题](faq.md)
- `examples/agent-content-automation/README.md`：生成项目中可直接运行的端到端样例
