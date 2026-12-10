# V6 战斗内核第二轮收敛方案

第一轮已把九宗现有结算迁到配置，待完成的是**让这些配置共享更少、更稳定的执行语义**。内核应优先合并效果执行、承伤结果和状态实例生命周期。减少同一事实的写入、计算和解释次数，比减少几个文件或把字段继续搬进 JSON 更能降低维护成本。

已提交基线为 2026-12-10 的 `d21fd9e5b`，对照改版前 `a2563784f`。另核对了审查时的未提交战斗改动。方案保持九宗现有打法、数值和跨宗互动，以可核验的行为差异作为单独修正。 [原方案与实施验收](combat-v6-json-authoring-review.md#实施验收) · [初次复杂度体检](combat-v6-engine-complexity-review.md)

## 已完成的改造与尚待收敛的部分

| 项目 | 实际进度 | 证据 |
| --- | --- | --- |
| 九宗现行配置入战 | 71 个主动、289 个非主动定义、87 个状态、378 个经脉节点。递归遍历编译后注册项，专属 `rule` 为 **0**。八份宗门结算模块已删除 | [注册表](../packages/game-content/src/sects/registry.ts) · [规则集](../packages/game-rules/src/combat/daoyou/index.ts) |
| 经脉与数据加载 | 通用效果、状态与钩子有公用形状，经脉补丁 **44 → 5**。各宗仍约束不同的资源与效果外形，白鹿、万窍、天衍仍有配置展开逻辑 | [共享效果](../packages/game-content/src/sects/combat-effect-shapes.ts) · [构筑编译](../packages/game-rules/src/sects/compiler.ts) · [白鹿](../packages/game-content/src/sects/bailu-pack.ts) · [万窍](../packages/game-content/src/sects/wanqiao-pack.ts) · [天衍](../packages/game-content/src/sects/tianyan-pack.ts) |
| 通用执行 | 共用同一个 `applyEffect` 分派函数。主动、嵌套分支和被动仍各做一遍目标、条件、额度和上下文组装 | [主动](../packages/combat-core/src/action.ts) · [嵌套](../packages/combat-core/src/effects.ts) · [被动](../packages/combat-core/src/passives.ts) |
| 预览与托管 | 费用、部分固定伤及盾量读配置。预览、托管仍有按门派或技能分支，也有重新解释嵌套效果、目标与结果的逻辑 | [预览](../packages/game-rules/src/combat/skill-previews.ts) · [托管估值](../packages/game-rules/src/combat/auto-utility.ts) · [默认重选](../packages/game-rules/src/combat/auto.ts) |
| 发布验收 | 提交已有固定种子、构筑、混编和回放样本，以及全量测试、类型检查、构建和 lint 记录。文档把浏览器、目标环境快照及发布放在维护窗口验收 | [配置化实施验收](combat-v6-json-authoring-review.md#实施验收) · [九宗配置测试](../packages/game-content/src/sects/configured-effects.test.ts) · [构筑与混编测试](../packages/game-rules/src/sects/configured-combat.test.ts) |

### 复杂度增长的位置

| 生产 TypeScript | 改版前 | 已提交改版 | 净变化 |
| --- | ---: | ---: | ---: |
| 内核 | 8,246 | 9,973 | **+1,727** |
| 战斗规则、自动战术和预览 | 12,759 | 9,399 | −3,360 |
| 宗门构筑规则 | 1,617 | 1,431 | −186 |
| 宗门内容加载和校验 | 3,585 | 4,170 | +585 |
| 战斗领域模型 | 2,078 | 2,039 | −39 |
| 合计 | 28,285 | 27,012 | **−1,273** |

按 Git 对象统计生产 TypeScript 物理行，含注释和空行，排除测试、JSON、Schema 与编译产物。内核增加 **20.9%**，跨五处 TypeScript 减少 **4.5%**。内核新增量里，`effects.ts` 增 378 行、`types.ts` 增 343 行、`status.ts` 增 210 行、`expr.ts` 增 148 行，合计 **1,079 行，约占净增量 62%**。这四处适合优先看执行结构、数据形状与重复事实。宗门作者 JSON 从 10,475 行增到 16,501 行，其中包含原 TS 搬出的内容及新增战斗包。共用 Schema 单文件 14,425 行，不能把它当成同等规模的手写内核。 [效果执行](../packages/combat-core/src/effects.ts) · [运行时类型](../packages/combat-core/src/types.ts) · [状态](../packages/combat-core/src/status.ts) · [表达式](../packages/combat-core/src/expr.ts)

效果枚举由 **36 → 50**，删掉 1 个旧 `rule`，增加 15 个效果类型，钩子和战报枚举仍为 33 和 35。按编译后九宗内容递归计数，**15 个新类型中 12 个当前只被一个宗门使用**。其中 `withTargets` 和 `chooseEffects` 各覆盖 6 宗，`changeStatuses` 覆盖 3 宗，是首批保留并收敛的骨架。单宗使用仅表示实践覆盖小。例如无相确实需要有序容量，幽都确实需要提前结算毒跳，二者不能按使用频次删除。应检查队列操作和状态时钟能否共享生命周期，而不是再给每个内容命名一个内核入口。只查原始 JSON 会漏掉白鹿加载器展开的 `sampleEffects` 和 `afterResolved`，此后的统计应同时追踪作者包、编译结果和灵兽／装备调用。 [效果枚举](../packages/combat-core/src/enums.ts) · [白鹿编译](../packages/game-content/src/sects/bailu-pack.ts)

### 正在进行的修正

测量时工作区内核为 9,983 行，与已提交版本相比约多 10 行。工作区已看到主动、分支和钩子共享 `claimWhen` 一类的额度登记，钩子加了重入保护，主伤害、分伤、延后反伤开始共用 `writeDamage`，并在改状态引用、阶段校验、九劫预览与估值。把这些视为当前修复的候选落点。静态核对后，三条效果遍历仍并存，分伤仍单独做屏障与归零调度，预览仍有专属分支。后续第一批应基于这些改动的实际合入结果继续归并。 [条件与额度](../packages/combat-core/src/when.ts) · [钩子](../packages/combat-core/src/passives.ts) · [承伤](../packages/combat-core/src/damage.ts) · [内容校验](../packages/game-content/src/sects/authoring-expressions.ts) · [预览](../packages/game-rules/src/combat/skill-previews.ts)

## 应留下的内核模型

| 概念 | 内核掌握的最小语义 | 配置继续控制的内容 |
| --- | --- | --- |
| **行动** | 根指令、一次施法、一次派生动作、实际目标组。明确资格、支付、行动末尾与终局 | 指令域、替换形态、选靶优先级、费用、是否再进指令链 |
| **结算** | 打击与防护、恢复及复活、状态变更等都有明确结果。实际改血、归零、消费与事件各有唯一入口 | 多段、比例、时点、减免系数、派生来源、费用或命中的触发条件 |
| **状态实例** | 持有者、来源、种类、实例身份、生命周期、实例保存的参数。屏障保有明确的量与链接 | 强度、叠层、同源刷新、驱散权、快照、周期任务与移除反应 |
| **资源与额度** | 标量、有序有限队列、持续冷却及统一额度登记。按动作、回合和整战分域 | 容量、花费、阈值、溢出、收回规则、每种动作能触发的次数 |
| **选择与响应** | 一种条件检查和目标选择路径，有限分支、抽样，阶段允许的响应和结果字段 | 门派反应表、伤害／治疗后效果、按概率或优先级选择、各流派打法 |

保留物理、法术和固定伤的计算差异。保留支付、失血、承伤、复活的输入许可及战报区别。保留标量和队列的不同数据结构。精简目标是让它们共用同一结算阶段、响应入口和结果读取方式。沿用现有 `SkillDef`、`SkillEffect` 等契约逐条替换，先在动作执行路径中删除重复实现，再考虑把稳定的规范形状暴露给作者。这样可保留九宗的 JSON 能力并避免同步改写所有内容包。

## 第 1 批先合并三条效果执行路径

**起点**是工作区已有的额度登记和重入修正。把 `action.ts` 的 `applyDeclaredEffects`、`effects.ts` 的 `applyBranchEffects` 与 `passives.ts` 中的子效果循环归并成一个列表执行入口。复用现有选择、`matchesWhen` 和效果分派；同一处做目标绑定、条件检查、限额声明和结果传递。行动、分支、被动只提供来源、所处阶段、已有目标和执行粒度。保留明确的逐目标、整组、无目标三种语义，照拂治疗分摊、群法、自己回能和状态响应。钩子的阶段修正继续作用于有对应字段的结算阶段，避免在主动效果表里放空处理。 [主动循环](../packages/combat-core/src/action.ts#L1114) · [嵌套循环](../packages/combat-core/src/effects.ts#L324) · [被动循环](../packages/combat-core/src/passives.ts#L190)

把「每回合一次」「每个目标一次」「一个动作内沿用首次抽样」统一到有作用域的额度登记。`oncePerRound + limitKey`、`roundFactKey`、同动作抽样缓存，优先用同一读写机制。用量上限里的气血、战意额度可以共用记录位置，尝试次数与实得总量保留类型区别。配置须明确在尝试、命中或实际成功时消耗；执行器支持失败撤销或只在结果成功后确认。反应防重入复用已有保护，核对同响应重入和多响应互相触发，禁止用换一种嵌套方式绕过限额。带推演和报价的入口复用纯条件判断，实际执行才消耗随机与次数。 [回合标记](../packages/combat-core/src/chance.ts) · [条件消费](../packages/combat-core/src/when.ts) · [修正抽样](../packages/combat-core/src/modifiers.ts)

**当批删减**是两个重复遍历主体、等义的额度写点、死目标分支。先核实 `secondaryOwnedStatusKind`、`fillPriorityPassives`、`reserveExtraCost` 和 `delayedRevivalThenSpeed` 当前生产定义的作者及旧快照使用范围。已确认无消费者的字段同时退出类型、加载器、战术和内核。用白鹿状态响应、百兽概率与额度、大雷音群疗和九劫嵌套效果交叉验收。一个限额声明分别写在主动、分支或被动时应按同一契约生效，仍可声明是否按组或按目标消费。 [目标选择](../packages/combat-core/src/targeting.ts) · [白鹿形状](../packages/game-content/src/sects/bailu-shapes.ts)

## 第 2 批用同一份结果结算伤害和恢复

现有 `resolveStrike` 已返回扣血、溢伤、击倒等数据，但 `handleHit` 另做命中组统计，还用施法前后「目标气血加控制盾」的差来推算无相有效段。 `currentAction` 又保留实扣、击倒、来袭对象和本体段等数组。分伤的工作区改动共用了写血记账，保护、来源分伤和派生溢伤仍各自解释哪些阶段适用。 [打击和分伤](../packages/combat-core/src/damage.ts) · [打击组统计](../packages/combat-core/src/effects.ts#L903) · [行动上下文](../packages/combat-core/src/context.ts)

让一次打击明确交付原选对象、实际受击对象、命中或拦截、各类型吸收、进入气血的名义量、实际扣血、最终击倒及正溢伤。保护、分伤、周期伤、重用溢伤值的伤害共用实际承伤与归零写点，路由声明各自的吸收和反应资格。历史 `Damage.amount` 有自己的战报语义，依然由统一结果按旧口径投影。大雷音代受、万窍溢伤、红尘击倒、九劫苏醒、无相有效段分别作为试验，确认读取的是同一结算的不同字段。全盾吸收、冰层被打薄、免死后仍站立、保护者先倒、恰好击倒以及反震同归都应有独立断言。

**当批删减**是重复的血量差推导、同一行动事实的重复数组、能由有类型结果替换的承伤回调组装。 `afterStrike`、`afterHits`、`afterAttack`、`afterAttempt` 分别对应单段、同一目标的段组、命中后施法效果和行动尝试结束。保留不同阶段，归并其执行入口和结果生产方式。治疗与复活同样先返回实际结果，再处理逐人／整组响应，可据此压缩 `afterHealed`、`afterHealing` 的重复组装。等旧订阅全部有映射时，再删除冗余钩子。高风险的 `deferFatalRetaliation` 与「宠物付血复活」先核对测试与旧快照，确认行为归到通用时序后再退役。 [归零和终局](../packages/combat-core/src/session.ts) · [反震同归测试](../packages/combat-core/src/deferred-retaliation.test.ts)

## 第 3 批统一状态与选靶，简化单宗字段

**状态以同一份实例为准。** 让应用、同源刷新、强度择优、叠层、移除、转移都经同一生命周期。 `removeStatus`、`dispel`、`changeStatuses` 当前分别用不同候选与回调形状。归并筛选、优先级排序及实际变动结果。强制移除、随机驱散、状态转移继续核对各自的资格和归因。大雷音「我入地狱」以原实例转移，保留来源、施加等级和已存快照。天衍断枝、九劫收印共用命中后影响前的移除能力。对白鹿「施封但免疫」、九劫「同源电芒刷新」、无相「破冰或治疗融冰」分别检查实际结果。 [状态选择](../packages/combat-core/src/status.ts#L498) · [效果处理](../packages/combat-core/src/effects.ts#L465) · [移除入口](../packages/combat-core/src/status-removal.ts)

**周期由状态时钟推进。** 当前 `tickStatuses` 对周期治疗特殊保留，`bindPeriodicHealing` 又单独扫描单位、处理轮末动作并移除到期状态。合并生命周期所有权，周期毒、周期疗和提前触发共用已存的状态参数和下一次到期点。允许同一回合有早、晚两个实际时段，保持回生在当前轮末顺序、满血转向、原施加目标组去重。状态与盾层通过实例链接，禁止用同 ID 新盾替换渡劫锁定的旧盾。保留无相控制盾、九劫法术盾与红尘物理格挡各自的吸收规则。 [状态时钟](../packages/combat-core/src/status.ts#L354) · [周期恢复](../packages/combat-core/src/periodic-healing.ts) · [屏障](../packages/combat-core/src/barriers.ts)

**选择共用同一组合法性、排序与支付语义。** 先用合法池、顺序／有限抽样、数量、主对象和补位表示 `targeting`、`withTargets`、`expandTargets` 和部分钩子目标选择。形成一次选择结果，显式区分选择时快照和行动时的重验。主动选择和效果内重选共同保护存活、归属、隐身、复活资格。目标替换、追加人数、按人数费用、出手前兽形和锁盾使用现有报价阶段。允许预选和执行读不同战况，始终共用合法性规则。 [合法池与补位](../packages/combat-core/src/targeting.ts) · [指令报价](../packages/combat-core/src/query.ts) · [费用和锁盾](../packages/combat-core/src/requirements.ts)

**当批删减**是第二套周期过期处理、状态候选重复实现、目标选择的等义字段。削掉 `extendBarrier`、`modifyStatusStacks` 一类单场景入口时，先验证其现行能力能落到同一类型的状态／屏障更新。独立的护盾破损和毒跳时点仍按实际操作定义。对随机组合只需把“抽一次”“逐目标抽”“重复抽并计数”交给同一有界抽样入口，保持白鹿和无相的取样次序及次数。分支按首个满足条件选择，与随机抽样分别保有确定语义。 [效果分派](../packages/combat-core/src/effects.ts#L40) · [随机入口](../packages/combat-core/src/chance.ts)

## 第 4 批收口作者格式、预览与托管

**作者结构压缩到真实复用处。** 把可复用结构在加载边界归一，宗门包校验继续负责心法、经脉位置、命名空间与引用。仅保留数据化反应表、资源声明和有限效果列表。为状态选择或时点补字段之前，先检查上一批的公用选择与结果能否组合。注册层共享效果树的遍历及引用／相位校验，合并校验、攻击技能识别和预览中对嵌套结构的重复遍历。已定稿的经脉补丁继续只支持五项活用语义；若需要替换嵌套状态，编译器应能按明确目标定位并检查匹配数量。无相完整念池、百兽借用能力、天衍生克表分别用另一宗或资产夹具验证可依 Schema 声明，而无需为每宗新增加载器分支。 [九劫加载器](../packages/game-content/src/sects/jiujie-pack.ts) · [无相加载器](../packages/game-content/src/sects/wuxiang-pack.ts) · [攻招识别](../packages/combat-core/src/skills.ts) · [经脉补丁](../packages/game-rules/src/sects/compiler.ts#L279)

**预览与托管复用只读参数。** 从有效技能取同一份配方、合法目标和已知变体，用公开信息生成估计。保留托管策略对救援、点杀、抢速的不同偏好。移除按神通 ID 重新造一份系数及目标规则，JSON 改一个价格、人数、持续或倍率时，实战、预览及估值一起变化。首批验证用现有的九劫法盾和飞霆，再检查天衍生克、无相队列和大雷音复活资格。所有读路径保持无副作用，公开 PvP 继续只消费可见战况。 [九劫共享参数](../packages/game-rules/src/combat/jiujie-estimates.ts) · [托管目标解释](../packages/game-rules/src/combat/auto-utility.ts#L190) · [战斗观察](../packages/game-rules/src/combat/auto-observation.ts)

## 完成标准

| 指标 | 已提交基线 | 下一轮交付条件 |
| --- | --- | --- |
| 效果列表执行路径 | 主动、分支、被动共 3 路 | **3 → 1**。有一处选靶绑定、条件、额度和效果写入。阶段不同的调用方复用该入口 |
| 伤害与周期生命周期 | 常规、分伤、延后反伤仍有独立结算调度；普通周期与周期恢复分别处理到期 | 同一承伤结果供所有消费方读取，保护路由保留实际差异。状态到期由统一时钟管理 |
| 九宗作者覆盖 | 已迁的 71 个主动，专属 `rule` 为 0 | 继续为 0。代表性机制换 ID 和参数，跨宗或交给灵兽、装备后只修改配置，能从正常入口构筑及执行 |
| 体积与语义 | 内核 9,973 行、跨五处 27,012 行、50 种效果类型 | 第 1 至 3 批逐批记录净删减，内核与这五处生产 TypeScript 到阶段完成均应下降。约 **9,000 行**可作首轮复核线，实际以删除重复执行入口、同一事实没有第二写点和可维护性为准 |
| 关键行为 | 已有固定种子战斗和回放回归 | 相同种子、构筑、指令和可见输入下，核对事件次序、单位与资源状态、`rngState`、续载及终局。变更的限额或错误修正单列预期 |

建议先交付「三条效果执行路径合一」这一项。第一笔改动可以从已有嵌套限额回归切入，同步跑白鹿状态响应、百兽概率、大雷音群疗和九劫分支四类组合。能删掉旧循环，并让同一限额和目标规则稳定跨场景复用，再扩大到伤害及状态。第一轮若临时需要旧形状适配，按批让适配退出生产结算，避免同时长期维护原格式、转换格式和新执行格式。

发布前要在赛局、修炼等正常入口验证原选目标、先保护后出手、临时复活、反应链、双方同归、快照续载与回放。改执行意义或快照形态时，匹配还原所要求的引擎／规则版本，明确活动对局兼容或先排空。用现有冻结事件与时间线核验历史回放。 [单人战斗还原](../packages/game-rules/src/combat/encounter/host.ts) · [对局版本校验](../packages/game-rules/src/combat/arena.ts) · [版本定义](../packages/game-domain/src/combat/versions.ts) · [测试规范](testing.md)

## 本次核验

在隔离目录用 `git archive d21fd9e5b` 取已提交基线，使用固定 pnpm 和锁文件离线安装后执行 `pnpm run test`，六个共享包重新构建，**309 个测试文件、1,100 个测试通过**。用 `git show`、`git diff`、`rg`、物理行统计和隔离目录中编译出的正式注册表核对规模、九宗数量、效果覆盖及工作区差异。另检查了报告的 64 处仓库链接、表格与 Git 空白。本轮交付方案，工作区其他改动只做静态核对。应用 lint、独立类型检查、应用全量构建、浏览器与目标环境核验本轮未运行。
