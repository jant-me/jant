# Jant

[English](README.md) · [简体中文](README.zh-Hans.md) · [文档站](https://jant.me/zh-hans/docs)

> 在线演示：[demo.jant.me](https://demo.jant.me)（演示账户已自动填充，数据每日清空）
>
> 实际站点示例：[www.owenyoung.com](https://www.owenyoung.com/)
>
> 交流与反馈：欢迎加入 [Jant 作者群](https://jant.me/zh-hans/contact#wechat)

Jant 是一个为单作者设计的个人轻博客系统。它提供三种原生内容格式（**Note**、**Link**、**Quote**），支持用 **Thread** 串联连续思考、用 **合集（Collection）** 按主题归类内容，所有数据运行在你自己的域名下并可随时导出为纯 Markdown。

<img width="1386" height="1680" alt="Jant 首页示例" src="https://github.com/user-attachments/assets/578c65c8-d357-426b-9211-92424afd1ec4" />

名字来自 _Jantelagen_（扬特法则）——出自 1933 年的北欧讽刺小说，常被概括为「别炫耀、别攀比」。

如果你还在考虑要不要开一个博客，可以先读[为什么今天仍然值得写博客？](docs/zh-Hans/why-blog.md)。

## 部署方式

| 方式                                                   | 适合谁               | 成本             |
| ------------------------------------------------------ | -------------------- | ---------------- |
| **[Cloudflare 自托管](docs/zh-Hans/deployment.md)**    | 希望免服务器、低维护 | 通常在免费额度内 |
| **[Docker 自托管](docs/zh-Hans/deployment-docker.md)** | 已有自己的服务器     | 你的服务器成本   |
| **[Jant 托管](docs/zh-Hans/hosted.md)**                | 不想处理部署与运维   | $10.46/年        |

三种方式运行的是同一份开源代码，随时可以通过[导出与导入](docs/zh-Hans/export-and-import.md)或[GitHub 同步](docs/zh-Hans/github-sync.md)互相迁移。

## 快速开始

### 用 AI 助手安装

把下面这句话发给 Claude Code、Codex 等可以执行命令的 AI 助手：

```text
阅读 https://jant.me/docs/install.md 并帮我部署一个 Jant 站点。
```

详见[用 AI 助手安装（英文）](docs/install.md)。

### 部署到 Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jant-me/jant-starter)

也可以先用 CLI 在本地创建项目：

```bash
npm create jant@latest my-site
cd my-site
npm run dev
```

打开 `http://localhost:3000` 完成本地初始化，随后运行 `npm run deploy` 即可自动创建 D1 和 R2 并部署到 Cloudflare Workers。完整步骤见[使用 Cloudflare 部署](docs/zh-Hans/deployment.md)。

### 使用 Docker 部署

- 镜像：[`owenyoung/jant`](https://hub.docker.com/r/owenyoung/jant)
- 指南：[使用 Docker 部署](docs/zh-Hans/deployment-docker.md)

### 使用 Jant 托管

官方托管服务 [jant.me](https://jant.me/zh-hans) 运行与自托管完全相同的代码，开箱提供自动 HTTPS、自定义域名与媒体存储。详见[使用 Jant 托管](docs/zh-Hans/hosted.md)。

## 核心特性

### 发布与推送分离

大多数博客系统把「发布」和「推送给订阅者」绑在一起——一发出去就同时进入首页和 RSS。Jant 将两者分开：每篇帖子独立选择可见性（`Public`、`Hidden from Latest`、`Unlisted` 或 `Private`），同时由独立的 **Featured** 开关决定是否进入默认 `/feed`。日常短记录留在站点上，不打扰订阅者。

### 轻量直接的写作体验

传统博客（如 WordPress）打开是一套面向内容管理的表单：标题、摘要、分类、标签、SEO、封面图。Jant 保持单步发布的轻快感：标题可选，任意帖子随时可以继续回复成 Thread，**Note**、**Link** 和 **Quote** 是三种原生格式，而不是硬塞进同一套文章模板里的变体。

![Jant 撰写界面](https://jant-me-media.jant.me/assets/jant-compose-800-0816.webp)

### GitHub 双向同步

在 Jant 中的每次编辑都会自动以 Markdown 提交到你自己的 GitHub 仓库；在 GitHub 上修改已有文章也会同步回站点。每篇帖子都保留完整的 Git 历史。

同步仓库本身也是一个完整的 Hugo 站点（含主题、配置和导航），可以脱离 Jant 直接执行 `hugo build`：

- **面向 AI 的文件接口**：编程助手可以直接在 Git 仓库里读写和提交 Markdown。
- **独立备份**：脱离 Jant 仍可构建完整站点（媒体文件存放在对象存储中，请另行[备份](docs/zh-Hans/backups.md)）。
- **静态托管退路**：随时接入 Cloudflare Pages、GitHub Pages 或 Netlify 作为静态站点托管。

详见[GitHub 同步](docs/zh-Hans/github-sync.md)和[导出与导入](docs/zh-Hans/export-and-import.md)。

### 完整功能一览

- **内容格式**：Note、Link、Quote，支持给书籍、电影、播客、文章打星级评分
- **内容组织**：Thread、策展合集（Collection）、按规则自动归类的智能合集、支持自动 `301` 跳转的自定义 URL
- **可见性与订阅**：4 种可见性级别、独立的 Featured 开关、按页面/合集/筛选条件生成的 Atom feeds、Jant Discover 收录
- **媒体附件**：图片、视频、音频、Markdown、文档与代码片段
- **多语言**：按语言分前缀、独立订阅源、语言切换器与帖子译文关联
- **外观与统计**：内置配色与字体主题、Custom CSS、代码注入、无 Cookie 轻量浏览统计
- **AI 与自动化**：HTTP JSON API、MCP（`/api/mcp`，支持 OAuth 2.1 和 Bearer 令牌）、`/skill.md`、`/llms.txt`、原生 Markdown 视图（`/{path}.md` 与 `Accept: text/markdown`）、Telegram 机器人发帖
- **数据主权**：GitHub 双向同步与一键导出为 Hugo 静态站点

## 文档

### 开始

- [为什么今天仍然值得写博客？](docs/zh-Hans/why-blog.md)
- [简介](docs/zh-Hans/overview.md)
- [开始使用](docs/zh-Hans/getting-started.md)
- [用 AI 助手安装（英文）](docs/install.md)

### 运行你的站点

- [使用 Cloudflare 部署](docs/zh-Hans/deployment.md)
- [使用 Docker 部署](docs/zh-Hans/deployment-docker.md)
- [使用 Jant 托管](docs/zh-Hans/hosted.md)
- [配置](docs/zh-Hans/configuration.md)
- [命令行](docs/zh-Hans/cli.md)
- [升级](docs/zh-Hans/upgrading.md)

### 使用你的站点

- [写作与内容组织](docs/zh-Hans/writing-and-organizing.md)
- [多语言内容](docs/zh-Hans/multilingual.md)
- [Feed](docs/zh-Hans/feeds.md)
- [统计](docs/zh-Hans/stats.md)
- [GitHub 同步](docs/zh-Hans/github-sync.md)
- [主题定制](docs/zh-Hans/theming.md)
- [代码注入](docs/zh-Hans/code-injection.md)

### 数据与集成

- [导出与导入](docs/zh-Hans/export-and-import.md)
- [备份与恢复](docs/zh-Hans/backups.md)
- [自动化与 API](docs/zh-Hans/automation-and-api.md)

### 参考

- [常见问题](docs/zh-Hans/faq.md)
- [兼容性](docs/zh-Hans/compatibility.md)
- [API 参考（英文）](docs/API.md)
- [读取 Jant feed（英文）](docs/feed-reading.md)

## 开发

Jant 使用 [mise](https://mise.jdx.dev/) 管理开发环境和任务：

```bash
git clone https://github.com/jant-me/jant.git
cd jant
mise install
pnpm install
mise run dev
```

贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## License

AGPL-3.0-or-later
