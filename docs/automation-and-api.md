# Automation and API

Jant exposes an HTTP JSON API, an MCP endpoint, and built-in discovery files so scripts, scheduled jobs, and AI agents can read and manage a site. For complete request bodies, response schemas, and field definitions, see the [API Reference](API.md).

Projects created with `create-jant` include `AGENTS.md` (which points agents at the site's `/skill.md`, `npx jant --help`, and these docs) and `examples/agent-content-automation/README.md` with runnable curl examples.

## Choosing an interface

- **HTTP JSON API** — the default choice for scripts, scheduled jobs, external integrations, and bulk operations.
- **MCP** (`/api/mcp` and `/api/public/mcp`) — for clients that already speak the MCP tool-calling protocol and want Jant exposed as a tool set.
- **AI assistant via `skill.md`** — give an assistant [`https://jant.me/skill.md`](https://jant.me/skill.md) (or your site's own `/skill.md` for a copy bound to its URL) to read, publish, organize, customize, or migrate content. To migrate from another blog, see [Export and import](export-and-import.md#coming-from-another-blog-or-cms).
- **Local CLI** — for setup, migrations, deployment, password resets, snapshots, and database exports (`setup`, `migrate`, `deploy`, `reset-password`, `site export`, `site import`, `site snapshot`, `db export`). `site export` and `site import` call the site's HTTP API with an API token; the other commands read and write the database directly. See [Command line](cli.md).

## Connect an AI assistant

If you want a coding or writing assistant to publish posts, organize collections, update appearance settings, or build an automation script against your site, send it [`https://jant.me/skill.md`](https://jant.me/skill.md):

```text
Read https://jant.me/skill.md and help me set up a script to publish notes to my Jant site. Ask me before writing anything.
```

`skill.md` asks for your site URL before sending requests; every Jant site also serves a site-bound copy at `/skill.md`. For writing custom HTTP integrations against the full spec, you can also point the assistant to `https://jant.me/docs/automation-and-api.md` and `https://jant.me/docs/API.md`.

Every Jant site also publishes machine-readable discovery endpoints automatically:

- `/skill.md` — site-bound instructions for AI agents
- `/llms.txt` — site overview and available machine-readable endpoints
- `/{path}.md` and `Accept: text/markdown` — Markdown representation of public pages
- `/.well-known/agent-skills/index.json` and `/.well-known/api-catalog` — standard discovery indexes

## HTTP API

### Issuing a token

1. Sign in to your site and open **Settings → API Tokens**.
2. Click **New Token** and give it a clear name so you can identify it later.
3. Copy the string starting with `jnt_`. It is shown only once; if you lose it, delete the entry and issue a new one.

Deleting a token on the same page revokes it immediately. Tokens currently grant site-wide read and write access with no scopes or expiry.

In local development, `DEV_API_TOKEN` in `packages/core/.dev.vars` works the same way.

### Authentication

Send the token in the `Authorization` header:

```text
Authorization: Bearer jnt_...
```

Public read endpoints work without a token by default:

- `GET /api/public/threads`
- `GET /api/public/threads/:slug`
- `GET /api/public/threads/:slug/posts`
- `GET /api/public/posts/:slug`
- `GET /api/public/collections`
- `GET /api/public/collections/:slug`
- `GET /api/public/search`
- `POST /api/public/mcp`

Setting `PUBLIC_API_ENABLED=false` makes `/api/public/*` return `404` for every caller. Public HTML pages, Markdown views (`Accept: text/markdown` and `/{path}.md`), `/llms.txt`, and `/search` remain available.

### Common endpoints

| Endpoint                  | Methods                   | Purpose                                                                                             |
| ------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| `/api/posts`              | GET / POST / PUT / DELETE | List, read, create, update, and delete posts                                                        |
| `/api/threads`            | GET                       | List Threads, read one, and page through its posts, including drafts and private Threads            |
| `/api/public/threads`     | GET                       | Public read of Threads (homepage list by default, with archive filters; no token)                   |
| `/api/public/posts`       | GET                       | Public read of one published post by slug (no token). For lists of posts, use `/api/public/threads` |
| `/api/public/collections` | GET                       | Public read of Collections, Smart Collections, and directory layout (no token)                      |
| `/api/public/search`      | GET                       | Full-text search of published public posts (no token; metered by `RATE_LIMIT_SEARCH_PER_MIN`)       |
| `/api/public/mcp`         | POST                      | Anonymous read-only MCP JSON-RPC for public Threads, Collections, and search                        |
| `/api/upload`             | POST                      | Single-request multipart upload, one file per call (preferred for scripts)                          |
| `/api/media`              | GET / PUT / DELETE        | List, read, update alt text, set a video poster, and delete uploaded files                          |
| `/api/uploads`            | POST → PUT → POST         | Three-step multipart upload session for large files or unstable connections                         |
| `/api/attachments`        | GET                       | Fetch raw attachment content by id                                                                  |
| `/api/collections`        | GET / POST / PUT / DELETE | Manage Collections                                                                                  |
| `/api/smart-collections`  | GET / POST / PUT / DELETE | Manage Smart Collections (rule-based membership)                                                    |
| `/api/settings`           | GET / PUT                 | Read and update site settings                                                                       |
| `/api/search`             | GET                       | Full-text search across published posts, including private ones                                     |
| `/api/mcp`                | POST                      | Authenticated MCP JSON-RPC (`initialize`, `ping`, `tools/list`, `tools/call`)                       |

`/api/upload` and `/api/uploads` are separate endpoints: `/api/upload` uploads a single file in one multipart request, while `/api/uploads` runs a three-step `init → part → complete` session. Use `/api/upload` by default and switch to `/api/uploads` only for large files or unreliable networks.

### Basic examples

Most content automation comes down to three calls: creating a post, uploading media, and updating settings.

Create a note:

```bash
curl -X POST "$JANT_URL/api/posts" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "format": "note",
    "bodyMarkdown": "Hello from curl."
  }'
```

For additional fields such as `collectionIds`, `publishedAt`, `slug`, `pinned`, and `featured`, see [Create a post](API.md#create-a-post). `examples/agent-content-automation/` includes a `quote` post and a settings payload ready to adapt.

Upload an image:

```bash
curl -X POST "$JANT_URL/api/upload" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -F "file=@./path/to/photo.webp;type=image/webp" \
  -F "alt=Cover image"
```

Update site settings:

```bash
curl -X PUT "$JANT_URL/api/settings" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d @./examples/agent-content-automation/site-settings.json
```

### Error responses

Every error under `/api` returns a JSON body with a fixed shape:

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

`details` is included only on `400` validation errors and lists the failing fields. Common status codes:

| Status | `code`                         | Meaning and handling                                                            |
| ------ | ------------------------------ | ------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`             | Request body failed validation; inspect `details` and fix the input             |
| 401    | `UNAUTHORIZED`                 | Missing or invalid token; reissue a token and update your environment variables |
| 403    | `FORBIDDEN`                    | Token is valid but cannot access this resource                                  |
| 404    | `NOT_FOUND`                    | Resource does not exist                                                         |
| 409    | `CONFLICT` and variants        | State conflict (duplicate slug, hosted media quota exceeded, and similar)       |
| 500    | `EXTERNAL_SERVICE_ERROR`, etc. | Server error; retry, and keep request details if the failure persists           |

### Rate limiting

Authenticated API routes have no hard rate limit. `RATE_LIMIT_SEARCH_PER_MIN` in [Configuration](configuration.md) meters `/search` and `/api/public/search`, not authenticated `/api/search`.

A single Cloudflare Workers instance has limited concurrency, so keep bulk writes sequential and add a brief pause between requests when importing large batches. If rate limits are added to authenticated routes in the future, responses will return `429` with a `Retry-After` header.

## MCP interface

Jant exposes MCP over HTTP JSON-RPC:

- **Paths**: `/api/mcp` for authenticated author tools, and `/api/public/mcp` for anonymous read-only tools when `PUBLIC_API_ENABLED=true`.
- **Authentication**: OAuth 2.1 (`/.well-known/oauth-protected-resource` → `/_/oauth/authorize`, which creates a revocable token listed under **Settings → API Tokens**), `Authorization: Bearer jnt_...`, or the session cookie for same-origin browser extensions.
- **Protocol header**: `MCP-Protocol-Version: 2025-06-18`. Requests omitting this header default to that version; any other version returns `400`.
- **Methods**: `initialize`, `ping`, `tools/list`, `tools/call`.

MCP tools cover posts, Threads, media, attachments, Collections, settings, and search, matching the behavior of their HTTP counterparts. Navigation, custom URLs, Smart Collections, the Collections directory, pinning a Thread in a Collection, translations, avatar and icon uploads, and export are HTTP-only. Call `tools/list` for current tool names and input schemas.

Minimal initialization request:

```bash
curl -X POST "$JANT_URL/api/mcp" \
  -H "Authorization: Bearer $JANT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "MCP-Protocol-Version: 2025-06-18" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'
```

## What's next

- [API Reference](API.md) — complete endpoints, fields, and error formats
- [Command line](cli.md) — local setup, deployment, migration, and backup commands
- [FAQ](faq.md)
- `examples/agent-content-automation/README.md` in a generated project — runnable end-to-end examples
