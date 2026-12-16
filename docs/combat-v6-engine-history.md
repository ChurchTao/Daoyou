# combat-v6 引擎阶段历史

2026-10-04 包拆分说明：下文目录布局是历史阶段记录。当前确定性内核位于 `packages/combat-core/src`，模型位于 `packages/game-domain/src`，内容位于 `packages/game-content/src`，投影、玩法战斗与讨伐位于 `packages/game-rules/src`，已提取协议位于 `packages/contracts/src`。当前迁移范围及未完成验收见 [应用边界](architecture-boundaries.md)。不要按下文旧路径重新建立实现。

角色成长见[境界属性预算](combat-v6-realm-attribute-budget.md)与[人物面板](combat-v6-character-panel-design.md)。宗门机制和配置入口见[宗门内容接入指南](sect-authoring-guide.md)。

当前角色投影、模式 Host、Redis 与回放边界见
[`V6 当前实现与退役边界`](combat-v6-runtime.md)。历史阶段适配器和维护脚本已移除。

`core/` 当前是
`/Users/churcht/Documents/GitHub/mhxy-combat-copy/packages/engine/src`
的完整源码副本，作为梦幻式 we-go 回合战斗的隔离内核。

当前入口：

- `core/`：规则无关的确定性 we-go 内核，不反向依赖规则、投影或宗门内容。
- `rules-daoyou/`：当前 `daoyouRulesetV6` 和可配置公式；阶段 V2—V5 包装已删除。
- `projection/`：`projectCharacterToCombatV6` 编译个人道装、功法、炼体及可选宗门进度；基础投影是内部复用组件。
- `content/`：五宗门当前目录、编译与校验；阶段目录及编译适配器已删除。
- `equipment/`、`manuals/`、`beasts/`：当前领域事实、内容编译与培养规则。已存装备版本的解析仍保留。
- 各模式 Host：复用当前投影及内核；服务器负责 Redis 权威状态、占用、资源结算与回放归档。
- `version.ts`：当前版本戳；本轮清理只收敛代码命名，不改写存储版本字符串。

历史阶段源码及验收过程可从 Git 历史查看。当前运行约束、旧资产保留范围和延期删表见 [V6 当前实现与退役边界](combat-v6-runtime.md)。有效共享领域测试继续保留。
