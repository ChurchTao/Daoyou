# 立绘重绘清单

按仓库内独立静态文件计数，跨玩法复用只算一次。初始共 53 张旧图，01–49 的重绘与替换均已完成，另列的 4 张机关或器物中已重绘 3 张，保留训练木桩。

## 重绘依据

- **01–02、09–36 人物头像**。以[修士头像提示词](../apps/api/src/prompts/cultivator-avatar.md)和新版助战成稿（[示例一](../apps/web/public/assets/icons/assistant-aliang-large.webp)、[示例二](../apps/web/public/assets/icons/assistant-sipopo-large.webp)、[示例三](../apps/web/public/assets/icons/assistant-yuanyao-large.webp)）为准。方形近正面头肩至上胸，发顶、双肩完整，肤色连续，眉眼传神，领肩设色，飞白透底。已有半身构图也需补齐设色与面部表现。
- **37–49 妖魔与异形**。保持全身和物种轮廓，对齐新版浓淡墨面、主彩渐淡、干笔收边和真实透明。照妄影按心魔保留蹲姿及胸前空洞，噬灵邪修按人类处理。
- **50–53 机关与器物**。铜傀、断碑、残钟已按全形设色重绘，木桩不变。

## 玩家（8 个旧位置，4 组现图）

[默认头像](../apps/web/src/components/feature/cultivator/CultivatorAvatar.tsx)已重绘为青竹色男修、浅藕红女修，与 12 位通用 NPC 一样提供大小两档透明 WebP。[装备栏](../apps/web/src/routes/game/inventory/EquipmentRack.tsx)、功法、宗门功法、闭关、悟道及[炼体与洗髓](../apps/web/src/components/feature/cultivator/BodyCultivationDetailPanel.tsx)均使用[同一组盘坐全身像](../apps/web/src/components/feature/cultivator/CultivatorMeditation.tsx)，不再单独制作站姿和举鼎动作。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 01 | 默认男修 | [小图](../apps/web/public/assets/icons/cultivator-male-avatar.webp) · [大图](../apps/web/public/assets/icons/cultivator-male-avatar-large.webp) | 256×256 / 1024×1024 |
| 02 | 默认女修 | [小图](../apps/web/public/assets/icons/cultivator-female-avatar.webp) · [大图](../apps/web/public/assets/icons/cultivator-female-avatar-large.webp) | 256×256 / 1024×1024 |
| 03、05、07 | 盘坐男修 | [小图](../apps/web/public/assets/icons/cultivator-male-meditation.webp) · [大图](../apps/web/public/assets/icons/cultivator-male-meditation-large.webp) | 256×256 / 1024×1024 |
| 04、06、08 | 盘坐女修 | [小图](../apps/web/public/assets/icons/cultivator-female-meditation.webp) · [大图](../apps/web/public/assets/icons/cultivator-female-meditation-large.webp) | 256×256 / 1024×1024 |

## 通用人物与分角色替换（15 个旧位置）

前六对用于[云游探秘](../apps/web/src/routes/game/dungeon/components/mysteryArt.ts)，部分也用于[黑市](../apps/web/src/routes/game/black-market/blackMarketPortraits.ts)、宗门及战斗。原方丈、僧人和邪修三个位置按[宗门与邪修立绘](sect-heretic-portraits.md)分角色替换。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 09 | 男弟子 | [小图](../apps/web/public/assets/icons/portrait-disciple-m.webp) · [大图](../apps/web/public/assets/icons/portrait-disciple-m-large.webp) | 256×256 / 1024×1024 |
| 10 | 女弟子 | [小图](../apps/web/public/assets/icons/portrait-disciple-f.webp) · [大图](../apps/web/public/assets/icons/portrait-disciple-f-large.webp) | 256×256 / 1024×1024 |
| 11 | 男长者 | [小图](../apps/web/public/assets/icons/portrait-elder-m.webp) · [大图](../apps/web/public/assets/icons/portrait-elder-m-large.webp) | 256×256 / 1024×1024 |
| 12 | 女长者 | [小图](../apps/web/public/assets/icons/portrait-elder-f.webp) · [大图](../apps/web/public/assets/icons/portrait-elder-f-large.webp) | 256×256 / 1024×1024 |
| 13 | 男商贩 | [小图](../apps/web/public/assets/icons/portrait-merchant-m.webp) · [大图](../apps/web/public/assets/icons/portrait-merchant-m-large.webp) | 256×256 / 1024×1024 |
| 14 | 女商贩 | [小图](../apps/web/public/assets/icons/portrait-merchant-f.webp) · [大图](../apps/web/public/assets/icons/portrait-merchant-f-large.webp) | 256×256 / 1024×1024 |
| 15 | 男世家子弟 | [小图](../apps/web/public/assets/icons/portrait-noble-m.webp) · [大图](../apps/web/public/assets/icons/portrait-noble-m-large.webp) | 256×256 / 1024×1024 |
| 16 | 女世家子弟 | [小图](../apps/web/public/assets/icons/portrait-noble-f.webp) · [大图](../apps/web/public/assets/icons/portrait-noble-f-large.webp) | 256×256 / 1024×1024 |
| 17 | 男仆役 | [小图](../apps/web/public/assets/icons/portrait-servant-m.webp) · [大图](../apps/web/public/assets/icons/portrait-servant-m-large.webp) | 256×256 / 1024×1024 |
| 18 | 女仆役 | [小图](../apps/web/public/assets/icons/portrait-servant-f.webp) · [大图](../apps/web/public/assets/icons/portrait-servant-f-large.webp) | 256×256 / 1024×1024 |
| 19 | 男散修 | [小图](../apps/web/public/assets/icons/portrait-wanderer-m.webp) · [大图](../apps/web/public/assets/icons/portrait-wanderer-m-large.webp) | 256×256 / 1024×1024 |
| 20 | 女散修 | [小图](../apps/web/public/assets/icons/portrait-wanderer-f.webp) · [大图](../apps/web/public/assets/icons/portrait-wanderer-f-large.webp) | 256×256 / 1024×1024 |
| 21 | 方丈 | [无相禅宗](sect-heretic-portraits.md#无相禅宗) | 256×256 / 1024×1024 |
| 22 | 僧人 | [通用僧人](sect-heretic-portraits.md#通用僧人) | 256×256 / 1024×1024 |
| 23 | 噬灵邪修 | [邪修](sect-heretic-portraits.md#邪修) | 256×256 / 1024×1024 |

## 大雷音与广寒（13 张）

[宗门房间映射](../apps/web/src/components/feature/sect/room/sectRoomPortrait.ts)对应[大雷音](../packages/game-content/src/sect-organization/daleiyin/definition.ts)与[广寒](../packages/game-content/src/sect-organization/guanghan/definition.ts)。已由全身站姿或坐姿改为设色头肩像，保留斗笠、念珠、发饰与方巾等身份特征。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 24 | 白衣菩萨 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-baiyi.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-baiyi-large.webp) | 256×256 / 1024×1024 |
| 25 | 拂心 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-fuxin.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-fuxin-large.webp) | 256×256 / 1024×1024 |
| 26 | 镜明 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-jingming.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-jingming-large.webp) | 256×256 / 1024×1024 |
| 27 | 苦尊者 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-ku-zunzhe.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-ku-zunzhe-large.webp) | 256×256 / 1024×1024 |
| 28 | 老侞莱 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-lao-rulai.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-lao-rulai-large.webp) | 256×256 / 1024×1024 |
| 29 | 明心 | [小图](../apps/web/public/assets/icons/portrait-daleiyin-mingxin.webp) · [大图](../apps/web/public/assets/icons/portrait-daleiyin-mingxin-large.webp) | 256×256 / 1024×1024 |
| 30 | 石钧 | [小图](../apps/web/public/assets/icons/portrait-guanghan-jun.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-jun-large.webp) | 256×256 / 1024×1024 |
| 31 | 沈砺 | [小图](../apps/web/public/assets/icons/portrait-guanghan-li.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-li-large.webp) | 256×256 / 1024×1024 |
| 32 | 顾清商 | [小图](../apps/web/public/assets/icons/portrait-guanghan-qingshang.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-qingshang-large.webp) | 256×256 / 1024×1024 |
| 33 | 许素简 | [小图](../apps/web/public/assets/icons/portrait-guanghan-sujian.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-sujian-large.webp) | 256×256 / 1024×1024 |
| 34 | 秦晚 | [小图](../apps/web/public/assets/icons/portrait-guanghan-wan.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-wan-large.webp) | 256×256 / 1024×1024 |
| 35 | 闻溪 | [小图](../apps/web/public/assets/icons/portrait-guanghan-wenxi.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-wenxi-large.webp) | 256×256 / 1024×1024 |
| 36 | 陆砚秋 | [小图](../apps/web/public/assets/icons/portrait-guanghan-yanqiu.webp) · [大图](../apps/web/public/assets/icons/portrait-guanghan-yanqiu-large.webp) | 256×256 / 1024×1024 |

## 妖魔与化形（7 张）

[入侵](../packages/game-content/src/invasion/data/enemies.json)的 11 个模板已改用独立立绘。五种化形保留 `manifest-*` 键，山魈王保留 `portrait-yaoguai` 键。完整用图见[妖魔立绘库](demon-portraits.md)。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 37 | 通用妖怪 | [小图](../apps/web/public/assets/icons/portrait-yaoguai.webp) · [大图](../apps/web/public/assets/icons/portrait-yaoguai-large.webp) | 256×256 / 1024×1024 |
| 38 | 幽魂 | [小图](../apps/web/public/assets/icons/portrait-spirit.webp) · [大图](../apps/web/public/assets/icons/portrait-spirit-large.webp) | 256×256 / 1024×1024 |
| 39 | 尸化 | [小图](../apps/web/public/assets/icons/portrait-manifest-corpse.webp) · [大图](../apps/web/public/assets/icons/portrait-manifest-corpse-large.webp) | 256×256 / 1024×1024 |
| 40 | 魔化 | [小图](../apps/web/public/assets/icons/portrait-manifest-demonic.webp) · [大图](../apps/web/public/assets/icons/portrait-manifest-demonic-large.webp) | 256×256 / 1024×1024 |
| 41 | 土石 | [小图](../apps/web/public/assets/icons/portrait-manifest-earth.webp) · [大图](../apps/web/public/assets/icons/portrait-manifest-earth-large.webp) | 256×256 / 1024×1024 |
| 42 | 草木 | [小图](../apps/web/public/assets/icons/portrait-manifest-grass.webp) · [大图](../apps/web/public/assets/icons/portrait-manifest-grass-large.webp) | 256×256 / 1024×1024 |
| 43 | 水形 | [小图](../apps/web/public/assets/icons/portrait-manifest-water.webp) · [大图](../apps/web/public/assets/icons/portrait-manifest-water-large.webp) | 256×256 / 1024×1024 |

## 突破敌像（6 张）

[突破战斗配置](../packages/game-content/src/combat/data/breakthrough.json)和[剧情演出](../packages/game-content/src/performance/breakthrough.ts)分别使用小图和大图，另两件器物见末表。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 44 | 伏息石蟾 | [小图](../apps/web/public/assets/icons/breakthrough-foundation_qi.webp) · [大图](../apps/web/public/assets/icons/breakthrough-foundation_qi-large.webp) | 256×256 / 1024×1024 |
| 45 | 离火丹螭 | [小图](../apps/web/public/assets/icons/breakthrough-core_condensation.webp) · [大图](../apps/web/public/assets/icons/breakthrough-core_condensation-large.webp) | 256×256 / 1024×1024 |
| 46 | 照妄影 | [小图](../apps/web/public/assets/icons/breakthrough-heart_demon_nascent.webp) · [大图](../apps/web/public/assets/icons/breakthrough-heart_demon_nascent-large.webp) | 256×256 / 1024×1024 |
| 47 | 叩神雷鹤 | [小图](../apps/web/public/assets/icons/breakthrough-tribulation_deity.webp) · [大图](../apps/web/public/assets/icons/breakthrough-tribulation_deity-large.webp) | 256×256 / 1024×1024 |
| 48 | 负岳雷鼋 | [小图](../apps/web/public/assets/icons/breakthrough-tribulation_body.webp) · [大图](../apps/web/public/assets/icons/breakthrough-tribulation_body-large.webp) | 256×256 / 1024×1024 |
| 49 | 抱匣枯猿 | [小图](../apps/web/public/assets/icons/breakthrough-inner_demon_grand.webp) · [大图](../apps/web/public/assets/icons/breakthrough-inner_demon_grand-large.webp) | 256×256 / 1024×1024 |

## 单列的机关和器物（4 张）

[训练](../packages/game-content/src/combat/training/data/training.json)中的傀儡和木桩也有战斗头像，和突破器物一起单列。

| 编号 | 主体 | 原图 | 尺寸 |
| --- | --- | --- | --- |
| 50 | 傀儡 | [小图](../apps/web/public/assets/icons/portrait-puppet.webp) · [大图](../apps/web/public/assets/icons/portrait-puppet-large.webp) | 256×256 / 1024×1024 |
| 51 | 训练木桩 | [icons/portrait-training-dummy.webp](../apps/web/public/assets/icons/portrait-training-dummy.webp) | 384×384 |
| 52 | 缚虚断碑 | [小图](../apps/web/public/assets/icons/breakthrough-law_insight_void.webp) · [大图](../apps/web/public/assets/icons/breakthrough-law_insight_void-large.webp) | 256×256 / 1024×1024 |
| 53 | 天衡残钟 | [小图](../apps/web/public/assets/icons/breakthrough-heavenly_tribulation_final.webp) · [大图](../apps/web/public/assets/icons/breakthrough-heavenly_tribulation_final-large.webp) | 256×256 / 1024×1024 |

## 敌方专图

[讨伐](../packages/game-content/src/hunts/bosses.ts)的六种非人首领、岩牙矿兽及幼年矿兽、红眼山豕不再引用灵兽原画。新增的 36 种形象按用途收录在[妖魔立绘库](demon-portraits.md)，不计入旧稿重绘进度。

## 保留范围

- 18 位助战各有大小两份 WebP，作为新版参考。灵兽头像、玩家个人生成头像均不替换。仓库清单不含线上玩家存图。
- 采矿的绳索修士与扫洒图集中的小人是玩法操作素材。场景、转场、道具、状态图标不计入独立立绘。
