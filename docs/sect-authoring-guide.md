# 宗门内容接入指南

调整现有宗门的神通、心法、经脉与自动战术时，从 V6 内容注册表和构筑编译器追到实际生效的配置。按手游原型迁移整宗时，按[宗门手游化迁移手册](combat-v6-sect-mobile-migration-guide.md)准备对照方案、一次性数据迁移和验收记录。

## 内容入口

| 要改的内容 | 维护位置 |
| --- | --- |
| 宗门名称、准入种族、入宗贡献和组织版本 | [各宗门的组织定义](../packages/game-content/src/sect-organization) |
| 战斗宗门和内容校验 | [V6 宗门注册表](../packages/game-content/src/sects/registry.ts)及各宗的内容加载器 |
| 六本心法、面板贡献和技能归属 | [methods.json](../packages/game-content/src/sects/data/methods.json)和[skill-learning.json](../packages/game-content/src/sects/data/skill-learning.json) |
| 神通、状态、流派、经脉及被动 | [宗门战斗数据](../packages/game-content/src/sects/data/README.md)和对应的 Schema |
| 默认自动战术与可选战术条件 | [auto-defaults.json](../packages/game-content/src/combat/auto-defaults.json)和[auto-status-options.ts](../packages/game-content/src/combat/auto-status-options.ts) |
| 入场构筑、经脉连通和养成 | [构筑编译器](../packages/game-rules/src/sects/compiler.ts)、[经脉连通](../packages/game-rules/src/sects/meridian-selection.ts)及[养成规则](../packages/game-rules/src/sects/progression.ts) |

## 战斗内容

- 每宗六本心法，含一本主心法。每项宗门技能在学习配置里明确所属心法和解锁等级。心法面板贡献随永久构筑投影，伤害、治疗、护盾、临时增益等在具体战斗公式中读取技能等级。
- 双流派各保存一套经脉选择。每派前六层每层三选一，按同列或相邻列连通。第七层中间为本流派唯一可选终点，两侧是随层解锁的自动奖励。
- 技能声明目标范围、成本、行动限制和效果顺序。节点通过授权技能、被动、面板贡献或技能补丁改变构筑。通用引擎按声明的效果与时点执行，宗门特有语义由内容和编译层表达。
- 持久 ID 的语义发生变化时，先盘点玩家存档、默认战术、剧情和图鉴引用。需要变更存档时，在维护方案中逐项写明保留、重映射、删除或重算的处理。战斗成长以宗门成员关系为归属。 [战斗数据归属](combat-domain-ownership.md)
- 调整配置后验证注册、学习、构筑、手动施放、自动战术和显示结果。共享引擎行为用纯规则测试验证，页面与服务操作按本地验收规范检查。 [项目测试](testing.md)

玩家看到的神通、状态和经脉文案直接写明效果、对象与触发条件。保留会影响选择的费用、时长、次数、上限及代价。所有比例使用 `13%` 格式。概率直接加算写「封印命中率加 5%」，按比例调整写「按原概率的 130% 计算」。战斗预览优先给出当前构筑的实际数值。

### 共用效果与状态

战斗包用 `*-combat.json`，经脉包用 `*-paths.json`，均为 `formatVersion: 3`。九宗使用同一对编译入口和 Schema，按实际解锁方式把战斗定义加入基础技能列表或经脉节点。新增状态由效果或钩子引用其 ID。队列及其成员资源须在授予使用技能的流派中可用。心法等级绑定和道装战意折扣的配置见宗门数据说明。 [战斗包 Schema](../packages/game-content/src/sects/data/combat-pack.schema.json) · [经脉包 Schema](../packages/game-content/src/sects/data/path-pack.schema.json) · [宗门数据说明](../packages/game-content/src/sects/data/README.md)

- 物理、法术和固定伤害统一写 `type: "strike"`，用 `kind: "physical"`、`"spell"` 或 `"fixed"` 选择求值方式。技能级 `formula` 只允许物理打击的 `guardBreak` 和 `attackDifference` 覆盖。独立固伤使用 `kind: "fixed"`，必须在 `power` 和 `targetHpFraction` 中二选一，不能设置 `coeff`。固伤默认不吃修炼，仅主动点数打击可用 `spellCultivationCap` 显式启用法修差点数并指定加算后的上限。无修炼的固伤基础值非正时跳过打击。普通法术用 `power` 配附伤、`coeff` 配倍率、`splash` 配分灵。比例固定伤害用 `targetHpFraction` 指定当前或最大气血、比例及上限，`cannotKill` 表示保留至少 1 点气血。比例结果为 0 时跳过打击。五雷天罚的固定附伤通过 `onHitCalc` 的 `modifyStrike.finalAdd` 结算，保留法术打击类型。
- 普通物理先将有效物攻乘以 `physicalAttackScale`，再扣有效物防。保底按缩放后的物攻乘以 `unbrokenAtkRatio` 计算，最低值取 `minDamage`。三项均见[战斗参数](../packages/game-content/src/combat/tuning.ts)。人物再加技能附伤 `power`。和式再乘 `coeff`、逐段倍率与目标分伤，之后统一结算修炼。单次倍率写 `coeff`，如需以数组长度确定段数用 `attackFactors`，独立指定段数时用 `hits` 和 `resultFactors`。经脉可用 `physicalAttackFactors` 替换段数与整组倍率。目标序位用 `targetResultFactors`，副目标加成上限为 100%。这些段倍率只对人物普通物理进入技能系数，灵兽、敌人和特殊公式保留原结算顺序。
- 持续扣血的 `onTick` 必须显式设置 `affectsBarriers`。施放时固定点数用 `snapshot` 指定 `hp` 或 `mp`，读取对应的 `hpPower` 或 `mpPower`。技能等级独立保存，不用等级字段传递攻击属性。
- 明确增加物攻的效果（如碎玉击对冰冻目标）用 `attackAdd`，在狂暴和扣防前生效。月相、追击等条件结果修正用 `resultFactor`。参与技能基础计算的附伤用 `power`。随原打击接受对应减免的平值用 `resultAddBeforeMitigation`，主要减免后加入的平值用 `modifyStrike.finalAdd`。两者都不新增打击，仍经过后续通用承伤与护盾。详见[物理公式](../packages/game-rules/src/combat/daoyou/formulas.ts)和[逐段倍率](../packages/combat-core/src/expr.ts)。
- 在同一份战斗包或经脉包的 `effectBlocks` 中定义可复用效果，用 `{ "use": "效果块名" }` 引用。参数化效果块用 `params` 声明每个参数的类型，用 `effect` 声明效果。在效果字段中用 `{ "param": "参数名" }` 绑定完整值，在引用的 `args` 中传入实参。参数类型包括 `number`、`string`、`boolean` 和 `expression`，表达式参数接受数值或公式文本。编译器按实际引用位置校验字段、引用和阶段。
- 战斗包、经脉包、灵兽技能和器诀共用效果库。用 `"effectImports": ["common"]` 导入库，再在效果列表中写 `{ "use": "common.restoreMp", "args": { "power": 12 } }`。共享库用命名空间访问，实参在编译时展开。 [效果库定义](../packages/game-content/src/combat/data/effect-libraries.json)
- 只有普通攻击指令判定命中与闪避。技能的所有目标和段数、连击追加段、追击、反击均跳过属性闪避。按普攻倍率计伤、改变伤害类型或经脉替换不会改变这一规则。特殊拦截、格挡、判封及附效概率独立结算。
- 三类打击共用结算时点。`beforeAttack` 在整组打击前执行一次。`afterStrike` 在每段确认命中后执行，条件与公式可读该段的实际扣血 `hpDamage`。全盾吸收仍可命中，寂灭雷音用 `hpDamage > 0` 加首目标及存活筛选施加压制。`afterHits` 在一名目标的全部段结束后执行，可读该目标的 `resolvedHits`。
- `afterAttack` 和 `afterAttempt` 都在所有目标结算完成后读取整组结果。前者要求至少一段确认命中，后者涵盖整组跳过或拦截的情况。击破最后一名敌人后仍会结清该组的治疗。`completeAfterSourceDown` 让已发动的打击在施术者倒地后继续，战斗结束时停止继续打击。法术可通过 `formulaTargets` 为公式指定分灵人数，实际目标来自选靶结果。
- `chooseEffects` 按声明顺序选第一个满足条件的分支。`invokedSkill` 区分派生施放与正常指令，`skillTags` 匹配经脉补丁生效后的神通标签。五行反应在选定分支内用 `strikeOverrides` 按席位调整公式，裂魂咒用标签选择法术或物理打击。
- 同一施术者的多个效果可以用相同的 `when.limitKey` 和限额作用域共享一次额度。主效果、分支和被动附效都在实际进入结算前消费额度。钩子默认等到首个符合条件的附效才消费，`limitConsumption: "onAttempt"` 在尝试时消费。`oncePerActionTarget` 和 `oncePerRoundTarget` 按实际目标计数。
- `sampleEffects` 均匀抽取一组附效，`perTarget` 让每个目标依次独立抽取。噤声先为当前目标抽取符咒，再结算该目标的判封。`applyStatus.statusSkill` 可沿用被引用技能的判封参数和等级，抽取与附效都在原指令内结算。
- 判封可用 `sealBaseAdd` 调整基础百分点，`chanceFactor` 乘已算出的命中率，`forceSeal` 跳过概率掷骰。`checkImmunityBeforeRoll` 让免疫先于概率判定。`afterResolved` 用 `statusResults` 区分命中、未命中、免疫和拦截。失魂用 `appliedSnapshot` 保存判封前的物防基数，审言只响应概率掷骰未中的结果。
- `attackHitCount`、`attackDefeatCount`、`attackPrimaryHit` 和 `attackPrimaryDefeated` 读取当前组本身的结果。`withTargets.select: "primary"` 读取原首目标，击倒后仍可据此结算。后着和抢势的条件用 `targetAlreadyActed` 与 `targetPendingAction` 区分目标在行动队列中的位置。
- 法术打击可用 `primaryInGroup` 以当前目标组第一名为首目标。`groupPrimary` 选择该目标，`attackPrimaryHpDamage` 是该组对首目标实际扣除的气血。诛邪用出手前冻结的血线与本组实际扣血计算失魂概率，雷厉用同一套附效为新目标组重新判定。按技能匹配的打击覆盖可用 `resultFactorMultiplier` 乘当前已有的结果系数。
- `afterStrike` 还可读本段的 `strikeDefeated` 和 `strikeOverkill`。`splashDamage` 将已算出的伤害按每名接收者自己的减伤与护盾结算。万窍余潮在首目标最终击倒且有正溢伤时选靶，按出手前冻结的速度排序。裂云用第一次追击的实际击倒决定是否再追。
- `beforeImpact.changes` 在法术读取防御前依序使用状态选择与变更声明。`primaryOnly` 可限定首目标。条目使用 `defensiveResultAdd` 根据候选中的防御增益调整伤害。标记 `report: true` 的条目向 `afterStrike` 提供 `strikeDispelCount` 和 `strikeDispelLimit`。`damageBarrier` 只结算护盾损耗，`extendBarrier` 可按护盾类别、来源和施加回合延长持续时间。
- `withTargets.excludeHitTargets` 重选时跳过本组已确认命中的目标，全额被护盾吸收也算命中。`excludeOwnedStatusKinds` 只排除带有本施术者指定状态的目标。`initialOwnedTargetStatus.<状态类别>` 读取出手前的同源状态。万钧雷狱借这些选项区分原目标、实际接触目标和剩余可铺印目标。
- `applyStatus.delivery: "attached"` 用于已经确认接触后的附效，状态自身的免疫规则仍然生效。`refreshInPlace` 只更新同来源的现有状态期限，可用 `updateLevel` 同步施加等级，或用 `emit: false` 静默刷新。天罡护体在 `afterApplied` 用 `statusDuration` 读取实际状态时长，护盾、指令预览和托管估值共用这一声明。
- `refreshInPlace.preserveAppliedRound` 保留原施加回合，`maxDuration` 限制施加和刷新时长。状态移除时，`removeLinkedStatuses` 同步移除同一持有者的关联状态。兽形据此续期，并在解除时卸除裂甲狂身。裂甲狂身施加时读取扣除旧状态后冻结的物防。
- `roundEndEffects` 使用状态施加者与施加等级，在回合结束事件后按单位顺序执行。`expireSameRound` 让状态在最后一跳结算后扣时和移除。养息用普通回复法力与调整资源附效实现每跳收益。
- `cooldownRounds` 限制施法者再次使用技能，`targetCooldownRounds` 限制同一目标再次接受该技能，均填正整数。两者可以并存。受术间隔按实际技能 ID 跨施法者共享，按本次行动成功受术的目标分别记录，免疫和未命中不计。第 R 回合成功受术、间隔 K 回合，最早在 R+K 再次受术。驱散、倒地、复活和施法者的减冷却效果均不改变受术间隔。不要为间隔另挂状态。

状态字段 `untargetable` 表示隐身，表达式 `targetUntargetable` 读取目标是否隐身。`revealStealth` 让行动者看破隐身，目标仍保留隐身状态。操作时隐身不限制选靶。普攻和技能在出手时按行动者当前的灵觉、洞幽法眼等看破能力判定，敌我单体和群体技能均不能命中未看破的隐身目标，不设技能级绕过开关。自身动作和已附加的持续效果不重新选靶。目标倒地、死亡、离场或隐身导致无法命中时，先保留仍有效的已选目标，再按站位从合法目标中补缺。出手前已复活或能被识破的目标仍可选时，保留原指令。复活类技能按自身可选的生死状态判定。群攻随后按技能规则补位，附加效果沿用本次实际选定的目标。出手后击杀不自动转移剩余攻击段。
- `requireSelectedPrimary` 在转火后校验主目标资格。若仍在场的主目标因技能限制失去资格，该检查会阻止直接用其他单位补位。普通单体点选无需重复声明。转火事件由引擎记录，技能无需自行监听目标消失。
- `paidBarrier.<护盾 ID>` 检查本次行动实际消耗的护盾。`modifyFact.scope: "targetFromSource"` 在目标身上分来源保存记录，通过 `targetFactFromSource.<名称>` 读取。
- `modifyFact.valueType` 可声明数值、整数或旗标，旗标用于公式时读作 0 或 1。`lifetime` 支持 `"action"`、`"battle"` 或包含写入当轮的存续回合数。行动记忆用 `scope: "action"`，轮内及跨轮记忆由回合时钟在期限后清除。只检查当前回合的计数写 `lifetime: 1`，需要读取上一回合结果写 `lifetime: 2`。同一作用域的同名槽使用一致的类型及期限。
- `countsAsAttack: false` 适用于能直接造成伤害、同时需要独立施放的神通。它仍可按原指令条件施放，从普通攻击记录和调用已学攻击神通的候选池中排除。五气归元的两式各自配置伤害、战报和命中组附效，调息使用自身 `applyStatus`，`duration` 填写完整休息回合数。
- `applyStatus.applicationLevel` 把公式算出的量作为状态快照的 `skillLevel`，持续时间和命中仍按原神通求值。洞幽法眼据此按目标位置计算抗封。摄魂用 `targetBeforeRefresh.<属性>` 跳过将被替换的同类状态，避免旧降防压低本次计算基准。`sourceSkillLevel.<技能 ID>` 可引用另一项神通的等级，没有独立等级时取施术者等级。
- 状态的 `reduceNewBarrier` 在新盾创建并有实际扣减时结算，配置可限制伤害种类、排除控制盾并消耗状态。天衍拒护使用这个入口。
- `applyStatus.duration` 可以逐目标计算。九龙驭风用 `ownedTargetStatus` 校验护持来源，决定该目标的时长。`applyBarrier.fixedBase` 直接采用配置算出的基础量，随后走共用的护盾创建与减量流程。舍命渡魂用血线条件限制该盾。
- `heal.power` 写完整治疗量，治疗强度收益显式写为系数乘 `effective.healPower`，引擎不再自动相加。基础量取整后依次计算常驻施疗加成、施疗和受疗状态、治疗钩子、久战衰减，再取整消磨控疗盾并按可恢复气血封顶。同类受疗状态取最低系数，不同类相乘。
- `fixedBase: true` 保留常驻加成及受疗，跳过施疗状态和钩子对本次治疗量的改写。`origin: "hook-derived"` 跳过常驻加成。`restoreHp` 直接恢复，复活按 `respectHealTaken` 决定是否计入受疗，两者都受久战衰减。存活目标的 `standingHeal` 走普通治疗。持续治疗将每跳公式写入 `periodicHeal.power`，可用 `targetGroupIndex` 区分主副目标，勿用 `applicationLevel` 传治疗量。
- 治疗可用 `targeting.recoveryTarget: "injured"` 严格选择有可恢复缺口的伤员。`lowestHp` 按气血比例排序，`preferGreaterHpDeficit` 在比例相同时先选可恢复缺口较大的人。`targets` 读取本次实际选中的人数，`basePower` 先算基础量，再由 `power` 通过 `healBase` 计算分摊。`initialSource.<属性>` 读取付费和出手前状态处理完成时的有效面板。凝露与五气归元生式在命中组结束后才选伤员，包括完成终结一击后的治疗。
- `withTargets` 一次选出目标供多个附效使用。`fallback: "self"` 在没有合格目标时以施法者为目标。`snapshots` 在第一项附效之前求值，后续附效通过 `targetGroupValue.<名称>` 读取。`applyBarrier.refreshIfNotWeaker` 仅在新盾量不少于同类旧盾时刷新。`afterAccepted` 响应通过该判定的正值护盾，受减盾状态扣减后也会结算。烬垒用这些原语冻结并盾条件，护周用 `selection.order: "longest"` 净化剩余时间最长的持续伤害。
- `withTargets.additional` 从另一套筛选条件补足目标，已经选中的成员会跳过。`recoveryTarget: "healable"` 可选择能受疗的满血友方，`injured` 则要求存在可恢复气血缺口。`targetGroupIndex` 是目标在合并后的队列中的序号，从 0 起算。滋荣用 `initialFact.<名称>` 读取出手前的相生记录，再决定是否补选第二名伤员。
- `withTargets.select` 可用 `rankBy` 按公式从高到低选目标，同分按站位。`excludeInherited` 在这次重选中排除原目标组。拘灵术从其他中魂毒的敌人里优先选剩余回合最多者。`modifyFact.scope: "action"` 保存本次行动内的结算量，`actionFact.<名称>` 读取该量。拘灵术只在成功施加禁锢后记录该结果，行动结束时记录失效。
- `withTargets.memberSnapshots` 在第一项附效前为每个收效者冻结数值，也用 `targetGroupValue.<名称>` 读取。`beforeEffects` 在冻结目标组后，先对继承的目标结算。销魂蚀骨先冻结伤害预算及每名友方人物的血线，再对敌方结算魂毒和初伤，最后治疗原先选定的友方人物。
- 内层目标组可读外层冻结值。内层同名快照覆盖外层值，`targetGroupIndex` 随内层选靶更新。万窍的多项神通直接引用共用效果块。
- `advanceStatusTick` 可将一次待结算的回合末持续伤害提前到当前时点，状态寿命沿用回合末时钟。`onTick.preserveScheduleOnRefresh` 让同类状态刷新时沿用本回合已经抢跳的记录。`targetStatusTickLevel.<状态类别>` 读取周期伤害冻结的施加等级，可与剩余回合及来源条件一起判断能否覆盖。
- 状态与经脉被动可用 `resultModifiers` 在打击或治疗的结果阶段乘上系数，按 `holder` 选择作用于出手者还是目标。`applierPassive` 在结算时检查状态原施加者的经脉，原施加者倒地时仍可检查。睚眦和断魄的 `useCurrentAction` 让命中附效承接原行动的拦截和状态结算。
- 状态的 `attrModsPerStack` 随实际层数更新属性，百响通过它增加法攻。被动的 `synchronizeState` 可在轮首、倒地或行动窗口结束时同步状态，包括行动取消和持有者离场。正音据此检查在场同门人数。
- 状态的 `periodicHeal` 在施加时冻结治疗基数、首跳时点与转疗资格。`immediateWhen` 成立时首跳在施加后即时结算，其余跳次在回合结束事件后结算。`redirectOnFullWhen` 成立时，后续跳次遇到气血已到可恢复上限的持有者，会转给另一名伤员。原定受术者和同组本轮已经选中的受疗者会被跳过，包含中途驱散的原定受术者。最后一跳结算后移除状态。
- 有序资源由被动的 `resourceQueues` 声明成员资源、容量公式和挤出效果。`modifyResourceQueue` 可入队、按成员消耗、丢弃队首或重算容量。`resolutionEffects` 在本体和原生法连结束后按声明顺序执行。无相用这一阶段先结算本体附效，再处理产念和耗念。
- 九劫可沿用同一队列。把资源和持有队列的被动定义放进战斗包，在经脉方案的 `resources` 列出资源 ID，再给被动登记学习关系。经脉节点可通过 `passives` 授予队列被动，随心法直接解锁的技能列入 `baseSkillIds`。三色容量、补位追击和消念均由配置声明。有序资源以队列顺序为准，容量上限为 16。 [跨宗队列验收](../packages/game-rules/src/sects/jiujie-meridians.test.ts)
- `resolutionEffects` 中的 `nativeSpellHits` 和 `nativeImpactDamage` 读取当前目标在原生法连前的有效法术段数及实际影响量。`initialTargetAbsentStatusKinds` 检查出手前的状态，`targetAbsentStatusKinds` 检查结算当下。无相按这两个时点决定是否重新冰封，并用 `applyStatus.sealBase` 计算本次封印的基础概率。状态施加成功后，`applyBarrier.linkToAppliedStatus` 将护盾关联到本次施加的状态，`absorbsHealing` 声明该盾可被治疗消磨。周期伤害的 `onTick.damageMechanic` 在伤害修正后且量大于零时记录战报事件。
- `sampleCount` 最多独立抽样 20 次。分支内可读 `sampleCount`、`sampleTotal` 和本次抽样后冻结的 `sampleValue.<名称>`。命中的 `expandTargets` 保留已选席位，按原神通的合法目标池补足目标。指定 `recordActionTargets` 后，这批目标进入行动内命中和追击的目标记录，原指令的付款与手选目标沿用原报价。魔临无间读取同一配置抽样、展示概率和分配攻击，托管用最接近期望值的整数分配估算。
- 状态移除响应可用 `timing: "afterCommand"` 延到当前指令结束。条件在该时点检查，队列余量从 `sourceQueueHasSpace` 读实际容量。指令尾的响应在本次队列内结算一次，响应期间产生的移除不会继续排入同一队列。破冰追击用 `afterHits` 在整组打击完成后读取 `resolvedHits`。一次打击使目标当前气血与可被治疗消磨的盾量之和下降，才计入这组有效段数。
- 标量资源的 `resourceGainReactions` 可订阅首次达到上限或实际溢出。溢出效果通过 `resourceOverflow` 读取本次可用量，`maxUnitsPerRound` 限制回合累计。万窍的溢出按实际溢出的窍息计算回复。
- `revive.afterRevived` 只在成功复活后执行。`revive.chance` 在复活资格通过后判定并记录战报。`natural` 使用内核的自然复活入口。持续状态的 `onOwnerDowned` 在真实倒地后按状态原施术者和施加等级结算，`consume` 在尝试前移除状态。`changeStatuses` 可净化敌方负面或把原状态转给施法者，`afterChanged` 只消费实际变动的数量与封印信息。
- 驱散、净化、消耗和转移使用 `changeStatuses`。`selection.match` 的字段同时生效，`anyOf` 中至少一项须成立。`order` 指定排序，省略时沿用施加顺序。`change` 省略时驱散实际选中的实例，也可指定消耗、转移或复制。`common.consumeSelfStatus` 接受状态 ID，用于移除自身的准备状态。
- `selection.choices` 按声明顺序尝试候选组，首个有候选的组生效。每个 `take` 选一项，合计受 `maxCount` 限制。`targetPendingAction` 在行动中读取目标是否还有待处理的行动，在选指令时按行动尚待处理计算。`selfCleanseWhen` 允许受封者尝试自净，受封时只允许选自己，且所选状态须是唯一阻挡该神通的封印。
- 按类别批量清除用 `dispel.categories`。`chanceByClass` 可覆盖单个类别的驱散公式，`excludeStatusFlags` 可排除禁复活等状态。`order: "application"` 依照当前状态列表处理，`order: "newest"` 优先处理较晚施加的状态。清心和飞鸟用 `attributeToCaster: false` 保留自净归因，飞鸟通过 `deprioritizeStatusIds` 最后考虑失念。
- `afterChanged` 在单个目标实际发生状态变更后执行。`afterStatusGroup` 在原目标组全部尝试完毕后执行一次。`changedStatusCount` 和 `targetChangedStatusCount` 读取对应作用域的实际数量。`guard: "group"` 在第一笔变更前检查全组拦截，`guard: "target"` 在每个目标结算前检查。涤魂诀逐个目标检查拦截，跳过结算时已移除的候选，再按整组和各目标的实际驱散数结算附效。
- 同一钩子的 `order` 越小越先结算，未填写时按 0 处理。同值沿用绑定顺序。轮末普通结算先执行，白鹿回生和飞鸟在顺序 10 执行，现有轮末持续恢复等规则在顺序 20 执行。回生用 `sourceIsFirstStandingPlayer` 读取本轮行动排序快照，成功后才登记次数。
- `onHpDamage` 响应实际扣血，可用 `sourceIsEnemy` 和 `targetIsSelf` 只统计持有者受到的敌方伤害。苏醒在轮末按封印范围优先选择 `ordinarySeal`，净化成功后记录本场已用次数。灵兽主人可用 `beforeSkillEffects` 与 `sourceIsOwnedPet` 为自己的灵兽登记本次行动条件，通过 `resultModifiers.holder: "sourceOwner"` 配置该条件下的结果倍率。
- `onStatusResolved` 可用 `resolvedStatusWasSeal` 匹配封印模板，包含直接施加成功的封印。`originalResourceCost.<资源 ID>` 读取该项技能的原价。追思用它读取战意原价，并在当前指令成功后按回合限额补充战意。
- `passiveBorrowing` 声明可借被动、同族等价项及数量上限。`borrowPassives` 可逐项判定后随机裁减，或先判定一次再选一项。候选的监听在开战和续载时预留，获得后才生效。`releaseBorrowedPassives` 可整组归还，或从本场借得的被动中随机归还一项。合息通过状态移除响应归还被动。蓄羽沿用同一候选池和结算入口。
- `ownedPetProtection` 在直接物理攻击的命中判定前给首只在场自有灵兽一次护主机会。指令保护优先，回合限额在掷骰前消费。入伤或增伤要在护盾和最终倍率前修正时，使用 `resultModifiers.phase: "strikeBase"`。并击在第一段符合条件的计算时掷骰，同一行动后续有效段沿用结果。
- 人物倒地默认保留状态，剩余回合照常扣减，复活不刷新时长。死亡退场默认清除状态。仅在需要例外时填写 `defeatPolicy`，`removeOnDowned` 表示倒地也清除，`persistWhenDead` 表示死亡也保留。普通回血 `restoreHp` 只对站立单位生效。复活使用 `revive`，需要复活后净化时在 `afterRevived` 中使用 `changeStatuses`。驱散、受伤解除和技能指定的净化仍按各自规则结算。独立护盾倒地清除，绑定状态的屏障随状态保留或移除。
- `onBeforeDown` 仍可读取将倒地单位的资源和状态。`modifyResource` 的 `set` 模式可保留部分资源，`modifyStatusStacks` 调整现有层数，归零时用声明的原因移除。使用 `roundFactKey` 的效果在满足条件后每个施术者每轮只结算一次。
- 物理追击可在 `afterAction` 读取 `physicalStrikeAttempts` 和 `directPhysicalDefeatedTarget`。使用 `withTargets.select: "directPhysicalDefeats"` 取得实际击倒名单，`perTarget: true` 按击倒顺序逐个执行同组效果。派生追击用 `origin: "hook-derived"`，免计入本次主动击倒和物理段数。
- 法术打击的 `beforeImpact` 在打击通过拦截后、读取攻防面板前结算，可消耗本人施加的指定状态或按筛选条件驱散增益。天衍断枝与九劫收印使用同一结算入口。
- 天衍用 `chooseEffects` 选择普通、相生或相克法术，各分支明确声明自身的 `afterStrike`。烬垒和截流分别配置山河压伤的目标、强度及封印时序。
- `heal.afterHealed` 逐人响应实际恢复，`heal.afterHealing` 使用本次实际回过气血的单位数和人物数。若返蓝由某个受术者触发，先用 `targetIsSelf` 检查该受术者，再用 `restoreMp.self` 把法力记给施术者。
- 九宗的战斗包与经脉包都可以声明共用效果。新增神通时登记 `skill-learning.json`，需要经脉授权或触发时，将新增技能或被动绑定到相应节点。配置回归会把同一组新增 JSON 输入各宗正式加载器，并用各宗注册出来的技能、状态和经脉被动完成一轮战斗。
- 编写引用和公式时，使用内容表中已登记的状态、技能、资源和事实。跨宗引用的状态会随构筑带入。`strikeOverkill`、`hpDamage`、`statusDuration` 等结果只在有对应结果的阶段可读。加载器指出错误所在字段，并拒绝无门槛的静态状态响应环。运行时同时约束同一拥有者的同步重入和整条响应链的深度。
- `replaceStatusId` 在被覆盖技能的嵌套效果中替换 `applyStatus` 的施加 ID。条件、选择器和其他状态引用仍按各自声明执行。跟随本次施加状态的护盾可用 `linkToAppliedStatus` 复用施加结果。
- 大雷音的基础神通、授予神通与状态在 [战斗包](../packages/game-content/src/sects/data/daleiyin-combat.json)，经脉在 [经脉包](../packages/game-content/src/sects/data/daleiyin-paths.json)。配置新增神通或被动时补齐学习关系。经脉节点可授权神通及引用带 `hooks` 的被动。天衍的基础神通、状态与五行反应数据在 [天衍战斗包](../packages/game-content/src/sects/data/tianyan-combat.json)。现行经脉补丁支持法力、人数、标签、描述和替换状态。

## V6 行动封印

玩家文案中，人物的招式称「神通」，灵兽的招式称「技能」，装备招式称「器诀」。封印说明写明受限动作、持续时间与实际附效。例如「无法普通攻击或施展神通，物理防御和法术防御各降低5%」。

给实际生效的状态填写 `sealScope`。用 `skills` 封所有主动技能，用 `attack` 封普通攻击，用 `attackAndSkills` 物法双封，用 `arts` 封器诀，用 `all` 禁止行动。新增主动技能默认属于技能域，装备器诀由编译器标记为 `art`，野外捕捉入口用 `capture.asCommand` 声明独立指令；普通技能附带捕捉效果时仍受技能封印。物理、法术、固定伤害和治疗沿用同一张行动表。

状态仍分别定义命中、可驱散身份、持续时间、减防及强制普攻。经脉附封或重判直接引用状态 ID，延时封印在生效后的状态上填写范围。自身调息统一设置 `kind` 和 `selfRestriction` 为 `rest`、`immuneToSeal: true`、`dispellable: false`，沿用默认的倒地保留规则。从下一回合起在回合末钩子结束后倒计时，期间仅可防御、召唤或召还灵兽。整段触发属于追加施法时，钩子写 `followUpCommand: invokedSkill`，用一个顶层 `invokeSkill` 指定实际施放的技能。内核按该技能实际所属的技能或器诀领域，在消耗触发机会前判定。同一钩子的附效与该次施放共用触发机会；应独立生效的减防、反震等效果写在独立钩子中。经脉或装备钩子独立追加一次攻击时，用 `followUpCommand` 声明这次出手属于普攻（`attack`）或技能（`skill`），内核会在消耗触发机会前复核。持续伤害和受击反震沿用原触发规则。完整行动表与迁移清单见[封印定稿](combat-v6-seal-action-review.md)。

## 入门演出

各宗入门演出在[山门演出稿](../packages/game-content/src/performance/mountain-gate-arrivals.ts)中写抵达时的见闻和名册前的问答。新人从刚听到或看见的事问起，掌籍弟子回答门里教什么，来历随问题带出来。山门图可作为演出底图。听完接引介绍，玩家可重选去处，拜入由服务端准入策略和幂等事务处理。

[初习流派演出](../packages/game-content/src/performance/sect-first-path.ts)按当前宗门的流派编号取 NPC 台词。每一路用交手的例子讲清打法，在玩家选择前交代日后的切换方式。选项从服务端的流派列表生成，启用使用现有的构筑版本校验。已有流派的弟子在参悟处切换流派并管理经脉。

## 组织与展示

普通宗门复用标准准入、任务、晋升、设施和经营流程。新增宗门时，在[生产组织目录](../packages/game-rules/src/sect-organization/production/productionRuntime.ts)注册组织模块及可选展示主题，并在 V6 宗门注册表接入战斗内容。两处使用同一稳定宗门 ID。组织目录负责社会玩法，战斗注册表负责技能与进度。

宗门地图、设施名称、房间与对话放在各宗的 `presentation.ts`。场景与设施标签按键覆盖，热点列表整体替换。自定义地图需要完整热点和替代文本，热点 ID 必须唯一。宗门仅在自定义执行器、奖励或组织策略确有需要时扩展标准行为。 [宗门组织模块](../packages/game-rules/src/sect-organization/README.md)
