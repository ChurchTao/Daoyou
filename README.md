# 万界道友

<p align="center">
  <img src="apps/web/public/assets/daoyou_logo.webp" alt="万界道友水墨鼎 Logo" width="128" />
</p>

**浏览器即玩的开源文字修仙游戏。**

[国内官网](https://www.idaoyou.cn/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hero_cn) · [国际官网](https://www.daoyou.org/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=hero_intl) · [技术架构](#技术架构) · [本地运行](#本地开发与部署) · [万界名录](#万界)

![乱星海水墨插图](apps/web/public/assets/maps/luanxinghai-region-v1.webp)

## 设计理念

让 AI 生成的结果真正参与游戏机制。玩家可以用文字表达意图，由游戏规则判定行动的后果。

## 项目愿景

我们希望创作者能在这套开源架构上编写自己的规则，搭建自己的修仙世界。

## 实机截图

<p align="center">
  <a href="docs/assets/readme/01-cave.webp"><img src="docs/assets/readme/01-cave.webp" alt="洞府" title="洞府" width="31%" /></a>
  <a href="docs/assets/readme/02-world-map.webp"><img src="docs/assets/readme/02-world-map.webp" alt="山河舆图" title="山河舆图" width="31%" /></a>
  <a href="docs/assets/readme/03-forging.webp"><img src="docs/assets/readme/03-forging.webp" alt="炼器室" title="炼器室" width="31%" /></a>
</p>

<p align="center">
  <a href="docs/assets/readme/04-spirit-garden.webp"><img src="docs/assets/readme/04-spirit-garden.webp" alt="洞府灵田" title="洞府灵田" width="31%" /></a>
  <a href="docs/assets/readme/05-beast-codex.webp"><img src="docs/assets/readme/05-beast-codex.webp" alt="灵兽图鉴" title="灵兽图鉴" width="31%" /></a>
  <a href="docs/assets/readme/06-character.webp"><img src="docs/assets/readme/06-character.webp" alt="角色面板" title="角色面板" width="31%" /></a>
</p>

## 技术架构

项目使用 TypeScript。pnpm 管理工作区，Turborepo 编排构建与开发任务。

| 目录 | 职责 |
| --- | --- |
| [`apps/web`](apps/web) | React SPA，使用 React Router、Vite 与 Tailwind CSS。 |
| [`apps/api`](apps/api) | Node.js 上的 NestJS API，负责认证、实时通信、模型调用与服务端结算。 |
| [`packages`](packages) | 共享常量、领域模型、确定性战斗内核、玩法内容、规则与通信契约。 |

服务端通过 `@nestjs/ai` 调用模型。参与机制的输出经过结构化校验，再交给游戏规则计算。PostgreSQL 与 Drizzle ORM 负责持久化，Redis 管理实时战局及并发协调，NATS 负责消息投递，Better Auth 处理身份认证。

[架构与包边界](docs/architecture-boundaries.md) · [模型配置与校验](docs/development.md#ai-能力) · [战斗内核与回放](docs/combat-v6-runtime.md)

## 本地开发与部署

需要 Node.js 24.18+、pnpm 12.10.1 和 Docker。在仓库根目录运行以下命令。

```bash
pnpm install --frozen-lockfile
test -e env/local.env || cp env/local.example.env env/local.env
pnpm run services up -d --wait
pnpm run db:migrate
pnpm run dev
```

启动后访问 [本地游戏](http://127.0.0.1:5174)。[本地开发指南](docs/local-development.md) · [配置与部署](docs/development.md) · [验证规范](docs/testing.md)

## 万界

「万界」收录基于本项目部署的服务器。官方大陆与海外线路共用账号和角色进度，社区服由各自的维护者运营。

| 界名 | 说明 | 网站入口 | 源代码 | 维护者 |
| --- | --- | --- | --- | --- |
| 万界道友 | 官方服 | [大陆线路](https://play.idaoyou.cn/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=direct_cn) · [海外线路](https://client.daoyou.org/?utm_source=github&utm_medium=referral&utm_campaign=readme&utm_content=direct_intl) | [ChurchTao/Daoyou](https://github.com/ChurchTao/Daoyou) | [ChurchTao](https://github.com/ChurchTao) |
| 云梦界 | 网页与微信小游戏共用服务器 | [进入此界](https://yzdoc.cn/game) | [sclzboywow/daoyou](https://github.com/sclzboywow/daoyou) | [sclzboywow](https://github.com/sclzboywow) |
| 衍极界 | [部署版本待同步](https://github.com/ChurchTao/Daoyou/issues/82) | [进入此界](https://daoyou.yanji.sbs) | [Daoyou-Yanji](https://github.com/1249534823-debug/Daoyou-Yanji) | [1249534823-debug](https://github.com/1249534823-debug) |

### 加入万界

运营者可提交[「万界」收录申请](https://github.com/ChurchTao/Daoyou/issues/new?template=submit-world.yml)。

<details>
<summary>收录条件</summary>

- 界名由 2–5 个汉字组成，不得冒充官方或与已收录界名混淆。
- 当前部署版本的完整源代码必须公开可访问，并保留本项目署名及许可证声明。
- 网站入口必须公开可访问，并明确说明特色玩法、维护者和涉及的付费、广告或用户数据收集情况。
- 不得包含违法、欺诈、恶意收集用户信息或明显侵权的内容。
- 长期无法访问、停止公开源代码或违反上述规则的服务器可能被移出名录。

</details>

> 「万界」仅提供社区服务器索引，收录不代表官方对其安全性、可用性、内容或运营行为作出背书。请勿在不同服务器间复用密码，并自行判断账号、数据及付费风险。

## 贡献指南

玩法讨论、新手问题与游戏反馈请到[官方论坛](https://forum.daoyou.org)。代码问题和需要附日志的报告请提交 [GitHub Issue](https://github.com/ChurchTao/Daoyou/issues)。贡献代码前可查阅 [架构约定](docs/architecture-boundaries.md) 和 [验证规范](docs/testing.md)。

## 💬 交流群

欢迎加入《万界道友》QQ交流群，与其他道友共同探讨修仙大计:

- 1群: 1107586928
- 2群: 308933047

## [赞助名单](SPONSORS.md)

<p align="center">
  <a href="SPONSORS.md">
    <img src="sponsorkit/sponsors.svg" alt="赞助名单" width="720" />
  </a>
</p>

## 🤝 致谢

特别鸣谢以下贡献者：

- [tpoisonooo](https://github.com/tpoisonooo)：在 [Issue #25](https://github.com/ChurchTao/Daoyou/issues/25) 中提供了宝贵的 LLM 优化思路与方法论，极大地提升了游戏的 AIGC 体验。

## 开源协议

本项目采用 [GNU General Public License v3.0](LICENSE) 协议开源。

这意味着你可以自由地：

- 共享：在任何媒介或格式下复制和分发材料
- 改编：混合、转换和构建材料

但必须遵守以下条款：

- **署名**：必须提供适当的归属。
- **相同方式共享**：如果你混合、转换或基于该材料进行构建，你必须在相同的协议下分发你的贡献。

详情请查阅 [LICENSE](LICENSE) 文件。

---

<p align="center">
  愿你在万界中得一二知己，共证长生。
</p>
