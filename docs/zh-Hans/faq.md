# 常见问题

## 基础问题

### Jant 是开源的吗？

是。完整源码在 [GitHub](https://github.com/jant-me/jant)。托管版和自托管运行的是同一份代码，没有「托管专属功能」。

### 为什么叫 Jant？

来自 _Jantelagen_（扬特法则），北欧文化中「别把自己看得太重」的概念。详见[简介 § 关于 Jant](overview.md#关于-jant)。

### 支持多作者吗？

不支持。多作者需要角色权限、审稿、署名和通知等一整套机制，这会让产品偏向 CMS。如果需要这些功能，建议使用 WordPress 或 Ghost。

### 支持评论吗？

Jant 不内置评论。需要评论功能时，可以通过[代码注入](code-injection.md)嵌入 giscus、Disqus 等第三方评论系统。

## 写作、订阅与外观

### Jant 有独立页面吗（比如 About 页）？

没有单独的「页面」类型。把一篇标题为 `About` 的 Note 设为 **Hidden from Latest**，它就会从首页隐去，但仍可通过直接链接访问。Jant 默认按标题生成 slug（即 `/about`）；如需更换地址，点开帖子右上角的 `Now · /…` 按钮并填写 **Custom link**。详见[写作与内容组织 § 创建独立页面](writing-and-organizing.md#创建独立页面about-页)。

### 怎么让帖子只给拿到链接的人看？

在 **Publish settings** 中设为 **Unlisted**。拿到链接的人都能打开，站点不会在任何公开位置列出它：Latest、`/archive`、搜索、feed 和 sitemap 中都不会出现。详见[写作与内容组织 § 凭链接分享帖子](writing-and-organizing.md#凭链接分享帖子)。

### 怎么发布一篇日期是过去的帖子？

在撰写界面点开帖子右上角的 `Now · /…` 按钮，将 **Published on** 改为更早的日期，帖子会按该日期排进时间线，适合补录从别处迁移过来的旧文章。日期只能选今天或更早，Jant 不支持定时发布。详见[写作与内容组织 § 发布设置](writing-and-organizing.md#发布设置)。

### 怎么给帖子设置自定义网址？

发布前点开帖子右上角的 `Now · /…` 按钮，在 **Custom link** 中填写想要的 slug。如果帖子已经发布、想更换网址且不破坏旧链接，改用 **设置 → 高级 → 自定义 URL**，它会自动为旧地址配置 `301` 跳转。详见[写作与内容组织 § 自定义 URL](writing-and-organizing.md#自定义-url)。

### 删除的帖子能恢复吗？

不能。删除是永久性的：帖子记录、对应路径以及附件媒体会一并清理（正文里嵌入的 inline media 不受影响）。删除 Thread 的根帖子会同时移除该 Thread 的合集归属；只删除其中一条回复则保留共享的合集归属。删除前界面会要求二次确认。

### 为什么默认 `/feed` 是 Featured 而不是 Latest？

Jant 把「发布到站点」和「推送给订阅者」分开处理。默认 `/feed` 指向 Featured，方便平时写短记录而不打扰订阅者。如需改回推送全部内容，在 **Settings → General → Feeds → Main RSS feed** 中切换为 Latest。三条订阅源（`/featured/feed`、`/latest/feed`、`/archive/feed`）分别对应不同范围。详见[写作与内容组织 § 为什么默认 feed 是 Featured](writing-and-organizing.md#为什么默认-feed-是-featured)。

### 为什么刚发布的帖子没有立即出现在 RSS 里？

新帖子和回复发布后默认等待 5 分钟再进入 Atom feeds。内容会立即显示在网页上，只有订阅源分发会延迟，以便在阅读器抓取前修正错别字或撤回。

订阅源缓存和各阅读器的轮询间隔也会带来额外延迟。可在 **Settings → Advanced → Config Editor** 中把 `RSS_PUBLISH_DELAY_SECONDS` 设为 `0` 到 `7200` 之间的整数（设为 `0` 关闭延迟）。详见[配置 § Feed 默认值](configuration.md#feed-默认值可选)。

### 支持多语言吗？

支持。**Settings → Language** 包含三个互相独立的设置：

- **Content language**：站点默认发布语言，用于 `<html lang>` 和订阅源的 `<language>` 字段。
- **Multilingual content**：开启后每种语言拥有独立的 URL 前缀、首页、归档和订阅源，页头显示语言切换器，不同语言的帖子可关联为译文版本。详见[多语言内容](multilingual.md)。
- **Dashboard language**：后台界面语言，仅作者可见。内置 English、简体中文和繁体中文，其他值回退到 English。

### 能自定义主题或外观吗？

提供三层定制：内置颜色主题、内置字型风格和 Custom CSS。Custom CSS 直接覆盖 CSS 变量，无需 fork 主题或重启站点。完整变量列表见[主题定制](theming.md)。

### 媒体上传有大小限制吗？

非图片文件默认上限为 1024 MB，可通过 `UPLOAD_MAX_FILE_SIZE_MB` 调整。详见[配置 § 上传大小限制](configuration.md#上传大小限制可选)。

## 托管、部署与升级

### 自托管和托管怎么选？

| 你的情况                         | 选择                                  |
| -------------------------------- | ------------------------------------- |
| 想要近乎零成本，愿意花点时间配置 | [Cloudflare 自托管](deployment.md)    |
| 已有自己的服务器并熟悉 Docker    | [Docker 自托管](deployment-docker.md) |
| 不想处理部署和运维细节           | [Jant 托管](hosted.md)                |

三条路径运行的是同一份代码。托管与自托管之间可随时通过[导出与导入](export-and-import.md)互相迁移。

### Cloudflare 和 Docker 怎么选？

两者运行同一份代码。Cloudflare 适合希望近乎零运维、利用免费额度的个人站点；Docker 适合已有服务器、想用 Postgres 或本地磁盘存储的用户。如果两者都不熟悉，选 Cloudflare。详见[部署到 Cloudflare](deployment.md)和[Docker 自托管](deployment-docker.md)。

### Cloudflare 免费额度真的够用吗？

对普通个人博客通常足够。Workers 免费层提供每天 100,000 次请求，R2 免费层提供 10 GB 存储和每月 100 万次 Class A 操作。需要注意配置 `R2_PUBLIC_URL`，否则每次图片加载都会经过 Worker 中转，更快消耗免费额度。详见[部署到 Cloudflare § 上线前必做](deployment.md#上线前必做)。

### SQLite 和 Postgres 怎么选（Docker 部署）？

单机部署用 SQLite 足够，性能充足且备份只需单个文件。已有 Postgres 基础设施时可直接接入 Postgres。通过 `DATABASE_URL` 的协议头（`file:` 或 `postgres:`）切换，详见[配置 § Node 和 Docker](configuration.md#node-和-docker)。

### 自定义域名怎么配置？

- **托管**：Dashboard → 选中站点 → **域名** → 添加，按提示配置 DNS，TLS 证书自动签发和续期。
- **Cloudflare 自托管**：Workers & Pages → 你的 Worker → Settings → Domains & Routes → Add，详见[部署到 Cloudflare § 绑定自定义域名](deployment.md#1-绑定自定义域名)。
- **Docker 自托管**：在反向代理中将域名指向容器端口。

### 能部署在子路径下吗（例如 `example.com/blog`）？

可以。设置 `SITE_PATH_PREFIX=/blog`。在 Cloudflare 上还需要在 Workers Routes 中将 `yourdomain.com/blog*` 路由到对应 Worker。详见[部署到 Cloudflare § 部署在子路径下](deployment.md#部署在子路径下)。

### 托管为什么定价 $10.46/年？

$10.46 是 Cloudflare 注册和续费一个 `.com` 域名一年的价格。这个价位刚好落在甜区：低到连续续费很多年也没有负担，同时足够覆盖基础设施成本，让托管服务长期稳定运行。

### 托管的 10 GB 媒体存储不够用怎么办？

发邮件到 [support@jant.me](mailto:support@jant.me)，可以单独扩容。

### 如何升级到新版本？

- **托管**：自动升级，无需手动操作。
- **Cloudflare**：运行 `npm install @jant/core@latest && npm run deploy`，部署时自动执行数据库迁移。
- **Docker**：运行 `docker compose pull && docker compose up -d`，启动前自动执行数据库迁移。

升级前请先备份。各部署方式的具体步骤和 0.x 迁移说明见[升级](upgrading.md)。

### 1.x 版本内升级会有破坏性变更吗？

[兼容性](compatibility.md)中承诺的能力在所有 1.x 版本中保持兼容。第二档接口的破坏性变更会留到 2.0，并附带升级说明。详见[升级](upgrading.md)。

## 数据、迁移、同步与自动化

### 可以带着内容离开吗？

可以，有两种方式：

- [`site export`](export-and-import.md#站点导出site-export)：一次性导出为标准 Hugo 站点目录或 ZIP，可直接运行 `hugo serve` 本地预览。
- [GitHub 同步](github-sync.md)：将内容持续以 Markdown 同步到你的 Git 仓库，仓库本身就是完整的 Hugo 站点。

### 能在托管和自托管之间互相迁移吗？

可以，双向均支持。使用 `site export` → `site import`：先将源站点导出为 ZIP，再导入到空的目标站点。全程通过 HTTP API 完成，托管和自托管都适用，slug 和 URL 原样保留。详见[导出与导入](export-and-import.md)。

托管迁移不要使用 `site snapshot`。快照需要直连数据库和对象存储，托管环境不开放该入口；只有在两端都是自托管、且需要连同内部 ID 和存储 key 一并保留时才使用快照。

### 怎么把旧博客的内容迁进来（WordPress、Tumblr 等）？

Jant 不内置固定导入器，因为不同平台的导出格式差异很大。创建好 Jant 站点后，把下面这句话发给能运行本地命令的 AI 助手（如 Claude Code 或 Codex）：

```text
阅读 https://jant.me/skill.md 并帮我把旧博客迁移到我的 Jant 站点。
```

AI 助手会引导完成旧博客导出、签发 API 令牌以及导入帖子和媒体。详见[导出与导入 § 从别的博客或 CMS 迁移过来](export-and-import.md#从别的博客或-cms-迁移过来)。

### 能迁回 WordPress 或 Ghost 吗？

没有内置的逆向导入工具，但 `site export` 导出的是标准 Markdown + YAML front matter，可以让 AI 助手或简短脚本转换成 WordPress WXR 或 Ghost JSON。

### 在 GitHub 上删了文件，为什么 Jant 里没删？

这是有意设计的保护机制。同步层会忽略 GitHub 上的文件删除，避免误操作导致数据丢失。删帖只能在 Jant 界面中进行，下一次同步会自动从仓库移除对应的 bundle。详见[GitHub 同步 § 在 GitHub 上编辑](github-sync.md#在-github-上编辑)。

### 在 GitHub 上新建 `.md` 文件能创建新帖子吗？

不能。GitHub → Jant 方向只支持按 front matter 中的 `slug` 更新已有帖子。新增和删除帖子需要通过 Jant 界面或 API 完成。

### AI agent 能发帖吗？

可以，有三种方式：

- **HTTP JSON API**：默认方式（`POST /api/posts` 配合 Bearer 令牌），适合脚本、定时任务和外部集成。
- **MCP**（`/api/mcp`）：适合已支持 MCP 工具调用协议的客户端，支持 OAuth 2.1 或 Bearer 令牌认证。
- **Agent skill**（`skill.md`）：直接把 [`https://jant.me/skill.md`](https://jant.me/skill.md) 或你站点自身的 `/skill.md` 交给 AI 助手即可获取操作指南。

`create-jant` 生成的项目自带 `AGENTS.md` 和 `examples/agent-content-automation/`。详见[自动化与 API](automation-and-api.md)。开启[GitHub 同步](github-sync.md)后，编程助手也可以直接在 Git 仓库中编辑已有帖子的 Markdown。

## 安全、找回与支持

### 忘了密码怎么登录？

自托管站点可对站点数据库运行 `jant reset-password`，它会打印一条 15 分钟内有效的一次性路径（如 `/reset?token=…`），在浏览器中打开该路径即可设置新密码。

- Cloudflare（在项目目录中）：`npx jant reset-password --remote`（不带 `--remote` 重置本地开发数据库）。
- Docker（在 `compose.yml` 所在目录）：`docker compose exec jant jant reset-password`。

完整选项见[命令行](cli.md)。

### 修改 `AUTH_SECRET` 会发生什么？

所有已登录会话会立即失效，需要重新登录。除非怀疑密钥泄露，否则生产环境不要随意更换。可用 `openssl rand -base64 32` 生成新密钥。

### 反馈与支持渠道有哪些？

- [GitHub Issues](https://github.com/jant-me/jant/issues)：提交 bug 和功能建议
- 邮件 [support@jant.me](mailto:support@jant.me)：托管账户相关问题
- Jant 微信作者群：添加微信 `heyitsowen`，备注「加 Jant 作者群」，二维码见[联系页面](https://jant.me/zh-hans/contact)

## 接下来

- [简介](overview.md)：了解 Jant 的定位与核心功能
- [开始使用](getting-started.md)：选择适合的部署方式
- [写作与内容组织](writing-and-organizing.md)：站点上线后的日常使用
