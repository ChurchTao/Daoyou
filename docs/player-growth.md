# 玩家增长采集 V1.0

## 发布与观察期

先应用业务迁移 `0111_player_growth`，再发 API。沿用现有 PostgreSQL，服务端独立采集，不需要配置 Umami 或新增定时任务。浏览器渠道按[获客说明](player-acquisition.md)可选传入。上线前在隐私说明中披露账号级参与记录、用途与注销清理。若回滚 API，要保留迁移，并检查回滚期间注销账号的三类个人记录，老版本不会清理新增表。

从所有实例更新完成后的首个完整北京时间自然日起观察。注册、激活、首周统计只含由新版新建账号钩子记录了 `registered` 的账号。老账号可以贡献活跃和后续回流，不补算历史里程碑。没有足够历史时不推断流失、回流或核心玩家。统计单位是账号，同账号重建、换角色和多端不会增加人数。未识别或排除刷号。

## 采集依据

| 首次事实 | 服务端依据 |
| --- | --- |
| `registered` | Better Auth 创建用户后的 `createdAt`，无渠道也记录 |
| `character_created` | `cultivator_created` 提交角色资源 |
| `first_story_passage` | 完成 `mine-shift-clock-out` 演出 |
| `first_battle_started` | 首次创建 `mine-ambush` 战局 |
| `activated` | 石滩战成功结算并推进主线，含战败通过、救援、自动战术 |
| `first_beast` | 获得初始伙伴、野外捕获、邮件或好友交易接收灵兽 |
| `first_sect_joined` | `sect_join` 正式入宗 |
| `first_residence` | 完成 `mine-gate-home` 演出进入洞府 |
| `first_sect_method` | 首次成功研习带 `isPrimary` 标记的宗门主心法 |
| `first_dungeon_completed` | 秘境结算为 `completed` 或成功快速结算 |
| `foundation_reached`、`golden_core_reached` | 成功跨大境界至筑基、金丹 |

`player_milestones` 按账号和里程碑唯一。`player_activity_daily` 按账号和上海日期唯一，存当天第一种有效操作和时间。记录时间取服务端处理时刻，异步结算可能跨日。有限的[命令白名单](../apps/api/src/growth/actions.ts)覆盖剧情、修炼、宗门、装备、功法、炼丹、交易、灵田和探索等操作。石滩等剧情战、野外战、围猎、入侵、锻造、灵兽加点和融合、好友交易及快速秘境在各自的结算路径记录。没有资源变更的操作仅对明确允许的探索和灵田命令计数。登录、连接、心跳、单纯创角、查看、签到、系统发奖和单纯收信均不计活跃。新玩法需要明确接入，不能从任意写请求推断。竞技场切磋等未列出的玩法不单独贡献活跃。

## 匿名汇总读取约定

`wanjiedaoyou_growth_daily_stats` 按 `day, metric, channel` 增量计数。取全服数时对渠道求和。渠道取首次来源分类，缺失为 `unknown`，不在固定名单的值合入 `other`。`direct` 独立。汇总中不存自定义活动、内容、账号标识或原始请求。`deleted` 一律归 `unknown`。

- 里程碑同名指标、`active` 和 `deleted` 归发生日。`returned_7`、`returned_30` 按相邻活跃日之间空白的自然日分别为 7–29 和至少 30 天互斥统计。首次观测不计回流。
- `active_gap_N` 按活跃日记录距前一次活跃的日期差，上限 30，首次也记 30。滚动去重窗口 `[S,E]` 最长 30 天，每天 D 只累加 `N > D-S` 的桶，即只数每个账号窗口内的第一次参与。不能直接累加 DAU。
- `registered_dN`、`activated_dN` 归起始日，N 为 1、3、7、14、30。分母使用同日同渠道的 `registered` 或 `activated`。必须在第 N 天结束后再报告最终比例。周一至周日按总人数相除，北极星指标为完整激活周的 `activated_d7` 总和。
- `week1_at_least_N` 归激活日，N 为 1–7。每个账号首次达到首周第 N 个活跃日时计一次，观察激活日到 D6。相邻桶相减得恰好 N 天的人数。
- `registered_character_created_24h`、`registered_activated_24h`、`character_created_activated_24h`、`activated_first_sect_joined_24h`、`activated_first_residence_168h` 均归起点日期，按实际经过时间判断，截止时刻不含在内。
- 当日新增和队列转化分别按发生日、起点日查询。无分母、观察窗口不完整、采集中断的日期不显示为零留存。个人明细注销后删除，依靠明细重算的耗时分位数、核心玩家等只能反映仍有明细的账号。

## 可靠性与验收

个人事实和对应计数使用同一事务。采集通过保存点隔离，父事务回滚时一起撤销。账号行锁与唯一键负责并发去重，账号消失后延迟结算不能重建明细。注销完成从 `pending` 转为 `completed` 时清理明细和归因，保留匿名计数。关注 `[growth]` 和 `[auth] failed to finalize account deletion record` 日志。采集失败不阻断游戏，没有额外消息队列自动补录，尤其注册钩子失败会让该账号缺少后续新手队列数据。

仅在本地按[测试规范](testing.md)通过 Mailpit 注册，核对渠道与无渠道注册、首次创角、演出、石滩战成功和旧 revision、同日多次操作及注销。生产只读检查可按 `day, metric, channel` 查看匿名计数。发布后需等待完整观察期才能验证各日留存。
