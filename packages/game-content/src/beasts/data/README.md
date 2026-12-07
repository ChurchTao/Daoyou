# 召唤兽与传承灵印配置（G3）

策划编辑本目录 JSON。各自的 `$schema` 提供字段提示，`packages/game-domain/src/beasts/pack.ts` 负责结构与跨包语义校验；非法内容会停止加载，并报告文件、字段和相关 ID。代码仍负责随机顺序、取整、机制执行与状态操作。

## 1. 物种与个体生成：species.json

变异规则见 [变异灵兽](../../../../../docs/combat-v6-beast-mutation.md)：野外独立抽取身份，五项资质和成长统一提高 5%，技能规则不变。`rollBeastTraits` 的可选第三参数为 `isMutant`；洗炼保留身份并从物种范围重抽，新个体必须包含培养身份和初始等级，变异统一生成0级宝宝；不做旧身份推断，已生成个体数值不回填。

当前物种包 `formatVersion: 2`、`contentRevision: 17`，包含炼气至渡劫三十四种物种，筑基、金丹各三种，其余境界各四种。讨论中的“结丹”对应游戏实际境界键“金丹”。每条配置包含名称、图标、习性描述、开放境界、携带等级、是否可领取为初始伙伴、五项资质范围、成长范围及出生技能规则。不再提供固定定位或物种加点偏好。

| 字段 | 策划含义 |
| --- | --- |
| `realm` / `carryLevel` | 开放境界和初期携带等级；校验与游戏境界映射一致 |
| `starter` | 是否进入免费初始伙伴名单；前后端共用 |
| `rare` | 显式稀有身份；野外与图鉴共用，不再按境界推导 |
| `aptitudes.*.{min,max}` | 五项资质的独立整数闭区间 |
| `growthMilli.{min,max}` | 成长千分整数闭区间，生成后除以1000 |
| `birthSkills.core` | 0至2项出生／洗炼必带技能，可被传承灵印覆盖 |
| `birthSkills.candidates` | 候选池，按逐物种已确认设计包含普通或高级技能；与必带合计3至6项；每个候选独立以1/2获得 |
| `generation.minBirthSkills` / `maxBirthSkills` | 全包出生技能数量边界，当前0至6；各物种上限为自己的天生全集 |
| `generation.starterLevel` / `lifespan` | 初始伙伴等级配置、初始寿元1000，可通过喂养延寿 |

物种目录不依赖野外怪物目录。野外编排通过稳定ID引用物种并调用同一个抽取函数；三十四种均已加入捕捉池，咪咪与合体及以上十二种为稀有异兽，区域概率独立配置，野外个体与捕获后的灵兽共用个体事实。狰沿用原犀牛ID，三足金蟾使用独立新ID并进入黑水潭。咪咪进入青溪坡稀有池，初始伙伴为烛尾狐、钢背猪、精灵狼，幽冥虎进入化神栖地不见天。后续十六种见[扩展基准](../../../../../.agents/skills/daoyou-beast-design/references/later-realms.md)。首批名称、资质、出生技能和ID映射见[设计确认基准](../../../../../.agents/skills/daoyou-beast-design/references/first-release.md)。

`rollBeastTraits(species, seed)`位于`packages/game-rules/src/beasts/trait-generator.ts`，接受经过`loadBeastPacks`校验的物种配置，返回`aptitudes`、`growth`、`skills`。不创建身份、等级、主人、库存或加点，不读取数据库、时间或全局随机数。资质按攻击、防御、体力、法力、速度抽取，随后抽成长；候选技能使用另一条种子流，按候选表顺序各自独立判定。变更技能池不会扰动数值抽签，变更数值范围不会扰动技能抽签。

初始领取和捕捉共用该底座，实际技能数即格位容量。旧捕捉附加20%抽签已删除；宝宝初始50点保持待分配；野外野生按3倍初始等级分配，捕获后每级正常增加5自由点。传承灵印对0技能个体开启第一格并学会所载技能，已有技能则随机替换，不继续扩格。新个体记录生成算法版本`summoned_beast_v3`、物种内容修订`generationContentRevision`与种子。新模型按保存事实解析，不要求落在出生区间内；不兼容未发布的旧身份结构。个体名保留，物种展示名读取当前配置。玩家主动洗炼时仍按当前物种配置重抽，属于既有洗炼行为。

化生果只清零已分配属性点，并按当前等级把点数预算退回待分配，不改变等级和修为。身份、原始等级、资质、成长、技能、寿命及编组保留。捕获时已有等级、原始等级为 `L0` 的野生，点数预算仍是 `5L - 2min(L,L0)`，原有亏损不会补回。

每个候选独立以 1/2 获得，因此满天生技能和零个候选都有非零概率；无必带物种可生成0技能、0格。零格可通过一次传承开启第一格，之后只覆盖已有技能。具体审查见[天生技能机制修订](../../../../../docs/combat-v6-beast-birth-skills.md)。

校验拒绝天生池不在3—6项、必带超过2项、重复技能、核心／候选重叠、未知技能、高低级同族混入、出生格数越界、区间倒置、非法初始伙伴及境界等级不一致。规则明细与后续接入边界见[物种与生成底座定稿](../../../../../docs/combat-v6-beast-species-generation.md)。

## 2. 技能与传承灵印：skills.json

每条技能配置 ID、名称、图标、天赋文案 `flavorText`、是否注册传承灵印物品 `book`、是否为高级技能 `advanced` 和一个 `effect`。天赋文案与从效果参数生成的数值、代价及冲突说明共同展示；传承灵印预览中的技能名称读取同一配置。当前文案定稿见[灵兽技能天赋文案](../../../../../docs/combat-v6-beast-skill-copy.md)。

连击、隐身、定神、御法及蛮力对铁骨的自身物伤代价只取当前最大降幅。普通连击和隐身同时生效时，物伤乘 0.75。主动技能系数、独立增伤、敌方减益与目标承伤效果按各自规则结算。

效果参数：

| effect.type | 参数 | 机制 |
| --- | --- | --- |
| `spellHit` | `costMp`、`coefficient`、`powerBase`、`powerPerLevel` | 单体法术攻击，附加威力为基础值加技能等级乘每级值 |
| `physicalHit` | `costMp`、`coefficient` | 单体物理攻击 |
| `barrier` | `costMp`、`barrierId`、`kind`、`name`、`powerBase`、`powerPerLevel`、`duration` | 自身护盾，护盾值为基础值加技能等级乘每级值 |
| `counter` | `chance`、`coefficient` | 受到物理伤害后概率反击，复用钩子抑制规则 |
| `critical` | `kind`、`chance` | 提高物理或法术暴击概率 |
| `regeneration` | `resource`、`levelDivisor` | 回合末恢复等级除以指定整数的气血或法力，向下取整 |
| `spellBoost` | `factor` | 法术伤害倍率 |
| `poison` | `chance`、`duration`、`hpRatio`、`mpRatio`、`immune` | 普攻中毒与高级毒性免疫 |
| `miracle` | `immune` | 回合末净化或异常免疫 |
| `concentration` | `physicalFactor`、`dodgeBonus` | 控制免疫、物伤代价与躲避 |
| `ghost` | `delay` | 延迟复活、拒绝气血恢复和常规异常免疫 |
| `exorcism` | `factor` | 对灵魂体物法增伤并阻止其复活 |
| `denial` | `ghostDamageFactor`、`spellFactor` | 拒绝增益、异常免疫、灵魂体伤害及法抗倍率 |
| `eternity` | `factor`、`maxExtra` | 合格增益延长倍率与额外回合上限 |
| `stealth` | `minDuration`、`maxDuration`、`physicalFactor` | 首次出战隐身状态、禁法与物伤代价 |
| `perception` | `dodgeBonus` | 看破隐身，可增加面板躲避 |
| `spellRepeat` | `chance`、`factor` | 直接伤害法术整次追加，原目标、无额外费用、不递归 |
| `spellFluctuation` | `min`、`max`、`suppressReflection` | 替换法术波动区间，可免灵法反震 |
| `groupSpell` | `costMp`、`coefficient`、`powerBase`、`powerPerLevel`、`levelsPerTarget`、`maxTargets` | 按技能等级增加目标数的群法 |
| `parry` | `factor` | 每回合首次物理命中减伤 |
| `defenseTraining` | `perLevel`、`spellFactor` | 加物防并降低自身法伤 |
| `strengthTraining` | `perLevel`、`versusDefenseFactor` | 加物攻、忽略招架，对铁骨技能目标承担伤害代价 |
| `wisdom` | `factor` | 仅法术法力消耗倍率 |
| `sneakAttack` | `factor` | 物理增伤且不触发物理反击／反震 |
| `spellResistance` | `takenFactor`、`physicalFactor` | 所受法伤倍率与自身物伤代价 |
| `lifesteal` | `ratio` | 直接物理命中后按实际扣血精确恢复 |
| `reflection` | `kind`、`chance`、`ratio` | 对应类型受击后按实际扣血概率反震固定伤害 |
| `divineRevival` | `chance`、`hpRatio` | 致命时概率复生，服从禁复活与可恢复上限 |
| `speed` | `factor` | 灵兽共用面板中的速度倍率 |
| `combo` | `chance`、`coefficient`、`physicalFactor` | 仅普攻触发，物理伤害有全局代价，物理反震阻止追加 |
| `allSeeing` | `cooldownRounds` | 随机依次施展已学主动攻击技能，子技能正常付费，无物种或入场回合门槛 |
| `mountainBreaker` | `costMpBase` | 等级加基础耗蓝，按攻击差计算物伤，临时命中只作用于本技能 |
| `karmicRetribution` | `costMpBase`、`evilChance`、`evilFactor`、`goodFactor` | 必中，随机恶报物伤或善报治疗，必杀各有独立倍率 |
| `radiantBarrier` | `chance`、`ratio`、`maxHpRatio`、`decayRatio` | 按实际掉血概率生成护盾，限额叠加，每回合末衰减 |
| `constitutionGrowthHp` | `multiplier` | 完整体质乘成长与倍率增加气血上限，共用面板投影 |
| `bloodthirstyPursuit` | `factor` | 普攻击倒后追另一可选目标一次，神佑前致零仍计入，不递归 |
| `surpriseSpell` | `factor` | 灵兽后续回合入场的首个整法加成，群法与法连共享，无物种门槛 |
| `magicAttributeBoost` | `multiplier` | 完整魔力属性增加法术攻击 |
| `strengthGrowthTradeoff` | `attackMultiplier`、`defenseMultiplier` | 完整力量乘成长增加物攻，完整力量降低物防 |
| `spellDefense` | `costMpBase`、`costMpLevelDivisor`、`takenFactor`、`duration` | 自身法术减伤状态，包含施放回合，与其他减伤相乘 |
| `swiftStrike` | `costMpBase`、`costMpLevelDivisor`、`strengthMultiplier`、`speedDivisor`、`playerFactor` | 完整力量与有效速度构成单体固定伤害，人物减半 |
| `barrierBreaker` | `costMpBase`、`defendFactor`、`powerPerLevel` | 必中，只忽略铁骨贡献；防御指令时放大基础伤害后附加等级 |
| `mindShatter` | 费用、物伤、即时扣蓝及周期力量参数 | 必中物理伤害、即时扣蓝；下一回合开始继续扣蓝一次，快照取高不叠 |
| `unanticipated` | `factor` | 队伍本回合未用过技能的伤害加成，整次群法／法连共享，观照子技能独立判定 |

经典技能第一批新增 18 个、第二批新增 8 个，第三阶段新增 6 个，第四阶段新增 6 个，第六阶段新增 4 个，第七阶段新增 4 个，第八阶段新增 4 个，第九阶段新增 8 个，第十阶段新增 6 个，曾累计69个，此前移除2个demo技能后共67个，详见 [累计迁移记录与后续队列](../../../../../docs/combat-v6-beast-classic-skills.md)。两轮新增14个特殊技能，合计81个可用技能；技能修订19关闭全部特殊技能的传承灵印，仍有67种普通／上品灵印。物种修订15在第二轮为六种灵兽追加候选，饕餮以凶威滔天替换蛮力，特殊技能可通过融合继承，获得后不绑定物种；详见[特殊技能接入](../../../../../docs/combat-v6-beast-special-skills.md)。物种修订4将三个初始物种改为独立技能池，具体清单见迁移记录。

第三轮修订20新增12项技能，合计93项、73种灵印。飞行、幸运、号令及高级共6项开放野外books与御灵集；其余6项不开放灵印。物种修订16：毕方新增灵息激发，应龙新增风起龙游，金乌保留红莲必带并新增十日横空，咪咪以8%招财替换必杀候选、仅在青溪坡稀有池出现。初始伙伴恢复三选一。完整规则与验收见[第三轮记录](../../../../../docs/combat-v6-beast-next-skills-plan.md)。

技能修订21：御兽师的储物袋独家产出横扫四方、摧心裂魄、嗜血追击、壁垒击破四枚传承灵印。

技能修订22：善恶有报、灵罡护体、凌风掠影开放上品传承灵印，加入御兽师的储物袋专属奖池。

物种修订17：六目灵猿以横扫四方替换反击候选，保留高级灵觉必带及蛮力、招架、迅捷候选；各候选仍独立50%，出生1–5技能。新生成与后续洗炼读取此表，存量技能不自动替换。

| 新效果类型 | 主要参数 | 接入职责 |
| --- | --- | --- |
| `flight` | `hitFactor`、`dodgeFactor`、`evasionChance` | 共用命中／躲避面板，额外物理闪避 |
| `fortune` | `criticalExtraFactor` | 物法暴击额外部分承伤倍率 |
| `coordination` | `levelDivisor`、`sealTakenFactor` | 在场异种物理结果加成与封印代价 |
| `sweepingStrike` | `hpRatio`、`primaryFactor`、`secondaryFactor` | 气血费用、随机次目标、主次物理倍率 |
| `spiritSurge` | 魔力除数、费用与时长 | 主动自身法攻快照增益 |
| `spiritConversion` | `growthSubtract`、`manaContributionFactor` | 魔力基础法攻／法力贡献转为法防 |
| `windPursuit` | `factor` | 有效速度条件下完整伤害结果倍率 |
| `goldenStrike` | `chance`、`factor` | 物理专属爆发，与必杀互斥 |
| `eightfoldFlame` | 费用、威力、目标数与削弱参数 | 固定三目标群法与四选一削弱 |

数值 0.25 表示 25% 概率，1.1 表示 1.1 倍系数。参与表达式的参数最多六位小数；不接受自由公式或脚本。新机制仍须扩展编译器。

`families` 的每一项用 `normal`／`advanced` 指定同系技能的覆盖关系。两者同时占有格位时，仅高级版效果激活，个体的两个格位事实不变。配对中的技能品级须与各自的 `advanced` 标记一致；单档高级技能无需加入 `families`。当前支持互不交叉的二级配对，不支持循环、三级链或一个技能归属多个配对。

`book: true` 自动产生 `book.<技能ID>`；`advanced: true` 的技能使用高级技能格，对应灵印为上品，其余为普通。灵印品级与技能族覆盖关系分别判定，保持原物品 ID、堆叠上限及列表顺序；不再另写可用技能 ID 清单。连击说明根据配置中的机制类型识别，并读取编译后的概率。打书耗材、随机替换格位与事务仍沿用原实现。

## 3. 培养与面板：progression.json

| 区块 | 含义 |
| --- | --- |
| `pointsPerLevel` | 每级属性点，原值 5；出生、捕捉、升级及个体点数守恒校验共用 |
| `experience` | 升级需求 `base + perLevel × 等级 + floor(perLevelSquared × 等级²)`；当前为100＋20×等级＋floor(等级²/2)。副本战胜敌方 NPC 每级奖励系数10，野外暂不奖励 |
| `lifespan` | 常驻战斗阵亡扣寿 50，出战最低寿命 50。付费休养按物种携带境界回复血蓝 |
| `capture` | 捕捉耗蓝 `mpBase + mpPerCarryLevel × 携带等级`；成功率的基础值、残血与等级差系数及上下限 |
| `panel` | 天生属性基数、每级增量和七项面板的等级资质／成长属性系数 |

捕捉概率固定机制为：

```text
夹取到 [minChance, maxChance]：
baseChance + missingHpFactor × (1 - 目标当前气血 / 目标最大气血)
           + levelDifferenceFactor × (人物等级 - 目标等级)
```

2026-09-11 按用户提供的手游公式调整，完整规则见 [召唤兽设计](../../../../../docs/combat-v6-summoned-beast-system-design.md) 第 4 节。每项五维实际值为 `naturalBase + level × naturalPerLevel + 已分配值`，普通当前为 `10 + 等级 + 已分配值`，变异为 `20 + 等级 + 已分配值`。

除法防外，每项采用 `floor(等级 × 对应资质 × aptitudeCoefficient + 属性点 × 成长 × attributeCoefficient)`。法防采用法力资质的等级项，加体质、魔力、力量、耐力各自的成长贡献；四项系数在 `magicDef.attributeCoefficients` 中配置。没有旧版的固定面板底值，也不再将资质乘到属性贡献上。两项先求和，最终向下取整一次。

| 面板 | 资质 | 属性 | aptitudeCoefficient | attributeCoefficient |
| --- | --- | --- | ---: | ---: |
| 气血 | health | constitution | 0.002895 | 7 |
| 法力 | mana | magic | 0.002085 | 5 |
| 物攻 | attack | strength | 0.0025 | 1.6 |
| 法攻 | mana | magic | 0.000845 | 1.3 |
| 物防 | defense | endurance | 0.003345 | 2.4 |
| 速度 | speed | agility | 0.002087 | 1.6 |
| 法防 | mana | 四维 | 0.000611 | 体质 0.3、魔力 0.8、力量 0.48、耐力 0.16 |

七项派生已改为手游参照公式，出生范围已随物种修订 3 校准；技能倍率、升级预算和寿命规则保留。最高等级 180、兽栏 24、携带编组 6、最多 8 个技能格、出生技能生成方式、点数非负与唯一 ID 等结构约束保留在代码，不把整个存储格式变成策划参数。等级仍不能超过主人，达到上限后修为清零；野外暂不奖励修为，副本保留现有结算。升级曲线与喂养见 `docs/combat-v6-beast-cultivation.md`。

## 4. 个体事实与配置发布

已有灵兽保存实际资质、成长、技能、加点和寿命；本轮不改实例字段或生成版本，不重掷已有个体。`schema.ts` 的合法资质范围仍为 0～100000，成长仍为 0.1～3，**不会用新的出生范围校验旧个体**。测试覆盖收紧生成范围后旧个体仍然合法。

生成范围、初始等级、初始寿命或附带技能概率变化仅影响新个体。面板系数、技能效果、境界名称、携带要求、寿命门槛及休养费用变化则会影响已有灵兽的后续计算。删除技能ID时直接清理本地测试数据，不保留历史技能读取白名单；改变 `pointsPerLevel` 也会改变已有个体的守恒预算，需另定存量点数处理方案。不要把这些调整视为单纯的文案变更。

沿用各包现有 `formatVersion`；仅内容修改时递增 `contentRevision`。修订号不自动迁移个体，不参与种子，不替代回放或生成版本。配置经重新构建／发布生效，不提供热更新或后台编辑器。

## 5. 文件职责与验证

- `content.ts`：加载三包并输出物种、生成参数、编译技能及培养参数。
- `schema.ts`：个体、阵容状态与完整性校验。
- `generator.ts`：出生与捕捉个体生成。
- `skill-compiler.ts`：将明确的机制参数编译为内核技能。
- `progression.ts`：捕捉指令、升级、加点、寿命和休养等纯操作。
- `projection.ts`：激活技能筛选、境界、面板、出战资格和阵容投影。
- `index.ts`：保留原对外接口；原 `progression.ts` 的捕捉生成入口也保留转出。

Schema 由 `pack.ts` 中对应的 `*PackShape` 生成；测试检查两者一致。配置基线 fixture 保存原三物种、五技能；生成基线覆盖三物种各 128 种子、免费伙伴及 0／10／90／180 级捕捉个体，并对照培养、面板与阵容。五技能在 32 个种子下逐一对照真实内核状态和事件。

```bash
pnpm run test packages/game-rules/src/beasts
pnpm run lint
pnpm run test
pnpm run build
```

经确认的平衡变更才更新基线；不能为了让等价迁移测试通过而覆盖原结果。浏览器实测记录见治理规划书，纯内核测试不代表实际捕捉、领取或打书的服务端闭环已实测。

## 6. 技能图标与内容删除

`skills.json` 的每项必须填写 `icon`（emoji 或 `icon:注册名称`，最长64字符），注册与素材规范见 [统一图标规范](../../../../../docs/game-icons.md)。普通／高级身份沿用 `families`，不要依靠名称或ID推断。同族可使用相同图标，也支持分别配置。更新展示配置不改变战斗数值，不需迁移已有个体。

当前仍为本地测试阶段，删除技能时同步删除技能、技能族、物种池和掉落引用，以及本地库中的相应技能项／传承灵印数据。不保留停用目录、旧ID读取白名单或物品注册回退。个体技能和物品校验继续严格拒绝未知ID。

玩家技能格仅分普通、高级、失效三类，直接读取技能的 `advanced` 标记；灵印品级读取同一标记。不显示等级角标或技能冲突；技能详情与传承灵印描述保留冲突规则。展示入口为 `shared/combat-v6/beast-skill-presentation.ts`，技能格为 `BeastSkillTile`；各调用方不再按具体技能ID或advanced-拼图标、等级、兼容文案。

## 洗炼：refinement.json

归元灵露与上品归元灵露的名称、说明、图标、使用境界和消耗数量在本配置中维护。`refinement-config.ts` 校验并提供给道具注册、共享洗炼函数与界面。两档共用物种抽取概率，仅适用范围不同。详见[洗炼规则与本地发放](../../../../../docs/combat-v6-beast-refinement.md)。

### 灵兽头像

物种 `icon` 支持 emoji 或 `icon:名称`，由前端统一 `GameIcon` 解析。SVG 注册、资源位置与新增流程见 [统一图标规范](../../../../../docs/game-icons.md)。头像修订不重抽已有个体。


## 融合：fusion.json

`fusion-config.ts`与`fusion.schema.json`共同校验配置；档位唯一且权重合计100。双宝宝宝宝率`babyChance=0.95`，其他组合里无捕获等级亏损的野生比例`pseudoBabyChance=0.25`，非必带不同技能各按`skillChance=0.5`继承。玩家只见宝宝与野生。资质和成长档位、兜底上限集中在此文件：成长1.500，五项资质各100000（结构安全边界），已取消首批物种定标的低上限，出生及变异不受融合上限裁剪。规则与点数预算见[宝宝体系与融合](../../../../../docs/combat-v6-beast-fusion.md)。融合个体使用独立版本`summoned_beast_fusion_v1`，不受出生技能数上限限制。

## 2026-10-05 后期再平衡

物种修订13：青鸾替换琥珀蝉，化神至渡劫收紧出生区间；普通出生／洗炼成长最高1.380、攻资最高1900，融合及存量事实不受该出生范围裁剪。34种为16种无必带、17种单必带、幽冥虎1种双必带；六目灵猿与幽冥虎的完整出生表保持不变。详见[再设计与验收](../../../../../docs/combat-v6-beast-rebalance-design.md)。
