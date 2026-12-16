# 物品展示与背包刷新

当前展示标准以 [物品预览 skill](../.agents/skills/daoyou-item-preview/SKILL.md) 及其分类基线为准。[储物袋](../apps/web/src/routes/game/inventory/InventoryV6.tsx)与[道装栏](../apps/web/src/routes/game/inventory/EquipmentRack.tsx)共用物品预览。穿戴道装不占随身格，满包可直接替换，单独卸下需要空位。

## 背包刷新

修改背包的业务事务显式提交 `inventory.bag` 变更，页面通过 `consumeResourceMutation` 或 `useResourceMutation` 消费响应，其他已打开页面通过实时资源事件刷新。交易走邮件交付时，实际入袋由领取附件结算。[鉴宝回收实现](../apps/api/src/inventory/application/BagRecycleService.ts) · [前端资源提交处理](../apps/web/src/lib/resources/mutations.ts)

## 旧宝库联通与退役边界（2026-09-15）

- 功法典籍 `gongfa_manual`、神通秘术 `skill_manual` 继续作为材料保留，宝库取出转换为 `material.v1`，保留名称、分类、品质、五行、描述和数量；允许普通材料堆叠，不恢复旧抽取，不赋予炼丹或炼器用途。
- 未鉴定材料列表标记不可取出，鉴定执行链已删除，旧鉴定接口返回 410；不再揭示或补齐历史事实。旧灵种保留原名、不能播种，使用 [旧灵种转化](seed-migration.md) 等量换取同品质新种。旧宝库中的种子不要求补齐生长事实即可转化，统一库存中的损坏事实保留待核对。旧法宝不接入新版。
- 洞府宝库左侧保留历史文字列表和取出数量选择，桌面右侧使用公共物品格与预览；背包使用统一资源订阅，取出后自动刷新。移动端使用物品栏抽屉，取出成功后打开查看。旧宝库不构建物品格兼容数据。

## 历史验收范围

早期本地验证覆盖满包替换和卸下拒绝。六件同时穿戴、轻灵连锁卸下限制、战斗占用、异常历史材料、玉简预览及真机触屏未在该轮完整覆盖。已穿戴道装独立存放涉及迁移 `0047`，部署情况以目标环境账本为准。
