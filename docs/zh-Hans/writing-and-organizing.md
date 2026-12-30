# 写作与内容组织

Jant 只有一种内容单位：帖子。帖子分 Note、Link、Quote 三种格式，支持附件和 0.5 到 5 分评分。多条帖子按顺序串联成 Thread，多个 Thread 按主题归入 Collection。

## 帖子格式

### Note

用于自己写的文字，如随笔、记录或长文。

标题可选。填写标题时，Jant 根据标题生成 URL slug；留空则生成随机短串。

### Link

用于分享外部链接并附上评论。

URL 和标题必填，评论可选。

### Quote

用于摘录引文。

引文正文必填，作者和来源链接可选。页面会以独立引文样式排版。

## 折叠块和提示框

在编辑器中输入 `/`，选择 **Collapsible Section**（折叠块）或 **Callout**（提示框）。块右上角的选单设置折叠块默认展开还是收起，以及提示框的类型。在标题里按 `Enter` 进入正文；在标题开头按 `Backspace` 去掉这个块，内容保留。

Jant 读取 Markdown 的地方都支持这两种写法，包括粘贴、API 和 GitHub 同步：

```markdown
<details>
<summary>行李清单</summary>

这里可以写任意 **Markdown**。

</details>

> [!WARNING]
> 末班车 22:00 发车。
```

- **折叠块**用 `<details>`，标题写在 `<summary>` 里。`<details open>` 默认展开。折叠块可以嵌套。标签上的其他属性不保留。
- **提示框**用 [GitHub 的 alert 语法](https://docs.github.com/zh/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#alerts)，有五种类型：`NOTE`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION`，大小写均可。其他类型仍是普通引用。
- 自定义标题和收起的写法与 Obsidian 相同：类型后面的文字是标题（`> [!TIP] 出发之前`）；方括号后紧跟 `-` 默认收起，紧跟 `+` 默认展开、可以收起（`> [!NOTE]- 剧透`）。

收起的内容会进入站内搜索和 feed，但不出现在链接预览等纯文本摘要里。

## 附件

帖子可以挂载附件，并支持拖动排序：

- **媒体附件**：图片、视频、音频，以及 PDF 等文档。
- **文本附件**：独立的 Markdown 块，适合放不适合混在正文里的内容（如完整代码、对话记录或长摘录）。

## 评分

帖子支持 0.5 到 5 分评分（支持半星），适合书、电影、专辑、餐厅等内容。评分会显示在帖子页和列表中。

## 发布设置

发布相关设置在两处：

- **Publish settings**（主 **Publish** 按钮旁）：设置可见性（`Public` / `Hidden from Latest` / `Unlisted` / `Private`，整条 Thread 共用），以及 **Save as draft** 和 **Drafts**。
- **日期与链接**（每条帖子右上角，默认显示 `Now · /…`）：设置单条帖子的发布时间和 slug。桌面端悬停帖子时显示，窄屏上常驻显示。

### 发布日期（Published on）

帖子默认使用当前时间发布。补录旧文章时，打开右上角**日期与链接**，将 **Published on** 改为更早的日期，帖子会按该时间排入首页 Latest 和 `/archive`。

留空则使用当前时间。Jant 不支持定时发布，只能选择今天或更早的日期。

### 自定义链接（Custom link）

帖子的 slug 默认由标题生成。发布前可在**日期与链接**的 **Custom link** 中手动指定（例如 `/hello`）；留空则自动生成。

该字段仅适合发布前设定。**发布后再修改这里，旧地址会直接返回 404**，不会自动跳转。已发布的帖子如需更换网址，请使用下面的[自定义 URL](#自定义-url)（会自动 301 跳转）。

### 上传完成前发布

图片等文件还在上传时，就可以发布帖子或保存修改。Jant 先保存文字，再保存文件：

- **新帖子和 Thread**：先存为草稿，文件全部上传后发布。有文件上传失败时，帖子会留在 **Drafts** 中，不含失败的文件。
- **修改已发布的帖子**：新文字立即生效，原有文件保持不变。文件的增删在上传完成后一起生效。

上传在当前页面中进行，出现结果提示前不要关闭页面。如果提前关闭，七天内用同一个浏览器再次打开这条帖子（新帖子则打开编辑器），会恢复未保存的修改和已上传的文件；当时没传完的文件需要重新添加。

发布或存草稿时如果已有文件上传失败，Jant 会先询问：选 **Keep editing** 回去重试或移除，选 **Publish without them** 或 **Save without them** 则不带失败的文件发布或保存。

### 预览草稿

保存草稿后打开 **Drafts**，在对应条目上选 **… → Preview**。Jant 会在新标签页打开 `/preview/{slug}`，页面渲染与正式发布一致，顶部标明草稿状态。

预览地址必须登录后才能访问，也不会被索引或缓存。

## Threads

Thread 按时间顺序把多条帖子串在一起：先发布一条根帖，之后在帖子详情页底部点 **Reply** 逐条追加。

整条 Thread 共用根帖的可见性（`Public` / `Hidden from Latest` / `Unlisted` / `Private`），但 Featured 状态各自独立——某条 Reply 可以单独标为 Featured，不必标记根帖。

在列表页和 feed 中，一个 Thread 占一张卡片。总计 6 条以内的帖子完整展开；超过 6 条时，保留根帖、前 2 条 Reply 和最后 3 条 Reply（最新在底），中间折叠为「N more posts」链接，点击后跳转到被折叠的第一条。Thread 详情页始终显示全部帖子。

## 把帖子分享成图片

任意已发布的非 Private 帖子，都可以通过右上角 **… → Share as image** 生成分享图（同一菜单中还提供 **Copy link**，访客同样可用）。

分享图沿用站点的字体和配色，附带站点名称、网址和指向该帖子的二维码：正文与时间线摘要一致，最多显示 4 张图片，文档、音频和文本附件按名称列出，超出单屏手机高度的内容在底部淡出截断。属于 Thread 的帖子会淡化显示根帖与下一条，并在日期旁标出位置（如 `6 / 7`）。

手机端长按图片保存；电脑端使用 **Download**，浏览器支持时也提供 **Copy image** 和 **Share…**。

## Collections

Collection 用于按主题整理内容，地址为 `/{slug}`，自带独立页面和 feed。同一个 Thread 可以加入多个 Collection，根帖与所有 Reply 共享同一组 Collection。

常见用途包括长期专题、书影音清单以及 `/now` 之类的站点近况页。如果需要按条件自动收录帖子，见[智能合集](#智能合集)。

URL 中可以用 `+` 组合多个 Collection：

- `/collections/reading+movies`
- `/collections/notes+links+quotes`

组合视图的行为：

- 取所列 Collection 中 Thread 的并集
- 同时属于多个 Collection 的 Thread 只出现一次
- 命中的 Thread 完整展示全部已发布 Reply
- 同步提供组合 feed：`/collections/{slug1}+{slug2}/feed`

## 智能合集

智能合集按条件自动收录帖子（例如「所有 Quote」或「2024 年带图的 Note」），之后发布的新帖子只要符合条件也会自动加入。

对外展示与普通合集一致：位于 `/{slug}`，包含标题、描述、帖子列表和独立 feed。帖子数下方会列出当前收录条件，点击可跳转到对应条件的 `/archive` 页面继续筛选。

在 **Collections → ⋯ → 新建智能合集** 创建，编辑条件时会实时显示命中条数。

每个条件最多添加一次；多选型条件在同一行内命中任一项即成立。各条件行之间由顶部的匹配方式决定需满足**全部**条件（且，默认）还是**任一**条件（或）：

| 条件         | 选出                                     |
| ------------ | ---------------------------------------- |
| `Collection` | 属于一个或多个合集的 Thread              |
| `Format`     | Note、Link、Quote 中的一种或多种         |
| `Title`      | 有标题或无标题的帖子                     |
| `Year`       | 指定年份发布的帖子                       |
| `Media`      | 带任意附件、无附件，或带指定类型附件     |
| `Replies`    | 有回复的 Thread，或无回复的单帖          |
| `Visibility` | 公开、精选、不在 Latest 里显示（可多选） |

不添加任何条件也可以保存，表示收录全部帖子。

### 与普通合集的区别

|                    | 合集       | 智能合集       |
| ------------------ | ---------- | -------------- |
| 收录方式           | 发帖时勾选 | 按条件自动收录 |
| 合集内置顶         | 支持       | 不支持         |
| 手工排序           | 支持       | 不支持         |
| 排序方式           | 可配置     | 可配置         |
| 布局               | —          | 列表或网格     |
| 出现在 Collections | 是         | 是             |
| 可加入导航栏       | 是         | 是             |

因为成员由条件决定，智能合集不会出现在发帖时的合集选择器中。

### 公开性与可见范围

智能合集本身始终公开。`Visibility` 条件仅支持公开、精选和不在 Latest 里显示，因此页面不会对访客返回 404。

每条帖子的访问权限仍单独生效：访客只能看到有权访问的帖子，不会泄露私密或 Unlisted 内容；作者登录后看到的条数可能更多。如需仅自己可见的筛选视图，直接在 `/archive` 筛选后收藏该 URL 即可。

## 创建独立页面（About 页）

Jant 没有单独的「页面」类型，独立页面即一篇设为 **Hidden from Latest** 的 Note。以 About 页为例：

1. 新建一篇标题为 `About` 的 Note，写好正文。
2. 将可见性设为 **Hidden from Latest**，使其不出现在首页和 `/feed` 中，但直链仍可访问。

发布后页面地址默认为 `/about`（由标题生成）。到 **设置 → 外观 → 导航栏** 添加 `/about` 入口即可。

带有标题（`#`、`##`、`###`）的 Note 会在每个标题旁提供悬停复制链接。当一篇 Note 超过两屏且包含至少 5 个标题时，Jant 会自动生成目录：宽屏在左侧留白以折叠横杠显示、悬停展开，窄屏或触屏在右下角提供悬浮目录按钮。

## 可见性与策展

### 发布状态

帖子共有五种状态：

- **`Public`**：显示在首页 Latest、`/archive`、搜索和所属 Collection。
- **`Hidden from Latest`**：不显示在首页，直链可公开访问，并出现在 `/archive`、搜索和所属 Collection。
- **`Unlisted`**：仅凭链接访问，不出现在站内任何公开列表中。见[凭链接分享帖子](#凭链接分享帖子)。
- **`Private`**：仅作者登录后可见。
- **`Draft`**：未发布，仅作者登录后可见。

### 凭链接分享帖子

将帖子设为 **Unlisted** 后把链接发给对方即可打开。该帖子不会出现在 Latest、`/archive`、搜索、feed、sitemap 和公开的 Collection 页面中，页面也带有禁止搜索引擎收录的标记。作者登录后仍可在各处看到它。

- 停止分享：改为 **Private**，原地址即返回 404。
- 更换链接并令旧链失效：修改 **Custom link**，旧地址即返回 404。已配置的[自定义 URL](#自定义-url)在删除前仍可访问。
- Unlisted 帖子可以加入 Collection，但仅作者登录后可见。

### Featured

将帖子标为 **Featured** 会使其出现在 `/featured` 页面，并让所在 Thread 进入默认 `/feed`。同一个 Thread 即使标了多条，在页面和 feed 中也只出现一次。

- `/featured` 按 Thread 归拢帖子，按每个 Thread 中最新一条 Featured 帖子的发布时间排序。
- Featured feed 地址固定为 `/featured/feed`。
- 主 `/feed` 可指向 Featured（默认）或 Latest。

### 为什么默认 feed 是 Featured

Jant 将「发布到站点」和「推送给订阅者」分开处理：`Public` 帖子会出现在首页和归档页，但不会进入默认 `/feed`；只有标为 `Featured` 的帖子才会推给 RSS 订阅者。这样日常记录可以直接发布，不必担心打扰订阅者。

如需让所有首页帖子都进入 `/feed`，将 `MAIN_RSS_FEED` 改为 `latest` 即可（`Hidden from Latest` 仍不进入）。

### 默认行为一览

下表基于默认配置 `MAIN_RSS_FEED=featured`：

| 帖子状态             | 直链可访问   | Latest | `/archive`   | `/search`    | 默认 `/feed` | Collection   |
| -------------------- | ------------ | ------ | ------------ | ------------ | ------------ | ------------ |
| `Public` 且 Featured | 是           | 是     | 是           | 是           | 是           | 是           |
| `Public`             | 是           | 是     | 是           | 是           | 否           | 是           |
| `Hidden from Latest` | 是           | 否     | 是           | 是           | 否           | 是           |
| `Unlisted`           | 是           | 否     | 仅登录后可见 | 仅登录后可见 | 否           | 仅登录后可见 |
| `Private`            | 仅登录后可见 | 否     | 仅登录后可见 | 仅登录后可见 | 否           | 仅登录后可见 |
| `Draft`              | 否           | 否     | 否           | 否           | 否           | 否           |

### 访问限制的例外

帖子设为 `Private`、`Draft` 或 `Unlisted` 后，有两处边界需要注意：

- **附件**：上传的文件位于 `/media/` 下的独立地址，无需登录即可打开。地址为随机长串，无法猜测，但如果文件链接在帖子公开期间已被分享，帖子改为私密后原链接仍可访问。删除附件可使地址失效；浏览器或 CDN 已缓存的副本最长可能保留一年。
- **sitemap**：帖子改为私密或 Unlisted 后，几分钟内会从 `/sitemap.xml` 中移除；帖子超过 500 篇的站点，较早的 sitemap 分页最长缓存一天。

## URL 与浏览页面

站点页面地址：

- 帖子：`/{slug}`
- 文本附件独立页：`/{slug}/text/{附件 ID}`
- Collection：`/{slug}`
- 组合 Collection 视图：`/collections/{slug1}+{slug2}+{slug3}`
- 搜索：`/search`
- 归档：`/archive`
- Featured 页面：`/featured`

Feed 地址（完整说明见 [Feed](feeds.md)）：

- `/feed`：当前配置的主 feed
- `/latest/feed`：首页 Latest 帖子（不含 `Hidden from Latest`）
- `/featured/feed`：Featured Thread（每个 Thread 一条）
- `/archive/feed`：全量公开帖子（含 `Hidden from Latest`），支持全部[归档筛选参数](#归档筛选参数)
- `/{slug}/feed`：单个 Collection 的 feed
- `/collections/{slug1}+{slug2}/feed`：组合 Collection 的 feed

每个页面都在 HTML `<head>` 中声明了对应 feed，供阅读器自动发现。Collection 页和归档页会把当前视图（含筛选条件）的 feed 排在首位。

所有动态 Atom feed 默认有 5 分钟发布缓冲：新帖子和 Reply 会立即显示在网页上，5 分钟后才进入 feed，方便在阅读器抓取前修正错字或撤回。详见[配置 § Feed 默认值](configuration.md#feed-默认值可选)。

### Markdown 视图

所有公开页面均提供带 YAML frontmatter 的纯 Markdown 版本。在路径后追加 `.md`，或在请求头中发送 `Accept: text/markdown` 即可获取：

- 帖子或 Collection：`/{slug}.md`（例如 `/sources.md`）
- 列表页：`/latest.md`、`/featured.md`、`/archive.md`、`/collections.md`
- 站点概览：`/llms.txt`

已有自定义 URL 的优先级高于 `.md` 路由。任意帖子的 **… → Copy as Markdown** 菜单可直接复制相同格式的 Markdown。

### 归档筛选参数

`/archive` 和 `/archive/feed` 接受相同的查询参数。默认要求同时满足全部条件；加上 `match=any` 改为满足任一条件。归档页筛选控件会直接将这些参数写入 URL，可直接收藏或订阅。

| 参数         | 取值                                                                           | 选出                                                                                |
| ------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `match`      | `all`、`any`                                                                   | 同时满足全部条件（`all`，默认），或满足任一条件（`any`）                            |
| `collection` | 合集 slug，多个用逗号分隔                                                      | 属于其中任一合集的 Thread                                                           |
| `format`     | `note`、`link`、`quote`（单个或逗号分隔）                                      | 属于这些格式的帖子                                                                  |
| `title`      | `any`、`none`                                                                  | 有标题或无标题的帖子                                                                |
| `year`       | 年份，如 2024 或 2024,2025                                                     | 这些年份发布的帖子；配合 `sort=updated` 时，为这些年份最后有活动的 Thread           |
| `media`      | `any`、`none`，或逗号分隔的类型：`image`、`video`、`audio`、`text`、`document` | 带任意附件、无附件，或带其中某类附件的帖子                                          |
| `replies`    | `any`、`none`                                                                  | 有回复的 Thread，或无回复的单帖                                                     |
| `visibility` | `public`、`featured`、`hidden`、`unlisted`、`private`（单个或逗号分隔）        | 处于这些状态的帖子；`unlisted` 和 `private` 仅登录后可用                            |
| `sort`       | `published`、`updated`                                                         | 排序和月份分组依据：发布时间（默认），或活动时间（含 **Reply quietly** 发布的回复） |
| `layout`     | `list`、`grid`                                                                 | 页面布局；feed 忽略                                                                 |
| `page`       | 页码                                                                           | 分页页码；feed 忽略                                                                 |

旧版参数名继续兼容。归档页会自动跳转到当前写法，feed 直接解析：

- `hasTitle`、`hasMedia`、`hasReplies` 取 `1` 或 `0`，等同于 `title`、`media`、`replies` 取 `any` 或 `none`。
- `visibility=latest_hidden` 等同于 `visibility=hidden`，`visibility=all` 等同于不筛选可见性。
- `view` 等同于 `layout`。

### 合集排序

合集页、组合合集视图和智能合集页接受两个参数：

| 参数   | 取值                         | 选出                                                                                      |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------- |
| `sort` | `newest`、`oldest`、`rating` | 排序方式，默认使用合集自身设置。`rating` 需至少包含 2 个带评分的 Thread，否则回退默认排序 |
| `page` | 页码                         | 分页页码                                                                                  |

`sort=rating_desc` 按 `rating` 读取，`sort=updated` 按 `newest` 读取。

## 自定义 URL

自定义路径和跳转规则在 **设置 → 高级 → 自定义 URL**（`/settings/custom-urls`）中管理，支持三种类型：

- **帖子**：为帖子指定新的主路径，原 slug 自动 301 跳转。
- **合集**：为 Collection 指定新的主路径，原 slug 自动 301 跳转。
- **重定向**：将任意路径跳转到站内其他路径或外部 URL。

使用已退役的**归档**类型创建的路径继续有效，见[自定义归档视图（已退役）](#自定义归档视图已退役)。

### 给帖子或 Collection 设置自定义路径

在 **设置 → 高级 → 自定义 URL** 点**新建自定义 URL**：

- **路径**：对外路径，不带开头的 `/`（例如 `blog/my-post`）
- **类型**：选「帖子」或「合集」
- **目标 slug**：对应的帖子或 Collection slug

第一条自定义 URL 会成为该内容的主地址（用于 permalink、feed 和 `og:url`）。原 slug、后续新增的自定义 URL 以及大小写变体都会自动 301 跳转到该地址，适合迁移旧站时保留原链接。

### 自定义归档视图（已退役）

早期自定义 URL 的「归档」类型用于将短路径映射到归档查询串，现由[智能合集](#智能合集)取代（提供规则编辑器、标题、描述和独立 feed）。

已有记录会继续长期有效。如需迁移为智能合集，记下该记录对应的查询串（如 `/archive?format=note&title=none`），先删除原自定义 URL 以释放路径，再在同一路径按相同条件新建智能合集。筛选 `Unlisted` 或 `Private` 的路径没有对应的智能合集，保持原样即可。

### 跳转规则

- **路径**：需要匹配的旧路径
- **类型**：选「重定向」
- **目标地址**：站内路径（`/new-path`）或完整外部 URL（`https://...`）
- **重定向类型**：`301`（永久跳转，搜索引擎更新索引）或 `302`（临时跳转，搜索引擎保留原地址）

### 关于直接修改 slug

已发布内容如需更换链接，优先使用上面的「帖子」或「合集」自定义 URL，原地址会自动 301 跳转。直接在编辑器中修改 slug 不会保留跳转，旧路径会返回 404，需手动到 **设置 → 高级 → 自定义 URL** 补加 301 规则。

### 保留路径

Jant 占用了部分一级路径（如 `archive`、`feed`、`search`），自定义路径不能以它们开头。完整列表见[配置 § 保留路径](configuration.md#保留路径)。

`/preview` 前缀已保留用于登录后的草稿预览。旧站点若已有帖子或自定义 URL 使用 `/preview` 或其子路径，原记录仍留在数据库中但访问会返回 404，需手动修改路径。

### 可用字符

自定义路径可以使用各种语言的文字和数字、非 ASCII 标点，以及 `-`、`.`、`_`、`~` 和 `/`，例如 `posts/你好，世界`。不能包含空格和其他 ASCII 符号（如 `?`、`#`、`%`、`&`、`+`），也不能以 `-`、`.`、`_`、`~` 开头。大写字母会存成小写。

路径可以直接输入原文，也可以粘贴百分号编码的形式（`posts/%E4%BD%A0%E5%A5%BD`）。链接、feed 和站点地图统一使用编码形式，浏览器会显示为原文。

slug 仍然只能使用小写 `a-z`、数字和连字符。要让帖子或 Collection 使用中文地址，请添加自定义 URL。

## 快速入口

登录状态下访问 `/new` 可直接进入撰写界面，适合存为浏览器书签。未登录时会先跳转登录页，登录后自动回到 `/new`。

## 接下来

- [多语言内容](multilingual.md)：发布多语言版本
- [GitHub 同步](github-sync.md)：与 GitHub 仓库双向同步 Markdown
- [主题定制](theming.md)：配色、字体主题与自定义 CSS
