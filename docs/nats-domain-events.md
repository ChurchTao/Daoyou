# NATS 消息基础设施运行手册

## 运行模型

- `DAOYOU_DOMAIN_EVENTS` 使用文件持久化和 Limits retention，保存 `daoyou.domain.>` 事件 14 天，最大占用 2.5 GiB。
- `DAOYOU_DOMAIN_EVENT_DLQ` 保存终止失败消息 30 天，最大占用 768 MiB。
- `DAOYOU_BACKGROUND_COMMANDS` 使用 WorkQueue retention 保存 `daoyou.command.cron.>`，最大占用 384 MiB。所有 API 进程共享一个持久拉取消费者，每次投递交给其中一个进程，未确认的任务可能重投。
- `DAOYOU_BACKGROUND_COMMAND_DLQ` 保存后台 command 的终止失败消息，最大占用 128 MiB。
- `DAOYOU_COMBAT_V6_REPLAY_ARCHIVES` 使用 WorkQueue retention 保存回放指针（battle ID），最大占用 64 MiB、单条上限 4 KiB；`combat-v6-replay-postgres-archiver-v1` 从 Redis 读取完整回放并归档后 ACK。
- 五个 Stream 的上限合计约 3.8 GiB；生产 NATS 配置应能容纳这些持久化数据。
- `daoyou.realtime.>` 使用 NATS Core，不进入 JetStream；用于资源变更、公开聊天和账号定向社交通知的跨实例实时提示。
- 应用启动时以幂等方式校验并创建 Stream 和 durable consumer。
- 业务事务将待发布消息写入通用 PostgreSQL 事务消息表 `wanjiedaoyou_transactional_messages`；领域事件只是当前消息类型之一。
- 事务消息表只保存通用的 `message_key`、`destination`、`payload` 与发布状态，不持有 aggregate、event type 等领域事件专属列。
- 持久消息收到 JetStream PubAck 后标记 `published_at`；此后消息的持久化、投递状态、重试与消费进度由 JetStream 负责。`chat.notification`、`social.notification`、`world-chat.clear` 是例外：事务消息发布器使用 NATS Core，连接 flush 后标记已发布，不代表在线客户端已经收到。
- 即时发布与后台补发共用 PostgreSQL 行锁。发布器在事务内按 ID 和 `published_at IS NULL` 锁定单行，补发使用 `SKIP LOCKED` 跳过正在处理的消息。确认后在同一事务写入发布状态及尝试次数。发送失败时提交错误并保留待发状态。持锁期间需要一个池连接，Core flush 与 JetStream 发布各设 5 秒等待上限，排查积压时同时看连接池等待。
- 进程可能在消息发出后、数据库提交前中断。JetStream 沿用事务消息 ID 去重及消费幂等。Core 消息通过 `Daoyou-Outbox-Id` 去重，世界和宗门聊天同时按消息 ID 兼容旧版。每个活跃订阅窗口最多保留最近 256 个 ID，释放订阅或进程退出后不保留。超出窗口或旧版缺少头部时仍可能重复提示，客户端继续以权威数据补读。首次升级应尽快排空旧版发布器。
- 消费者在同一 PostgreSQL 事务中写入通用消费幂等记录并更新业务数据，提交后才 ACK JetStream。
- 单条事件处理失败 10 次后转入 DLQ；DLQ 发布失败时继续重试原事件。

## 实时战斗回放归档

Redis 是当前 V6 战斗运行态和回放 outbox 的权威。`CombatV6RuntimeStore` 保存终局与回放，`combatV6Messaging` 向 `daoyou.combat-v6.replay.archive.v1` 发布 battle ID 指针，以 `${battleId}:combat-v6-replay` 作为 `Nats-Msg-Id`。消费者读取 Redis outbox，写入 `combat_replay_archives` / `combat_replay_participants`，确认 Redis replay ACK 后才 ACK JetStream。

合法重复归档由来源和幂等唯一约束保护；幂等冲突属于永久错误，暂时失败按现有重试流程处理。运行细节以 `apps/api/src/runtime/messaging/combatV6Messaging.ts` 和 `apps/api/src/lib/mq/natsTopology.ts` 为准。

## 当前事件

| 事件 | Subject | 消费者 |
| --- | --- | --- |
| `sect.construction.donated` | `daoyou.domain.sect.construction-donated.v1` | `sect-facility-projector-v1` |
| `alchemy.craft.completed` | `daoyou.domain.activity.alchemy-craft-completed.v1` | `task-projector-v1` |
| `ranking.challenge.completed` | `daoyou.domain.activity.ranking-challenge-completed.v1` | `task-projector-v1` |
| `dungeon.run.settled` | `daoyou.domain.activity.dungeon-run-settled.v1` | `task-projector-v1` |
| `yield.claimed` | `daoyou.domain.activity.yield-claimed.v1` | `yield-reward-projector-v1` |
| `cultivator.realm.changed` | `daoyou.domain.gameplay.cultivator-realm-changed.v1` | `world-rumor-projector-v1`、`ranking-realm-projector-v1` |
| `cultivator.mail-audience.observed` | `daoyou.domain.system-mail.audience-observed.v1` | `system-mail-projector-v1` |
| `mail.created` | `daoyou.domain.communication.mail-created.v1` | `mail-notification-projector-v1` |
| `craft.item.created` | `daoyou.domain.gameplay.craft-item-created.v1` | `world-rumor-projector-v1` |
| `equipment.forged` | `daoyou.domain.gameplay.equipment-forged.v1` | `world-rumor-projector-v1`（带器诀或器蕴时推送装备预览） |
| `market.material.revealed` | `daoyou.domain.gameplay.market-material-revealed.v1` | `world-rumor-projector-v1` |
| `ranking.position.changed` | `daoyou.domain.gameplay.ranking-position-changed.v1` | `world-rumor-projector-v1` |
| `cultivator.boundary.crossed` | `daoyou.domain.gameplay.cultivator-boundary-crossed.v1` | `world-rumor-projector-v1`（跨界飞升：离界、降临、折返） |
| `cultivator.growth.observed` | `daoyou.domain.progression.growth-observed.v1` | `achievement-projector-v1` |
| `yield.collection.completed` | `daoyou.domain.progression.yield-collection-completed.v1` | `achievement-projector-v1` |
| `mentorship.bound` | `daoyou.domain.mentorship.bound.v1` | `achievement-projector-v1` |
| `mentorship.disciple.graduated` | `daoyou.domain.mentorship.disciple-graduated.v1` | `achievement-projector-v1` |

`achievement-projector-v1`还消费既有炼丹完成、装备锻造、秘境结算、境界突破与灵田收获事实，统一投影角色指标和永久解锁。无关事件不写消费回执；成就回执长期保留，避免通用清理后重投导致累计重复。指标、解锁及账号定向`social.notification(kind=achievements)`在消费事务中一并提交。目录/名片读取补认有变化时也写通知，无变化不写；详见[角色成就簿](achievements.md)。

`ranking.challenge.completed` 仍保留为战斗完成事实，但当前任务定义没有对应计数目标，任务投影器会显式忽略它。

## 后台 Command

生产环境的 Nest CronService 根据[任务表](../apps/api/src/runtime/jobs/schedules.ts)发布命令。所有 API 实例共享 `background-command-worker-v1`，合计最多 4 条未确认消息。发布端使用命令类型和时间桶生成 `Nats-Msg-Id`，同一 ID 在 10 分钟窗口内去重。不同时间桶可并行执行。HTTP 手动入口保持同步执行，沿用相同的业务级保护。

- 任务成功、已处理或无需执行时，消费者等待 JetStream 确认 ACK。已提交但未确认的任务仍可能重投，结算要使用业务幂等键。
- 任务返回 `job_in_progress` 时，拍卖过期和赞助常规对账由后续周期继续扫描，可以确认。其余命令保留原始 `requestedAt` 和时间桶延迟重投。HTTP 调用方仍会收到跳过原因。
- 执行错误按现有退避策略重试，第 10 次失败写入 `DAOYOU_BACKGROUND_COMMAND_DLQ`。无法解析、版本不匹配或主题不一致的命令首次失败即进入死信。死信发布失败时延迟重投。发布新命令或升级协议前需确保所有在线消费者都能解析。
- [多实例运行核查](multi-instance-runtime.md)列出每项任务的锁、数据库保护和双实例验证结果。

JetStream 只能保证“已经发布成功”的 command 持久化；如果所有应用实例在 Cron 触发时都处于停机状态，则不会自动补发该时间槽。每日任务需要通过 `/internal/cron/*` 人工补跑，或在需要自动补偿时改由外部持久化调度器发布 command。

### 商店销量快照

升级时先停旧版兑换写入和统计消费者，执行 `0108_shop_analytics` 后统一上线新版 API。不要混跑按行计限购的旧版与按份计限购的新版。两店结算在同一事务内按商品写入流水并显式登记统计队列，失败一起回滚。每次结算每种商品写一行，历史流水的 `purchase_count` 默认为 1。限购累加份数，发放量和货币消耗分别按每份数量、单价乘以份数。

首次迁移仅排队最近 90 个北京时间自然日；已清理的旧流水不能恢复。生产按北京时间调度，非生产或人工补跑使用受 `InternalCronGuard` 保护的 `GET /internal/cron/shop-analytics`。不要用生产模式启动本地 API。故障排查检查 `wanjiedaoyou_shop_analytics_queue` 积压、`wanjiedaoyou_shop_analytics_snapshots.through` 和任务日志；两店共 14 个周期快照。`processed` 为本次重建的快照数，未变化时可以是 0。

按角色对商品的每日记录重算，次日校准前一天。今日、本周在每小时第 03 分钟刷新。昨日、上周、近 7 天、近 30 天、近 90 天分别在北京时间 01:07、01:17、01:27、01:37、01:47 刷新，避开 01:00 材料库生成。保留 5 分钟消息去重桶，确保 01:03 与 01:07 分属不同时间槽。首次缺失的快照直接生成，此后同一时段重复运行会跳过，漏掉的日更可由当天后续调度补齐。每个周期的概览、商品明细和详情在同一事务发布；管理端只读快照，版本失效返回 409，刷新后重取。限购达成率按统计时配置估算。近 90 天没有完整前期的角色明细，不做同期比较。原始购买流水和角色日汇总由 `expired-data.cleanup` 分批清理，商品日汇总不随之删除。

## 实时 Subject

- `daoyou.realtime.resource-state.<scope-kind>.<base64url-scope-id>`
- `daoyou.realtime.world-chat`
- `daoyou.realtime.sect-chat.<base64url-sect-id>`
- `daoyou.realtime.social.user.<base64url-user-id>`

这些消息只负责提示当前在线连接更新。世界、宗门和系统聊天历史以 PostgreSQL `wanjiedaoyou_chat_messages` 为权威；私聊本体独立存于 `wanjiedaoyou_direct_conversations`、`wanjiedaoyou_direct_conversation_members`、`wanjiedaoyou_direct_messages`，不进入公开聊天查询。玩家资源变化仍以 PostgreSQL resource event/replay log 为权威数据，NATS Core 丢失实时提示不使已提交业务数据丢失。

好友、私聊和师徒在原业务事务中写入 `social.notification` outbox。账号主题由服务端根据已认证身份订阅，再经统一 WS 的 `social` 通道发送 `social.changed`；提示只含角色、变更种类、可选会话 ID 与序号，不广播私聊正文。客户端通过 HTTP 摘要与历史补读，在进入、重连、重新聚焦及可见页面的 30 秒轮询时恢复；提示中的最大序号不能直接作为连续补读水位。实现入口为 `social/social-notifications.ts`、`realtime/realtime.service.ts` 和 `lib/mq/transactionalMessagePublisher.ts`。

## 必需环境变量

```dotenv
NATS_SERVERS=nats://nats-host:4222
NATS_USER=app
NATS_PASSWORD=replace-with-production-secret
```

多个 NATS 地址使用逗号分隔。不要把生产密码写入仓库或 URL；通过运行环境的 secret/env 文件注入。

## 停机硬切部署顺序

1. 停止旧应用，确保不会再产生 BullMQ 消息。
2. 确认旧 BullMQ 队列已经处理完需要保留的作业。
3. 在生产 env 文件中配置全部 `NATS_*` 变量。
4. 使用选定目标环境分别执行业务和认证迁移，核对实际账本；命令形式见 [本地开发](local-development.md)。迁移会新增通用事务消息表和消费幂等表，并删除已确认废弃的 `wanjiedaoyou_local_transaction_messages`。注意现有 `0025` 还会删除 `wanjiedaoyou_sect_contribution_ledger` 与 `wanjiedaoyou_sect_daily_commissions`，上线前应单独确认这两张宗门旧表的数据无需保留。
5. 启动新应用；启动成功意味着 NATS 连接、领域事件 Stream、Command WorkQueue 和全部 consumer 初始化成功。
6. 检查 `/api/health-check` 返回 `redis: up`、`nats: up` 和 `messaging: up`；`messaging` 同时覆盖 JetStream consumer 与当前活跃的 NATS Core subscription。
7. 检查 NATS `8222` 监控端点与应用日志，确认无 Outbox/consumer 错误。

## 本地 NATS

```bash
pnpm run services up -d --wait
pnpm run services ps
```

开发配置使用 `env/local.env`，模板见 `env/local.example.env`。停止容器不会删除 JetStream volume；需要重置本地事件时应显式删除 `nats-data` volume。

## 故障检查

- 事务消息积压：查询 `wanjiedaoyou_transactional_messages` 中 `published_at IS NULL` 的数量、最早 `created_at` 和 `last_publish_error`。
- Consumer 积压：查看 JetStream consumer 的 `num_pending`、 `num_ack_pending` 和 `num_redelivered`。
- 毒消息：查看 `DAOYOU_DOMAIN_EVENT_DLQ`，subject 为 `daoyou.dead-letter.<consumer-name>`。
- 后台命令失败：查看 `DAOYOU_BACKGROUND_COMMAND_DLQ`，subject 为 `daoyou.command-dead-letter.background-command-worker-v1`。
- 回放归档积压：查看 `DAOYOU_COMBAT_V6_REPLAY_ARCHIVES` 的 `combat-v6-replay-postgres-archiver-v1` consumer，并核对 Redis replay outbox 与归档日志。
- 手工重放前必须确认 `wanjiedaoyou_message_consumptions` 中对应消费记录是否仍存在；普通消费记录保留30天，长于主Stream的14天保留期。成就累计、战斗condition和hunt奖励消费者回执不随通用清理删除。

## 事件演进规则

- 事件名称使用已发生事实的过去式，不使用 `apply`、`update`、`process` 等命令式名称。
- 不兼容 payload 变更必须创建新的事件版本和 subject，旧版本消费者独立退役。
- 新事件在业务数据的同一 PostgreSQL 事务中写入通用事务消息表。
- 消费者必须写入通用消费幂等记录，禁止只依赖 JetStream 去重。原因是 PostgreSQL 提交成功但 ACK 未到达 NATS 时仍会发生合法重投。
- NATS 消息携带完整事件，不发布数据库记录指针。
