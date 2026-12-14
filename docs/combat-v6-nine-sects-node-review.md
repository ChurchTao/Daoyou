# 九宗经脉逐槽核对索引

2026-12-13 · 工作树基线 `8c4158aa2`。下表保留本作三选一，不把手游盘面位置当作验收条件。位置为层.列；链接分别定位本地方案和实装节点。**说明是玩家看到的文本，不代表结算验证通过**。每行均按层列关联方案，未标明外部依据的数字不作官服认定。

结构检查：18 条流派共 324 个常规槽、18 个中央终点、36 个自动奖励。基础连线与发奖见 [选择器](../packages/game-rules/src/sects/meridian-selection.ts#L8) 和 [构筑编译](../packages/game-rules/src/sects/compiler.ts#L183)。

## 剑宗 · 大唐官府

[方案与资料出处](combat-v6-lingxiao-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/lingxiao-combat.json)

### 斩尘证道

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-lingxiao-mobile-migration-plan.md#L80)  | [轻身](../packages/game-content/src/sects/data/lingxiao-paths.json#L598) | 速度提高 4%。 |  |
| [1.2](combat-v6-lingxiao-mobile-migration-plan.md#L80)  | [砺锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L612) | 物攻提高 3%。 |  |
| [1.3](combat-v6-lingxiao-mobile-migration-plan.md#L80)  | [行神](../packages/game-content/src/sects/data/lingxiao-paths.json#L626) | 法防提高 5%。 |  |
| [2.1](combat-v6-lingxiao-mobile-migration-plan.md#L81)  | [翩鸿](../packages/game-content/src/sects/data/lingxiao-paths.json#L640) | 惊鸿延长 1 回合。 |  |
| [2.2](combat-v6-lingxiao-mobile-migration-plan.md#L81)  | [临兵](../packages/game-content/src/sects/data/lingxiao-paths.json#L650) | 断尘的直接物理伤害提高 5%。 |  |
| [2.3](combat-v6-lingxiao-mobile-migration-plan.md#L81)  | [破势](../packages/game-content/src/sects/data/lingxiao-paths.json#L660) | 临渊的副目标伤害系数加 7%，上限 100%。 |  |
| [3.1](combat-v6-lingxiao-mobile-migration-plan.md#L82)  | [追云](../packages/game-content/src/sects/data/lingxiao-paths.json#L670) | 对速度低于自身的敌人，主动单体物理神通伤害提高 5%。 |  |
| [3.2](combat-v6-lingxiao-mobile-migration-plan.md#L82)  | [弑神](../packages/game-content/src/sects/data/lingxiao-paths.json#L680) | 破极剑意期间，主动单体物理神通忽视目标 6% 物防。 |  |
| [3.3](combat-v6-lingxiao-mobile-migration-plan.md#L82)  | [凌尘](../packages/game-content/src/sects/data/lingxiao-paths.json#L690) | 断尘对敌方灵兽造成致死伤害时，该次神佑概率降低 15%。 |  |
| [4.1](combat-v6-lingxiao-mobile-migration-plan.md#L83)  | [引锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L700) | 惊鸿格挡概率加 5%。 |  |
| [4.2](combat-v6-lingxiao-mobile-migration-plan.md#L83)  | [催花](../packages/game-content/src/sects/data/lingxiao-paths.json#L710) | 长驱直入的直接物理伤害提高 10%。 |  |
| [4.3](combat-v6-lingxiao-mobile-migration-plan.md#L83)  | [行气](../packages/game-content/src/sects/data/lingxiao-paths.json#L720) | 气血低于 30% 时，临渊伤害提高 10%。 |  |
| [5.1](combat-v6-lingxiao-mobile-migration-plan.md#L84)  | [惊锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L730) | 每回合首次以主动直接物理攻击击倒敌人时获得 1 层惊锋。每层物理暴击率加 2%，最多 3 层，倒地清空。 |  |
| [5.2](combat-v6-lingxiao-mobile-migration-plan.md#L84)  | [重挫](../packages/game-content/src/sects/data/lingxiao-paths.json#L740) | 长驱直入的流血每次追加心法等级一半的伤害，向下取整。 |  |
| [5.3](combat-v6-lingxiao-mobile-migration-plan.md#L84)  | [无锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L755) | 受到的直接物理伤害降低 5%。 |  |
| [6.1](combat-v6-lingxiao-mobile-migration-plan.md#L85)  | [朔风](../packages/game-content/src/sects/data/lingxiao-paths.json#L765) | 上一回合未剑息、未以主动出手造成伤害，本回合下一次断尘伤害提高 8%。 |  |
| [6.2](combat-v6-lingxiao-mobile-migration-plan.md#L85)  | [肃杀](../packages/game-content/src/sects/data/lingxiao-paths.json#L775) | 断尘击倒主目标时，已有的破极剑意延长 1 回合，最多留存 5 回合。 |  |
| [6.3](combat-v6-lingxiao-mobile-migration-plan.md#L85)  | [折敌](../packages/game-content/src/sects/data/lingxiao-paths.json#L785) | 断尘直接击倒人物主目标时施加 2 回合重创，受疗降低 30%。 |  |
| [7.1](combat-v6-lingxiao-mobile-migration-plan.md#L86) 自动 | [剑修精进](../packages/game-content/src/sects/data/lingxiao-paths.json#L795) | 物攻增加 40。 |  |
| [7.2](combat-v6-lingxiao-mobile-migration-plan.md#L86) 终点 | [无敌](../packages/game-content/src/sects/data/lingxiao-paths.json#L810) | 断尘改为四段，物攻倍率依次为 85%、95%、105%、115%。 |  |
| [7.3](combat-v6-lingxiao-mobile-migration-plan.md#L86) 自动 | [贯通](../packages/game-content/src/sects/data/lingxiao-paths.json#L820) | 物攻增加 40。 |  |

### 万剑归一

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-lingxiao-mobile-migration-plan.md#L96)  | [无锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L843) | 物防提高 5%。 |  |
| [1.2](combat-v6-lingxiao-mobile-migration-plan.md#L96)  | [行气](../packages/game-content/src/sects/data/lingxiao-paths.json#L857) | 气血低于 50% 时，主动单体物理神通伤害提高 5%。 |  |
| [1.3](combat-v6-lingxiao-mobile-migration-plan.md#L96)  | [砺锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L867) | 物攻提高 3%。 |  |
| [2.1](combat-v6-lingxiao-mobile-migration-plan.md#L97)  | [护身](../packages/game-content/src/sects/data/lingxiao-paths.json#L881) | 惊雷护盾生效时，格挡以外的直接物理伤害降低 5%。 |  |
| [2.2](combat-v6-lingxiao-mobile-migration-plan.md#L97)  | [破阵](../packages/game-content/src/sects/data/lingxiao-paths.json#L891) | 临渊的副目标伤害系数加 5%，上限 100%。 |  |
| [2.3](combat-v6-lingxiao-mobile-migration-plan.md#L97)  | [锋鸣](../packages/game-content/src/sects/data/lingxiao-paths.json#L901) | 万锋归一对非人物目标忽视 6% 物防。 |  |
| [3.1](combat-v6-lingxiao-mobile-migration-plan.md#L98)  | [敛锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L911) | 惊雷护盾额外增加人物战斗等级 ×3。 |  |
| [3.2](combat-v6-lingxiao-mobile-migration-plan.md#L98)  | [蓄势](../packages/game-content/src/sects/data/lingxiao-paths.json#L921) | 气血低于 50%且自身惊雷护盾有效时，可同时支付护盾和气血发动断尘，下回合剑息。 |  |
| [3.3](combat-v6-lingxiao-mobile-migration-plan.md#L98)  | [冲冠](../packages/game-content/src/sects/data/lingxiao-paths.json#L931) | 万锋归一击倒主目标后返还 15 战意。 |  |
| [4.1](combat-v6-lingxiao-mobile-migration-plan.md#L99)  | [持守](../packages/game-content/src/sects/data/lingxiao-paths.json#L941) | 惊雷护盾被击破后，物攻加成延长 1 回合。 |  |
| [4.2](combat-v6-lingxiao-mobile-migration-plan.md#L99)  | [狂戈](../packages/game-content/src/sects/data/lingxiao-paths.json#L951) | 主动使用物理神通击倒，每回合最多获得 1 层，每层增加人物等级 20% 的物攻（向下取整且至少为 1），最多 5 层。倒地清空。 | **异值**：11 月公告为 0.30，而非 0.20。 |
| [4.3](combat-v6-lingxiao-mobile-migration-plan.md#L99)  | [镇甲](../packages/game-content/src/sects/data/lingxiao-paths.json#L961) | 物防提高 6%。 |  |
| [5.1](combat-v6-lingxiao-mobile-migration-plan.md#L100)  | [挡锋](../packages/game-content/src/sects/data/lingxiao-paths.json#L975) | 惊雷反击伤害提高 10%。 |  |
| [5.2](combat-v6-lingxiao-mobile-migration-plan.md#L100)  | [凝神](../packages/game-content/src/sects/data/lingxiao-paths.json#L985) | 封抗增加 10。 |  |
| [5.3](combat-v6-lingxiao-mobile-migration-plan.md#L100)  | [越阵](../packages/game-content/src/sects/data/lingxiao-paths.json#L999) | 万锋归一忽视目标 6% 物防。 |  |
| [6.1](combat-v6-lingxiao-mobile-migration-plan.md#L101)  | [守命](../packages/game-content/src/sects/data/lingxiao-paths.json#L1009) | 受敌方致死直接攻击时，有 25% 概率留 1 点气血，每场战斗最多生效一次。 |  |
| [6.2](combat-v6-lingxiao-mobile-migration-plan.md#L101)  | [守拙](../packages/game-content/src/sects/data/lingxiao-paths.json#L1019) | 惊雷护盾有效且出手前气血低于 50%，长驱直入伤害提高 12%。 |  |
| [6.3](combat-v6-lingxiao-mobile-migration-plan.md#L101)  | [决胜](../packages/game-content/src/sects/data/lingxiao-paths.json#L1029) | 万锋归一击倒主目标后额外返还 10 战意。 |  |
| [7.1](combat-v6-lingxiao-mobile-migration-plan.md#L102) 自动 | [剑守精进](../packages/game-content/src/sects/data/lingxiao-paths.json#L1039) | 最大气血增加 280。 |  |
| [7.2](combat-v6-lingxiao-mobile-migration-plan.md#L102) 终点 | [山河](../packages/game-content/src/sects/data/lingxiao-paths.json#L1054) | 断尘整次施放后有 15% 概率免除当次剑息。 |  |
| [7.3](combat-v6-lingxiao-mobile-migration-plan.md#L102) 自动 | [贯通](../packages/game-content/src/sects/data/lingxiao-paths.json#L1064) | 最大气血增加 280。 |  |

## 百兽崖 · 狮驼岭

[方案与资料出处](combat-v6-xiaoyue-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/xiaoyue-combat.json)

### 百相化形

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-xiaoyue-mobile-migration-plan.md#L77)  | [狮心](../packages/game-content/src/sects/data/xiaoyue-paths.json#L564) | 有形时额外忽视 3% 物防。 |  |
| [1.2](combat-v6-xiaoyue-mobile-migration-plan.md#L77)  | [捕风](../packages/game-content/src/sects/data/xiaoyue-paths.json#L574) | 物防 +5%。 |  |
| [1.3](combat-v6-xiaoyue-mobile-migration-plan.md#L77)  | [兽王](../packages/game-content/src/sects/data/xiaoyue-paths.json#L588) | 己方只有自己一名百兽崖修士时，物攻提高角色等级的 50%，向下取整。 |  |
| [2.1](combat-v6-xiaoyue-mobile-migration-plan.md#L78)  | [续形](../packages/game-content/src/sects/data/xiaoyue-paths.json#L598) | 首次主动施放兽形时补足 7 回合，此后每场每次主动施放多补 1 回合，最多补足 10 回合。 |  |
| [2.2](combat-v6-xiaoyue-mobile-migration-plan.md#L78)  | [狮魂](../packages/game-content/src/sects/data/xiaoyue-paths.json#L608) | 鹏击攻击少于 6 名目标时伤害提高 8%。己方每多一名百兽崖修士，该加成减少 2%，最低为 0%。 |  |
| [2.3](combat-v6-xiaoyue-mobile-migration-plan.md#L78)  | [劈山](../packages/game-content/src/sects/data/xiaoyue-paths.json#L618) | 自己的灵兽在场且存活时，物攻提高角色等级的 50%，向下取整。 |  |
| [3.1](combat-v6-xiaoyue-mobile-migration-plan.md#L79)  | [暝空](../packages/game-content/src/sects/data/xiaoyue-paths.json#L628) | 裂甲狂身施放成功后，有 30% 概率额外延长兽形 1 回合，兽形最多 10 回合。 |  |
| [3.2](combat-v6-xiaoyue-mobile-migration-plan.md#L79)  | [长空](../packages/game-content/src/sects/data/xiaoyue-paths.json#L638) | 鹏击的物理暴击率加 4%。本次鹏击出现直接物理暴击时，有 30% 概率延长兽形 1 回合，每次施放判定一次，兽形最多 10 回合。 |  |
| [3.3](combat-v6-xiaoyue-mobile-migration-plan.md#L79)  | [贪狼](../packages/game-content/src/sects/data/xiaoyue-paths.json#L648) | 绝技额外忽视 10% 物防。有形时绝技直接击倒任一原定目标，追加 30% 延形 1 回合的判定，每招一次，上限 10。 |  |
| [4.1](combat-v6-xiaoyue-mobile-migration-plan.md#L80)  | [猎禽](../packages/game-content/src/sects/data/xiaoyue-paths.json#L658) | 每回合首次以主动直接物理攻击击倒敌人时获得 1 层猎禽。每层物理暴击率加 2%，最多 5 层，倒地清空。 |  |
| [4.2](combat-v6-xiaoyue-mobile-migration-plan.md#L80)  | [嗜血](../packages/game-content/src/sects/data/xiaoyue-paths.json#L668) | 鹏击命中敌方人物时，该次物理伤害额外增加自身最大气血的 3%，向下取整，最多为角色等级的 300%。 |  |
| [4.3](combat-v6-xiaoyue-mobile-migration-plan.md#L80)  | [魔印](../packages/game-content/src/sects/data/xiaoyue-paths.json#L678) | 在养息期间成功施放本门绝技后，返还 30 点战意。 |  |
| [5.1](combat-v6-xiaoyue-mobile-migration-plan.md#L81)  | [狂袭](../packages/game-content/src/sects/data/xiaoyue-paths.json#L688) | 每回合首次以主动直接物理攻击击倒敌人时获得 1 层狂袭。每层额外忽视 1% 物防，最多 5 层，倒地时层数减半并向下取整。 |  |
| [5.2](combat-v6-xiaoyue-mobile-migration-plan.md#L81)  | [怒翼](../packages/game-content/src/sects/data/xiaoyue-paths.json#L698) | 回合开始时兽形恰好剩 1 回合且当轮可行动，有 15% 概率让本轮下一次鹏击增加目标。第 1～10 回合增加 1 名，第 11～20 回合增加 2 名，第 21 回合起增加 3 名。 |  |
| [5.3](combat-v6-xiaoyue-mobile-migration-plan.md#L81)  | [云梯](../packages/game-content/src/sects/data/xiaoyue-paths.json#L708) | 受到敌方灵兽的直接法术伤害结果减少 8%。 |  |
| [6.1](combat-v6-xiaoyue-mobile-migration-plan.md#L82)  | [护主](../packages/game-content/src/sects/data/xiaoyue-paths.json#L718) | 主人本回合首次受到可被保护的直接物理攻击、且没有其他保护者时，在场存活的自有灵兽有 15% 概率代为保护该次攻击。 |  |
| [6.2](combat-v6-xiaoyue-mobile-migration-plan.md#L82)  | [裂空](../packages/game-content/src/sects/data/xiaoyue-paths.json#L728) | 唯一百兽崖且裂甲狂身存在时，普通鹏击目标上限减 2，最少 1；伤害结果 +18%。 |  |
| [6.3](combat-v6-xiaoyue-mobile-migration-plan.md#L82)  | [归息](../packages/game-content/src/sects/data/xiaoyue-paths.json#L738) | 养息每次额外回复相当于该技能等级 25% 的法力，向下取整。 |  |
| [7.1](combat-v6-xiaoyue-mobile-migration-plan.md#L83) 自动 | [疾行](../packages/game-content/src/sects/data/xiaoyue-paths.json#L748) | 速度 +30。 |  |
| [7.2](combat-v6-xiaoyue-mobile-migration-plan.md#L83) 终点 | [合息](../packages/game-content/src/sects/data/xiaoyue-paths.json#L763) | 习得神通「合息」，可从自身出战灵兽借用最多 5 个普通被动，持续 9 回合。 |  |
| [7.3](combat-v6-xiaoyue-mobile-migration-plan.md#L83) 自动 | [疾行](../packages/game-content/src/sects/data/xiaoyue-paths.json#L773) | 速度 +30。 |  |

### 灵兽同契

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-xiaoyue-mobile-migration-plan.md#L91)  | [腾云](../packages/game-content/src/sects/data/xiaoyue-paths.json#L800) | 法防 +5%。 |  |
| [1.2](combat-v6-xiaoyue-mobile-migration-plan.md#L91)  | [狮魄](../packages/game-content/src/sects/data/xiaoyue-paths.json#L814) | 狮搏的附加伤害提高角色等级的 150%，向下取整。 |  |
| [1.3](combat-v6-xiaoyue-mobile-migration-plan.md#L91)  | [镇山](../packages/game-content/src/sects/data/xiaoyue-paths.json#L824) | 角色每级提高 4 点最大气血。 |  |
| [2.1](combat-v6-xiaoyue-mobile-migration-plan.md#L92)  | [惊兽](../packages/game-content/src/sects/data/xiaoyue-paths.json#L839) | 狮搏对非人物目标的物理暴击率加 10%。 |  |
| [2.2](combat-v6-xiaoyue-mobile-migration-plan.md#L92)  | [狂枭](../packages/game-content/src/sects/data/xiaoyue-paths.json#L849) | 本人直接物理攻击对敌方灵兽伤害结果 +10%。 |  |
| [2.3](combat-v6-xiaoyue-mobile-migration-plan.md#L92)  | [同愈](../packages/game-content/src/sects/data/xiaoyue-paths.json#L859) | 自己恢复气血时，在场且有气血可恢复的自有灵兽有 30% 概率回复等量气血，每回合最多一次。 |  |
| [3.1](combat-v6-xiaoyue-mobile-migration-plan.md#L93)  | [狮吼](../packages/game-content/src/sects/data/xiaoyue-paths.json#L869) | 狮搏直接击倒目标，续现有兽形 1 回合，最多 10。 |  |
| [3.2](combat-v6-xiaoyue-mobile-migration-plan.md#L93)  | [饮血](../packages/game-content/src/sects/data/xiaoyue-paths.json#L879) | 每回合首次以直接物理攻击击倒敌方灵兽时，回复其最大气血的 10%，最多为自身每级 5 点。 |  |
| [3.3](combat-v6-xiaoyue-mobile-migration-plan.md#L93)  | [并击](../packages/game-content/src/sects/data/xiaoyue-paths.json#L889) | 自身出战灵兽每回合第一次直接物理攻击，整次判 25%，成功的所有直接伤害结果 +10%。 |  |
| [4.1](combat-v6-xiaoyue-mobile-migration-plan.md#L94)  | [回狮](../packages/game-content/src/sects/data/xiaoyue-paths.json#L899) | 狮搏实际直接命中后，原目标仍存活时 40% 概率追同目标一次，伤害结果为狮搏的 30%，每回合最多判一次。 |  |
| [4.2](combat-v6-xiaoyue-mobile-migration-plan.md#L94)  | [莽兽](../packages/game-content/src/sects/data/xiaoyue-paths.json#L909) | 双方任一在场灵兽倒地时获得 1 层莽兽。每层提高角色等级 15% 的物攻，向下取整，至少 1 点。每回合最多获得 1 层，上限 5 层，自身倒地时清空。 |  |
| [4.3](combat-v6-xiaoyue-mobile-migration-plan.md#L94)  | [拒锋](../packages/game-content/src/sects/data/xiaoyue-paths.json#L919) | 受到敌方人物直接物理伤害结果降低 5%。 |  |
| [5.1](combat-v6-xiaoyue-mobile-migration-plan.md#L95)  | [汲血](../packages/game-content/src/sects/data/xiaoyue-paths.json#L929) | 每次主动出手首次以直接物理攻击使目标损失气血时，有 20% 概率回复该段实际扣血的 15%。 |  |
| [5.2](combat-v6-xiaoyue-mobile-migration-plan.md#L95)  | [力拔](../packages/game-content/src/sects/data/xiaoyue-paths.json#L939) | 连环击直接击倒原目标时保留剩余兽形，未击倒时扣除 3 回合兽形。施放后休息 1 回合。 |  |
| [5.3](combat-v6-xiaoyue-mobile-migration-plan.md#L95)  | [破胆](../packages/game-content/src/sects/data/xiaoyue-paths.json#L949) | 镇形有 30% 概率额外选中 1 名敌人，分别判定伤害与封印。 |  |
| [6.1](combat-v6-xiaoyue-mobile-migration-plan.md#L96)  | [兽骨](../packages/game-content/src/sects/data/xiaoyue-paths.json#L959) | 初始队伍中只有自己一名百兽崖修士时，封抗提高角色等级的 30%，向下取整。 |  |
| [6.2](combat-v6-xiaoyue-mobile-migration-plan.md#L96)  | [收势](../packages/game-content/src/sects/data/xiaoyue-paths.json#L969) | 连环击完成全部攻击且目标存活时，回复角色等级 50% 的气血，向下取整。 |  |
| [6.3](combat-v6-xiaoyue-mobile-migration-plan.md#L96)  | [伏护](../packages/game-content/src/sects/data/xiaoyue-paths.json#L979) | 主人本回合首次受到可被保护的直接物理攻击、且没有其他保护者时，在场存活的自有灵兽有 15% 概率代为保护该次攻击。 |  |
| [7.1](combat-v6-xiaoyue-mobile-migration-plan.md#L97) 自动 | [会心](../packages/game-content/src/sects/data/xiaoyue-paths.json#L989) | 物暴 +2%。 |  |
| [7.2](combat-v6-xiaoyue-mobile-migration-plan.md#L97) 终点 | [蓄羽](../packages/game-content/src/sects/data/xiaoyue-paths.json#L1004) | 施放狮搏或连环击时获得蓄羽，下一次鹏击消耗蓄羽提高伤害。以这两招直接击倒敌方灵兽时，还有机会借用其被动。 |  |
| [7.3](combat-v6-xiaoyue-mobile-migration-plan.md#L97) 自动 | [会心](../packages/game-content/src/sects/data/xiaoyue-paths.json#L1014) | 物暴 +2%。 |  |

## 幽都 · 阴曹地府

[方案与资料出处](combat-v6-youdu-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/youdu-combat.json)

### 拘魂锁命

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-youdu-mobile-migration-plan.md#L94)  | [引潮](../packages/game-content/src/sects/data/youdu-paths.json#L221) | 速度 +20。 |  |
| [1.2](combat-v6-youdu-mobile-migration-plan.md#L94)  | [锁印](../packages/game-content/src/sects/data/youdu-paths.json#L235) | 拘灵术额外附加本技能等级 30% 的伤害，向下取整。 |  |
| [1.3](combat-v6-youdu-mobile-migration-plan.md#L94)  | [护魄](../packages/game-content/src/sects/data/youdu-paths.json#L245) | 抗封等级 +20、最大气血 +80。 |  |
| [2.1](combat-v6-youdu-mobile-migration-plan.md#L95)  | [澄鉴](../packages/game-content/src/sects/data/youdu-paths.json#L264) | 涤魂诀每个普通增益的初始驱散概率 +8%。 |  |
| [2.2](combat-v6-youdu-mobile-migration-plan.md#L95)  | [伏判](../packages/game-content/src/sects/data/youdu-paths.json#L274) | 摄魂额外降低首目标物防，数值为摄魂等级的 40%，向下取整。总降幅最多为目标有效物防的 25%。 |  |
| [2.3](combat-v6-youdu-mobile-migration-plan.md#L95)  | [重瞳](../packages/game-content/src/sects/data/youdu-paths.json#L284) | 洞幽法眼持有者直接物理命中隐身目标，伤害结果 +8%。 |  |
| [3.1](combat-v6-youdu-mobile-migration-plan.md#L96)  | [皆空](../packages/game-content/src/sects/data/youdu-paths.json#L294) | 每层使涤魂诀的驱散概率额外增加对应初始概率的 20%，最多 5 层，最终概率上限为 100%。 |  |
| [3.2](combat-v6-youdu-mobile-migration-plan.md#L96)  | [结魄](../packages/game-content/src/sects/data/youdu-paths.json#L304) | 由自己施加或刷新的死亡禁锢使目标受到的物理伤害提高 5%，效果持续至禁锢结束，同类伤害加成最多生效一份。 |  |
| [3.3](combat-v6-youdu-mobile-migration-plan.md#L96)  | [护眼](../packages/game-content/src/sects/data/youdu-paths.json#L314) | 洞幽法眼的首目标额外抗封再加 4%。 |  |
| [4.1](combat-v6-youdu-mobile-migration-plan.md#L97)  | [执念](../packages/game-content/src/sects/data/youdu-paths.json#L324) | 涤魂诀对每个目标每驱散一项增益，就附加涤魂诀等级 60% 的固定伤害，向下取整。每名目标最多计算 3 项增益，合并为一次伤害。 |  |
| [4.2](combat-v6-youdu-mobile-migration-plan.md#L97)  | [连判](../packages/game-content/src/sects/data/youdu-paths.json#L334) | 3 级拘灵术的死亡禁锢传染概率为 40%。 |  |
| [4.3](combat-v6-youdu-mobile-migration-plan.md#L97)  | [神隐](../packages/game-content/src/sects/data/youdu-paths.json#L344) | 主动施放幽影遁时，有 25% 概率延长 1 回合。 |  |
| [5.1](combat-v6-youdu-mobile-migration-plan.md#L98)  | [净域](../packages/game-content/src/sects/data/youdu-paths.json#L354) | 涤魂诀的目标上限增加 1 名，新增目标优先选择速度较高的敌人。 |  |
| [5.2](combat-v6-youdu-mobile-migration-plan.md#L98)  | [审罪](../packages/game-content/src/sects/data/youdu-paths.json#L368) | 拘灵术直接击倒首目标并成功禁锢时，返还 20 点战意。 |  |
| [5.3](combat-v6-youdu-mobile-migration-plan.md#L98)  | [引灯](../packages/game-content/src/sects/data/youdu-paths.json#L378) | 消耗法力为存活队友施加幽影遁后，为其回复幽影遁等级 150% 的气血，向下取整。 |  |
| [6.1](combat-v6-youdu-mobile-migration-plan.md#L99)  | [虚无](../packages/game-content/src/sects/data/youdu-paths.json#L388) | 获得皆空的叠层能力。涤魂诀施放前每有 1 层，便有 3% 概率为首目标施加 3 回合死亡禁锢，概率最多 15%。 |  |
| [6.2](combat-v6-youdu-mobile-migration-plan.md#L99)  | [追判](../packages/game-content/src/sects/data/youdu-paths.json#L398) | 拘灵术直接命中施放前已带有摄魂的首目标时，伤害提高 15%。 |  |
| [6.3](combat-v6-youdu-mobile-migration-plan.md#L99)  | [渡厄](../packages/game-content/src/sects/data/youdu-paths.json#L408) | 魂契共鸣的复活回复量提高至目标最大气血的 60%，向下取整，目标每级最多回复 45 点。 |  |
| [7.1](combat-v6-youdu-mobile-migration-plan.md#L100) 自动 | [神游](../packages/game-content/src/sects/data/youdu-paths.json#L418) | 速度提高 25 点。 |  |
| [7.2](combat-v6-youdu-mobile-migration-plan.md#L100) 终点 | [魂契共鸣](../packages/game-content/src/sects/data/youdu-paths.json#L433) | 习得神通「魂契共鸣」。 |  |
| [7.3](combat-v6-youdu-mobile-migration-plan.md#L100) 自动 | [镇魂](../packages/game-content/src/sects/data/youdu-paths.json#L443) | 封抗提高 30 点。 |  |

### 蚀魂摧形

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-youdu-mobile-migration-plan.md#L110)  | [毒息](../packages/game-content/src/sects/data/youdu-paths.json#L468) | 销魂蚀骨的初伤基准提高该技能等级的 40%，向下取整，上限为该技能每级 15 点。群疗按提高后的基准计算。 |  |
| [1.2](combat-v6-youdu-mobile-migration-plan.md#L110)  | [制脉](../packages/game-content/src/sects/data/youdu-paths.json#L478) | 主动摄魂消耗减少 15 法力，终值最低 25。 |  |
| [1.3](combat-v6-youdu-mobile-migration-plan.md#L110)  | [擎苍](../packages/game-content/src/sects/data/youdu-paths.json#L492) | 物攻 +25、最大气血 +60。 |  |
| [2.1](combat-v6-youdu-mobile-migration-plan.md#L111)  | [蚀络](../packages/game-content/src/sects/data/youdu-paths.json#L511) | 自身施加的魂毒使目标受到的气血治疗降低 10%，同类效果最多生效一份。 |  |
| [2.2](combat-v6-youdu-mobile-migration-plan.md#L111)  | [黄泉](../packages/game-content/src/sects/data/youdu-paths.json#L521) | 自身受到带幽都魂毒的敌人主动直接伤害时，结果减 3%，每段独立。 |  |
| [2.3](combat-v6-youdu-mobile-migration-plan.md#L111)  | [睚眦](../packages/game-content/src/sects/data/youdu-paths.json#L531) | 主动直接物理攻击命中首个未中魂毒的敌人后，有 20% 概率为其施加 2 回合魂毒。每次行动判定一次。 |  |
| [3.1](combat-v6-youdu-mobile-migration-plan.md#L112)  | [轮回](../packages/game-content/src/sects/data/youdu-paths.json#L541) | 销魂蚀骨成功给首目标施加魂毒后，有 25% 概率将同样的魂毒传给另一名未中魂毒的存活可见敌人，优先当前气血最高者。 |  |
| [3.2](combat-v6-youdu-mobile-migration-plan.md#L112)  | [回流](../packages/game-content/src/sects/data/youdu-paths.json#L551) | 销魂蚀骨的群疗以施放前判定，对气血不足 40% 的友方人物治疗结果 +15%。 |  |
| [3.3](combat-v6-youdu-mobile-migration-plan.md#L112)  | [破绽](../packages/game-content/src/sects/data/youdu-paths.json#L561) | 对带摄魂的敌人，自己的主动直接物理伤害结果 +6%。 |  |
| [4.1](combat-v6-youdu-mobile-migration-plan.md#L113)  | [蚀灵](../packages/game-content/src/sects/data/youdu-paths.json#L571) | 自身施加的魂毒每次额外扣除相当于销魂蚀骨等级 25% 的法力，向下取整。 |  |
| [4.2](combat-v6-youdu-mobile-migration-plan.md#L113)  | [广轮](../packages/game-content/src/sects/data/youdu-paths.json#L581) | 主动施放摄魂时，降防延长 1 回合。 |  |
| [4.3](combat-v6-youdu-mobile-migration-plan.md#L113)  | [灵幡](../packages/game-content/src/sects/data/youdu-paths.json#L591) | 裂魂咒改为物理攻击，最多攻击 3 名敌人。修士施放并命中时，给首目标附加摄魂。每名目标消耗 35 点法力。 |  |
| [5.1](combat-v6-youdu-mobile-migration-plan.md#L114)  | [续命](../packages/game-content/src/sects/data/youdu-paths.json#L617) | 主动销魂蚀骨的正常群疗使至少两名人物各恢复大于 0 的实际气血时，施法者回 8 战意，每回合最多一次。 |  |
| [5.2](combat-v6-youdu-mobile-migration-plan.md#L114)  | [勾魂](../packages/game-content/src/sects/data/youdu-paths.json#L627) | 拘灵术命中出手前已中魂毒的首目标时，本段伤害结果 +15%。 |  |
| [5.3](combat-v6-youdu-mobile-migration-plan.md#L114)  | [夜锋](../packages/game-content/src/sects/data/youdu-paths.json#L637) | 幽影遁期间，主动直接物理伤害提高 6%。 |  |
| [6.1](combat-v6-youdu-mobile-migration-plan.md#L115)  | [索命](../packages/game-content/src/sects/data/youdu-paths.json#L647) | 对已有自己魂毒的首目标施放销魂蚀骨时，立即结算 1 次现有魂毒，再尝试刷新。每回合最多提前结算一次，计入该魂毒本回合的结算次数。 |  |
| [6.2](combat-v6-youdu-mobile-migration-plan.md#L115)  | [返血](../packages/game-content/src/sects/data/youdu-paths.json#L657) | 舍命渡魂成功后，若自身气血低于 35%，获得相当于自身最大气血 8% 的护盾，持续至本回合末。 |  |
| [6.3](combat-v6-youdu-mobile-migration-plan.md#L115)  | [断魄](../packages/game-content/src/sects/data/youdu-paths.json#L667) | 主动直接物理攻击命中已带有自己魂毒且仍存活的首目标时，额外造成角色等级 140% 的固定伤害，向下取整。每回合最多一次。 |  |
| [7.1](combat-v6-youdu-mobile-migration-plan.md#L116) 自动 | [洞隙](../packages/game-content/src/sects/data/youdu-paths.json#L677) | 物攻提高 25 点。 |  |
| [7.2](combat-v6-youdu-mobile-migration-plan.md#L116) 终点 | [舍命渡魂](../packages/game-content/src/sects/data/youdu-paths.json#L692) | 习得神通「舍命渡魂」。 | 已更正说明。 |
| [7.3](combat-v6-youdu-mobile-migration-plan.md#L116) 自动 | [养魄](../packages/game-content/src/sects/data/youdu-paths.json#L702) | 治疗强度提高 25 点。 |  |

## 无相 · 小雷音

[方案与资料出处](combat-v6-wuxiang-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/wuxiang-combat.json)

### 佛心济世

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-wuxiang-mobile-migration-plan.md#L99)  | [独尊](../packages/game-content/src/sects/data/wuxiang-paths.json#L282) | 封抗 +10 |  |
| [1.2](combat-v6-wuxiang-mobile-migration-plan.md#L99)  | [佛象](../packages/game-content/src/sects/data/wuxiang-paths.json#L296) | 法攻 +3% |  |
| [1.3](combat-v6-wuxiang-mobile-migration-plan.md#L99)  | [无涯](../packages/game-content/src/sects/data/wuxiang-paths.json#L310) | 开战获得 1 枚寂念。 |  |
| [2.1](combat-v6-wuxiang-mobile-migration-plan.md#L100)  | [金身](../packages/game-content/src/sects/data/wuxiang-paths.json#L320) | 出手前有烈念，斩业火和一念成佛的法术伤害结果提高 5% |  |
| [2.2](combat-v6-wuxiang-mobile-migration-plan.md#L100)  | [恣意](../packages/game-content/src/sects/data/wuxiang-paths.json#L330) | 每持有 1 枚心念，法攻提高角色等级的 20%。 |  |
| [2.3](combat-v6-wuxiang-mobile-migration-plan.md#L100)  | [定息](../packages/game-content/src/sects/data/wuxiang-paths.json#L340) | 法防提高 5% |  |
| [3.1](combat-v6-wuxiang-mobile-migration-plan.md#L101)  | [护念](../packages/game-content/src/sects/data/wuxiang-paths.json#L354) | 佛心度厄的盾量额外增加角色等级的 80%，向下取整。 |  |
| [3.2](combat-v6-wuxiang-mobile-migration-plan.md#L101)  | [机锋](../packages/game-content/src/sects/data/wuxiang-paths.json#L364) | 敌人受到斩业火或一念成佛的伤害时，获得的受击战意减至原值的 80%，向下取整。 |  |
| [3.3](combat-v6-wuxiang-mobile-migration-plan.md#L101)  | [气定](../packages/game-content/src/sects/data/wuxiang-paths.json#L374) | 一念成佛每消耗 1 枚寂念，额外忽视每个目标 3% 法防 |  |
| [4.1](combat-v6-wuxiang-mobile-migration-plan.md#L102)  | [持戒](../packages/game-content/src/sects/data/wuxiang-paths.json#L384) | 佛心度厄每枚寂念提供 6% 物理减伤，上限 18%。 |  |
| [4.2](combat-v6-wuxiang-mobile-migration-plan.md#L102)  | [戒印](../packages/game-content/src/sects/data/wuxiang-paths.json#L394) | 斩业火、一念成佛击败后加一层。每回合至多 1 层，每层为自身主动直接法术额外忽视 2% 法防，最多 5 层，倒地清除。新层从下一次动作生效 |  |
| [4.3](combat-v6-wuxiang-mobile-migration-plan.md#L102)  | [归念](../packages/game-content/src/sects/data/wuxiang-paths.json#L404) | 斩业火直接击败敌人时，有 50% 概率补回 1 枚寂念。每回合最多判一次，心念有空位时生效 |  |
| [5.1](combat-v6-wuxiang-mobile-migration-plan.md#L103)  | [照业](../packages/game-content/src/sects/data/wuxiang-paths.json#L414) | 佛心度厄给施法时气血低于 40% 的其他人物加盾时，盾量再提高 10%，最后取整 |  |
| [5.2](combat-v6-wuxiang-mobile-migration-plan.md#L103)  | [宝相](../packages/game-content/src/sects/data/wuxiang-paths.json#L424) | 一念成佛同时锁定至少 5 个可攻击目标时，额外忽视这些目标 6% 法防 |  |
| [5.3](combat-v6-wuxiang-mobile-migration-plan.md#L103)  | [明镜](../packages/game-content/src/sects/data/wuxiang-paths.json#L434) | 魔临无间逐枚抽到寂念的概率设为 60% |  |
| [6.1](combat-v6-wuxiang-mobile-migration-plan.md#L104)  | [无相护世](../packages/game-content/src/sects/data/wuxiang-paths.json#L444) | 有效佛心度厄在身时，承受的直接固定伤害结果 -5%，先减伤后扣盾 |  |
| [6.2](combat-v6-wuxiang-mobile-migration-plan.md#L104)  | [续藏](../packages/game-content/src/sects/data/wuxiang-paths.json#L454) | 开藏期间，斩业火或一念成佛直接击败敌人时，有 15% 概率延长开藏 1 回合。每回合最多判一次，剩余最多 7 回合 |  |
| [6.3](combat-v6-wuxiang-mobile-migration-plan.md#L104)  | [双照](../packages/game-content/src/sects/data/wuxiang-paths.json#L464) | 施放佛心度厄时同时持有寂念和烈念，物理与法术减伤各加 2%，受各自上限限制。 |  |
| [7.1](combat-v6-wuxiang-mobile-migration-plan.md#L105) 自动 | [圆满](../packages/game-content/src/sects/data/wuxiang-paths.json#L474) | 法攻 +30 |  |
| [7.2](combat-v6-wuxiang-mobile-migration-plan.md#L105) 终点 | [业焰焚心](../packages/game-content/src/sects/data/wuxiang-paths.json#L489) | 斩业火有 30% 概率多蓄 1 枚寂念。一念成佛有 50% 概率给首目标留下 4 回合火纹 |  |
| [7.3](combat-v6-wuxiang-mobile-migration-plan.md#L105) 自动 | [贯通](../packages/game-content/src/sects/data/wuxiang-paths.json#L499) | 封抗 +10 |  |

### 魔心修罗

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-wuxiang-mobile-migration-plan.md#L111)  | [魔影](../packages/game-content/src/sects/data/wuxiang-paths.json#L528) | 速度 +3% |  |
| [1.2](combat-v6-wuxiang-mobile-migration-plan.md#L111)  | [神闲](../packages/game-content/src/sects/data/wuxiang-paths.json#L542) | 法攻 +3% |  |
| [1.3](combat-v6-wuxiang-mobile-migration-plan.md#L111)  | [无极](../packages/game-content/src/sects/data/wuxiang-paths.json#L556) | 开战获得 1 枚烈念。 |  |
| [2.1](combat-v6-wuxiang-mobile-migration-plan.md#L112)  | [摄寒](../packages/game-content/src/sects/data/wuxiang-paths.json#L566) | 迷心障和一劫为魔的冰封基础概率加 2%，受基础概率上限限制。 |  |
| [2.2](combat-v6-wuxiang-mobile-migration-plan.md#L112)  | [恣意](../packages/game-content/src/sects/data/wuxiang-paths.json#L576) | 每持有 1 枚心念，法攻提高角色等级的 20%。 |  |
| [2.3](combat-v6-wuxiang-mobile-migration-plan.md#L112)  | [魔性](../packages/game-content/src/sects/data/wuxiang-paths.json#L586) | 出手前有寂念，迷心障和一劫为魔额外忽视 5% 法防 |  |
| [3.1](combat-v6-wuxiang-mobile-migration-plan.md#L113)  | [无计](../packages/game-content/src/sects/data/wuxiang-paths.json#L596) | 冻结速度高于自己的目标时，初始冰层提高 40%，向下取整 |  |
| [3.2](combat-v6-wuxiang-mobile-migration-plan.md#L113)  | [欺天](../packages/game-content/src/sects/data/wuxiang-paths.json#L606) | 迷心障和一劫为魔攻击速度高于自己的首目标时，对其造成的伤害提高 10% |  |
| [3.3](combat-v6-wuxiang-mobile-migration-plan.md#L113)  | [金刚](../packages/game-content/src/sects/data/wuxiang-paths.json#L616) | 物防 +5% |  |
| [4.1](combat-v6-wuxiang-mobile-migration-plan.md#L114)  | [强能](../packages/game-content/src/sects/data/wuxiang-paths.json#L630) | 一劫为魔消耗烈念后获得 1 层强能，下一次行动起生效。每层使冰封基础概率加 2%，受概率上限限制。每回合最多获得 1 层，上限 5 层，倒地清空。 |  |
| [4.2](combat-v6-wuxiang-mobile-migration-plan.md#L114)  | [逐影](../packages/game-content/src/sects/data/wuxiang-paths.json#L640) | 一劫为魔直接击败原主目标后，50% 概率填回 1 烈念，每回合至多判一次 |  |
| [4.3](combat-v6-wuxiang-mobile-migration-plan.md#L114)  | [守藏](../packages/game-content/src/sects/data/wuxiang-paths.json#L650) | 佛心度厄每枚烈念提供 6% 法术减伤，上限 18%。 |  |
| [5.1](combat-v6-wuxiang-mobile-migration-plan.md#L115)  | [魔障](../packages/game-content/src/sects/data/wuxiang-paths.json#L660) | 本人一劫为魔施加的冰被直接攻击打破，且本人存活、池有空位时，40% 概率填 1 烈念，每回合至多判一次 |  |
| [5.2](combat-v6-wuxiang-mobile-migration-plan.md#L115)  | [神劲](../packages/game-content/src/sects/data/wuxiang-paths.json#L670) | 一劫为魔每消耗 1 枚烈念，每段有效命中额外造成角色等级 15% 的法术伤害，向下取整。 |  |
| [5.3](combat-v6-wuxiang-mobile-migration-plan.md#L115)  | [叩深](../packages/game-content/src/sects/data/wuxiang-paths.json#L680) | 魔临无间逐枚抽到烈念的概率设为 60% |  |
| [6.1](combat-v6-wuxiang-mobile-migration-plan.md#L116)  | [坚冰](../packages/game-content/src/sects/data/wuxiang-paths.json#L690) | 迷心障或一劫为魔有至少 4 段有效命中并成功冰封时，初始冰层额外增加角色等级的 150%，向下取整。 |  |
| [6.2](combat-v6-wuxiang-mobile-migration-plan.md#L116)  | [连势](../packages/game-content/src/sects/data/wuxiang-paths.json#L700) | 开藏期间一劫为魔直接击败原主目标时延续开藏 1 回合，每回合一次，按当前回合计剩余最多 7 |  |
| [6.3](combat-v6-wuxiang-mobile-migration-plan.md#L116)  | [逆念](../packages/game-content/src/sects/data/wuxiang-paths.json#L710) | 开藏期间，心念有空位时，迷心障额外蓄念的概率加 5%。 |  |
| [7.1](combat-v6-wuxiang-mobile-migration-plan.md#L117) 自动 | [圆满](../packages/game-content/src/sects/data/wuxiang-paths.json#L720) | 法攻 +30 |  |
| [7.2](combat-v6-wuxiang-mobile-migration-plan.md#L117) 终点 | [暗影迷心](../packages/game-content/src/sects/data/wuxiang-paths.json#L735) | 迷心障有 30% 概率多蓄 1 枚烈念。自己施加的冰层被直接攻击打碎且目标仍存活时，有 20% 概率对其追击一次迷心障 |  |
| [7.3](combat-v6-wuxiang-mobile-migration-plan.md#L117) 自动 | [贯通](../packages/game-content/src/sects/data/wuxiang-paths.json#L745) | 封抗 +10 |  |

## 白鹭 · 方寸山

[方案与资料出处](combat-v6-bailu-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/bailu-combat.json)

### 正言执律

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-bailu-mobile-migration-plan.md#L113)  | [灵山](../packages/game-content/src/sects/data/bailu-paths.json#L518) | 气血高于 50%时受到的直接物理伤害减8%，气血低于 50%时受到的直接法术伤害减8%。 |  |
| [1.2](combat-v6-bailu-mobile-migration-plan.md#L113)  | [朝晖](../packages/game-content/src/sects/data/bailu-paths.json#L528) | 速度为全场修士最高时，主动单体封印对修士的命中率加 3%，对其他单位加 2%。 |  |
| [1.3](combat-v6-bailu-mobile-migration-plan.md#L113)  | [顽石](../packages/game-content/src/sects/data/bailu-paths.json#L538) | 受封时临时获得角色等级60%的物理防御。 |  |
| [2.1](combat-v6-bailu-mobile-migration-plan.md#L114)  | [飞鸟](../packages/game-content/src/sects/data/bailu-paths.json#L548) | 提高角色等级20%的速度，轮末20%概率解除自身一项封印。 |  |
| [2.2](combat-v6-bailu-mobile-migration-plan.md#L114)  | [幻月](../packages/game-content/src/sects/data/bailu-paths.json#L566) | 主动单体封印命中后获得 1 层幻月，每层封印命中率加 2%。每回合最多 1 层，上限 5 层。 |  |
| [2.3](combat-v6-bailu-mobile-migration-plan.md#L114)  | [轻影](../packages/game-content/src/sects/data/bailu-paths.json#L576) | 受到封印后获得 1 层轻影，每层被封概率减 3%。每回合最多 1 层，上限 5 层。 |  |
| [3.1](combat-v6-bailu-mobile-migration-plan.md#L115)  | [寒蝉](../packages/game-content/src/sects/data/bailu-paths.json#L586) | 自己施加的失念让目标被封概率加 5%。 |  |
| [3.2](combat-v6-bailu-mobile-migration-plan.md#L115)  | [追思](../packages/game-content/src/sects/data/bailu-paths.json#L596) | 主动施放原价至少135战意的器诀后恢复10战意，每轮一次。 |  |
| [3.3](combat-v6-bailu-mobile-migration-plan.md#L115)  | [鼎峰](../packages/game-content/src/sects/data/bailu-paths.json#L606) | 开战时为己方唯一白鹿修士时，主动失魂命中率加 3%，自身被封概率减 3%。 |  |
| [4.1](combat-v6-bailu-mobile-migration-plan.md#L116)  | [回生](../packages/game-content/src/sects/data/bailu-paths.json#L616) | 轮末20%概率复活并恢复20%气血，每场一次。全场修士一速时为35%概率、35%气血，每场最多两次。 |  |
| [4.2](combat-v6-bailu-mobile-migration-plan.md#L116)  | [虚幻](../packages/game-content/src/sects/data/bailu-paths.json#L626) | 未处于护身时，单次直接物理或法术伤害超过最大气血的 30% 时，有 20% 概率获得 5 回合护身。每回合判定一次。 |  |
| [4.3](combat-v6-bailu-mobile-migration-plan.md#L116)  | [辟邪](../packages/game-content/src/sects/data/bailu-paths.json#L636) | 主动失魂命中后恢复5战意，每轮一次。 |  |
| [5.1](combat-v6-bailu-mobile-migration-plan.md#L117)  | [明理](../packages/game-content/src/sects/data/bailu-paths.json#L646) | 提高角色等级30%的法术防御。 |  |
| [5.2](combat-v6-bailu-mobile-migration-plan.md#L117)  | [静观](../packages/game-content/src/sects/data/bailu-paths.json#L661) | 处于护身状态时，未被护身挡下的直接法术伤害降低 10%。 | 已更正说明。 |
| [5.3](combat-v6-bailu-mobile-migration-plan.md#L117)  | [持正](../packages/game-content/src/sects/data/bailu-paths.json#L671) | 失念使自身封印命中提高的时间延长至6回合。 |  |
| [6.1](combat-v6-bailu-mobile-migration-plan.md#L118)  | [清规](../packages/game-content/src/sects/data/bailu-paths.json#L681) | 提高角色等级25%的抵抗封印。 |  |
| [6.2](combat-v6-bailu-mobile-migration-plan.md#L118)  | [审言](../packages/game-content/src/sects/data/bailu-paths.json#L696) | 主动单封掷骰失败时，15%概率给目标附加失念。 |  |
| [6.3](combat-v6-bailu-mobile-migration-plan.md#L118)  | [定言](../packages/game-content/src/sects/data/bailu-paths.json#L706) | 定身施放后的下一回合，封印命中率减 15%。 |  |
| [7.1](combat-v6-bailu-mobile-migration-plan.md#L119) 自动 | [立德](../packages/game-content/src/sects/data/bailu-paths.json#L716) | 最大气血增加角色等级的 200%。 |  |
| [7.2](combat-v6-bailu-mobile-migration-plan.md#L119) 终点 | [光风霁月](../packages/game-content/src/sects/data/bailu-paths.json#L732) | 习得神通「清心！」。 |  |
| [7.3](combat-v6-bailu-mobile-migration-plan.md#L119) 自动 | [修身](../packages/game-content/src/sects/data/bailu-paths.json#L742) | 提高角色等级25%的抵抗封印。 |  |

### 浩气文章

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-bailu-mobile-migration-plan.md#L127)  | [暝石](../packages/game-content/src/sects/data/bailu-paths.json#L768) | 提高角色等级30%的法术攻击。 |  |
| [1.2](combat-v6-bailu-mobile-migration-plan.md#L127)  | [明理](../packages/game-content/src/sects/data/bailu-paths.json#L783) | 提高角色等级30%的法术防御。 |  |
| [1.3](combat-v6-bailu-mobile-migration-plan.md#L127)  | [顽石](../packages/game-content/src/sects/data/bailu-paths.json#L798) | 受封时临时获得角色等级60%的物理防御。 |  |
| [2.1](combat-v6-bailu-mobile-migration-plan.md#L128)  | [惊雷](../packages/game-content/src/sects/data/bailu-paths.json#L808) | 诛邪最多攻击3名敌人，法术伤害结果提高15%。 |  |
| [2.2](combat-v6-bailu-mobile-migration-plan.md#L128)  | [引电](../packages/game-content/src/sects/data/bailu-paths.json#L818) | 诛邪首目标附加失魂的概率加 5%。 |  |
| [2.3](combat-v6-bailu-mobile-migration-plan.md#L128)  | [灵山](../packages/game-content/src/sects/data/bailu-paths.json#L828) | 气血高于 50%时受到的直接物理伤害减8%，气血低于 50%时受到的直接法术伤害减8%。 |  |
| [3.1](combat-v6-bailu-mobile-migration-plan.md#L129)  | [雷行](../packages/game-content/src/sects/data/bailu-paths.json#L838) | 主动诛邪叠加法术攻击，每层为角色等级的20%，每轮一次，最多5层。 |  |
| [3.2](combat-v6-bailu-mobile-migration-plan.md#L129)  | [雷霆](../packages/game-content/src/sects/data/bailu-paths.json#L848) | 主动单封后提高法术攻击，持续3回合。命中时获得该加成的 200%。 |  |
| [3.3](combat-v6-bailu-mobile-migration-plan.md#L129)  | [风翼](../packages/game-content/src/sects/data/bailu-paths.json#L858) | 主动失魂命中后追加一次法术伤害。 |  |
| [4.1](combat-v6-bailu-mobile-migration-plan.md#L130)  | [雷厉](../packages/game-content/src/sects/data/bailu-paths.json#L868) | 诛邪首目标被失魂后，30%概率追施一次诛邪，伤害和封印触发率减半。 |  |
| [4.2](combat-v6-bailu-mobile-migration-plan.md#L130)  | [震雷](../packages/game-content/src/sects/data/bailu-paths.json#L878) | 诛邪令首目标损失超过其最大气血 20% 的气血时，失魂概率加 10%。 |  |
| [4.3](combat-v6-bailu-mobile-migration-plan.md#L130)  | [迅笔](../packages/game-content/src/sects/data/bailu-paths.json#L888) | 提高角色等级20%的速度。 |  |
| [5.1](combat-v6-bailu-mobile-migration-plan.md#L131)  | [伏邪](../packages/game-content/src/sects/data/bailu-paths.json#L903) | 诛邪对灵魂体和高级灵魂体的伤害结果提高20%。 |  |
| [5.2](combat-v6-bailu-mobile-migration-plan.md#L131)  | [灵慧](../packages/game-content/src/sects/data/bailu-paths.json#L913) | 诛邪法术暴击率加 3%。 |  |
| [5.3](combat-v6-bailu-mobile-migration-plan.md#L131)  | [虚幻](../packages/game-content/src/sects/data/bailu-paths.json#L923) | 处于护身状态时，未被护身挡下的直接法术伤害降低 10%。 | 已更正说明。 |
| [6.1](combat-v6-bailu-mobile-migration-plan.md#L132)  | [凝雷](../packages/game-content/src/sects/data/bailu-paths.json#L933) | 提高角色等级25%的法术攻击。 |  |
| [6.2](combat-v6-bailu-mobile-migration-plan.md#L132)  | [辟邪](../packages/game-content/src/sects/data/bailu-paths.json#L948) | 主动失魂命中后恢复5战意，每轮一次。 |  |
| [6.3](combat-v6-bailu-mobile-migration-plan.md#L132)  | [鼎峰](../packages/game-content/src/sects/data/bailu-paths.json#L958) | 开战时为己方唯一白鹿修士时，主动失魂命中率加 3%，自身被封概率减 3%。 |  |
| [7.1](combat-v6-bailu-mobile-migration-plan.md#L133) 自动 | [蓄文](../packages/game-content/src/sects/data/bailu-paths.json#L968) | 提高角色等级30%的法术攻击。 |  |
| [7.2](combat-v6-bailu-mobile-migration-plan.md#L133) 终点 | [运转乾坤](../packages/game-content/src/sects/data/bailu-paths.json#L984) | 诛邪首目标受击前气血高于 50% 时，法术伤害提高 30%。低于 50% 时，失魂概率按原概率的 130% 计算。 |  |
| [7.3](combat-v6-bailu-mobile-migration-plan.md#L133) 自动 | [砺意](../packages/game-content/src/sects/data/bailu-paths.json#L994) | 提高角色等级25%的封印命中。 |  |

## 大雷音 · 化生寺

[方案与资料出处](combat-v6-daleiyin-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/daleiyin-combat.json)

### 慈航普济

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-daleiyin-mobile-migration-plan.md#L95)  | [观创](../packages/game-content/src/sects/data/daleiyin-paths.json#L145) | 地涌金泉的主目标气血为 35% 或以下时，基础回复提高 15%。 |  |
| [1.2](combat-v6-daleiyin-mobile-migration-plan.md#L95)  | [蕴泉](../packages/game-content/src/sects/data/daleiyin-paths.json#L155) | 地涌金泉锁定至少3名目标时，所有目标基础回复提高6%。 |  |
| [1.3](combat-v6-daleiyin-mobile-migration-plan.md#L95)  | [省念](../packages/game-content/src/sects/data/daleiyin-paths.json#L165) | 地涌金泉消耗 35 点法力，每治疗一名目标再消耗 19 点。 |  |
| [2.1](combat-v6-daleiyin-mobile-migration-plan.md#L96)  | [护羸](../packages/game-content/src/sects/data/daleiyin-paths.json#L179) | 三世往生的基础复活气血比例增加5%。 |  |
| [2.2](combat-v6-daleiyin-mobile-migration-plan.md#L96)  | [澄明](../packages/game-content/src/sects/data/daleiyin-paths.json#L189) | 治疗强度提高18点。 |  |
| [2.3](combat-v6-daleiyin-mobile-migration-plan.md#L96)  | [暖脉](../packages/game-content/src/sects/data/daleiyin-paths.json#L203) | 地涌金泉对灵兽的基础回复提高15%。 |  |
| [3.1](combat-v6-daleiyin-mobile-migration-plan.md#L97)  | [同沐](../packages/game-content/src/sects/data/daleiyin-paths.json#L213) | 地涌金泉的目标上限增加 1 名。 |  |
| [3.2](combat-v6-daleiyin-mobile-migration-plan.md#L97)  | [止渴](../packages/game-content/src/sects/data/daleiyin-paths.json#L227) | 地涌金泉实际回复至少3名人物后返还12点法力，每回合一次。 |  |
| [3.3](combat-v6-daleiyin-mobile-migration-plan.md#L97)  | [留灯](../packages/game-content/src/sects/data/daleiyin-paths.json#L237) | 三世往生的法力费用降至80。 |  |
| [4.1](combat-v6-daleiyin-mobile-migration-plan.md#L98)  | [济急](../packages/game-content/src/sects/data/daleiyin-paths.json#L251) | 地涌金泉治疗后，主目标气血为 35% 或以下时，追加心法等级 60% 的基础回复。 |  |
| [4.2](combat-v6-daleiyin-mobile-migration-plan.md#L98)  | [照骨](../packages/game-content/src/sects/data/daleiyin-paths.json#L261) | 返本归源成功后，解除目标的一项普通减益。 |  |
| [4.3](combat-v6-daleiyin-mobile-migration-plan.md#L98)  | [安座](../packages/game-content/src/sects/data/daleiyin-paths.json#L271) | 二十诸天造成的气血损失减半，向下取整。 |  |
| [5.1](combat-v6-daleiyin-mobile-migration-plan.md#L99)  | [归流](../packages/game-content/src/sects/data/daleiyin-paths.json#L281) | 天降莲花的基础回复提高 10%。 |  |
| [5.2](combat-v6-daleiyin-mobile-migration-plan.md#L99)  | [摄息](../packages/game-content/src/sects/data/daleiyin-paths.json#L291) | 天降莲花的法力费用降至165。 |  |
| [5.3](combat-v6-daleiyin-mobile-migration-plan.md#L99)  | [应钟](../packages/game-content/src/sects/data/daleiyin-paths.json#L305) | 天降莲花使至少 4 名单位恢复气血时，冷却缩短至 7 回合。 |  |
| [6.1](combat-v6-daleiyin-mobile-migration-plan.md#L100)  | [照生](../packages/game-content/src/sects/data/daleiyin-paths.json#L315) | 地涌金泉仅锁定1～2名目标时，基础回复提高12%。 |  |
| [6.2](combat-v6-daleiyin-mobile-migration-plan.md#L100)  | [延灯](../packages/game-content/src/sects/data/daleiyin-paths.json#L325) | 被三世往生复活的队友在本回合首次受到敌方主动直接伤害、损失气血后仍存活时，回复心法等级 150% 的气血。 |  |
| [6.3](combat-v6-daleiyin-mobile-migration-plan.md#L100)  | [回澜](../packages/game-content/src/sects/data/daleiyin-paths.json#L335) | 天降莲花为自己实回气血后返还10点法力。 |  |
| [7.1](combat-v6-daleiyin-mobile-migration-plan.md#L101) 自动 | [清愿](../packages/game-content/src/sects/data/daleiyin-paths.json#L345) | 最大气血提高120点。 |  |
| [7.2](combat-v6-daleiyin-mobile-migration-plan.md#L101) 终点 | [天降莲花](../packages/game-content/src/sects/data/daleiyin-paths.json#L360) | 莲花自天而落，回复所有气血尚可补足的存活友方。按自身最大气血20%计算，受目标等级上限影响，灵兽获得75%的回复。冷却8回合。 |  |
| [7.3](combat-v6-daleiyin-mobile-migration-plan.md#L101) 自动 | [续愿](../packages/game-content/src/sects/data/daleiyin-paths.json#L370) | 治疗强度提高24点。 |  |

### 金刚承厄

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-daleiyin-mobile-migration-plan.md#L107)  | [铭身](../packages/game-content/src/sects/data/daleiyin-paths.json#L393) | 人物对战时，如来印额外提高首目标10%、其他目标5%的入战物防。 |  |
| [1.2](combat-v6-daleiyin-mobile-migration-plan.md#L107)  | [持戒](../packages/game-content/src/sects/data/daleiyin-paths.json#L403) | 物理防御提高30点。 |  |
| [1.3](combat-v6-daleiyin-mobile-migration-plan.md#L107)  | [轻仪](../packages/game-content/src/sects/data/daleiyin-paths.json#L417) | 如来印消耗 28 点法力，每保护一名目标再消耗 18 点。 |  |
| [2.1](combat-v6-daleiyin-mobile-migration-plan.md#L108)  | [共舟](../packages/game-content/src/sects/data/daleiyin-paths.json#L431) | 九龙驭风额外提供心法等级 20% 的速度。总加成最多为 12 点加受术者入战速度的 16%。 |  |
| [2.2](combat-v6-daleiyin-mobile-migration-plan.md#L108)  | [守戒](../packages/game-content/src/sects/data/daleiyin-paths.json#L441) | 抵抗封印提高12点。 |  |
| [2.3](combat-v6-daleiyin-mobile-migration-plan.md#L108)  | [钟定](../packages/game-content/src/sects/data/daleiyin-paths.json#L455) | 如来印首目标的持续时间延长至5回合。 |  |
| [3.1](combat-v6-daleiyin-mobile-migration-plan.md#L109)  | [扶正](../packages/game-content/src/sects/data/daleiyin-paths.json#L465) | 如来印成功施加或强化首目标人物的印记时，为其回复气血，基础值为心法等级的 70% 加治疗强度的 20%。 |  |
| [3.2](combat-v6-daleiyin-mobile-migration-plan.md#L109)  | [顿心](../packages/game-content/src/sects/data/daleiyin-paths.json#L475) | 二十诸天解除本轮普通封印时，有20%概率为目标抵挡下一次普通封印，持续至下一轮结束。 |  |
| [3.3](combat-v6-daleiyin-mobile-migration-plan.md#L109)  | [并力](../packages/game-content/src/sects/data/daleiyin-paths.json#L485) | 三世往生的分摊改为目标承受45%，施法者承受35%。 |  |
| [4.1](combat-v6-daleiyin-mobile-migration-plan.md#L110)  | [闻警](../packages/game-content/src/sects/data/daleiyin-paths.json#L495) | 寂灭雷音使首目标在本回合造成的直接物理伤害降低 12%。 |  |
| [4.2](combat-v6-daleiyin-mobile-migration-plan.md#L110)  | [迅渡](../packages/game-content/src/sects/data/daleiyin-paths.json#L505) | 九龙驭风的法力费用降至50。 |  |
| [4.3](combat-v6-daleiyin-mobile-migration-plan.md#L110)  | [宽律](../packages/game-content/src/sects/data/daleiyin-paths.json#L519) | 二十诸天可为存活的友方灵兽解除状态。 |  |
| [5.1](combat-v6-daleiyin-mobile-migration-plan.md#L111)  | [承露](../packages/game-content/src/sects/data/daleiyin-paths.json#L529) | 我入地狱每承接一项状态，额外为自身提供相当于地涌金泉单体基础量15%的回复。 |  |
| [5.2](combat-v6-daleiyin-mobile-migration-plan.md#L111)  | [依岸](../packages/game-content/src/sects/data/daleiyin-paths.json#L539) | 我入地狱的法力费用降至100。 |  |
| [5.3](combat-v6-daleiyin-mobile-migration-plan.md#L111)  | [断缚](../packages/game-content/src/sects/data/daleiyin-paths.json#L553) | 我入地狱承接普通门派封印后，冷却降至7回合。 |  |
| [6.1](combat-v6-daleiyin-mobile-migration-plan.md#L112)  | [守一](../packages/game-content/src/sects/data/daleiyin-paths.json#L563) | 本人携带自己施加的如来印时，受到敌方主动直接物理伤害的结果降低6%。 |  |
| [6.2](combat-v6-daleiyin-mobile-migration-plan.md#L112)  | [应戒](../packages/game-content/src/sects/data/daleiyin-paths.json#L573) | 我入地狱同时承接至少两项状态后，回12点战意。 |  |
| [6.3](combat-v6-daleiyin-mobile-migration-plan.md#L112)  | [照渡](../packages/game-content/src/sects/data/daleiyin-paths.json#L583) | 九龙驭风对拥有自己所施如来印的目标额外影响一次排速。 |  |
| [7.1](combat-v6-daleiyin-mobile-migration-plan.md#L113) 自动 | [坚律](../packages/game-content/src/sects/data/daleiyin-paths.json#L593) | 物理防御提高35点。 |  |
| [7.2](combat-v6-daleiyin-mobile-migration-plan.md#L113) 终点 | [我入地狱](../packages/game-content/src/sects/data/daleiyin-paths.json#L608) | 从另一名友方人物身上承接最多三项可迁移的负面，可对倒地队友使用。保留原来源、层数与剩余时长。冷却8回合。 |  |
| [7.3](combat-v6-daleiyin-mobile-migration-plan.md#L113) 自动 | [静坛](../packages/game-content/src/sects/data/daleiyin-paths.json#L618) | 抵抗封印提高12点。 |  |

## 万窍山 · 须弥海

[方案与资料出处](combat-v6-wanqiao-xumihai-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/wanqiao-combat.json)

### 天籁

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-wanqiao-xumihai-migration-plan.md#L122)  | [初鸣](../packages/game-content/src/sects/data/wanqiao-paths.json#L370) | 入战自带 3 点窍息 |  |
| [1.2](combat-v6-wanqiao-xumihai-migration-plan.md#L122)  | [谷潮](../packages/game-content/src/sects/data/wanqiao-paths.json#L380) | 己方只有自己一名在场且存活的万窍山修士时，万壑生潮伤害提高 3%。 |  |
| [1.3](combat-v6-wanqiao-xumihai-migration-plan.md#L122)  | [山壁](../packages/game-content/src/sects/data/wanqiao-paths.json#L390) | 物防提高角色等级的 40%，向下取整。 |  |
| [2.1](combat-v6-wanqiao-xumihai-migration-plan.md#L123)  | [开声](../packages/game-content/src/sects/data/wanqiao-paths.json#L405) | 万壑生潮主目标伤害结果 +6% |  |
| [2.2](combat-v6-wanqiao-xumihai-migration-plan.md#L123)  | [相答](../packages/game-content/src/sects/data/wanqiao-paths.json#L415) | 施放鲲翻沧海或鹏啸九霄后，下次万壑生潮伤害结果提高 15%。最多保留一次，倒地清除 |  |
| [2.3](combat-v6-wanqiao-xumihai-migration-plan.md#L123)  | [清守](../packages/game-content/src/sects/data/wanqiao-paths.json#L425) | 法防提高角色等级的 40%，向下取整。 |  |
| [3.1](combat-v6-wanqiao-xumihai-migration-plan.md#L124)  | [随风](../packages/game-content/src/sects/data/wanqiao-paths.json#L440) | 速度提高角色等级的 30%，向下取整。 |  |
| [3.2](combat-v6-wanqiao-xumihai-migration-plan.md#L124)  | [越涧](../packages/game-content/src/sects/data/wanqiao-paths.json#L455) | 飞流吟额外提高目标速度，数值为飞流吟等级的 30%，向下取整。若目标常驻速度低于你，你在本次飞流吟增益期间造成的宗门主动法术伤害提高 5%。 |  |
| [3.3](combat-v6-wanqiao-xumihai-migration-plan.md#L124)  | [和风](../packages/game-content/src/sects/data/wanqiao-paths.json#L465) | 朔风斩给双方的属性加成提高 10%。自身增益期间以宗门主动法术直接击倒敌人，有 30% 概率延长自身增益 1 回合。每回合判定一次，剩余时间最多 6 回合。 |  |
| [4.1](combat-v6-wanqiao-xumihai-migration-plan.md#L125)  | [百响](../packages/game-content/src/sects/data/wanqiao-paths.json#L475) | 万壑生潮直接击倒敌人后获得 1 层百响，每层提高角色等级 20% 的法攻，向下取整。每回合最多获得 1 层，上限 5 层，倒地清空。 |  |
| [4.2](combat-v6-wanqiao-xumihai-migration-plan.md#L125)  | [众声](../packages/game-content/src/sects/data/wanqiao-paths.json#L485) | 持有共潮生或飞流吟、朔风斩的自身增益时，宗门主动法术直接击倒敌人可获得 1 层众声。每层为后续宗门主动法术附加角色等级 30% 的伤害，向下取整。每回合最多获得 1 层，上限 5 层，倒地清空。 |  |
| [4.3](combat-v6-wanqiao-xumihai-migration-plan.md#L125)  | [山眼](../packages/game-content/src/sects/data/wanqiao-paths.json#L495) | 承受敌方灵兽的直接物理伤害结果 −4% |  |
| [5.1](combat-v6-wanqiao-xumihai-migration-plan.md#L126)  | [续和](../packages/game-content/src/sects/data/wanqiao-paths.json#L505) | 共潮生期间，鲲翻沧海和鹏啸九霄的法术暴击率加 10%。共潮生期间且窍息未满时，宗门主动法术直接击倒敌人有 80% 概率额外获得 1 点窍息，每回合判定一次。 | 已更正说明。 |
| [5.2](combat-v6-wanqiao-xumihai-migration-plan.md#L126)  | [潮势](../packages/game-content/src/sects/data/wanqiao-paths.json#L515) | 施放万壑生潮时，每点窍息使本次伤害提高 2%。回合末仍站立且窍息未满时获得 5 点战意。 |  |
| [5.3](combat-v6-wanqiao-xumihai-migration-plan.md#L126)  | [空谷蓄力](../packages/game-content/src/sects/data/wanqiao-paths.json#L525) | 共潮生提供相当于《一息绵长》等级 138% 的法攻，向下取整。 |  |
| [6.1](combat-v6-wanqiao-xumihai-migration-plan.md#L127)  | [潮止六声](../packages/game-content/src/sects/data/wanqiao-paths.json#L535) | 以 6 点窍息施放万壑生潮或裂云并直接击倒敌人时，本回合末窍息保留为 6 点。窍息未满时，宗门主动法术伤害提高 4%。 |  |
| [6.2](combat-v6-wanqiao-xumihai-migration-plan.md#L127)  | [高声相应](../packages/game-content/src/sects/data/wanqiao-paths.json#L545) | 习得共潮生后，鲲翻沧海或鹏啸九霄直接击倒首目标时，有 30% 概率获得 7 回合共潮生。 |  |
| [6.3](combat-v6-wanqiao-xumihai-migration-plan.md#L127)  | [余音护身](../packages/game-content/src/sects/data/wanqiao-paths.json#L555) | 每溢出 1 点窍息，回复角色等级 250% 的气血，向下取整。每回合最多计算 2 点溢出。 |  |
| [7.1](combat-v6-wanqiao-xumihai-migration-plan.md#L128) 自动 | [籁成](../packages/game-content/src/sects/data/wanqiao-paths.json#L565) | 法攻提高 40 点。 |  |
| [7.2](combat-v6-wanqiao-xumihai-migration-plan.md#L128) 终点 | [清音远度](../packages/game-content/src/sects/data/wanqiao-paths.json#L580) | 万壑生潮有 50% 概率增加第 5 名目标，窍息超过 3 点时概率为 75%。需要有可选的第 5 名敌人，并备足其法力费用。 |  |
| [7.3](combat-v6-wanqiao-xumihai-migration-plan.md#L128) 自动 | [天籁通明](../packages/game-content/src/sects/data/wanqiao-paths.json#L590) | 法攻提高 40 点。 |  |

### 入微

两侧奖励：解锁第七层生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-wanqiao-xumihai-migration-plan.md#L134)  | [初鸣](../packages/game-content/src/sects/data/wanqiao-paths.json#L619) | 入战自带 3 点窍息 |  |
| [1.2](combat-v6-wanqiao-xumihai-migration-plan.md#L134)  | [静海](../packages/game-content/src/sects/data/wanqiao-paths.json#L629) | 法防提高角色等级的 40%，向下取整。 |  |
| [1.3](combat-v6-wanqiao-xumihai-migration-plan.md#L134)  | [听潮](../packages/game-content/src/sects/data/wanqiao-paths.json#L644) | 施放宗门主动法术时，每点窍息临时提高角色等级 10% 的法攻，总量向下取整。鲲翻沧海和鹏啸九霄按消耗前的全部窍息计算。 |  |
| [2.1](combat-v6-wanqiao-xumihai-migration-plan.md#L135)  | [断弦](../packages/game-content/src/sects/data/wanqiao-paths.json#L654) | 裂云对敌方非人物单位的伤害提高 8%。裂云直接击倒敌人时，有 12% 概率额外获得 1 点窍息，每回合判定一次。 |  |
| [2.2](combat-v6-wanqiao-xumihai-migration-plan.md#L135)  | [细听](../packages/game-content/src/sects/data/wanqiao-paths.json#L664) | 裂云对敌方非人物单位的法术暴击率加 7%。 | 旧样本 6.8%，本作取整。 |
| [2.3](combat-v6-wanqiao-xumihai-migration-plan.md#L135)  | [涧回](../packages/game-content/src/sects/data/wanqiao-paths.json#L674) | 万壑生潮直接击败敌方时，有 10% 概率获得 3 回合共潮生。每次施放判定一次，需习得共潮生 |  |
| [3.1](combat-v6-wanqiao-xumihai-migration-plan.md#L136)  | [拍石](../packages/game-content/src/sects/data/wanqiao-paths.json#L684) | 法攻提高角色等级的 40%，向下取整。 |  |
| [3.2](combat-v6-wanqiao-xumihai-migration-plan.md#L136)  | [波息](../packages/game-content/src/sects/data/wanqiao-paths.json#L699) | 承受敌方灵兽的直接法术伤害结果 −4% |  |
| [3.3](combat-v6-wanqiao-xumihai-migration-plan.md#L136)  | [正音](../packages/game-content/src/sects/data/wanqiao-paths.json#L709) | 己方只有自己一名在场且存活的万窍山修士时，封抗提高角色等级的 35%，向下取整。 |  |
| [4.1](combat-v6-wanqiao-xumihai-migration-plan.md#L137)  | [浪震](../packages/game-content/src/sects/data/wanqiao-paths.json#L719) | 鲲翻沧海和鹏啸九霄的法术暴击率加 5%。溢伤打到其他敌人时，有 15% 概率使本次全部溢伤提高 30%，每次施放判定一次。 |  |
| [4.2](combat-v6-wanqiao-xumihai-migration-plan.md#L137)  | [撼声](../packages/game-content/src/sects/data/wanqiao-paths.json#L729) | 鲲翻沧海和鹏啸九霄的法术暴击率加 10%。 |  |
| [4.3](combat-v6-wanqiao-xumihai-migration-plan.md#L137)  | [和合](../packages/game-content/src/sects/data/wanqiao-paths.json#L739) | 共潮生期间，鲲翻沧海和鹏啸九霄的法术暴击率加 10%。共潮生期间且窍息未满时，宗门主动法术直接击倒敌人有 80% 概率额外获得 1 点窍息，每回合判定一次。 | 已更正说明。 |
| [5.1](combat-v6-wanqiao-xumihai-migration-plan.md#L138)  | [裂云余响](../packages/game-content/src/sects/data/wanqiao-paths.json#L749) | 裂云直接击倒敌人后，追击当前气血最低的可选敌人，伤害为原段的 40%。若追击也击倒目标，再追击一次，伤害为原段的 20%。 |  |
| [5.2](combat-v6-wanqiao-xumihai-migration-plan.md#L138)  | [舍血](../packages/game-content/src/sects/data/wanqiao-paths.json#L759) | 以血催潮最多消耗 50% 最大气血。进入聚声后的首次满窍息宗门主动法术，临时法攻提高实际耗血的 2.5%，向下取整。加成在使用或倒地后清除。 |  |
| [5.3](combat-v6-wanqiao-xumihai-migration-plan.md#L138)  | [息波](../packages/game-content/src/sects/data/wanqiao-paths.json#L769) | 每溢出 1 点窍息，回复角色等级 250% 的气血，向下取整。每回合最多计算 2 点溢出。 |  |
| [6.1](combat-v6-wanqiao-xumihai-migration-plan.md#L139)  | [积响](../packages/game-content/src/sects/data/wanqiao-paths.json#L779) | 裂云直接击倒敌人后获得 1 层积响，每层使宗门主动法术暴击率加 3%。每回合最多获得 1 层，上限 5 层，倒地清空。 |  |
| [6.2](combat-v6-wanqiao-xumihai-migration-plan.md#L139)  | [回潮](../packages/game-content/src/sects/data/wanqiao-paths.json#L789) | 施放鲲翻沧海或鹏啸九霄后获得 1 点窍息。习得共潮生后，直接击倒首目标时还有 30% 概率获得 7 回合共潮生。 |  |
| [6.3](combat-v6-wanqiao-xumihai-migration-plan.md#L139)  | [星声](../packages/game-content/src/sects/data/wanqiao-paths.json#L799) | 山谷回响每层附加角色等级 45% 的法术伤害，向下取整，最多 3 层。 |  |
| [7.1](combat-v6-wanqiao-xumihai-migration-plan.md#L140) 自动 | [声入](../packages/game-content/src/sects/data/wanqiao-paths.json#L809) | 最大气血提高 280 点。 |  |
| [7.2](combat-v6-wanqiao-xumihai-migration-plan.md#L140) 终点 | [一啸穿云](../packages/game-content/src/sects/data/wanqiao-paths.json#L824) | 鲲翻沧海和鹏啸九霄的溢伤提高 20%，施放后各有 20% 概率免调息。 |  |
| [7.3](combat-v6-wanqiao-xumihai-migration-plan.md#L140) 自动 | [入微无间](../packages/game-content/src/sects/data/wanqiao-paths.json#L834) | 最大气血提高 280 点。 |  |

## 广寒宫 · 月宫

[方案与资料出处](combat-v6-guanghan-yuegong-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/guanghan-combat.json)

### 皓月凌空

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L131)  | [凝光](../packages/game-content/src/sects/data/guanghan-paths.json#L634) | 增加人物等级 15% 的力量点数。 |  |
| [1.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L131)  | [夜明](../packages/game-content/src/sects/data/guanghan-paths.json#L645) | 月刃标记最多三层，自身对标记目标的增伤依次为 10%、15%、20%。 |  |
| [1.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L131)  | [裁云](../packages/game-content/src/sects/data/guanghan-paths.json#L655) | 增加人物等级 15% 的速度点数。 |  |
| [2.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L132)  | [踏影](../packages/game-content/src/sects/data/guanghan-paths.json#L666) | 月刃对出战灵兽的伤害结果提高 10%。 |  |
| [2.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L132)  | [踏影](../packages/game-content/src/sects/data/guanghan-paths.json#L676) | 月影摇光对有月刃标记者的伤害结果提高 10%。 |  |
| [2.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L132)  | [天璇](../packages/game-content/src/sects/data/guanghan-paths.json#L686) | 出战灵兽被击倒时，将自己留下的月刃标记转移给它的主人。 |  |
| [3.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L133)  | [月魁](../packages/game-content/src/sects/data/guanghan-paths.json#L696) | 己方只有一名广寒宫弟子时，月影摇光伤害结果提高 5%。 |  |
| [3.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L133)  | [夜明](../packages/game-content/src/sects/data/guanghan-paths.json#L706) | 自己标记的目标受到的物理和法术伤害结果提高 3%，同名效果不叠加。 |  |
| [3.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L133)  | [凝光](../packages/game-content/src/sects/data/guanghan-paths.json#L716) | 月影摇光对首目标的单次伤害超过其最大气血 40% 时，有 10% 概率对其施展月凝。 |  |
| [4.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L134)  | [盈缺](../packages/game-content/src/sects/data/guanghan-paths.json#L726) | 物理伤害结果提高 6%，受到的物理伤害结果提高 3%。 |  |
| [4.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L134)  | [盈缺](../packages/game-content/src/sects/data/guanghan-paths.json#L736) | 新月时月刃伤害结果提高 5%，其余月相月影摇光伤害结果提高 5%。 |  |
| [4.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L134)  | [望舒](../packages/game-content/src/sects/data/guanghan-paths.json#L746) | 满月时物理伤害结果提高 8%，月凝命中率降低 8 个百分点。 |  |
| [5.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L135)  | [天枢](../packages/game-content/src/sects/data/guanghan-paths.json#L756) | 物理神通击倒目标时增加人物等级 30% 的物攻。每回合最多叠一层，最多五层，倒地清空。 |  |
| [5.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L135)  | [星移](../packages/game-content/src/sects/data/guanghan-paths.json#L766) | 桂花醉期间物理伤害结果提高 5%。 |  |
| [5.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L135)  | [星移](../packages/game-content/src/sects/data/guanghan-paths.json#L776) | 月刃击倒目标时有 20% 概率获得桂花醉。 |  |
| [6.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L136)  | [月盈](../packages/game-content/src/sects/data/guanghan-paths.json#L786) | 满月时倒地，复起时有 40% 概率获得桂花醉。 |  |
| [6.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L136)  | [凌波曲](../packages/game-content/src/sects/data/guanghan-paths.json#L796) | 物理伤害结果提高 5%。每自然轮转一周，再提高 1 个百分点并增加 10% 法力消耗，最多五层。 |  |
| [6.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L136)  | [月盈](../packages/game-content/src/sects/data/guanghan-paths.json#L806) | 获得桂花醉时有 30% 概率额外持续一回合。 |  |
| [7.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L137) 自动 | [天璇](../packages/game-content/src/sects/data/guanghan-paths.json#L816) | 增加人物等级 40% 的法防。 |  |
| [7.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L137) 终点 | [沧海明月](../packages/game-content/src/sects/data/guanghan-paths.json#L832) | 月影摇光有 30% 概率额外攻击一人，满月时提高至 90%。与桂花醉独立判定。 |  |
| [7.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L137) 自动 | [玉衡](../packages/game-content/src/sects/data/guanghan-paths.json#L842) | 增加人物等级 40% 的物防。 |  |

### 偃月云霜

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L145)  | [裁云](../packages/game-content/src/sects/data/guanghan-paths.json#L867) | 增加人物等级 15% 的速度点数。 |  |
| [1.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L145)  | [月铭](../packages/game-content/src/sects/data/guanghan-paths.json#L878) | 场上没有冰冻目标时，月凝命中率提高 3 个百分点。 |  |
| [1.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L145)  | [夜明](../packages/game-content/src/sects/data/guanghan-paths.json#L888) | 月刃标记最多三层，自身对标记目标的增伤依次为 10%、15%、20%。 |  |
| [2.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L146)  | [月魁](../packages/game-content/src/sects/data/guanghan-paths.json#L898) | 己方仅一名广寒宫弟子时，抵抗封印提高 50 点。 |  |
| [2.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L146)  | [玄晖](../packages/game-content/src/sects/data/guanghan-paths.json#L908) | 月凝成功后命中率提高 1 个百分点，每回合最多叠一层，最多五层，倒地清空。 |  |
| [2.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L146)  | [夜明](../packages/game-content/src/sects/data/guanghan-paths.json#L918) | 自己标记的目标受到的物理和法术伤害结果提高 3%，同名效果不叠加。 |  |
| [3.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L147)  | [玉衡](../packages/game-content/src/sects/data/guanghan-paths.json#L928) | 新月步额外增加降速量 50% 的物防。 |  |
| [3.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L147)  | [望舒](../packages/game-content/src/sects/data/guanghan-paths.json#L938) | 新月时月凝命中率提高 8 个百分点，物理伤害结果降低 8%。 |  |
| [3.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L147)  | [月铭](../packages/game-content/src/sects/data/guanghan-paths.json#L948) | 回合开始时，自己冰冻的每个目标各有 40% 概率获得一层月刃标记。 |  |
| [4.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L148)  | [皓光](../packages/game-content/src/sects/data/guanghan-paths.json#L958) | 新月步期间受伤有 10% 概率冰冻攻击者。同一动作只判定一次。 |  |
| [4.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L148)  | [皓光](../packages/game-content/src/sects/data/guanghan-paths.json#L968) | 自己冰冻的目标在回合末失去 8 点战意。 |  |
| [4.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L148)  | [天璇](../packages/game-content/src/sects/data/guanghan-paths.json#L978) | 出战灵兽被击倒时，将自己留下的月刃标记转移给它的主人。 |  |
| [5.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L149)  | [月眉](../packages/game-content/src/sects/data/guanghan-paths.json#L988) | 新月步期间受到的伤害结果降低 5%。 |  |
| [5.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L149)  | [霜华](../packages/game-content/src/sects/data/guanghan-paths.json#L998) | 冰块额外封入自身当前速度 15% 的气血。 |  |
| [5.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L149)  | [霜华](../packages/game-content/src/sects/data/guanghan-paths.json#L1008) | 月凝命中后三回合内，每段物理伤害结算倍率后，额外附加人物等级点伤害。 |  |
| [6.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L150)  | [月眉](../packages/game-content/src/sects/data/guanghan-paths.json#L1018) | 复起时有 20% 概率回到新月并获得新月步。 |  |
| [6.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L150)  | [月魁](../packages/game-content/src/sects/data/guanghan-paths.json#L1028) | 己方只有一名广寒宫弟子时，月影摇光伤害结果提高 5%。 |  |
| [6.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L150)  | [望舒](../packages/game-content/src/sects/data/guanghan-paths.json#L1038) | 满月时物理伤害结果提高 8%，月凝命中率降低 8 个百分点。 |  |
| [7.1](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L151) 自动 | [天璇](../packages/game-content/src/sects/data/guanghan-paths.json#L1048) | 增加人物等级 40% 的法防。 |  |
| [7.2](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L151) 终点 | [敛月清辉](../packages/game-content/src/sects/data/guanghan-paths.json#L1064) | 己方门派冰冻命中率提高 4 个百分点。己方攻击破冰后，自己的下一次月凝命中率再提高 6 个百分点。 |  |
| [7.3](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L151) 自动 | [玉衡](../packages/game-content/src/sects/data/guanghan-paths.json#L1074) | 增加人物等级 40% 的物防。 |  |

## 九劫 · 龙宫

[方案与资料出处](combat-v6-jiujie-mobile-migration-plan.md) · [战斗包](../packages/game-content/src/sects/data/jiujie-combat.json)

### 霹雳真君

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-jiujie-mobile-migration-plan.md#L81)  | [霆震](../packages/game-content/src/sects/data/jiujie-paths.json#L1143) | 法攻提高人物等级的30%。五雷天罚本场首次命中每名目标时，法术伤害结果提高10%。 |  |
| [1.2](combat-v6-jiujie-mobile-migration-plan.md#L81)  | [护罡](../packages/game-content/src/sects/data/jiujie-paths.json#L1161) | 法防提高人物等级的30%。首目标有护盾时，对其造成的直接法术伤害结果提高20%。 |  |
| [1.3](combat-v6-jiujie-mobile-migration-plan.md#L81)  | [独御](../packages/game-content/src/sects/data/jiujie-paths.json#L1179) | 队伍仅有一名九劫弟子时，万钧雷狱伤害结果提高6%，抗封提高人物等级的50%。 |  |
| [2.1](combat-v6-jiujie-mobile-migration-plan.md#L82)  | [伏魔](../packages/game-content/src/sects/data/jiujie-paths.json#L1189) | 物防提高人物等级的30%。万钧雷狱击中非人物单位时，额外增加人物等级60%的法术伤害结果。 |  |
| [2.2](combat-v6-jiujie-mobile-migration-plan.md#L82)  | [聚雷](../packages/game-content/src/sects/data/jiujie-paths.json#L1207) | 万钧雷狱出手不足7目标时，伤害结果提高12%，队中每多一名九劫弟子减4个百分点。已有首目标降疗时，有10%概率多施加1层。 |  |
| [2.3](combat-v6-jiujie-mobile-migration-plan.md#L82)  | [雷枢](../packages/game-content/src/sects/data/jiujie-paths.json#L1217) | 法攻提高人物等级的30%。五雷天罚对出战灵兽的法术伤害结果提高20%。 |  |
| [3.1](combat-v6-jiujie-mobile-migration-plan.md#L83)  | [惊霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1235) | 五雷天罚的法术连击概率提高6个百分点。击败敌人时，有30%概率追击其他敌人。后续追击的伤害和触发概率逐次减半。 |  |
| [3.2](combat-v6-jiujie-mobile-migration-plan.md#L83)  | [叠威](../packages/game-content/src/sects/data/jiujie-paths.json#L1245) | 万钧雷狱击败敌人后，每层叠威提高法术连击概率3个百分点。每回合最多叠1层，最多5层，倒地清空。 |  |
| [3.3](combat-v6-jiujie-mobile-migration-plan.md#L83)  | [余韵](../packages/game-content/src/sects/data/jiujie-paths.json#L1255) | 五雷天罚击败敌人后，每层余韵使法攻提高人物等级的30%。每回合最多叠1层，最多5层，倒地清空。 |  |
| [4.1](combat-v6-jiujie-mobile-migration-plan.md#L84)  | [乘霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1265) | 引雷入体持续期间额外提高5%法术伤害结果。万钧雷狱击败首目标时，有15%概率获得引雷入体。 |  |
| [4.2](combat-v6-jiujie-mobile-migration-plan.md#L84)  | [赤殛](../packages/game-content/src/sects/data/jiujie-paths.json#L1275) | 万钧雷狱对气血低于30%或具有法术减伤效果的目标，分别提高10%伤害结果。 |  |
| [4.3](combat-v6-jiujie-mobile-migration-plan.md#L84)  | [清明](../packages/game-content/src/sects/data/jiujie-paths.json#L1285) | 澄心期间法攻和抗封各提高人物等级的30%。五雷天罚击败敌人时，有30%概率对本回合被封印的友方施展宁心诀。 |  |
| [5.1](combat-v6-jiujie-mobile-migration-plan.md#L85)  | [双霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1295) | 阴阳双霆每落下一道青霆，本次法术连击概率提高4个百分点。攻击非人物单位，再提高8个百分点。 |  |
| [5.2](combat-v6-jiujie-mobile-migration-plan.md#L85)  | [守真](../packages/game-content/src/sects/data/jiujie-paths.json#L1305) | 法防提高人物等级的50%。 |  |
| [5.3](combat-v6-jiujie-mobile-migration-plan.md#L85)  | [激化](../packages/game-content/src/sects/data/jiujie-paths.json#L1320) | 万钧雷狱按目标每层劫痕提高2%法术伤害结果。对人物单位额外提高人物等级50%的法术伤害结果。 |  |
| [6.1](combat-v6-jiujie-mobile-migration-plan.md#L86)  | [雷禁](../packages/game-content/src/sects/data/jiujie-paths.json#L1330) | 门派神通施加的劫痕上限提高至4层。万钧雷狱每个副目标有10%概率额外受到1层劫痕。 |  |
| [6.2](combat-v6-jiujie-mobile-migration-plan.md#L86)  | [凝霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1340) | 法攻提高人物等级的50%。 |  |
| [6.3](combat-v6-jiujie-mobile-migration-plan.md#L86)  | [卸劲](../packages/game-content/src/sects/data/jiujie-paths.json#L1355) | 受到出战灵兽的物理伤害结果降低5%。 |  |
| [7.1](combat-v6-jiujie-mobile-migration-plan.md#L87) 自动 | [雷云覆野](../packages/game-content/src/sects/data/jiujie-paths.json#L1365) | 万钧雷狱有20%概率多攻击1名敌人。每过10回合再增加1名，最多额外3名。 |  |
| [7.2](combat-v6-jiujie-mobile-migration-plan.md#L87) 终点 | [霆威不息](../packages/game-content/src/sects/data/jiujie-paths.json#L1376) | 依据当前气血比例提高法术连击概率，最低3%、最高10%。法术连击时，万钧雷狱和五雷天罚分别额外增加人物等级125%和250%的法术伤害结果。 |  |
| [7.3](combat-v6-jiujie-mobile-migration-plan.md#L87) 自动 | [雷云覆野·连霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1386) | 雷云覆野触发时，万钧雷狱本次法术连击概率额外提高30个百分点。 |  |

### 踏雷天尊

两侧奖励：点亮中央后生效。

| 位置／方案 | 节点／配置 | 本作节点说明 | 核对备注 |
|---|---|---|---|
| [1.1](combat-v6-jiujie-mobile-migration-plan.md#L97)  | [霆震](../packages/game-content/src/sects/data/jiujie-paths.json#L1410) | 法攻提高人物等级的30%。五雷天罚本场首次命中每名目标时，法术伤害结果提高10%。 |  |
| [1.2](combat-v6-jiujie-mobile-migration-plan.md#L97)  | [护罡](../packages/game-content/src/sects/data/jiujie-paths.json#L1428) | 法防提高人物等级的30%。首目标有护盾时，对其造成的直接法术伤害结果提高20%。 |  |
| [1.3](combat-v6-jiujie-mobile-migration-plan.md#L97)  | [独御](../packages/game-content/src/sects/data/jiujie-paths.json#L1446) | 队伍仅有一名九劫弟子时，万钧雷狱伤害结果提高6%，抗封提高人物等级的50%。 |  |
| [2.1](combat-v6-jiujie-mobile-migration-plan.md#L98)  | [伏魔](../packages/game-content/src/sects/data/jiujie-paths.json#L1456) | 物防提高人物等级的30%。万钧雷狱击中非人物单位时，额外增加人物等级60%的法术伤害结果。 |  |
| [2.2](combat-v6-jiujie-mobile-migration-plan.md#L98)  | [聚雷](../packages/game-content/src/sects/data/jiujie-paths.json#L1474) | 万钧雷狱出手不足7目标时，伤害结果提高12%，队中每多一名九劫弟子减4个百分点。已有首目标降疗时，有10%概率多施加1层。 |  |
| [2.3](combat-v6-jiujie-mobile-migration-plan.md#L98)  | [驭意](../packages/game-content/src/sects/data/jiujie-paths.json#L1484) | 速度提高人物等级的30%。震霄雷音的法力扣除量提高20%。 |  |
| [3.1](combat-v6-jiujie-mobile-migration-plan.md#L99)  | [疾雷](../packages/game-content/src/sects/data/jiujie-paths.json#L1502) | 万钧雷狱对速度低于自己的敌人提高5%伤害结果，击败该神通命中的敌人时扣除目标最大法力的5%。 |  |
| [3.2](combat-v6-jiujie-mobile-migration-plan.md#L99)  | [共鸣](../packages/game-content/src/sects/data/jiujie-paths.json#L1512) | 震霄雷音法术连击概率提高6个百分点。成功施展后，每层共鸣额外增加人物等级10%的法术伤害结果。每回合最多1层，总计最多5层，倒地清空。 |  |
| [3.3](combat-v6-jiujie-mobile-migration-plan.md#L99)  | [惊霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1522) | 五雷天罚的法术连击概率提高6个百分点。击败敌人时，有30%概率追击其他敌人。后续追击的伤害和触发概率逐次减半。 |  |
| [4.1](combat-v6-jiujie-mobile-migration-plan.md#L100)  | [劫眼](../packages/game-content/src/sects/data/jiujie-paths.json#L1532) | 目标剩余法力比例越低，万钧雷狱造成的法术伤害越高，最高增加6%。 |  |
| [4.2](combat-v6-jiujie-mobile-migration-plan.md#L100)  | [清明](../packages/game-content/src/sects/data/jiujie-paths.json#L1542) | 澄心期间法攻和抗封各提高人物等级的30%。五雷天罚击败敌人时，有30%概率对本回合被封印的友方施展宁心诀。 |  |
| [4.3](combat-v6-jiujie-mobile-migration-plan.md#L100)  | [余韵](../packages/game-content/src/sects/data/jiujie-paths.json#L1552) | 五雷天罚击败敌人后，每层余韵使法攻提高人物等级的30%。每回合最多叠1层，最多5层，倒地清空。 |  |
| [5.1](combat-v6-jiujie-mobile-migration-plan.md#L101)  | [雷禁](../packages/game-content/src/sects/data/jiujie-paths.json#L1562) | 门派神通施加的劫痕上限提高至4层。万钧雷狱每个副目标有10%概率额外受到1层劫痕。 |  |
| [5.2](combat-v6-jiujie-mobile-migration-plan.md#L101)  | [激化](../packages/game-content/src/sects/data/jiujie-paths.json#L1572) | 万钧雷狱按目标每层劫痕提高2%法术伤害结果。对人物单位额外提高人物等级50%的法术伤害结果。 |  |
| [5.3](combat-v6-jiujie-mobile-migration-plan.md#L101)  | [雷枢](../packages/game-content/src/sects/data/jiujie-paths.json#L1582) | 法攻提高人物等级的30%。五雷天罚对出战灵兽的法术伤害结果提高20%。 |  |
| [6.1](combat-v6-jiujie-mobile-migration-plan.md#L102)  | [电掣](../packages/game-content/src/sects/data/jiujie-paths.json#L1600) | 速度提高人物等级的50%。 |  |
| [6.2](combat-v6-jiujie-mobile-migration-plan.md#L102)  | [坚罡](../packages/game-content/src/sects/data/jiujie-paths.json#L1615) | 物防提高人物等级的50%。 |  |
| [6.3](combat-v6-jiujie-mobile-migration-plan.md#L102)  | [敛雷](../packages/game-content/src/sects/data/jiujie-paths.json#L1630) | 受到出战灵兽的法术伤害结果降低5%。 |  |
| [7.1](combat-v6-jiujie-mobile-migration-plan.md#L103) 自动 | [应敕](../packages/game-content/src/sects/data/jiujie-paths.json#L1640) | 断脉雷敕成功施加断脉后，有50%概率对该目标追加一次五雷天罚。 |  |
| [7.2](combat-v6-jiujie-mobile-migration-plan.md#L103) 终点 | [断脉雷敕](../packages/game-content/src/sects/data/jiujie-paths.json#L1651) | 解锁断脉雷敕。断脉目标在施加当回合倒地时，额外失去15%最大法力，断脉雷敕冷却减少4回合。 |  |
| [7.3](combat-v6-jiujie-mobile-migration-plan.md#L103) 自动 | [应敕·连霆](../packages/game-content/src/sects/data/jiujie-paths.json#L1664) | 应敕追加的五雷天罚法术连击概率额外提高50个百分点。 |  |
