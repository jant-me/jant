# 部署到 Cloudflare

Cloudflare 是 Jant 推荐的自托管平台，提供两种部署方式：

- **一键部署**：点击下方按钮，约 5 分钟完成；Cloudflare 自动创建 GitHub 仓库、D1 数据库和 R2 存储桶。
- **本地开发后再部署**：先用 `create-jant` 在本地初始化和运行，再用 Wrangler 发布。

部署完成后，还需要绑定自定义域名并配置 R2 公开访问，避免媒体文件经 Worker 中转消耗免费额度。

> 如需部署在自有服务器上，见[使用 Docker 部署](deployment-docker.md)。
>
> 如需交给 AI 助手自动完成部署，向 Claude Code、Codex 等发送：`阅读 https://jant.me/docs/install.md 并帮我部署一个 Jant 站点。`

## 占位符约定

正文中 `<...>` 需替换为实际值：

| 占位符           | 含义                                      |
| ---------------- | ----------------------------------------- |
| `<github-user>`  | GitHub 用户名                             |
| `<repo>`         | 一键部署生成的仓库名                      |
| `<project>`      | Worker 项目名（一键部署默认 `my-site`）   |
| `<account>`      | 部署后 Cloudflare 分配的子域前缀          |
| `<your-domain>`  | 自定义域名                                |
| `<media-domain>` | R2 媒体子域（例如 `media.<your-domain>`） |

## 前置条件

- **Cloudflare 账号**：在 [dash.cloudflare.com](https://dash.cloudflare.com/) 登录或注册。
- **GitHub 账号**：一键部署需要（[github.com](https://github.com/)）。
- **启用 R2**：部署前打开 [R2 控制台](https://dash.cloudflare.com/?to=/:account/r2) 点击 **Enable R2** 接受条款，否则部署会报错 `uses R2 which is only available with an R2 subscription`。免费额度包含 10 GB 存储和每月 100 万次读取。
- **自定义域名**（推荐）：DNS 托管在同一个 Cloudflare 账号下。
- **本地部署路线额外需要**：[Node.js](https://nodejs.org/) 24+ 和 `git`。

## 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jant-me/jant-starter)

点击按钮后，Cloudflare 会按表单自动创建 GitHub 仓库、D1 数据库和 R2 存储桶并完成首次部署。

### 表单填写

| 字段                       | 说明                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Git account**            | 选择 GitHub 账号（首次使用点 **New GitHub Connection** 授权）。                                         |
| **Project name**           | 默认 `my-site`，同时用作 `<project>.<account>.workers.dev` 和 GitHub 仓库名，建议在部署前改成实际名称。 |
| **D1 database**            | 保持默认 **Create new**。                                                                               |
| **Database location hint** | 选择大多数读者所在区域。详见[启用 D1 读复制](#3-启用-d1-读复制)。                                       |
| **R2 bucket**              | 保持默认 **Create new**。                                                                               |
| **AUTH_SECRET**            | 保留自动生成的值或填入 32 字节以上随机字符串，用于会话签名；上线后不要修改。                            |

部署完成后，**先完成[上线前必做](#上线前必做)再创建管理员账号**，避免绑定自定义域名后会话失效。

### 克隆到本地（推荐）

如需在本地编辑 `wrangler.toml`、自定义代码或升级依赖，可克隆自动生成的仓库（推送到 `main` 会自动重新部署）：

```bash
git clone git@github.com:<github-user>/<repo>.git
cd <repo>
npm install
```

不克隆也可以，下一节的所有操作都能在 Cloudflare 控制台完成。

## 上线前必做

在创建管理员账号前完成以下步骤。

### 1. 绑定自定义域名

1. 打开 [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)，选中你的 Worker。
2. 进入 **Settings → Domains & Routes → Add**。
3. 输入 `<your-domain>`。

域名位于同一 Cloudflare 账号下时，DNS 记录和 HTTPS 证书会自动配置，通常 1–2 分钟生效。

### 2. 配置 R2 公开访问

未配置 `R2_PUBLIC_URL` 时，图片和视频会经 Worker 中转，增加延迟并消耗 Worker 配额。

**为 R2 存储桶绑定公开子域：**

1. 打开 [R2 控制台](https://dash.cloudflare.com/?to=/:account/r2)，进入对应存储桶。
2. 进入 **Settings → Public access → Custom Domains → Connect Domain**。
3. 输入子域名，例如 `media.<your-domain>`。
4. 状态从 `Initializing` 变为 `Active` 后，复制完整 Public URL（`https://<media-domain>`，末尾无斜杠）。不要在生产环境使用 `r2.dev` 临时域名（有速率限制）。

若状态长时间停在 `Initializing`，到 Cloudflare DNS 删除该子域的冲突记录即可自动恢复。

**将 `R2_PUBLIC_URL` 写入 Worker**（二选一）：

- **控制台**：[Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → 选中 Worker → **Settings → Variables and Secrets → Add**，添加 `R2_PUBLIC_URL` = `https://<media-domain>`。项目 `wrangler.toml` 已设 `keep_vars = true`，后续部署会保留控制台变量。
- **`wrangler.toml`**：

  ```toml
  [vars]
  R2_PUBLIC_URL = "https://<media-domain>"
  ```

  推送到 `main` 或运行 `npm run deploy`。

验证方法：检查任意已上传图片的 `<img src>`，应以 `https://<media-domain>/...` 开头。

### 3. 启用 D1 读复制

未开启读复制（read replication）时，所有 D1 读查询都发往主库所在的单一区域。主库位于北美西部时，从东京实测：

| 读复制 | 单次查询  | 首页     |
| ------ | --------- | -------- |
| 关     | 约 125 ms | 约 1.0 s |
| 开     | 约 20 ms  | 约 0.4 s |

开启后，D1 会在各区域维护只读副本并就近响应读请求，不额外收费（仍按读写行数计费）。

1. 打开 [D1](https://dash.cloudflare.com/?to=/:account/workers/d1)，选中数据库。
2. 进入 **Settings → Enable Read Replication**（通过 API 开启则将 `read_replication.mode` 设为 `"auto"`，见 Cloudflare [读复制文档](https://developers.cloudflare.com/d1/best-practices/read-replication/)）。

无需修改 `wrangler.toml`，Jant 已使用 D1 Sessions API。写入和作者登录态请求始终从主库读取，避免副本延迟导致会话异常。

可通过复用连接对比 `/healthz`（无数据库访问）与 `/readyz`（一次 D1 查询）测算单次查询延迟：

```bash
curl -s -o /dev/null -w '%{url_effective}  %{time_total}s\n' 'https://<your-domain>/{healthz,healthz,readyz,readyz,readyz}'
```

用最快的 `readyz` 减去第二次 `healthz`，即为本地到 D1 的单次查询耗时。

### 4. 启用图片自动缩放（可选）

开启 [Image Transformations](https://developers.cloudflare.com/images/transform-images/) 后，Jant 会按屏幕宽度和像素密度请求对应尺寸图片，并将通过 API 上传的 HEIC 照片转换为 JPEG。每月前 5,000 次免费，超出后约 $0.50 / 1,000 次。

> 需要先完成第 2 步的 R2 自定义域名配置。

1. 在 [Cloudflare 控制台](https://dash.cloudflare.com/) 选中对应域名。
2. 进入 **Images → Transformations**，开启该域名的开关。
3. 按配置 `R2_PUBLIC_URL` 的相同方式为 Worker 添加环境变量 `IMAGE_TRANSFORM_URL`：

```text
https://<media-domain>/cdn-cgi/image
```

## 初始化管理员

访问 `https://<your-domain>`，按引导创建管理员账号并设置站点名称。更多选项见[配置](configuration.md)。

## 本地开发后再部署

在本地初始化项目：

```bash
npm create jant@latest jant-site
cd jant-site
```

同样支持 `pnpm create jant@latest jant-site` 和 `yarn create jant@latest jant-site`；在当前目录初始化可传入 `.`。`create-jant` 会安装依赖、初始化 git、生成含本地 `AUTH_SECRET` 的 `.dev.vars`，并创建已绑定 D1 和 R2 的 `wrangler.toml`。

### 本地启动

```bash
npm run dev
```

访问 [http://localhost:3000](http://localhost:3000) 完成本地初始化；修改端口可使用 `PORT=8787 npm run dev`。

### 部署到 Cloudflare

确认已启用 R2（见[前置条件](#前置条件)），然后执行：

```bash
npm run deploy
```

`npm run deploy` 调用 `jant deploy`。对于新项目（`wrangler.toml` 中 `database_id = "local"`），首次执行会自动完成：

1. 未登录时触发 `wrangler login` 浏览器授权。
2. 存在多个 Cloudflare 账号时提示选择，并将 `account_id` 写入 `wrangler.toml`。
3. 创建（或复用）D1 数据库 `<project>-db` 和 R2 存储桶 `<project>-media`，并将真实 `database_id` 写入 `wrangler.toml`。
4. 若 Worker 尚未设置 `AUTH_SECRET`，自动生成并上传生产密钥（独立于 `.dev.vars`，上线后不要修改）。

之后每次部署都会自动执行 D1 迁移与数据补丁，并上传 Worker 代码与静态资源。部署完成后，提交更新后的 `wrangler.toml`，再回到[上线前必做](#上线前必做)绑定域名与 R2 公开访问。

如果首次部署中途失败，`database_id` 会回退为 `"local"`，再次执行 `npm run deploy` 会复用已创建的资源。

如需在首次部署前指定 D1 区域（`wnam`、`enam`、`weur`、`eeur`、`apac` 或 `oc`），先手动创建数据库，同时保持 `wrangler.toml` 中 `database_id = "local"`：

```bash
npx wrangler d1 create <project>-db --location weur
```

## 进阶配置

### 通过 GitHub Actions 自动部署

`create-jant` 生成的项目内置 `.github/workflows/deploy.yml`（执行 `jant deploy --ci`）。先在本地跑通一次 `npm run deploy` 并提交 `wrangler.toml`，再到 GitHub 仓库的 **Settings → Secrets and variables → Actions** 添加两个 Secret，之后推送 `main` 即自动部署：

- `CF_ACCOUNT_ID`：[Cloudflare 控制台](https://dash.cloudflare.com/) → 任意 Worker / Pages 项目 → 右侧栏 **Account ID**。
- `CF_API_TOKEN`：[API Tokens](https://dash.cloudflare.com/profile/api-tokens) → **Create Token** → 选择 **Edit Cloudflare Workers** 模板（包含 Worker 部署、D1 和 R2 权限），限定到对应账号和域名，生成后立即复制。

未配置这两个 Secret 时，workflow 会跳过部署而不会失败。一键部署生成的仓库已由 Cloudflare 自动监听推送，不要再添加这两个 Secret，否则每次推送会重复部署两次。

### 部署在子路径下

将 Jant 挂载到子路径（如 `<your-domain>/blog`）：

1. 在 `wrangler.toml` 中配置前缀（静态资源会自动构建到 `/blog/_assets/*`）：

   ```toml
   [vars]
   SITE_PATH_PREFIX = "/blog"
   ```

2. 在 [Cloudflare 控制台](https://dash.cloudflare.com/) → 选中域名 → **Workers Routes → Add route**，填入 `<your-domain>/blog*` 并指向你的 Worker。

`SITE_ORIGIN` 仅接受 origin（scheme + host + port），子路径必须通过 `SITE_PATH_PREFIX` 设置。详见[配置 § 公开 URL 和子路径](configuration.md#公开-url-和子路径)。

## 升级

运行 `npm install @jant/core@latest`，再推送到 `main` 或执行 `npm run deploy`。升级前备份与 0.x 迁移说明见[升级](upgrading.md)。

## 常见错误

- `uses R2 which is only available with an R2 subscription`：未启用 R2，前往 [R2 控制台](https://dash.cloudflare.com/?to=/:account/r2)接受条款。
- `Authentication error [code: 10000]`：未登录或 token 过期，重新运行 `npx wrangler login`。
- `database_id "..." is invalid`：`wrangler.toml` 中的 `database_id` 与当前账号不匹配，改回 `"local"` 后重新执行 `npm run deploy`。
- `A worker with this name already exists`：修改 `wrangler.toml` 顶部的 `name`。
- 自定义域名 SSL 长时间处于 pending：到 Cloudflare DNS 删除该子域的冲突记录即可恢复。

## 接下来

- [配置](configuration.md)：环境变量与站点设置
- [写作与内容组织](writing-and-organizing.md)：帖子、Thread 与 Collection
- [备份与恢复](backups.md)：定期备份 D1 与 R2
