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

## V6 行动封印

玩家文案中，人物的招式称「神通」，灵兽的招式称「技能」，装备招式称「器诀」。封印说明写明受限动作、持续时间与实际附效。例如「无法普通攻击或施展神通，物理防御和法术防御各降低5%」。

给实际生效的状态填写 `sealScope`。用 `skills` 封所有主动技能，用 `attack` 封普通攻击，用 `attackAndSkills` 物法双封，用 `arts` 封器诀，用 `all` 禁止行动。新增主动技能默认属于技能域，装备器诀由编译器标记为 `art`，野外捕捉入口用 `capture.asCommand` 声明独立指令；普通技能附带捕捉效果时仍受技能封印。物理、法术、固定伤害和治疗沿用同一张行动表。

状态仍分别定义命中、可驱散身份、持续时间、减防及强制普攻。经脉附封或重判直接引用状态 ID，延时封印在生效后的状态上填写范围。自身调息用 `selfRestriction`。整段触发属于追加施法时，钩子写 `followUpCommand: invokedSkill`，用一个顶层 `invokeSkill` 指定实际施放的技能。内核按该技能实际所属的技能或器诀领域，在消耗触发机会前判定。同一钩子的附效与该次施放共用触发机会；应独立生效的减防、反震等效果写在独立钩子中。经脉或装备钩子独立追加一次攻击时，用 `followUpCommand` 声明这次出手属于普攻（`attack`）或技能（`skill`），内核会在消耗触发机会前复核。持续伤害和受击反震沿用原触发规则。完整行动表与迁移清单见[封印定稿](combat-v6-seal-action-review.md)。

## 入门演出

各宗入门演出在[山门演出稿](../packages/game-content/src/performance/mountain-gate-arrivals.ts)中写抵达时的见闻和名册前的问答。新人从刚听到或看见的事问起，掌籍弟子回答门里教什么，来历随问题带出来。山门图可作为演出底图。听完接引介绍，玩家可重选去处，拜入由服务端准入策略和幂等事务处理。

[初习流派演出](../packages/game-content/src/performance/sect-first-path.ts)按当前宗门的流派编号取 NPC 台词。每一路用交手的例子讲清打法，在玩家选择前交代日后的切换方式。选项从服务端的流派列表生成，启用使用现有的构筑版本校验。已有流派的弟子在参悟处切换流派并管理经脉。

## 组织与展示

普通宗门复用标准准入、任务、晋升、设施和经营流程。新增宗门时，在[生产组织目录](../packages/game-rules/src/sect-organization/production/productionRuntime.ts)注册组织模块及可选展示主题，并在 V6 宗门注册表接入战斗内容。两处使用同一稳定宗门 ID。组织目录负责社会玩法，战斗注册表负责技能与进度。

宗门地图、设施名称、房间与对话放在各宗的 `presentation.ts`。场景与设施标签按键覆盖，热点列表整体替换。自定义地图需要完整热点和替代文本，热点 ID 必须唯一。宗门仅在自定义执行器、奖励或组织策略确有需要时扩展标准行为。 [宗门组织模块](../packages/game-rules/src/sect-organization/README.md)
