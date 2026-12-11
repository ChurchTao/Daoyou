# V6 战斗内核健康体检与从头设计

基线 `9187e5e07`，当前运行版本 `combat-v6.4`。本轮审查 V6 执行链、九宗战斗和经脉配置、构筑装配、预览与托管，以及换代时需要满足的宿主和回放约束。运行行为以当前代码和用例为准，设计意图参照既有宗门迁移稿。下文的新接口和 JSON 是设计规格。 [版本戳](../packages/game-domain/src/combat/versions.ts:4) · [已有重建方案与历轮记录](combat-engine-clean-slate-design.md)

## 结论

建议**从头定义运行契约和作者格式，按机制替换现有执行链**。九宗的主要实战效果已经配置化。剩余复杂度主要来自同一机制的多套入口、跨效果传值的阶段事实和隐式上下文，以及预览、托管对技能规则的重复解释。部分流程细节也落在了作者配置里，可以由编译器归一。

先定下引擎唯一的行动、打击、实例和付费契约。让 71 招、所有节点和灵兽、功法、道装、敌人共同检验这些契约。只有宗门拿掉专属执行和计算后，给现有机制换施术者、状态或触发条件也能只改 JSON，才算达成配置化。

| 内核基线 | 非测试 `.ts` 文件 | 行数 |
| --- | ---: | ---: |
| `d6fc318b5` 初期 V6 | 24 | 3,329 |
| `97a73f668` V6 接入幻境和天骄榜 | 26 | 5,201 |
| `d21fd9e5b` 九宗统一配置与共享结算 | 37 | 9,973 |
| `9187e5e07` 本次审查基线 | 42 | 9,721 |

初期目录取 `src/shared/engine/combat-v6/core`，当前目录取 `packages/combat-core/src`。统一按 Git 树中的换行数统计，排除 `*.test.ts` 和 `*.spec.ts`。当前约为初期的 2.9 倍，较九宗统一结算时净减 252 行。进一步合计内核、内容宗门、规则宗门、规则战斗、领域战斗五个目录，同期从 27,011 降到 25,533 行。后续体检同时看跨包总量、每种玩法事实的权威写入点、作者语义数量和只能服务单一技能的分支。 [当前包依赖方向](architecture-boundaries.md:15)

## 现行实现的收敛优先级

主路径已统一到 `BattleSession → resolveRound → 行动 → executeEffects → resolveStrike`。练功、野外等遭遇模式、擂台和天骄榜将编译后的定义交给内核。`effectInstances` 已是效果的结构存储，主要承伤也已共用提交路径。公式编译、状态批量变更、行动影响/击倒及标量资源入账经过近几轮收口。以这些代码和测试为基础继续做减法。 [回合管线](../packages/combat-core/src/pipeline.ts:9) · [遭遇 Host](../packages/game-rules/src/combat/encounter/host.ts:157) · [擂台恢复](../packages/game-rules/src/combat/arena.ts:49) · [实例存储](../packages/combat-core/src/effect-instances.ts:42) · [前八轮实施记录](combat-engine-clean-slate-design.md:173)

| 优先级 | 当前证据 | 保留、合并或退役 |
| --- | --- | --- |
| 1 | `hostileAction`、`afterCommand`、`currentAction`、`invocations` 和 `reactions` 各存一部分执行上下文。拦截把目标账本写入原指令或施法，`HookBus` 的可变载荷同时用于改值和通知。 [上下文](../packages/combat-core/src/context.ts:39) · [拦截](../packages/combat-core/src/action-guard.ts:17) · [钩子](../packages/combat-core/src/hooks.ts:58) | 建立原指令、施法、段范围。在范围内声明阶段、资格及额度。计次从哪个范围取得由类型约束，合并重复拦截账本和阶段输入组装。保留早晚生效、触发机会与成功次数的差别。 |
| 1 | `targetCount`、`effectTargetCount` 分别解释阈值和人数表达式。报价按候选前缀取人数，执行还做席位排序、补位和可选加人。要求层可验证盾实例，扣款阶段再按盾 ID 消耗。 [人数入口](../packages/combat-core/src/targeting.ts:127) · [效果与报价选靶](../packages/combat-core/src/targeting.ts:221) · [盾费用校验](../packages/combat-core/src/requirements.ts:64) · [扣盾点](../packages/combat-core/src/action.ts:711) | 统一目标计划和报价阶段。将首选、候补、额外席位、实际接触者明确入模。支付携带已验证的实例句柄。统一规则中的人数逻辑，同时让当前确有差别的最少人数、附加修正和随机阶段显式声明。 |
| 1 | 每笔承伤走共享扣血，单段结果、组内聚合、行动影响与击倒、法连前快照还在不同位置累积。修正型溅射和 `splashDamage` 走相同末端，减免和通知资格各自选择。`surviveFatal` 直接设置 1 HP。 [承伤提交](../packages/combat-core/src/damage.ts:277) · [组结果](../packages/combat-core/src/damage.ts:520) · [溅射](../packages/combat-core/src/effects.ts:909) · [法连前结果](../packages/combat-core/src/action.ts:795) · [免死写点](../packages/combat-core/src/effects.ts:174) | 每类结算事实只写一次，从同一事实构造阶段视图。将溅射、固定派生段和毒伤的减免与资格归入有限策略。免死成为归零阶段结果，保留后续复活、历史倒地和最终站立之间的区别。 |
| 2 | 效果实例共存于一个容器，附属盾仍映射持有状态的 ID、来源与期限，持续治疗独立处理结束一跳。`modifyStatusDuration` 仍自己过滤、打乱并截取候选。 [盾绑定](../packages/combat-core/src/barriers.ts:174) · [时钟](../packages/combat-core/src/status.ts:370) · [治疗周期](../packages/combat-core/src/periodic-healing.ts:46) · [延长状态](../packages/combat-core/src/effects.ts:142) | 附属盾从持有实例读取身份和期限，共用实例查询、时长变更与调度。独立屏障衰减、轮末毒跳、最终治疗跳等保留明确策略和退出原因。 |
| 2 | 无相式队列按各颜色的位置重建，每次更新又分别写位置和数量。百兽借用同时写记忆和 `owner.passives`，恢复时还要预注册候选以稳定顺序。 [队列](../packages/combat-core/src/resources.ts:60) · [借用](../packages/combat-core/src/passive-borrowing.ts:9) · [被动注册](../packages/combat-core/src/passives.ts:29) | 使用一条有序队列，数量派生。能力授权用有来源的授予记录，激活集合派生，保留同族去重、上限、离场回收和恢复顺序。 |
| 3 | 恢复入口与构造器重复复制快照。`isActionable` 是 `isStanding` 的同义入口。延迟致命反击的配置在本仓库搜索中只找到执行支持和测试。 [构造器](../packages/combat-core/src/session.ts:48) · [恢复](../packages/combat-core/src/session.ts:323) · [单位判定](../packages/combat-core/src/units.ts:82) · [延迟反击用例](../packages/combat-core/src/deferred-retaliation.test.ts:45) | 去掉多余复制和确认无消费者的别名。对只见测试的选项再查冻结资产和业务意图，未采用则退役公开配置。同归和已承诺行动尾结算仍按已确认玩法验收。 |

`9187e5e07` 已移除行动级标量资源获得汇总。有效气血恢复的单回合上限仍有功法来源，应按真实回复事实继续核算。 [功法实际用例](../packages/game-content/src/manuals/data/combat-recipes.json:992)

### 配置化的实际断点

| 发生在哪一层 | 现在能确认的问题 | 收口方式 |
| --- | --- | --- |
| 战前装配，有实战影响 | 道装战意折扣由人物投影写死白鹿两招、九劫一招。白鹿两个心法等级事实由投影硬接线。器蕴还有按机制生成效果的 TypeScript 分支，练功内容维护较窄的平行战斗类型。 [装备投影](../packages/game-rules/src/combat/projection/project-character-equipment.ts:181) · [心法事实](../packages/game-rules/src/combat/projection/project-character-equipment.ts:210) · [器蕴编译](../packages/game-content/src/equipment/special-compiler.ts:8) · [练功 Schema](../packages/game-content/src/combat/training/pack.ts:48) | 用数据声明费用折扣适用的费用类别及能力属性，心法等级使用统一的具名构筑参数。器蕴按有类型配方编译，训练扩展共享战斗正文的合法子集。 |
| 编译和构筑约束 | 块展开、引用和阶段校验已经共用，单位的有效同 ID 技能也有隔离。当前已登记的符号与构筑实授的资源、队列、能力还要经过不同的检查。跨宗引用已能递归补齐状态。 [效果块](../packages/game-content/src/sects/combat-authoring.ts:135) · [符号表](../packages/game-content/src/sects/authoring-symbols.ts:39) · [跨宗状态](../packages/game-content/src/sects/registry.ts:46) · [构筑编译](../packages/game-rules/src/sects/compiler.ts:298) · [单位有效定义](../packages/game-rules/src/combat/projection/character-battle-skills.ts:4) | 保留共享入口，在编译时区分可见符号与可用绑定。按有效构筑校验资源、队列、内部能力引用和互斥变体。基于同一个参数声明派生结构校验和读端说明。 |
| 托管，有指令选择影响 | 九劫风雷韵动的 `1.80 × 心法等级`、电芒增伤 `1.12/1.18` 以及渡劫的段倍率在托管再算一遍。大雷音提交时净化/转移估分引用基础技能定义。通用估值对伤害修正仍有无相专属条件。九劫、大雷音、幽都、天衍等默认托管有专用策略，百兽也有默认规则和重选处理。 [托管入口](../packages/game-rules/src/combat/auto.ts:72) · [九劫估分](../packages/game-rules/src/combat/auto-jiujie.ts:85) · [大雷音估分](../packages/game-rules/src/combat/auto-daleiyin.ts:98) · [通用估分](../packages/game-rules/src/combat/auto-utility.ts:438) · [百兽默认规则](../packages/game-content/src/combat/auto-strategies.ts:17) | 策略用数据表达治疗救急、驱散或留资源等偏好。实战系数、当前候选、资格及有效变体从共用查询取得。相同公开敌方视图应给出相同托管决策。大雷音攻击回退当前使用内部可恢复气血排序，需以同公开血条、不同隐藏伤势做对照。 [大雷音排序](../packages/game-rules/src/combat/auto-daleiyin.ts:45) · [攻击回退](../packages/game-rules/src/combat/auto-daleiyin.ts:179) · [擂台可见性](../packages/game-rules/src/combat/arena.ts:151) |
| 预览与交互 | 无相开藏直接打印 7 回合、3 容量、12% 忽防。天衍反应的说明另存有蒸腾 18% 等数值。玩家端用 `current === 7` 判断万窍聚声并影响排列。万窍和白鹿也有依赖固定数值或模拟具体段结果的预览特例。 [无相预览](../packages/game-rules/src/combat/skill-previews.ts:154) · [万窍与天衍预览](../packages/game-rules/src/combat/skill-previews.ts:245) · [万窍指令面板](../apps/web/src/components/feature/combat-v6/CombatV6Commands.tsx:73) | 资格、阈值、持续时间、支付和可见的预计值引用有效定义。文案可装配已编译参数。隐藏信息、概率分支或后续反应按可见事实返回区间或条件。 |
| 战报与演出 | 电芒归属、无相冰封和若干反应句子按 ID 格式化。回放冻结了事件、时间线和展示资料，播放器仍用当前共享格式化器。 [状态投影](../packages/game-rules/src/combat/presentation.ts:100) · [战报格式化](../packages/game-rules/src/combat/battle-log.ts:233) · [冻结归档](../packages/game-rules/src/combat/replay.ts:35) · [回放播放器](../apps/web/src/components/feature/combat-v6/CombatV6ReplayPlayer.tsx:75) | 内容声明机制名称、展示模板和所需的事件属性。通用渲染处理有类型的事实及来源可见性。保留历史文案时使用归档约定的展示数据。 |

宗门 ID 的静态注册、学习目录、组织身份、用户文案及阵容表属于目录。通用伤害、复活与 PvP 恢复衰减属于规则。配置化验收针对，给定这些规则后，神通和状态的资格、时点、成本、参数、目标与结果能否由同一份数据驱动。 [九宗目录](../packages/game-content/src/sects/registry.ts:30) · [道友规则](../packages/game-rules/src/combat/daoyou/index.ts:70)

## 从头设计的执行契约

### 状态、范围与时序

内核执行 `resolveRound(定义集, 战局状态, 指令集) → 下一战局状态 + 有序结算记录`。战局保存 RNG 状态、战位与所属关系、当前资源、效果实例、冷却、已宣告时钟和有限记忆。定义在战局期间冻结，单位可绑定各自的构筑变体。公式、属性栈和合法目标是从这两份数据计算的只读值。JSON 不能直接写战局字段。

- **回合**依次推进轮首期限和轮首效果、确定行动顺序、打开防御及保护窗口、执行各角色原指令、处理轮末并裁定结果。所有派生动作使用当前顺序中明确定义的执行位置。
- **行动**由原指令、一次或多次施法、一个或多个打击段构成。反击、法连、追击、调用神通带父来源、触发资格和额度。整组内目标有稳定序号，失去主目标后其余槽位保持原序号。新选靶要显式声明重选发生的时点。
- **报价与实际支付**由同一个计划函数生成。报价有确定费用、可选额外费用和无法公开的估计。它只读取可知信息，消费零 RNG。执行时重验指令、目标、费用和锁定的实例，再决定随机选择和支付。支付计划区分整次施法与每人费用，包含先预检最高消耗再按实际结算的情形。普通施法、附带兽形、原盾支付与血量后备同走费用计划，并显式指定何时能使用后备。
- **打击**以合法性和拦截开始，经接触判定、命中前影响及重新读防御、伤害公式、保护和分配、吸收、改血、归零处理，输出一份有身份的打击事实。保护只改变谁受伤，原选目标、逻辑主目标、实际接触对象和实际承伤者分别可读。伤害为零、盾吸收、扣血和最终击倒分别表达。
- **反应**采用有限结算窗口。读写相依的命中前动作在指定窗口完成，数值修正只返回该阶段类型的值，后续效果在事实确认后触发。每个规则声明主体、阶段、来源过滤、优先级和作用域额度。内核固定同优先级的稳定顺序。嵌套前先预留额度，保留原指令级总预算。反击的计算、扣血和归零允许按玩法契约分时，终局识别同归，并在规则允许时结清已承诺的行动尾效果。 [护持及承伤断言](../packages/combat-core/src/status-source-and-mp-shield.test.ts:255) · [延迟反击断言](../packages/combat-core/src/deferred-retaliation.test.ts:45) · [嵌套额度断言](../packages/combat-core/src/phase-3-primitives.test.ts:83) · [行动尾断言](../packages/combat-core/src/target-selection.test.ts:125)

结果有明确归属。`StrikeResult` 给出接触结论和有序承伤行，承伤行保存计算前后、普通盾和控制盾吸收、法力抵扣、实扣、最终倒地与正溢伤。`CastResult` 和 `ActionResult` 只聚合实际需要跨段或跨施法立即引用的事实。聚合状态由已确认的结算更新一次。回复、扣费、状态变更也各自返回一份结果。临时结果直接绑定在当前效果序列，整个战场只通过窄接口读取已确认事实。最近来源、前一轮命中或反应等确实跨窗口的事实用定名、有类型、有期限的记忆表达。战报、演出和授权视图消费结算记录。

### 允许写入的原语

| 原语族 | 有哪些必要语义 | 用它组合出的机制 |
| --- | --- | --- |
| `strike` | 接触与承伤策略、公式或已算出的来伤、分段、目标身份、下限、来源与可触发资格 | 物法固、毒伤、护卫分伤、反击、溢伤追击。分配各行共用改血和归零底层，明确哪些派生段可触发保护、吸血或追击。 |
| `recover` / `revive` | 治疗与精确恢复的资格及上限、实际恢复。复活单独校验生死和封禁 | 治疗、吸血、周期恢复、神佑与普通复活。共享 HP 提交，命中和费用语义仍各有类型。 |
| `resource.change` | 有界标量或有序队列。明确付款、外部扣减、恢复、入队及消费的原因。返回实得、跨阈值、溢出与移出内容 | MP、战意、满息、双念、非致死 HP 费用。保留行动付款和敌方承伤的归因差别。 |
| `effect.change` | 对实例作施加、更新、删除、复制、转移。明确来源、同源堆叠、时钟、效力快照与退出清理 | 控制、减益、显隐、休息、护盾、净化和禁复活。屏障是可计量载荷，直接扣盾可只写载荷。屏障破裂和独立状态消失各带退出原因。 |
| `remember` | 只写预先声明的槽，绑定单位、来源、目标或技能作用域及期限。局部结果不进入这类槽。 | 上轮同源生克、目标标记、首轮或每轮一次的记忆。能由阶段额度或已确认结果表达的计数使用对应契约。 |
| `cast` | 使用编译后的能力引用发起有界子施法。定义收费、选靶、可行动资格与继承范围 | 法连、技能调用、经脉追击。奥义造成的派生承伤可直接使用打击原语，完整追加出手则使用子施法。 |
| 行动调度与构筑 | 冷却。状态附带的属性、资格、约束和能力授予。战位及单位所属 | 封印限制不同指令域、强制行动、临时借用宠物被动、换宠。状态约束随生命周期生效与回收，玩家换宠和捕捉继续走有类型的合法命令。 |

选择器只有候选池、过滤、排序或抽样、限额、保留原选目标及补位策略。状态选择复用同一组合，并以实例为结果。移动一组状态先锁全部实例并验证接收资格，再一次提交。调度按已声明的回合或行动机会时钟推进效果实例，首跳、提前跳和同轮去重由统一调度处理。普通格挡、护主、治疗分摊、拒护等有可观察的阶段差别，保留其顺序。表现标签和文案由结算结果或内容附带的展示元数据生成。

### 编译及读端

| 层 | 唯一权威 |
| --- | --- |
| 作者数据与编译，`game-content` | 一套战斗语义和类型表生成编辑器 Schema。宗门、道装、功法、灵兽和敌人可保留各自的进度和目录外壳。战斗效果正文走同一编译。 |
| 内核，`combat-core` | 解释有限且已校验的操作树，处理会改变战局的时钟、规则、写入和 RNG。使用稳定的定义引用和实例身份，无宗门 ID 或技能名分支。 |
| 道友规则与构筑，`game-rules` | 规则层维护物法固、修炼差、恢复衰减等全局公式。开战前将心法、经脉、道装、功法、宠物及人物成长绑定成有效技能和单位。提供共享查询及托管策略。 |
| 模式与读端 | 宿主负责准入、跨进程快照、并发和奖励。界面和托管读同一个有效计划、目标计划、费用计划及已编译的公式输入，根据权限读取估计值、区间或未知值。托管另有战术偏好，技能效果解释权留在战斗定义。 |

编译按 **结构校验 → 绑定并检查引用 → 展开有限模板与数据表 → 将经脉选择绑定为有类型的参数变化、授权或显式变体 → 校验各种可达组合 → 冻结执行与查询共用的定义** 单向进行。已有编辑器生成、公式编译、冻结缓存和来源位置继续复用。共享导出解析成有类型的引用，缺失、错误类别、越界读取和静态引用环都指到文件及 JSON 路径。

作者用顺序、条件、有限目标组、按顺序或权重选择，以及受类型约束的共用效果块来组合操作。表达式只做算术和有限读取。写入均来自操作。编译器校验阶段、结果字段与条件支配关系，例如只有确认命中后才能读该命中的实扣，报价不能读 RNG、命中结果或隐藏敌情。预览和托管从同一份编译结果取得已知的事实，状态转移、随机追击和未来反应可保留为描述、区间或未知。由此避免为了预测整场战斗再写一份执行器。

构筑只持有稳定内容 ID 和参数，派生变体在该单位的源作用域绑定。作用域随战局关联的有界记忆和效果实例进入快照。全局定义扩展时，先用两个业务消费者或一组跨来源用例证明同一个语义，再考虑纳入原语表。JSON 的能力范围是用这套回合制规则定义技能和状态，新增引擎级交互由明确的领域契约接入。

### 作者格式示例

下面是渡劫天雷的共用目标与付款片段。正式定义还需要两条流派的打击配方、血费节点、首次触发奖励和稳定学习关系。`tribulationHpCost` 是内容包内有类型的公式引用。战意折扣在构筑绑定时按费用类别解析。 [渡劫天雷配置](../packages/game-content/src/sects/data/jiujie-combat.json:435) · [现行支付校验](../packages/combat-core/src/requirements.ts:64) · [失盾回归](../packages/game-rules/src/sects/jiujie-meridians.test.ts:567)

```json
{
  "id": "jiujie.skill.tribulation",
  "targets": { "pool": "enemy", "chosen": 1, "count": 3, "fill": "skillPriorityThenSpeed" },
  "payment": {
    "all": [
      { "resource": "combat.resource.rage", "amount": 130 },
      {
        "chooseAt": "commandSubmit",
        "firstAvailable": [
          { "consumeInstance": { "definition": "jiujie.status.ward", "source": "caster", "payload": "barrier" } },
          { "resource": "hp", "amount": { "formula": "tribulationHpCost" }, "minimumRemaining": 1 }
        ],
        "ifLockedChoiceUnavailable": "reject"
      }
    ]
  }
}
```

同样的组件也可描述大雷音我入地狱。状态筛选、锁定原实例、接收预检、批量转移、按实际移入件数返战意构成一次能力。核心理解通用的实例变化和生效结果。封印可转移性、节点门槛及收益都在定义里。以下省略治疗和冷却分支。 [我入地狱配置](../packages/game-content/src/sects/data/daleiyin-combat.json:404) · [原实例批量转移](../packages/combat-core/src/status.ts:510)

```json
{
  "op": "effect.change",
  "from": "selectedAlly",
  "to": "caster",
  "select": {
    "count": 3,
    "temporary": true,
    "appliedBy": "enemy",
    "order": "cleansePriority",
    "anyOf": [{ "seal": "ordinary" }, { "seal": "transferable" }, { "category": ["debuff", "dot"] }]
  },
  "change": "transfer",
  "result": "moved",
  "then": [
    {
      "op": "resource.change",
      "target": "caster",
      "resource": "combat.resource.rage",
      "operation": "gain",
      "amount": 12,
      "when": "moved.count >= 2 && hasAbility('daleiyin.passive.transfer_rage')"
    }
  ]
}
```

用三个现有交互检验上述字段边界。第一，付款锁定的盾破裂，再获得同名盾也应失败，后备 HP 费用只参与提交时的选择。第二，转移前受领者失去资格，整批原实例留在原单位，成功转移数为零。第三，红尘或白鹿拦截、大雷音分摊、万窍溢伤接在同一打击时，三者应从同一组事实依次判断。原目标恰好倒地、保护者倒地、原目标正溢伤、原目标归零获救，四者结果需要独立断言。 [失盾回归](../packages/game-rules/src/sects/jiujie-meridians.test.ts:567) · [转移回归](../packages/combat-core/src/status-source-and-mp-shield.test.ts:214) · [拦截与派生段](../packages/game-rules/src/sects/configured-combat.test.ts:201)

## 九宗覆盖核对

从实际编译后的九宗注册表按宗门和技能 ID 去重，核得 **71 主动、231 被动、58 内部技能、87 状态、18 流派、378 经脉节点**。每派 21 个节点。幽都第七层侧位奖励还依赖有效中心终点，迁移要保留连接规则。下表列出全部注册主动神通，共用原语落点由实际配置和现有用例约束。被动、内部技能及节点按面板属性、构筑授权/变体、持续修正和条件反应迁移，验收按 ID 对账。 [正式注册表](../packages/game-content/src/sects/registry.ts:30) · [经脉生效](../packages/game-rules/src/sects/meridian-selection.ts:8) · [幽都终点配置](../packages/game-content/src/sects/data/youdu-paths.json:458)

| 宗门 · 主动/被动/内部/状态 | 全部主动与共用原语落点 | 必须复核的行为 |
| --- | --- | --- |
| 红尘剑宗 · 7/30/0/8 | **断尘、临渊、万锋归一**是分段打击、施放血线、随机 HP 费用和调息。**惊雷、惊鸿掠影**使用拦截、屏障、速度比较及反击。**破极剑意、长驱直入**从本体击倒响应，选择既有段参数、派生出手和重创。 | 临渊按现有阈值扣一次费用。盾破、到期、主动消费各有结果。保护者倒地和派生击倒不能开启或续长原主目标的追击窗口。 [配置](../packages/game-content/src/sects/data/lingxiao-combat.json:16) · [实战回归](../packages/game-rules/src/sects/lingxiao-restoration.test.ts:142) |
| 白鹿书院 · 8/31/0/11 | **失魂、定身、乱神、失念**用同一状态施加原语和不同的命中/指令约束。**诛邪、护身、噤声、清心**组合群法附封、单段拦截、逐目标抽取、净化和盾。 | 乱神和失念各自按合法池改目标。噤声主目标的必中仍受拦截及免疫约束。雷厉追施重选且只付一次法力。轮末回生使用排速快照。 [配置](../packages/game-content/src/sects/data/bailu-combat.json:272) · [控制与护身](../packages/game-rules/src/combat/bailu-control.test.ts:220) · [追施与回生](../packages/game-rules/src/combat/bailu-control.test.ts:586) |
| 幽都 · 9/30/0/13 | **裂魂咒、摄魂、销魂蚀骨**是有效技能变体、减防、毒跳和恢复。**洞幽法眼、幽影遁、涤魂诀**是显隐、独立再施锁和分类型驱散。**拘灵术、魂契共鸣、舍命渡魂**组合禁复活、来源记忆、实际死亡触发、HP 支付与调息。 | 灵幡变体同时换伤害、目标和费用。魂毒提前跳后正常推进且同轮不重跳，群疗读快照。涤魂按每项实际移除计算。先上禁复活再结伤，舍命保留全额血费边界。 [配置](../packages/game-content/src/sects/data/youdu-combat.json:77) · [毒跳与恢复](../packages/game-rules/src/sects/youdu-restoration.test.ts:138) · [禁复活](../packages/game-rules/src/sects/youdu-restoration.test.ts:421) |
| 无相禅宗 · 7/33/0/8 | **斩业火、迷心障、一念成佛、一劫为魔**组合原生有效段、双念有序队列、按色消费、火纹与冰封。**佛心度厄、无相开藏、魔临无间**复用屏障快照、容量调整、有限抽样及群攻后接主目标多段。 | 续载保持混色顺序，缩容保留先入的念。冰封按法连前的有效段结算。休息重合消费一次行动机会。攻破和治疗融盾分别触发，队列及盾属性都从正确时点读取。 [队列配置](../packages/game-content/src/sects/data/wuxiang-combat.json:110) · [有效段](../packages/game-rules/src/combat/wuxiang-mobile.test.ts:137) · [融冰与破冰](../packages/game-rules/src/combat/wuxiang-mobile.test.ts:389) |
| 百兽崖 · 9/34/0/11 | **兽形、狮搏、鹏击、连环击、镇形**组合资格、变体或附带施法、按人付费、多段、可转移强控和调息。**养息、裂甲狂身、振翼破阵、合息**是周期资源、属性快照、有效段后变动和宠物能力授予。 | 兽形失效后报价和执行走同一变体。绝技独立资格。护主以主人和在场宠物关系裁定。借来的普通/高级同族能力去重，离场、到期、恢复后都应正确回收。 [配置](../packages/game-content/src/sects/data/xiaoyue-combat.json:29) · [变身与消费](../packages/game-rules/src/sects/xiaoyue-combat.test.ts:424) · [能力借用](../packages/game-rules/src/sects/xiaoyue-meridians.test.ts:87) |
| 万窍山 · 8/34/0/12 | **万壑生潮、裂云、鲲翻沧海、鹏啸九霄**组合有条件补位、满息资格、实际主对象击倒后的溢伤及派生段。**共潮生、以血催潮、飞流吟、朔风斩**以有界窍息、非致死费用及多对象快照表达。 | 额外目标先查余额再抽样，按实际人数付费。到达满息与超额回气血分开，潮止六声不会先进入聚声。副目标独立减伤扣盾，恰好击倒和即时免死均无溢伤。 [配置](../packages/game-content/src/sects/data/wanqiao-combat.json:267) · [目标与费用](../packages/game-rules/src/combat/wanqiao-combat.test.ts:381) · [溢伤](../packages/game-rules/src/combat/wanqiao-combat.test.ts:511) |
| 大雷音宗 · 9/0/26/8 | **地涌金泉、天降莲花、如来印、九龙驭风**用治疗池、人数分配、属性状态和恢复结果。**寂灭雷音、三世往生、返本归源**是首击后状态、复活与分伤、按生死选择恢复。**二十诸天、我入地狱**共用净化和整批转移。 | 伤势影响恢复资格，但先按正确候选锁定分摊。复活尊重幽都封禁。分伤依赖施术者在场状态。转移保留层数、时长和原来源，返点依实际成功数。 [配置](../packages/game-content/src/sects/data/daleiyin-combat.json:16) · [治疗与复活](../packages/game-rules/src/sects/daleiyin.test.ts:214) · [转移](../packages/game-rules/src/sects/daleiyin.test.ts:286) |
| 九劫天宫 · 7/1/32/2 | **天雷斩、飞霆、万钧雷狱**用分段公式、上一轮同目标记忆及电芒实例。**风雷韵动、天罡护体、五雷天罚、渡劫天雷**用命中前收印/驱散、按伤害类型防护、封顶留血、盾与血的替代付款。 | 电芒同源刷新、异源并存。风雷韵动先清状态再读防御。原选目标影响后段。确认命中但盾全吸收仍可铺印，苏醒只累计敌方实际扣血。 [配置](../packages/game-content/src/sects/data/jiujie-combat.json:279) · [战报与续载](../packages/game-rules/src/sects/jiujie-meridians.test.ts:256) · [命中与苏醒](../packages/game-rules/src/sects/jiujie-meridians.test.ts:632) |
| 天衍圣地 · 7/38/0/14 | **森罗缚、焚天流火、山河倾覆、天锋一线、沧海横流**按持有旧印和施放新术选择十条有向反应。**澄灵诀、五气归元**组合净化、阶段化自解、上轮生克记忆和有效目标后的治疗/穿透。 | 十条生克表逐行核销。原持印、更新印、留印及主体死亡各取正确快照。归元命中后才产生治疗，致胜一击仍可结清已经获得的治疗。拒护只影响第一个合格新盾，额外破盾不溢到 HP。 [五行配置](../packages/game-content/src/sects/data/tianyan-combat.json:16) · [两式验证](../packages/game-rules/src/sects/tianyan-combat.test.ts:303) · [拒护](../packages/game-rules/src/sects/tianyan-combat.test.ts:1450) |

**需要独立核对的现有内容差异。** 白鹿两条流派的「静观」描述复制了「虚幻」的受重击后 20% 获得护身。现行静观配置写的是已有护身时对直接法伤施加 −10% 伤害承受修正。将这种文案与运行数值差异单独登记，重构等价测试暂以当前执行为基线，纠正内容时按玩法确认。 [正言静观](../packages/game-content/src/sects/data/bailu-paths.json:308) · [浩气静观](../packages/game-content/src/sects/data/bailu-paths.json:447) · [虚幻](../packages/game-content/src/sects/data/bailu-paths.json:251)

## 怎么实施和验收

1. **先冻结行为和删减清单。** 按上述 ID 对账，从正式学习/经脉/组队入口装配技能。记录阈值、合法目标、真实费用、事件顺序和最终状态。设计稿、描述与运行有差异时列成独立决策，冻结确定的行为。轻量的重复拷贝、别名可直接收口。行动范围、报价和打击结果用一次纵切证明后统一迁移。
2. **先过跨宗难题再批改。** 用「拦截 × 分伤 × 溢伤」「扣盾 × 动态报价 × 确定性复载」「白鹿拦封 × 大雷音转移 × 幽都同轮提前毒跳」「无相队列 × 万窍阈值 × 天衍反应表 × 百兽临时能力」核对复用。编译产物应能明确指出每笔 RNG、实例变更和施法的归属。现有核心用例已经覆盖一部分组合，仍需在新契约下对照运行。 [跨宗实战用例](../packages/game-rules/src/sects/configured-combat.test.ts:87)
3. **每迁完一个机制就删除旧表示。** 先行动范围、选靶、付款、打击结果和同源事实，再实例生命周期、资源类型和临时授予，最后用共用查询切换 UI、预览与托管，转掉硬编码白名单、参数副本和技能 ID 分支。旧式公开 DSL 和运行分支只能随该机制的迁移一起退休。新定义可在纯测试里离线对照，生产只装载一套作者格式和结算器。
4. **通过数据变更试验。** 已存在纯 JSON 新增技能和把无相三色队列接入九劫的测试。下一阶段用同一方法改开藏容量/期限、风雷韵动倍率、蒸腾名称/比例、聚声门槛，检查新的实战、报价、可见预览和托管估分全部跟随变更。另做状态和技能换 ID、共享护持配方交给道装或灵兽的测试。失败例至少包括错误阶段读取、局部分支缺失结果、非法引用、无界触发以及相同公开血条下敌方隐藏伤势变化。 [纯配置新增](../packages/game-rules/src/sects/configured-combat.test.ts:501) · [跨宗复用](../packages/game-rules/src/sects/jiujie-meridians.test.ts:189)
5. **从实际入口核对切换。** 练功 PvE、野外、突破、宗门任务、剧情、秘境、排名和擂台共享内核，但各自保存状态、做授权与终局结算。沿用仓库已记录的停机切换安排，先停止旧收令并排空旧战局及相应终局/回放任务，再启用新执行版本。当前有效技能、心法、装备、配置引用和成员经脉 ID 保持稳定，重命名要显式迁移引用。历史回放按已冻结的时间线和展示事实播放，清理按独立维护窗口的既有安排核对。保持 Redis CAS、占用和幂等，NATS 回执与权限仍由宿主保证。 [既有切换安排](combat-engine-clean-slate-design.md:119) · [擂台版本检查](../packages/game-rules/src/combat/arena.ts:49) · [练功恢复检查](../packages/game-rules/src/combat/encounter/host.ts:90) · [运行态写点](../apps/api/src/combat/application/CombatV6RuntimeStore.ts:93) · [回放权限](../packages/game-rules/src/combat/replay.ts:64)

| 验收面 | 完成口径 |
| --- | --- |
| 配置完整 | 71 主动、289 被动/内部、87 状态、378 节点的声明和有效构筑行为全部对账。九宗两派、跨宗互动、灵兽、功法、道装、器蕴与场景内容，接入同一编译和执行语义。 |
| 确定性 | 同构筑、指令、种子从开战和中途快照分别执行，按阶段核对支付、受击者、效果来源、结果、终局、事件顺序及 RNG 游标。每项有意变更单独标注。有些实现更换可能调整随机序列，必须明确证明等价或把变化写进玩法决策。 |
| 可读性与规模 | 每类行为只有一套解释、每种结算事实只有权威写点。记录内核与五目录净减、活跃操作/时点、重复作者声明和专属代码分支，检查代码没有仅被搬到投影、托管或编译器。 |
| 运行与读端 | 用相同纯规则样例和常规本地入口核对单轮耗时、快照体积及结果一致性。PvE、多人收令、托管、断线恢复、终局及回放可见性走正常本地页面。估分和预览不接触非公开的对手细节。 [仓库验收入口](testing.md:36) |

## 本轮证据与范围

- 使用 `rg` 和源文件读取核对机制、跨包调用及测试。使用 `git status`、`git log`、`git show`、`git ls-tree`、`git cat-file` 核对历史和目录行数。使用只读的 Node/JSON 查询对实际注册表和作者配置计数。
- 主验证命令为 `pnpm run test packages/combat-core/src packages/game-content/src/sects packages/game-rules/src/sects packages/game-rules/src/combat`。共享库构建 6 项通过，85 个文件、487 个现有用例通过。子审查另以 `pnpm exec vitest run --no-cache --configLoader runner --reporter=dot` 分两次定向选择检查目录，通过 66 个文件、421 个用例，其中多数与主验证重合。
- 文档核验包含 Markdown 结构、相对链接、JSON 示例语法和 `git diff --check`。这轮交付审查和目标设计，未修改运行代码。未运行全仓测试、全仓 lint、独立 typecheck、应用构建、API 或浏览器，也未复跑旧报告的性能基准。新语法和整体换代引擎需要实现后进行行为和性能对照。
