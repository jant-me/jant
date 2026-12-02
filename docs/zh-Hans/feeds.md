# Feed

Jant 站点的每个列表页都在对应路径后加 `/feed` 提供 Atom feed（例如 `/archive` 对应 `/archive/feed`，`/reading` 对应 `/reading/feed`）。读者可以直接在 `/subscribe` 复制常用订阅地址，或在合集目录与归档筛选页点击 feed 图标。

在「设置 → 常规」中可以彻底关闭 feed。关闭后所有 feed 地址不再可用，`/subscribe` 停用，导航中的 feed 入口也会移除。

## 全站 feed

| Feed     | 地址             | 内容                                             |
| -------- | ---------------- | ------------------------------------------------ |
| 主 feed  | `/feed`          | 指向 Featured 或 Latest，在「设置 → 常规」中选择 |
| Latest   | `/latest/feed`   | 已发布的帖子，不含 `Hidden from Latest`          |
| Featured | `/featured/feed` | 标为 Featured 的帖子                             |
| 全部     | `/archive/feed`  | 所有已发布的帖子，包括 `Hidden from Latest`      |

修改「主 RSS 源」会同步改变 `/feed` 的输出内容。需要语义固定不变的地址时，直接订阅 `/latest/feed` 或 `/featured/feed`。

只有 `/archive/feed` 包含 `Hidden from Latest` 帖子。

## 合集 feed

| Feed         | 地址                      |
| ------------ | ------------------------- |
| 单个合集     | `/{collection}/feed`      |
| 智能合集     | `/{collection}/feed`      |
| 多个合集合并 | `/collections/{a+b}/feed` |

合并 feed 包含所列合集的并集，合集 slug 之间用 `+` 连接（如 `/collections/reading+cooking/feed`）。

`/collections` 目录页不提供 feed，因为该页列出的是合集而非帖子。

## 带筛选的归档 feed

`/archive/feed` 接受与 `/archive` 相同的查询参数。在归档页选好筛选条件后，帖子数旁边的 feed 图标会自动带上这些参数。

| 参数         | 示例                               | 作用                       |
| ------------ | ---------------------------------- | -------------------------- |
| `collection` | `/archive/feed?collection=reading` | 仅包含该合集中的帖子       |
| `year`       | `/archive/feed?year=2025`          | 仅包含该年份发布的帖子     |
| `format`     | `/archive/feed?format=quote`       | 仅包含笔记、链接或引用     |
| `sort`       | `/archive/feed?sort=updated`       | 按活动时间排序而非发布时间 |

归档 feed 默认按发布时间排序。加上 `?sort=updated` 改为按最新活动排序，有新回复的较早帖子串会回到顶部。

`?format=` 同样适用于 `/latest/feed`，对 `/feed` 和 `/featured/feed` 无效。

完整筛选参数见[写作与内容组织 § 归档筛选参数](writing-and-organizing.md#归档筛选参数)。

## 通用规则

- **条数上限**：默认返回最近 50 条，可通过 `RSS_FEED_LIMIT`（1–200）调整。所有 feed 也支持通过 `?limit=` 临时指定条数，最高 500（如 `/latest/feed?limit=200`）；非正整数会被忽略。
- **发布延迟**：帖子发布后默认延迟 5 分钟再进入 feed，方便发布后立即修正错字。可通过 `RSS_PUBLISH_DELAY_SECONDS` 调整，设为 `0` 表示立即进入。
- **非公开帖子**：`Unlisted`、`Private` 和 `Draft` 帖子不会出现在任何 feed 中。
- **帖子串**：整条帖子串作为一个条目输出，回复内容包含在正文中。
- **帖子格式**：每个条目通过 `https://jant.me/ns` 命名空间下的 `<jant:format>quote</jant:format>` 声明格式（帖子串取根帖格式），不支持该命名空间的阅读器会忽略它。
- **帖子 ID**：每个条目在 `<id>` 旁附带 `<jant:id>pst_…</jant:id>`。`<id>` 基于帖子地址生成，修改 slug、增删首个自定义 URL、更换域名或修改 `SITE_PATH_PREFIX` 时都会变化；`<jant:id>` 始终不变。

更多扩展字段（含帖子串与附件标记方式）见[读取 Jant feed（英文）](../feed-reading.md)。

## Feed 与语言

多语言站点会为每种非主语言生成带前缀的 feed（如 `/ja/feed`、`/ja/archive/feed`、`/ja/reading/feed`），每份只包含该语言的帖子并声明对应的 `xml:lang`。主语言使用不带前缀的地址。见[多语言内容](multilingual.md)。

## Discover

[Jant Discover](https://jant.me/discover) 是 Jant 博客的公开目录：首页按时间列出各站的 Featured 帖子，Links 和 Quotes 列表列出各站的链接和引用，每条均直接链接回原站点。

站点需手动开启才会加入：在「设置 → 常规 → 站点可见性」中开启，或在首次引导的最后一步选择加入。站点默认不收录；演示站点、`RSS_FEEDS_ENABLED=false` 的站点，以及手动开启前设为 `NOINDEX=true` 的站点均不收录。

开启后，站点会向目录发送一次 feed 地址（不发送其他数据）。重新开启或点击「提交我的站点」时会再次发送；首次引导时选择加入也会立即发送。默认提交到当前部署对应的目录（自建控制平面或 Jant 官方目录）；可通过 `DISCOVER_PING_URL` 覆盖，留空则不提交。

如需从 Discover 撤下某篇帖子，将其移出对应 feed 即可（取消 Featured、设为 `Hidden from Latest`、改为 `Unlisted` / `Private`，或退回草稿）。目录会在下次抓取 feed 或查询状态接口时同步移除。

收录条件、展示延迟和分类规则由目录方自行决定。

### Feed 声明格式

每个 Atom feed 都会在头部声明 Discover 设置：

```xml
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:jant="https://jant.me/ns" xml:lang="en">
  <title>A blog</title>
  <link href="https://example.com/" rel="alternate"/>
  <link href="https://example.com/latest/feed" rel="self"/>
  <jant:discover feed="https://example.com/latest/feed" featured="https://example.com/featured/feed" status="https://example.com/api/discover/posts">latest</jant:discover>
</feed>
```

目录解析规则：

- 命名空间为 `https://jant.me/ns`（固定标识符，不是可访问的 URL），前缀名称任意。
- 元素文本为 `latest`（允许索引公开帖子）或 `none`（停止索引），其他值应忽略。
- `feed`（仅 `latest` 时出现）：要轮询的绝对 URL，仅在和当前 feed 同源时生效。
- `featured`（`latest` 时与 `feed` 并列出现）：Featured feed 的绝对 URL，同样遵循同源规则。早于该属性的旧版 feed 不含此属性，此时对应路径为同前缀下的 `/featured/feed`。
- `status`（有 `feed` 时即存在）：查询帖子状态的绝对 URL（见[询问帖子状态](#询问帖子状态)），同样遵循同源规则；多语言站点会附带 `?lang=`。
- **元素缺失不等于 `none`。** 可能表示站点运行着早于 Discover 的旧版本、模板异常或域名变更。元素长期缺失时（`jant.me` 为 30 天），目录应暂停收录，待元素恢复后再重新收录。
- `none` 表示立即停止收录（适用于从未加入或主动退出的站点）。

多语言站点中，每种语言的 feed 都会通过 `hreflang` 列出其他语言的 feed，供目录从任意单份 feed 发现其余语言版本。

feed 缓存时间为 1 分钟，设置修改在下一次未命中缓存的抓取时生效。目录应以 `<jant:id>` 而非 `<id>` 识别同一篇帖子。

### 询问帖子状态

由于 feed 只包含最新条目，且设为 `Hidden from Latest` 或取消 Featured 的帖子直链仍返回 200，目录可通过 `status` 属性指向的接口查询较早帖子的状态：

```
GET https://example.com/api/discover/posts?id=pst_01jpyx3m7gw4w3h7m4bknq0v1d&id=pst_01jpyx5bq4e0c9t2wq0h6gk3r8
```

```json
{
  "posts": [
    {
      "id": "pst_01jpyx3m7gw4w3h7m4bknq0v1d",
      "latest": true,
      "featured": false
    },
    {
      "id": "pst_01jpyx5bq4e0c9t2wq0h6gk3r8",
      "latest": false,
      "featured": false
    }
  ]
}
```

- `latest` 表示帖子是否在 Latest feed 中，`featured` 表示所在帖子串是否在 Featured feed 中（均包含发布延迟规则）。
- 两项均为 `false` 表示帖子已删除、设为 `Unlisted` / `Private`、退回草稿，或 ID 不存在。
- 单次请求最多查询 50 个 `<jant:id>`，按请求顺序逐一返回。
- 仅在站点开启 Discover 时可用，不受 `PUBLIC_API_ENABLED` 影响。
