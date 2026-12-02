# 简介

> Jant 基于 AGPL-3.0-or-later 协议开源，源码托管于 [GitHub](https://github.com/jant-me/jant)，问题反馈请提交至 [Issues](https://github.com/jant-me/jant/issues)。

Jant 是一个单作者开源博客，用来把长文、短句、链接和摘录放在同一个地方。

![Jant Home](https://jant-me-media.jant.me/assets/jant-home-800-0816.webp)

在线演示：[demo.jant.me](https://demo.jant.me)。打开 `More` 菜单里的[登录](https://demo.jant.me/signin)即可试用，演示账号已预填，数据每日清空。

## 内容模型

站内只有一种内容单位：帖子。它可以是自己写的 Note、分享出去的 Link，或者一条 Quote。标题可选，可以挂媒体和文本附件，也可以打 1 到 5 分。

多条帖子按顺序接在一起就是 Thread；按主题归在一起就是 Collection，每个 Collection 有独立的页面和 feed。详见[写作与内容组织](writing-and-organizing.md)。

## 发布与推送

发布和推送彼此独立。帖子有四种可见性：

- **Public**（默认）：显示在首页时间线（Latest）和归档页。
- **`Hidden from Latest`**：不显示在首页，链接可公开访问，也会出现在 `/archive` 和所属 Collection 中。
- **Unlisted**：仅凭链接访问，不出现在首页、归档、搜索和 feed 中。
- **Private**：仅作者登录后可见。

此外，公开帖子可以单独标为 **Featured**，进入 `/featured` 和主订阅源 `/feed`，推送给 RSS 订阅者。

## 写作界面

撰写直接在首页完成，不需要进入单独的后台表单。正文使用 Markdown 编辑器，输入 `/` 唤出格式命令。

常用操作支持快捷键：任意页面按 `n` 新建 Note（`l` 新建 Link，`q` 新建 Quote），`Cmd + K` 搜索；帖子页按 `e` 编辑、`f` 切换 Featured、`c` 修改 Collection。

![Jant 撰写界面](https://jant-me-media.jant.me/assets/jant-compose-800-0816.webp)

## 数据与集成

- **GitHub 双向同步**：Jant 中的修改以 Markdown 提交到 GitHub 仓库，仓库里的修改也会同步回站点。仓库本身是一个可直接构建的 Hugo 站点（媒体文件存于对象存储，需另行[备份](backups.md)）。见 [GitHub 同步](github-sync.md)。
- **Hugo 静态站点导出**：随时将站点导出为标准 Hugo 目录，用于迁移或离线归档。见[导出与导入](export-and-import.md)。
- **API 与 MCP**：提供 HTTP JSON API 和 `/api/mcp` 接口，用于脚本、定时任务或 AI agent 自动化操作。见[自动化与 API](automation-and-api.md)。
- **多语言与主题**：支持多语言版本、独立语言首页、内建配色与字体主题、自定义 CSS 和代码注入。见[多语言内容](multilingual.md)和[主题定制](theming.md)。
- **Jant Discover**：公开的 Jant 博客目录，按时间展示 Featured 帖子、Link 和 Quote。托管站点默认加入，自部署站点可在设置中开启（目前仅收录中文内容，规则见 [Jant Discover](https://jant.me/discover/about)）。

## 关于 Jant

Jant 取自北欧文化概念 _Jantelagen_（詹代法则），意为不炫耀、不攀比。Jant 按这个原则设计为纯个人发布工具，不包含关注、点赞或推荐算法。

想了解独立博客的设计背景，见[为什么今天仍然值得写博客？](why-blog.md)。

## 快速开始

- **Jant 托管**：在 [jant.me](https://jant.me/signup) 注册后创建站点，部署、升级和备份由 Jant 负责。见[使用 Jant 托管](hosted.md)。
- **自行部署**：支持 Cloudflare Workers（免费额度内通常 $0）和 Docker。手动步骤见[开始使用](getting-started.md)，也可以把下面这句话发给 Claude Code、Codex 等支持执行命令的 AI 助手：

  ```text
  阅读 https://jant.me/docs/install.md 并帮我部署一个 Jant 站点。
  ```
