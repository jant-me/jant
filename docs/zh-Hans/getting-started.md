# 开始使用

运行 Jant 有三种方式：

| 方式                                      | 前提与维护                                               | 费用              |
| ----------------------------------------- | -------------------------------------------------------- | ----------------- |
| **[Cloudflare 自托管](deployment.md)**    | 需要 Cloudflare 账号，无需自备服务器，首次配置约 15 分钟 | 免费额度内通常 $0 |
| **[Docker 自托管](deployment-docker.md)** | 需要自有服务器和 Docker 经验，升级与备份自理             | 取决于你的服务器  |
| **[Jant 托管](hosted.md)**                | 无需配置，部署、升级和备份由 Jant 负责                   | $10.46 / 年       |

三种方式运行的是同一份开源代码。内容随时可以[导出](export-and-import.md)，或通过 [GitHub 同步](github-sync.md)到你自己的仓库。

## 用 AI 助手部署

向 Claude Code、Codex 等可执行命令的 AI 助手发送：

```text
阅读 https://jant.me/docs/install.md 并帮我部署一个 Jant 站点。
```

AI 助手读取 `install.md` 后，会先确认你的部署方式，再按对应文档执行；涉及账号和凭据的步骤（如登录 Cloudflare、设置管理员密码）会停下来交给你完成。
