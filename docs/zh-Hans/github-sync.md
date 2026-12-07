# GitHub 同步

GitHub 同步会将帖子以 Markdown 文件备份到 GitHub 仓库，并将仓库中的内容修改同步回 Jant。每次变更生成一次 Git commit，既保留完整版本历史，也方便 AI 编程助手（如 Claude Code、Codex）直接读写和提交内容。

## 工作原理

Jant 是唯一数据源：

- **Jant → GitHub**：新建、编辑或删除帖子时，Jant 将变更以带 YAML front matter 的 Markdown 文件推送到仓库。Thread 回复作为独立文件嵌套在根帖目录下。媒体文件保留在原 URL，不进入仓库。
- **GitHub → Jant**：在 GitHub 上修改受管 Markdown 文件并 push 后，webhook 通知 Jant 按 front matter 中的 `slug` 匹配已有帖子并更新内容字段。在 GitHub 上增删 `.md` 文件不会在 Jant 中创建或删除帖子，避免误删仓库文件导致站点内容丢失。

所有帖子（含草稿和私密帖子）都会推送到仓库。草稿与私密帖子带有 `draft: true`，Hugo 构建时不会生成公开页面，但有仓库读权限的人可以看到源文件。

Jant 生成的 commit 带有 `[jant-sync]` 标记，webhook 会忽略带该标记的提交，避免循环同步。站点设置、导航、Collection 和主题不受 webhook 影响。

## 连接

### Personal Access Token

适用于未配置 GitHub App 的部署。在 [github.com/settings/tokens?type=beta](https://github.com/settings/tokens?type=beta) 创建一个 **fine-grained personal access token**，作用范围限定到目标仓库，并授予两项权限：

| 权限         | 访问级别   | 用途                  |
| ------------ | ---------- | --------------------- |
| **Contents** | Read/Write | 读写 Markdown 文件    |
| **Webhooks** | Read/Write | 自动注册 push webhook |

1. 在 GitHub 创建目标仓库（包含草稿或私密帖子时建议使用私有仓库）。
2. 打开 **Settings → Site → GitHub Sync**。
3. 粘贴 token 并输入仓库名（格式 `owner/repo`）。
4. 点击 **Connect**。

Jant 会校验 token、保存配置并自动在仓库中注册 webhook，无需手动配置。

### GitHub App

当部署已配置 GitHub App 时可用，Jant 按需签发短期凭证，无需使用长期个人 token。

1. 打开 **Settings → Site → GitHub Sync**。
2. 点击 **Install GitHub App**，按提示完成授权并选择允许访问的仓库。
3. 返回 Jant，选择要同步的仓库并点击 **Connect**。

每个 GitHub 账号只需安装一次 App，连接到该账号的多个 Jant 站点共用同一次安装（各站点仍分别同步各自的仓库）。后续站点点击 **Install GitHub App** 会直接打开仓库选择器；如需绑定其他 GitHub 账号，在选择器中点击 **Install on another account**。

## 完整同步

首次连接后 Jant 会自动执行一次全量推送。之后可随时在 **Settings → Site → GitHub Sync** 点击 **Sync Now** 重新同步。

### Jant 管理的路径

以下路径每次全量推送都会被覆盖，不再生成的文件会被自动删除（例如在 Jant 删除帖子后，下次同步会移除对应目录）：

- `content/**`：帖子、Collection 与栏目
- `themes/jant/**`：内建 Jant Hugo 主题（模板与静态资源）
- `data/jant.toml`：导航、站点信息与 Collection 目录
- `hugo.toml`：Hugo 站点配置（含 `theme = "jant"`）
- `.gitignore`、`README.md`：生成的脚手架文件
- `.jant-sync`：同步归属标记

`wrangler.jsonc` 是例外：仓库中不存在时写入一次（Worker 名称默认取仓库名），之后不再修改，手动修改的 Worker 名称会持久保留。见[部署到 Cloudflare Workers](export-and-import.md#部署到-cloudflare-workers)。

仓库中的其余文件不会被触碰。如需自定义 Hugo 输出，可在根目录添加 `layouts/<name>.html`、`static/<name>`，或在 `data/` 中放置除 `data/jant.toml` 之外的自定义文件；不要直接修改 `themes/jant/**`。目录结构详见[导出与导入](export-and-import.md)。

## 增量同步与后台处理

连接后，Jant 中的每次帖子变更都会在后台异步推送，不阻塞保存响应：

- **新建或更新根帖**：写入 `content/{slug}/_index.md`
- **新建或更新回复**：写入 `content/{root-slug}/{reply-slug}/index.md`
- **删除帖子**：移除对应目录

推送进行中时，设置页显示 **Syncing…**，完成后切换为 **Last synced**；若推送失败，错误信息直接展示在状态卡片上。短时间内的连续编辑会自动合并：当前推送尚未完成时产生的新修改会排队并在结束后补推一次，不会产生并发冲突或丢失改动。

## 在 GitHub 上编辑

可直接在 GitHub 网页编辑受管 Markdown 文件，或在本地修改后 push。webhook 按 front matter 中的 `slug` 匹配帖子（匹配不到的文件会被跳过），并更新以下字段：

- `body`（front matter 下方的 Markdown 正文）
- `title`
- `link_url`（Link 帖子）
- `source_name`、`source_url`（Link 与 Quote 帖子的来源信息）
- `quote_text`（Quote 帖子）
- `rating`

### 冲突与 `slug`

- **后写覆盖**：webhook 到达时直接用文件内容覆盖帖子，不做合并。避免在 Jant 和 GitHub 两端同时编辑同一篇帖子。
- **不要修改 `slug`**：`slug` 是匹配键，修改后该文件会被跳过、编辑不会回流。如需修改 URL，请在 Jant 后台操作。

## 断开连接

在 **Settings → Site → GitHub Sync** 点击 **Disconnect**。Jant 会移除 GitHub webhook 并清除本地同步配置，不会删除仓库及文件。

## 文件格式

同步文件采用与[站点导出](export-and-import.md)相同的 Hugo 兼容 Markdown 与扁平 YAML front matter。

根帖（`content/{slug}/_index.md`）：

```markdown
---
title: "Hello World"
date: 2025-01-15T12:00:00Z
slug: hello-world
type: post
format: note
status: published
visibility: public
---

帖子正文写在这里。
```

Thread 回复（`content/{root-slug}/{reply-slug}/index.md`）：

```markdown
---
title: ""
date: 2025-01-15T13:00:00Z
slug: reply-abc
type: post
build:
  render: never
  list: local
format: note
status: published
visibility: public
---

回复内容写在这里。
```

## 限制

- 每个站点只能连接一个仓库。
- 媒体附件以 URL 引用，不提交到仓库；文本附件不参与 GitHub 同步。
- GitHub 对认证用户的 API 限速为 5,000 次 / 小时。1,000 篇帖子的全量同步约消耗 1,000 次请求，增量同步每次消耗 1–2 次请求。

## 自部署：配置 GitHub App

本节面向自部署管理员（使用 GitHub App 连接的站点作者只需按上方[连接](#连接)操作）。

在部署环境中配置以下环境变量即可启用 GitHub App 连接流程：

| 变量                        | 必需 | 说明                                                                                                                                  |
| --------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_APP_ID`             | 是   | GitHub App 设置页中的数字 App ID                                                                                                      |
| `GITHUB_APP_PRIVATE_KEY`    | 是   | PKCS#8 PEM 私钥（`\n` 转义会自动展开，支持单行环境变量存储）                                                                          |
| `GITHUB_APP_SLUG`           | 是   | App slug（`github.com/apps/<slug>` 末段），用于拼接安装地址                                                                           |
| `GITHUB_APP_CLIENT_ID`      | 否   | Client ID（不同于 App ID）。建议与 `GITHUB_APP_CLIENT_SECRET` 一并配置，用于查询作者账号下已有的 App 安装（例如站点迁至新部署时）     |
| `GITHUB_APP_CLIENT_SECRET`  | 否   | 与 `GITHUB_APP_CLIENT_ID` 配套的 client secret                                                                                        |
| `GITHUB_APP_WEBHOOK_SECRET` | 否   | App 级 webhook `/api/github-sync/app-webhook` 使用的 secret（也作为单仓库 push webhook `/api/github-sync/webhook` 的备用验签 secret） |

### 创建 GitHub App

进入 **Settings → Developer settings → GitHub Apps → New GitHub App**（个人或组织账号均可）：

1. **Homepage URL**：你的 Jant 站点地址
2. **Redirect URI**（在 **Identifying and authorizing users** 下）：`https://<your-jant-site>/settings/github-sync/app/callback`
3. **Request user authorization (OAuth) during installation**：不勾选
4. **Setup URL (optional)**：与 Redirect URI 相同
5. **Redirect on update**：勾选
6. **Webhook**：勾选 **Active**，URL 设为 `https://<your-jant-site>/api/github-sync/app-webhook`，**Secret** 填入 `GITHUB_APP_WEBHOOK_SECRET`（用于在 App 被卸载、暂停或移除仓库时同步状态；单仓库 push webhook 仍由站点自动注册）
7. **Repository permissions**：`Contents: Read & write`、`Metadata: Read-only`、`Webhooks: Read & write`
8. **Subscribe to events**：`Push`、`Installation`、`Installation repositories`
9. **Where can this GitHub App be installed**：选择 `Only on this account`
10. 生成私钥（PKCS#8 PEM）与 client secret，复制 App ID 和 Client ID

## 接下来

- [主题定制](theming.md)：调整站点外观
- [导出与导入](export-and-import.md)：Hugo 导出与站点迁移
- [备份与恢复](backups.md)：完整备份策略
- [配置](configuration.md)：相关环境变量说明
