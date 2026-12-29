# 物品展示与背包刷新

当前展示标准以 [物品预览 skill](../.agents/skills/daoyou-item-preview/SKILL.md) 及其分类基线为准。[储物袋](../apps/web/src/routes/game/inventory/InventoryV6.tsx)与[道装栏](../apps/web/src/routes/game/inventory/EquipmentRack.tsx)共用物品预览。穿戴道装不占随身格，满包可直接替换，单独卸下需要空位。

## 背包刷新

修改背包的业务事务显式提交 `inventory.bag` 变更，页面通过 `consumeResourceMutation` 或 `useResourceMutation` 消费响应，其他已打开页面通过实时资源事件刷新。交易走邮件交付时，实际入袋由领取附件结算。[鉴宝回收实现](../apps/api/src/inventory/application/BagRecycleService.ts) · [前端资源提交处理](../apps/web/src/lib/resources/mutations.ts)

## 历史物品

旧宝库及兑换入口已退役。旧灵种保留原名并标注无法播种，不显示播种要求。未鉴定材料不揭示或补齐历史事实。

## 历史验收范围

早期本地验证覆盖满包替换和卸下拒绝。六件同时穿戴、轻灵连锁卸下限制、战斗占用、异常历史材料、玉简预览及真机触屏未在该轮完整覆盖。已穿戴道装独立存放涉及迁移 `0047`，部署情况以目标环境账本为准。
