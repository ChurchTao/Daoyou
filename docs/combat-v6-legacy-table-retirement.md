# V6 历史表退役边界

迁移 `0094_history_retention_and_legacy_retirement` 删除以下无运行时消费者的表。旧赌战和 V3 战绩在同一条 `DROP TABLE ... RESTRICT` 中删除，外部依赖会使迁移失败。炼丹旧备份表仅见于 `prd`，使用 `IF EXISTS`。目标环境的执行状态以迁移账本为准。

| 数据库表 | 原用途 |
| --- | --- |
| `wanjiedaoyou_battle_records_v3` | 旧战绩 |
| `wanjiedaoyou_battle_replay_archives` | 旧在线回放 |
| `wanjiedaoyou_bet_battles` | 旧赌战，引用旧战绩 |
| `wanjiedaoyou_tower_enemy_floors` | 旧 AI 蜃楼敌人 |
| `wanjiedaoyou_admin_message_templates` | 已下线模板中心 |
| `wanjiedaoyou_alchemy_formula_v3_backup` | 已结束的炼丹迁移备份 |

[迁移 0118](../drizzle/0118_retire_legacy_items.sql) 随旧藏宝库、旧法宝焕新、旧功法传承和旧灵种转化下线，使用 `DROP TABLE ... RESTRICT` 删除 `wanjiedaoyou_creation_products`、`wanjiedaoyou_materials` 和 `wanjiedaoyou_consumables`。执行前核对目标库账本和存量，备份仍需保留的数据并停止旧版本读写。迁移不会自动兑换或转存旧物。已发布 SQL、快照和迁移记录保留。

当前 V6 回放使用 `combatReplayArchives` / `combatReplayParticipants`；当前背包使用 `inventoryItems`。这些表及角色、邮件、宗门、蜃楼周配置均不属于退役对象。早期旧战绩表的历史迁移仍保留，执行状态以目标迁移账本为准。
