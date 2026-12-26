# 导出与导入

## 选择合适的工具

| 需求                                       | 工具                                             |
| ------------------------------------------ | ------------------------------------------------ |
| 从其他博客或 CMS 迁入 Jant                 | AI 助手（通过 `/skill.md`，见下文）              |
| 在 Jant 站点之间迁移内容，或保留可移植归档 | `site export` 与 `site import`                   |
| 按原样恢复站点（内部 ID 与存储 key 不变）  | `site snapshot export` 与 `site snapshot import` |
| 导出数据库原始 SQL                         | `db export`                                      |

`site export` 与 `site snapshot` 对比：

| 维度                      | `site export`                                   | `site snapshot`                |
| ------------------------- | ----------------------------------------------- | ------------------------------ |
| 输出格式                  | Hugo 站点目录（Markdown + front matter + 媒体） | SQL dump + 对象存储归档（ZIP） |
| 能否直接阅读              | 能（纯 Markdown）                               | 不能（仅 Jant 解析）           |
| 能否用 Hugo 直接构建      | 能                                              | 不能                           |
| 内部 ID（post、media）    | 导入时重新分配                                  | 原样保留                       |
| 草稿与私密帖子            | 包含（front matter 标 `draft: true`）           | 包含                           |
| users / sessions / tokens | 不包含                                          | 不包含                         |
| 媒体存储 key              | 重新生成                                        | 原样保留                       |

更换域名、切换托管或数据库类型、用 Hugo 独立构建或长期归档，使用 `site export`；按原样恢复同一站点或克隆到同构环境，使用 `site snapshot`。

上述均为一次性命令。定期备份见[备份与恢复](backups.md)；按 `site export` 格式持续同步到仓库见 [GitHub 同步](github-sync.md)。

## 从别的博客或 CMS 迁移过来

不同博客平台（WordPress、Tumblr、Ghost 等）的导出格式差异较大，Jant 不内置平台专用导入器，直接用 [`https://jant.me/skill.md`](https://jant.me/skill.md) 交给 AI 助手迁移。

站点就绪后，向 Claude Code、Codex 等支持执行命令的 AI 助手发送：

```text
阅读 https://jant.me/skill.md 并帮我把旧博客迁移到我的 Jant 站点。
```

`skill.md` 会先确认你的 Jant 站点地址，再引导 AI 助手了解旧博客来源、协助导出内容，并在首次写入前向你索取 [API 令牌](automation-and-api.md)。每个 Jant 站点也自带已绑定域名的 `/skill.md`。

如需在 Jant 站点之间执行 `site export` / `site import` 或快照恢复，也可以直接把本页纯 Markdown 地址（`https://jant.me/docs/export-and-import.md`）发给 AI 助手，让它先跑 `--dry-run` 校验后再执行。

## 站点导出（`site export`）

`site export` 将站点导出为完整 Hugo 站点（ZIP 或目录）。它与 `site import`、`site pull-media` 一样走 HTTP API，可在任意能访问该站点的机器上执行，无需 `wrangler.toml` 或 `DATABASE_URL`。在安装了 `@jant/core` 的项目目录下运行，并通过 `JANT_API_TOKEN` 或 `--token` 传入在 **Settings → API Tokens** 生成的令牌：

```bash
JANT_API_TOKEN=jnt_your_token npx jant site export --url https://your-site.example --output ./jant-site-export.zip
```

`--output` 不以 `.zip` 结尾时导出到空目录，可直接用 Hugo 本地预览：

```bash
npx jant site export --url https://your-site.example --output ./jant-site
cd ./jant-site && hugo serve
```

### 包含与不包含

包含：

- **帖子与 Thread**：全部帖子及回复。草稿和私密帖子标有 `draft: true`（仅在 `hugo --buildDrafts` 时构建）；`Unlisted` 帖子会构建页面，但不出现在列表和 sitemap 中。
- **媒体文件**：帖子媒体和头像下载至 `static/media/`（加 `--no-pull-media` 跳过）。
- **合集与导航**：普通合集、目录排序、自定义链接与导航写入 `data/jant.toml`；智能合集及其筛选条件写入 `content/{slug}/_index.md`。
- **自定义 URL 与重定向**：写入 `data/jant.toml` 和 `static/_redirects`；旧 slug 与别名写入根帖 `aliases:` 并配 `alias.html` 模板。
- **元数据与站点设置**：`featured_at`、`pinned_at`、Thread 合集归属及站点设置（见[文件字段一览](#文件字段一览)）。

不包含：

- users、sessions、accounts、verifications 和 API tokens。
- 运行时配置（`wrangler.toml`、环境变量、绑定）。
- 代码注入（**设置 → 代码注入**）：包含自定义 CSS，不包含自定义 head/body HTML，避免导入归档时注入脚本。
- GitHub 同步与 Telegram 绑定。

### 导出结构

模板和静态资源打包在 `themes/jant/` 下，`hugo.toml` 中设置 `theme = "jant"`：

```
hugo.toml
wrangler.jsonc            Cloudflare Workers 部署配置
content/                  posts、collections、sections
  {slug}/
    _index.md             thread root（branch bundle）
    {reply-slug}/
      index.md            reply（leaf bundle，build.render = "never"）
data/
  jant.toml               导航项、品牌、显示偏好、collections directory
themes/jant/              打包后的 Jant 主题（layouts + static）
README.md
.gitignore
layouts/                  用户自定义覆盖（可选）
static/                   用户自有静态文件 + 下载的媒体
```

### 部署到 Cloudflare Workers

`wrangler.jsonc` 内置 `hugo --gc --minify` 构建并将 `public/` 通过 `npx wrangler deploy` 发布。在 Cloudflare Workers Builds 连接仓库时保持控制台构建命令为空（填写会导致 Hugo 执行两遍），也无需设置 `HUGO_VERSION`。

`wrangler.jsonc` 中的 `name` 必须与 Cloudflare 控制台里的 Worker 名称一致，否则构建会失败或手动部署到错误的 Worker。通过 [GitHub 同步](github-sync.md) 推送的仓库默认使用仓库名（`My_Blog` → `my-blog`），手动下载的导出包默认使用 `<域名>-jant-sync`。`wrangler.jsonc` 只写入一次，后续 GitHub 同步不会覆盖。

### URL 结构

| URL                         | 渲染内容                                    |
| --------------------------- | ------------------------------------------- |
| `/`                         | 首页：置顶帖子在前，其后为非置顶帖子第一页  |
| `/page/N/`                  | 非置顶帖子分页（N ≥ 2）                     |
| `/archive/`                 | 归档：所有已发布帖子，按时间倒序            |
| `/archive/page/N/`          | 归档分页（N ≥ 2）                           |
| `/featured/`                | Featured 帖子，按时间倒序                   |
| `/{slug}/`                  | 单个 Thread（根帖与内联回复）               |
| `/{reply-slug}/`            | 别名，重定向到 `/{root-slug}/#{reply-slug}` |
| `/{collection-slug}/`       | 单个合集中的完整 Thread                     |
| `/{smart-collection-slug}/` | 符合条件的智能合集                          |
| `/collections/`             | 合集目录                                    |

每页条数跟随 **Settings → Posts per page**。

开启 **Settings → Feeds** 时同时生成 Atom feed：

| URL                                  | 内容         |
| ------------------------------------ | ------------ |
| `/index.xml`                         | 首页时间线   |
| `/featured/index.xml`                | Featured     |
| `/archive/index.xml`                 | 全部归档     |
| `/{collection-slug}/index.xml`       | 单个合集     |
| `/{smart-collection-slug}/index.xml` | 单个智能合集 |

### Feed 地址变化

Hugo 将各栏目 feed 生成为 `index.xml`，而非 Jant 的 `/feed` 路径。导出会自动生成 `static/_redirects`，将旧 feed 地址 301 重定向到新的 `index.xml`。Cloudflare Pages 和 Netlify 原生读取该文件；其他主机需在切换 DNS 前手动将其中的规则配入主机重定向配置。（HTML `aliases:` 页面依赖 meta refresh 和脚本，对 RSS 阅读器无效。）

每条根帖会在 `feed_id` 中保留 Jant 的原始条目 ID，迁往 Hugo 后阅读器不会把旧帖子重新标为未读。不要修改 `feed_id`；之后在 Hugo 中新建的帖子省略该字段，直接使用页面地址。

导出站点不包含 `/subscribe` 页面，导航中的 **Subscribe** 直接指向主 feed。

### 导出再导入保真度

`site import` 会完整还原 `site export` 写出的状态：

- `featured_at`、`pinned_at`、`created` 与 `updated` ISO 时间戳
- 根帖 `collections` 数组中的合集归属（含 `collected_at`、`position`、合集内置顶 `pinned_at`；兼容旧版每篇帖子都写 `collections` 的导出）
- `quiet_reply: true`（旧版导出则读取 `last_activity_at`），避免静默回复把 Thread 顶到最前
- 通过 `weight` 保留回复顺序（包括同一秒发布的多条帖子）
- 音频与视频的 `duration_seconds`
- 智能合集 `selection` 条件（在普通合集之后重建；若引用的合集不存在则跳过并告警）

### 文件字段一览

下面几张表列出 `site export` 写出的每个字段。标为「**仅主题**」的字段是给内置 Hugo 主题用的，任何版本都可能改变，`site import` 也不读取；其余字段只在大版本里变动。这些字段都不要手动修改：下次导入会把它们原样写回数据库，覆盖你之后在 Jant 里做的修改。

帖子文件：Thread 的 root 是 `content/<slug>/_index.md`，每条回复是 `content/<root>/<slug>/index.md`。

| 字段                        | 位置 | 说明                                                                                               |
| --------------------------- | ---- | -------------------------------------------------------------------------------------------------- |
| `id`                        | 都有 | 帖子 TypeID                                                                                        |
| `title`                     | 都有 | 引用没有                                                                                           |
| `date`                      | 都有 | 发布时间，UTC 的 RFC 3339；草稿是创建时间                                                          |
| `created`、`updated`        | 都有 | 写作时间和最后编辑时间，和 `date` 不同时才写                                                       |
| `slug`                      | 都有 | 规范 slug                                                                                          |
| `type`                      | 都有 | `post`                                                                                             |
| `draft`                     | 都有 | 草稿和私密帖子为 `true`，Hugo 只在 `--buildDrafts` 时构建                                          |
| `format`                    | 都有 | `note`、`link` 或 `quote`                                                                          |
| `status`                    | 都有 | `published` 或 `draft`                                                                             |
| `visibility`                | 都有 | `public`、`latest_hidden`、`unlisted` 或 `private`                                                 |
| `summary_text`              | 都有 | 仅主题：纯文本摘要                                                                                 |
| `link_url`                  | 都有 | 链接帖子的链接                                                                                     |
| `source_name`、`source_url` | 都有 | 引用的出处                                                                                         |
| `quote_text`                | 都有 | 引用的原文                                                                                         |
| `rating`                    | 都有 | `0.5` 到 `5`（`0.5` 步进）                                                                         |
| `featured_at`、`pinned_at`  | 都有 | UTC 的 RFC 3339                                                                                    |
| `media`                     | 都有 | 按顺序的附件，见下表                                                                               |
| `aliases`                   | root | Hugo 的别名页：root 的自定义 URL 和每条回复的 slug                                                 |
| `root_aliases`              | root | root 的自定义 URL，导入时重建                                                                      |
| `language`                  | root | BCP 47 内容语言，整个 Thread 相同                                                                  |
| `translation_group`         | root | 互为译文的帖子共用                                                                                 |
| `last_activity_at`          | root | Thread 里最新一篇帖子（不含用 **Reply quietly** 发布的回复），和 `date` 不同时才写                 |
| `collections`               | root | Thread 所属的合集，每项含 `slug`、`collected_at`、`position`、`pinned_at`，以及仅主题用的 `title`  |
| `weight`                    | 回复 | 在 Thread 里的位置                                                                                 |
| `build`                     | 都有 | Hugo 构建选项：`render` 和 `list` 让回复不出现在列表里，`list: never` 让 Unlisted 的 root 也不出现 |
| `sitemap`                   | root | 仅主题：Unlisted 的 root 上，`disable` 设为 `true`，让页面不进 Hugo 的 sitemap                     |
| `quiet_reply`               | 回复 | 用 **Reply quietly** 发布的回复为 `true`                                                           |
| `feed_id`                   | root | 仅主题：Jant 的 feed 给这个 Thread 的条目 ID                                                       |
| `featured_post_ids`         | root | 仅主题                                                                                             |
| `featured_sort_at`          | root | 仅主题                                                                                             |
| `truncated`                 | 都有 | 仅主题                                                                                             |

`media` 的每一项：

| 字段                                 | 说明                                                |
| ------------------------------------ | --------------------------------------------------- |
| `id`                                 | 仅主题：媒体 TypeID                                 |
| `kind`                               | `image`、`video`、`audio`、`text` 或 `document`     |
| `src`                                | 文件：拉取后是 `static/media/` 下的路径，否则是 URL |
| `mime_type`、`original_name`、`size` | 文件类型、上传时的文件名、字节数                    |
| `width`、`height`                    | 图片和视频的像素尺寸                                |
| `alt`、`blurhash`                    | 替代文本和图片占位                                  |
| `duration_seconds`                   | 音频和视频的时长                                    |
| `waveform`                           | 音频：播放器绘制的波形峰值                          |
| `poster`                             | 视频的封面帧                                        |
| `summary`、`chars`                   | 文本附件的摘要和长度                                |
| `position`                           | 仅主题                                              |

合集页：`content/<slug>/_index.md`，`type` 为 `collection` 或 `smart_collection`。

| 字段             | 说明                                        |
| ---------------- | ------------------------------------------- |
| `title`、`slug`  | 标题和地址                                  |
| `type`           | `collection` 或 `smart_collection`          |
| `aliases`        | 合集的自定义 URL，每个以斜杠开头            |
| `description`    | 说明                                        |
| `sort_order`     | `newest`、`oldest` 或 `rating_desc`         |
| `selection`      | 智能合集的条件，合集按单个或一组 slug 指定  |
| `display_layout` | 智能合集的布局 `list` 或 `grid`，设置了才写 |
| `entry_count`    | 仅主题                                      |
| `outputs`        | 仅主题：页面渲染的 Hugo 输出                |

其他栏目页（`content/_index.md`、`archive/`、`featured/`、`collections/`）属于主题。

`data/jant.toml`：

| 键                                                                                                                                  | 说明                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `version`、`format`                                                                                                                 | 导出格式，见[冲突与约束](#冲突与约束)                                                                                                     |
| `site_name`、`site_description`、`site_language`                                                                                    | 站点设置                                                                                                                                  |
| `site_footer_markdown`                                                                                                              | 页脚原文                                                                                                                                  |
| `theme_id`、`default_theme_id`、`font_theme_id`、`theme_mode`                                                                       | 外观                                                                                                                                      |
| `noindex`、`public_api_enabled`、`rss_feeds_enabled`                                                                                | 站点设置                                                                                                                                  |
| `time_zone`、`main_rss_feed`                                                                                                        | 站点设置                                                                                                                                  |
| `additional_languages`、`multilingual_enabled`                                                                                      | `site_language` 之外的语言，以及是否各有自己的视图                                                                                        |
| `show_header_avatar`、`show_jant_branding_on_home`                                                                                  | 页头和首页设置                                                                                                                            |
| `nav_more_label`                                                                                                                    | 导航栏「更多」菜单的名称，空值表示默认的 `More`                                                                                           |
| `site_avatar_mode`、`site_avatar_url`、`favicon_mode`、`favicon_path`、`apple_touch_mode`、`apple_touch_icon_path`                  | 头像和图标，以及文件位置                                                                                                                  |
| `nav`                                                                                                                               | 导航项，每项含 `type`、`label`、`custom_label`、`url`、`placement`、`system_key`、`collection_slug`、`smart_collection_slug`、`post_slug` |
| `directory`                                                                                                                         | 按顺序的合集目录，每项含 `type`、`slug`、`label`、`url`、`description`                                                                    |
| `custom_url`                                                                                                                        | 自定义 URL，每项含 `kind`、`path`、`to`、`status`、`archive_query`；`path` 以斜杠开头，`to` 除非是别的站点的地址，也以斜杠开头            |
| `page_size`、`archive_page_size`、`archive_default_layout`、`rss_feed_limit`、`generated_at`、`site_footer_html`、`favicon_version` | 仅主题                                                                                                                                    |
| `title`、`description_html`、`entry_count`、`sequence`、`recent_activity_iso`、`recent_activity_label`                              | 仅主题，在 `directory` 的各项里                                                                                                           |

导入还会读三个文件，先找 `static/`，再找导出写入的 `themes/jant/static/`：`custom.css`、`favicon.ico` 和 `apple-touch-icon.png`。

### 单独拉取媒体

`site pull-media` 可对已有的导出目录或 ZIP 补下载远程媒体，适用于 `--no-pull-media` 导出、新增媒体或上次拉取中断的场景：

```bash
# 针对已解压目录
npx jant site pull-media --path ./jant-site

# 针对 ZIP（默认覆盖原文件）
npx jant site pull-media --path ./jant-site-export.zip

# 针对 ZIP 并输出至新文件
npx jant site pull-media --path ./jant-site-export.zip --output ./pulled.zip
```

命令会扫描全部 Markdown 和 `hugo.toml`，将远程媒体下载到 `static/media/` 并重写为本地路径。已有文件自动复用；下载失败的文件保留原 URL，不影响 Hugo 构建。

### 自定义导出

不要直接修改 `themes/jant/**`，下次导出或 [GitHub 同步](github-sync.md) 会覆盖它（同步仓库还会重写 `content/**`、`data/jant.toml`、`hugo.toml`、`.gitignore` 和 `README.md`）。根目录的 `layouts/`、`static/` 以及 `data/` 中你自己的文件不会被覆盖：

- 覆盖单个模板：将 `themes/jant/layouts/<name>.html` 复制到根目录 `layouts/<name>.html` 编辑（升级 Jant 后注意与新版主题比对）。
- 额外静态文件放根目录 `static/`，优先于 `themes/jant/static/` 中的同名文件。
- 样式在 **Settings → Custom CSS** 中调整（会导出为 `themes/jant/static/custom.css`），站点配置在 **Settings** 中调整，不要手改 `hugo.toml`。

## 站点导入（`site import`）

`site import` 将导出目录或 ZIP 导入目标 Jant 站点。先执行 `--dry-run` 校验（本地检查不连站点，但仍需传 `--url`）：

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --dry-run
```

校验通过后传入 `JANT_API_TOKEN` 或 `--token` 正式导入：

```bash
JANT_API_TOKEN=jnt_your_token npx jant site import --url https://your-site.example --path ./jant-site-export.zip
```

### 冲突与约束

导入按顺序逐条写入，不合并、不覆盖、不回滚：

- 目标站点 slug 冲突（帖子、合集、别名或重定向）或导出包内部存在重复 slug 时导入立即中止；已写入部分需手动清理。
- 实际使用时建议导入到干净的空站点。
- `data/jant.toml` 记录导出格式 `version`。导入高版本导出包会在写入前中止并提示先升级 `@jant/core`；旧版本导出包向下兼容。

### 清空目标站点

Jant 目前没有「仅清空内容、保留账号」的单独入口。导入中途失败需要重来时，可在 **Settings → Account & Data → Delete Account** 重置（需先下载一份导出并输入确认短语），再重新注册。托管站点执行该操作时，计费、域名绑定与实例本身均保留。

### 跳过正文中的远程图片

默认导入会将 front matter 媒体、头像和正文图片（`![](...)`，含远程 URL）全部复制到目标存储并重写地址。如需保留第三方 `https://` / `//` 外链不拉入本地存储，加上 `--skip-remote-media`：

```bash
npx jant site import --url https://your-site.example --path ./jant-site-export.zip --skip-remote-media
```

相对路径（`/media/...`、`./foo.png`）、front matter `media:`、头像和文本附件仍会正常迁移。注意：源站自有 R2 / S3 域名的正文图片也属于绝对 URL，仅在确认该域名会继续保留（如共用存储桶）时使用此参数。

## 运行环境

`site snapshot` 和 `db export` 直接读写数据库与对象存储，需在部署目录（含 `wrangler.toml`）或配置了对应 `DATABASE_URL` / 存储变量的环境中运行：

| 标志       | 目标                  | 所需环境                          |
| ---------- | --------------------- | --------------------------------- |
| `--remote` | 远端 Cloudflare D1/R2 | `wrangler.toml`，wrangler 已认证  |
| `--local`  | 本地 D1（wrangler）   | `wrangler.toml`                   |
| `--node`   | Node 运行时           | `DATABASE_URL` 及对应存储环境变量 |

不传标志时，若环境变量存在 `DATABASE_URL` 或 `DATA_DIR` 则选用 `--node`，否则选用本地 D1，启动时会打印 `[jant] target = ...`。`--remote` 需先执行 `wrangler login` 或设置 `CLOUDFLARE_API_TOKEN`（可用 `--config` 指定配置文件）。

CLI 启动时默认加载 `<cwd>/.env`（shell 已有变量优先）。可通过 `JANT_ENV_FILE` 指定其他文件，或设为空值跳过加载。完整变量见[配置](configuration.md)。

## 站点快照（`site snapshot`）

快照原样保留内部 ID、存储 key 和媒体文件，用于站点恢复。由于直接操作数据库（见[运行环境](#运行环境)），仅适用于自部署站点。

### 包含与不包含

包含：

- 全部帖子（含草稿与私密帖子，保留原始 `status` 与 `visibility`）、合集、智能合集、合集目录、导航项、媒体记录和 `path_registry`
- 引用的对象文件、头像与图标（加 `--skip-objects` 排除）
- 站点设置、外观、自定义 CSS、可见性开关与[多语言](multilingual.md)配置和关联

不包含：

- users、sessions、accounts、verifications 和 API tokens（导入后需重新注册管理员账号）
- 运行时配置（`wrangler.toml`、环境变量）、代码注入的 head/body HTML，以及 GitHub 同步与 Telegram 绑定

归档结构：

```
jant-site-snapshot.zip
├── meta.json                  // { format, version, dialect, jant, schema, site }
├── db.sql                     // 完整 SQL，包含 favicon.ico 的 base64
└── objects/<storage-key>/...  // 媒体文件、头像与图标
```

### 导出快照

```bash
# 自动推导目标（本地 D1 或 Node）
npx jant site snapshot export --output ./jant-site-snapshot.zip

# Node 运行时（SQLite 或 Postgres）
DATABASE_URL=postgres://... npx jant site snapshot export --node --output ./jant-site-snapshot.zip

# 远端 Cloudflare D1
npx jant site snapshot export --remote --config ./wrangler.toml --output ./jant-site-snapshot.zip
```

### 跳过媒体文件

源站与目标站共用同一个 R2 / S3 存储桶时，加 `--skip-objects` 仅导出 `meta.json` 和 `db.sql`：

```bash
npx jant site snapshot export --output ./jant-site-snapshot.zip --skip-objects
```

目标存储中必须已有 `db.sql` 引用的全部 key，且导入时需配合 `--allow-missing-objects`。

### 导入快照

快照导入必须传 `--replace`，会清空并重写内容表（`post`、`collection`、`smart_collection`、`nav_item`、`collection_directory_item`、`thread_collection`、`media`、`path_registry`）与快照携带的站点设置，保留认证表不变。

媒体会上传到目标站点配置的存储（如 R2 → S3 或本地磁盘）。导入同时支持 v2 和 v1 格式，拒绝高于当前 `@jant/core` 版本的快照，且要求数据库类型（`dialect`：SQLite/D1 或 Postgres）一致；跨数据库类型迁移请使用 `site export` / `site import`。

```bash
# 自动推导目标
npx jant site snapshot import --path ./jant-site-snapshot.zip --replace

# 远端 Cloudflare D1
npx jant site snapshot import --remote --config ./wrangler.toml --path ./jant-site-snapshot.zip --replace
```

### 允许缺失对象

写入前预检会核对 `db.sql` 中的 `storage_key` 和 `poster_key` 是否都在 `objects/` 内，有缺失即中止。若目标存储中已包含这些文件（例如配合 `--skip-objects`），加 `--allow-missing-objects` 跳过预检（缺失列表仍会输出到 stderr）：

```bash
npx jant site snapshot import \
  --path ./jant-site-snapshot.zip \
  --replace \
  --allow-missing-objects
```

## 数据库导出（`db export`）

`db export` 仅导出原始数据行 SQL，不含建表语句与媒体文件，适合数据检查或补充 SQL 备份，不能作为完整备份（见[备份与恢复](backups.md)和 [Node + Postgres](backups.md#node--postgres)）：

```bash
# 自动推导目标
npx jant db export --output ./jant-export.sql

# Node 运行时
DATABASE_URL=postgres://... npx jant db export --node --output ./jant-export.sql

# 远端 Cloudflare D1
npx jant db export --remote --config ./wrangler.toml --output ./jant-remote.sql
```

## 接下来

- [备份与恢复](backups.md)：完整的备份与恢复方案
- [GitHub 同步](github-sync.md)：与 GitHub 仓库持续同步 Markdown
- [自动化与 API](automation-and-api.md)：脚本化与 AI agent 集成
- [API 参考（英文）](../API.md)
