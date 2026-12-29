# 助战独立战斗模型

配套[成长表](../packages/game-content/src/combat/data/assistant-growth.json)与[逐战状态约束](battle-vitals.md)。

## 1. 结论与范围

**保留玩家单位的战斗语义，拆掉玩家养成数据的生成过程。** 助战仍占一个修士席位、可被选作修士治疗和救援目标，出手走同一套 V6 公式。只用助战 ID、角色境界对应等级和物理席位，直接生成战斗单位、神通、状态与自动策略。没有助战心法、经脉、装备、独立经验或跨战气血。复用 `UnitKind`，战斗内核只按通用的气血比例上限和无盾条件过滤目标。

| 问题 | 决定 | 原因 |
|---|---|---|
| 能否直接用 NPC 或灵兽单位 | 保持 `kind: player` 和独立 ID，`ownerId` 省略 | [物法计算](../packages/game-rules/src/combat/daoyou/formulas.ts)对玩家有独立的附伤顺序和法防保底，救援也按单位类型筛选。改类型会同时改变伤害、控制和复活。 |
| 还需不需要宗门 | 助战只保留可选的文字来历 | 真实玩家的入战资格、宗门构筑、战术和推荐阵容不变。 |
| 等级如何成长 | 六个基础档，36 个阶段直接查表，技能等级等于战斗等级 | 覆盖目前全部阶段，允许单独修正炼气段，不依赖在线推算玩家属性。 |
| 个性放在哪里 | 每人独立的主动、被动和有序决策 | 首轮不加人物面板倍率，便于定位强弱差异。职责用于筛选，成长档用于属性，二者可以不同。 |
| 是否新增策略解释器 | 复用 AutoV2 纯 `custom` | 不引入专属脚本、共享意图、人物代码分支或玩家指挥入口。 |
| 存在哪里 | 内容随包发布，既有书册只存 ID，战局冻结当场结果 | 不新增表、列、助战常驻状态或战斗内 UI。 |

**举例**　角色等级 15，预设为 `[A, null, B]`，两人均有资格。开战按 3 名修士编排敌人，A 在 1 号位，B 在 3 号位，2 号位保留。灵兽不计人数。A 选物攻档得到气血 758、法力 450、物攻 144、速度 82。即使真人换装备，A 的这四项也不变。战中停用预设不能移除 A 和 B。下一场重读预设，停用后按 1 名修士开战。

## 2. 生成路径与依赖方向

```text
目录详情 ── 当前境界等级 + id ───────────────┐
开战事务 ── 已解析的有效席位 + actor.level ──┴─ projectAssistant(level, id, slot)
                                              ├─ 查成长档 → 完整 Attrs
                                              ├─ 取神通和状态 → 个人有效定义
                                              └─ 编译 custom → FrozenAutoV2
详情 ← 只挑公开字段                           │
开战 ← withAssistants 合并 ←─────────────────┘
     → assistedBattle → automaticOwners → 现有单场宿主
恢复 → 已冻结的输入、状态、事件与策略 → 同一宿主
```

保留 [projectAssistant 与 withAssistants](../packages/game-rules/src/combat/assistants.ts) 的调用形状及 `{ personId, unit, statusDefs, strategy, behavior, previews }` 返回值。详情调用仍可省略席位，用 1 号位作展示。席位只参与排位与战斗选敌，不影响静态面板。不缓存可变的 `unit`。

| 层 | 拥有的事实与改动 |
|---|---|
| `game-domain` | 沿用 [AssistantBook](../packages/game-domain/src/assistants.ts) 与 [FrozenAutoV2](../packages/game-domain/src/combat/auto-v2.ts)。只有跨包确需共享的轻量业务类型才放这里。 |
| `game-content` | 在现有 `combat/assistants` 子路径组合名册、成长档、技能库和状态库，负责严格解析、内容引用和不可变定义。无规则层反向依赖。 |
| `game-rules` | 投影、AutoV2 语义校验、资格解析、周免选择与战局装配。现有 `combat/assistants` 出口即可。 |
| `contracts` 与 API | 公开职业、身份短称、当前等级、面板、技能说明和消耗。私有规则及完整效果定义仅进服务端战局。 |
| Web | 只消费契约。道友录显示身份、职责和主被动。首页快切、战斗 UI、云游待战和开战请求不变。 |

## 3. 成长数据 v1

### 3.1 15 级基线

| 档 | 气血 | 法力 | 物攻 | 物防 | 法攻 | 法防 | 治疗 | 速度 | 命中 | 闪避 | 封命 | 抗封 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| physical | 758 | 450 | 144 | 92 | 65 | 131 | 22 | 82 | 112 | 32 | 5 | 8 |
| magical | 758 | 710 | 65 | 68 | 136 | 139 | 26 | 72 | 112 | 32 | 14 | 10 |
| healer | 829 | 615 | 65 | 110 | 94 | 137 | 39 | 71 | 108 | 28 | 9 | 12 |
| control | 788 | 580 | 65 | 71 | 80 | 125 | 29 | 112 | 138 | 58 | 11 | 10 |
| support | 773 | 595 | 65 | 71 | 91 | 128 | 29 | 106 | 138 | 58 | 8 | 10 |
| defender | 861 | 560 | 65 | 125 | 87 | 132 | 37 | 74 | 108 | 28 | 8 | 11 |

已有数据里法攻档封命高于封印档。先保留观测值。封印实际成功率还取决于 `sealBase`、技能等级差、目标抗性和上下限。若实测封印职责失效，先校正封印技能基础命中，避免直接抬高同档所有技能。

### 3.2 查表与边界

1. 校验战斗等级为正的安全整数，保留 [getLevelRealmStage → getRealmStageLevel](../packages/game-domain/src/progression/realms.ts) 归一规则。当前 1→5、5→5、6→10、15→15、181→180。切勿按数组越界回落第一个档。读取内容时依据全部境界和阶段正向生成期望 `levels`，逐项精确比较。新增境界而曲线没补齐必须阻止发布。
2. 使用 `levels` 找唯一列。`common` 与 `profiles[profile]` 的键互斥，合并后必须恰好覆盖 [ATTR_NAMES](../packages/combat-core/src/constants.ts) 除 `hp`、`mp` 外的字段。禁止写入当前生命法力、陌生字段、非有限值、负数和缺列。等级与整数列使用安全整数，气血上限和速度至少 1，消耗法力的配置须有足够法力，比例在 0～1。共同值包含两种暴击率各 0.05、物理狂暴率和四修炼各 0。
3. 每次创建新的属性对象，显式赋 `hp = maxHp`、`mp = maxMp`。无单人加成、价格倍率、周免惩罚、队伍人数倍率或真人装备继承。玩家与灵兽的常驻状态仍分别来自原有来源。
4. 面板展示为入场基础值。条件被动在触发时生效，展示不得预加一次再让战斗重复计算。若以后必须区分同档快慢，先复用其他成长档，确有持续差异才增设有独立校准依据的档。

## 4. 正式名册

以[名册](../packages/game-content/src/combat/data/assistants.json)为唯一人物来源，`personId` 在队内唯一。本版每人三至四个主动神通、两个被动。主动均须有启用规则。校验见[内容模型](../packages/game-content/src/combat/assistant-model.ts)与[投影规则](../packages/game-rules/src/combat/assistant-model.ts)。测试直接装配正式人物，不另建试阵名册。

[神通与出手规则](assistant-skill-modules.md)按当前境界投影。`growth` 记录启用等级、物理群攻分档系数和开招人数，`targeting.count` 记录最终上限。群体法术使用 `splash` 按实际目标数分灵，与 `growth.coefficients` 互斥。每目标费用乘实际选中人数。`previews` 与 `behavior` 仅用于详情，未启用的招式和对应策略不进入战斗。

## 5. 自动出手与单场快照

1. 由装配器生成 `character = { mode: 'custom', rules, permissions: {}, fallback: { type: 'attack' } }`。规则顺序即优先级，冷却、法力或合法目标不满足则尝试下一条。无有效攻击时沿用内核合法防御或无法行动规则。被动不进入主动候选。策略不读取本回合其他人已提交的指令。
2. 使用 `freezeAutoV2(entry.id, plan)`。当前 `FrozenAutoV2.pathId` 只要求非空字符串，直接存现有 `assistant.*` 标识，无需杜撰宗门流派。`plan.name` 取短名。`beasts.common` 用 `mode: 'defend'`、空规则、空权限和防御兜底，`byInstance` 为空，满足现有结构，不生成灵兽。仅助战装配器写此值，禁止导入真人分享或战术书。
3. [自动入口](../packages/game-rules/src/combat/auto.ts)在 `custom` 下不查流派，[再选动作](../packages/game-rules/src/combat/auto-v2-command.ts)也跳过宗门重选。新装配必须断言 `plan.character.mode === 'custom'`。现有版本不匹配时 `automaticCommands` 会忽略冻结策略并走通用兜底。不能承诺跨自动策略版本逐指令相同。首版不改决策器版本，恢复测试需要覆盖同版本确定性和旧版本现有兜底。
4. 组装 `LineupUnit` 时用 `id = entry.id`、`side = 0`、`kind = 'player'`、`slot = 1..3`。`skills` 只放主动，`passives` 只放被动，`skillLevels` 覆盖两者。通过 [characterBattleSkills](../packages/game-rules/src/combat/projection/character-battle-skills.ts) 冻结主动和被动的有效定义到 `skillOverrides`，保持战局总表可查。没有 `sect.*` 标签、宗门记忆和资源。按已带技能收集所需状态定义，不能把全名册放进快照。
5. 沿用 `withAssistants` 的重复人物、席位和状态定义校验。对助战命名空间下同 ID 不同内容的技能也显式报错，不能悄悄取第一份。真人同宗技能补丁的既有行为不变。`assistedBattle` 保持独立修士身份检查和逃跑领队。[宿主](../packages/game-rules/src/combat/encounter/host.ts)按 `automaticOwners` 出手，决策副本清除预选，助战既不进入真人控制组，也不交给敌方 AI。
6. 资格与逐战满状态只在真正开战时处理。`active:null`、三席空及替补后全空都走原独行路径。进入战局后，恢复只读当场 `battleInput`、对应策略、状态和事件，不以当前目录重建。目录更新只影响新战。首版不加旧版数据兼容层，未上线测试数据如有失效，在切换时单独核对清理，不把旧 ID 复用于另一身份。

## 6. 周免、替补和对外契约

**周免**　[轮换搜索](../packages/game-rules/src/assistants.ts)满 8 人后检查 `personId` 唯一、六职责、至少三输出，并在最低阶段覆盖单体点杀、群攻、治疗、复活。失败应回溯，不能抽完后随意换掉必选项。保持原有周键、上周去重偏好、种子及数据库周名单的单一权威。固定项与保底名单使用同一判定。

**能力来源**　按可实际使用的主动神通归纳，不按职业名猜测。保底招式须有可识别的效果，人数上限按当时等级与可支付法力求值。单敌直接打击、至少两敌的 `fill` 群攻、能治疗其他站立修士的 `heal`、可选倒地修士的 `revive` 分别计入。只回血给自己、只靠被动、代价超过初始法力、不可到达的规则不计入。复杂条件若无法静态证明，先不计入保底。用最小战局验证低等级下真的能打出。若搜索在 `game-rules` 而保底校验在 `game-content`，两者共享同一份静态能力摘要，不引入反向依赖。

**资格与契约**　见[系统设计](assistant-system-design.md)。目录分别返回已解锁、当周免费和当前可用性，不提供购买报价。详情按配置顺序先主动后被动，显式挑选公开字段。
