# 多语言内容

Jant 默认是单语言站点，在 **Settings → Language** 中设置写作语言。

如需发布多种语言，在同一页面启用 **Multilingual content**，指定一种主语言并添加至少一种附加语言。

启用后，主语言保留在根路径（`/`）；每种附加语言使用小写语言标签作为前缀提供列表页和订阅源（如 `/ja`、`/ja/archive`、`/ja/collections`、`/ja/{collection-slug}`）。单篇帖子始终使用 `/{slug}`，不带语言前缀，确保永久链接长期稳定。

## URL 前缀规则

以主语言为简体中文、附加英文和日文为例：

| 页面     | 简体中文       | English           | 日本語            |
| -------- | -------------- | ----------------- | ----------------- |
| 首页     | `/`            | `/en`             | `/ja`             |
| Latest   | `/latest`      | `/en/latest`      | `/ja/latest`      |
| Featured | `/featured`    | `/en/featured`    | `/ja/featured`    |
| 归档     | `/archive`     | `/en/archive`     | `/ja/archive`     |
| 搜索     | `/search`      | `/en/search`      | `/ja/search`      |
| 合集目录 | `/collections` | `/en/collections` | `/ja/collections` |
| 单个合集 | `/reading`     | `/en/reading`     | `/ja/reading`     |
| 主订阅源 | `/feed`        | `/en/feed`        | `/ja/feed`        |
| 单篇帖子 | `/hello`       | `/hello`          | `/hello`          |

前缀对应按语言过滤的视图：`/en/archive` 只包含英文帖子，`/en/feed` 只输出英文帖子，视图内翻页也会保持在当前语言下。

有两条固定路由规则：

- **主语言前缀**：访问主语言自带前缀会 301 跳转到根路径（如 `/zh-hans` → `/`）。
- **非阅读路由**：后台设置、合集编辑页和帖子直链全站共用单一地址（例如 `/en/settings` 返回 404）。

## 开启多语言

进入 **Settings → Language → Multilingual content**，点击 **Turn on**，确认主语言并至少添加一种附加语言。

保存时会执行两项处理：

- **为无语言标记的已有帖子补标主语言**：开启前发布的帖子没有语言属性，补标可避免根视图为空。操作为一次性处理，弹窗会提示影响的篇数；实际为其他语言的帖子可在保存后单独修改。
- **检查前缀冲突**：若某个语言前缀与已有帖子或自定义 URL 冲突（例如已有路径 `/en`），保存会被阻止，不会静默覆盖原页面。

已有帖子的 URL 不会改变，多语言模式也随时可以关闭。

## 发布时选择语言

启用多种语言后，撰写界面会出现语言选择器，列出所有已启用的语言以及 **Detect**（自动检测）。

自动检测基于字符集匹配（而非统计模型）：

- **韩文与日文**：谚文和假名区分度高，识别准确。
- **简体与繁体中文**：依据各自独有字符区分，通常一句话即可判断。简繁写法完全相同的文本，在仅启用其中一种时自动匹配；同时启用简繁两种时需手动选择。
- **拉丁字母**：仅判断为非 CJK 文本；站点只启用一种非 CJK 语言时自动选中，否则需手动选择。
- **字数过少**：无法判断时沿用默认语言。

检测结果只会在站点已启用的语言内产生，且随时可手动覆盖。通过 API、Telegram 机器人或 MCP 发布且未指定 `language` 的帖子，会在服务端执行相同检测。

语言按 Thread 生效：回复自动继承根帖语言，修改 Thread 中任意一条帖子的语言会同步更新整条 Thread。

## 关联不同语言的版本

打开帖子右上角 **⋯** 菜单，选择 **Language**：

- **Change language**：修改当前帖子及整条 Thread 的语言。
- **Write the {语言} version**：在编辑器中新建该语言版本并自动建立关联，同时在页面上保留当前帖子作对照。
- **Link a version you already wrote**：搜索可关联的已有帖子，或直接粘贴帖子 URL；若不符合规则，弹窗会说明具体原因。
- **Other versions**：查看或解除已关联的其他语言版本。

关联后的帖子组成一个**翻译组**，各语言版本地位平等，不区分原文与译文；解除其中一个不影响其余版本。

关联遵循两条限制：

- 同一个翻译组内，每种语言最多只能有一篇帖子。
- 各自已属于不同翻译组的两篇帖子不能直接关联，需先解除其中一侧的关联。

只有 Thread 根帖支持关联（回复归属其 Thread，语言绑定在 Thread 上）。

### 读者端行为

- 存在多语言版本的帖子会显示 **Also available in** 及各版本链接。
- 页头语言切换器在列表页会跳转到目标语言的对应列表；在帖子页优先跳转到该帖子的目标语言版本，无对应版本时跳转到该语言首页。
- 各语言订阅源会声明自身的 `xml:lang`，仅输出该语言的帖子。
- 多语言页面会输出各语言的 `<link rel="alternate" hreflang>` 和 `x-default`，`/sitemap.xml` 同步包含对应关系。这两项需先配置绝对站点地址才会生效，见[配置](configuration.md)。

## 管理语言

开启多语言后，**Settings → Language** 会以列表形式管理语言：

- **添加语言**：添加后立即生效并出现在页头切换器中，无需先发布该语言的帖子。
- **切换主语言**：新旧主语言一步互换根路径与前缀。帖子地址不变，但 `/feed` 会改为输出新主语言的帖子。
- **移除语言**：仅在该语言下没有任何帖子时允许移除。若仍有帖子，Jant 会提示数量并提供列表链接，需先修改这些帖子的语言。移除后对应前缀返回 404。
- **移除最后一个附加语言**：同时关闭多语言模式（操作前会弹窗确认），同样要求该语言下已无帖子。

## 关闭多语言

在 **Settings → Language** 点击 **Turn off**。根路径恢复显示全部语言的帖子，原有的语言前缀自动重定向到根路径，既有链接和订阅源保持可用。

语言列表和每篇帖子的语言标记都会保留，之后重新开启即可直接恢复，不会重复补标。

与关闭不同，逐个移除语言会将其从列表中删除，对应前缀直接返回 404 而非重定向。

## 设置项对照

| 设置项                 | 说明                            |
| ---------------------- | ------------------------------- |
| `SITE_LANGUAGE`        | 主语言（根路径 `/` 对应的语言） |
| `ADDITIONAL_LANGUAGES` | 附加语言列表（按切换器顺序）    |
| `MULTILINGUAL_ENABLED` | 是否启用多语言视图              |
| `DASHBOARD_LANGUAGE`   | 后台界面显示语言                |

前三项由 **Settings → Language** 页面统一写入，以保证站点配置与帖子元数据一致；在 Config Editor 中仅作只读展示并提供跳转链接。

`DASHBOARD_LANGUAGE` 仅控制登录后的后台界面，勾选 **Follow content language** 可自动跟随 `SITE_LANGUAGE`。

## API

语言与翻译管理操作均提供对应 HTTP 接口：

| 接口                                         | 作用                                  |
| -------------------------------------------- | ------------------------------------- |
| `PUT /api/posts/:id/language`                | 设置整条 Thread 的语言                |
| `GET /api/posts/:id/translations`            | 列出已关联的其他语言版本              |
| `GET /api/posts/:id/translations/candidates` | 搜索可关联的候选帖子                  |
| `GET /api/posts/:id/translations/resolve`    | 按 URL 解析帖子，或返回不可关联的原因 |
| `POST /api/posts/:id/translations`           | 将另一篇帖子加入翻译组                |
| `DELETE /api/posts/:id/translations`         | 将帖子移出翻译组                      |

通过 API 创建帖子时可传入 `language` 和 `translationOfId`（创建时直接加入翻译组）；省略 `language` 时服务端自动检测。完整字段见[API 参考（英文）](../API.md#language-and-translations)。

## 接下来

- [写作与内容组织](writing-and-organizing.md)：帖子格式、Thread 与 Collection
- [配置](configuration.md)：站点设置与环境变量
- [API 参考（英文）](../API.md#language-and-translations)：语言与翻译接口
