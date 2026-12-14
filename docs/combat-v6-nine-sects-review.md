# 九宗战斗与经脉核对 · 2026-12-13

基线 `8c4158aa2`。结论：**三选一结构齐全，不能按手游同版本、同数值验收。** 以[网易 2026-11-25 全服更新](https://my.163.com/news/weihu/20261124/18103_1320545.html)核对当期变更；该公告不是完整图鉴。对未覆盖项另查[2025-12 全服调整转载](https://news.17173.com/content/12032025/093807956.shtml)、[2024-12 调整转载](https://xys.17173.com/news/12042024/172040824.shtml)、[官方经脉模拟器](https://my.163.com/qkym/?qjbm=lg)及各宗方案注明的历史资料。旧图鉴不能推翻后来公告，公告未写的隐藏公式不视为已证实。

[逐槽索引](combat-v6-nine-sects-node-review.md)列出 18 派全部 378 格、方案和实装位置。已比对槽位、节点名、说明中的数值和部分真实结算；不是 378 项独立官服实测。两派各自存档；前六层相邻或同列，每层三选一，第六层三列均可通往唯一中央终点。幽都、广寒宫、九劫点亮中央才发两侧奖励，其他六宗解锁第七层即发。见[保存校验](../packages/game-rules/src/sects/progression.ts#L74)、[选择器](../packages/game-rules/src/sects/meridian-selection.ts#L8)、[编译器](../packages/game-rules/src/sects/compiler.ts#L183)。

## 首轮修复与复核

1. **无相 × 大雷音：已复现并修复。** 我入地狱承接迷心障后，原目标曾留下 685 点冰层。现在[外来控制屏障随状态迁移](../packages/combat-core/src/barriers.ts#L187)，保留施法来源与剩余冰量，沿用状态计时；不转移受术者自身封存的气血。[跨宗回归](../packages/game-rules/src/combat/wuxiang-mobile.test.ts#L396)覆盖承接后的治疗化冰与受击破冰。
2. **广寒宫：撤回首次静态判断。** [状态应用](../packages/combat-core/src/status.ts#L166)已将排除旧身法后的有效属性放入施法者快照。[回归测试](../packages/game-rules/src/sects/guanghan.test.ts#L322)确认常驻速度 500、临时加速 100、基础物防 200，带玉衡首次及刷新均为速度 480、物防 500。无需改动结算。
3. **白鹭：已更正**正言执律五层中静观和浩气文章五层右虚幻的节点与被动说明。正言四层中虚幻的概率护身不变。
4. **幽都：已更正**舍命渡魂终点说明，授权未变。
5. **万窍山：已补明**续和、和合的 80% 额外回息也要求共潮生。数值未改。

## 逐宗核对

| 本作／手游 | 本作两终点 | 机制、数值与证据边界 |
|---|---|---|
| [剑宗／大唐官府](combat-v6-lingxiao-mobile-migration-plan.md#L16) | 无敌／山河 | 无敌四段 85/95/105/115%；山河整次一次 15% 免息，不含击倒追加。断尘随机耗血与惊雷四回合盾按旧版。**[狂戈](../packages/game-content/src/sects/data/lingxiao-paths.json#L436)引用 2026-11，却按 0.20 而非公告 0.30**；180 级每层 36 对 54，五层 180 对 270，且实装限直接物理。|
| [百兽崖／狮驼岭](combat-v6-xiaoyue-mobile-migration-plan.md#L101) | 合息／蓄羽 | [连环击](../packages/game-content/src/sects/data/xiaoyue-combat.json#L170)59/60 级五段转六段。合息保留宠物独立行动，不含返出宠次数。蓄羽击倒敌宠 80% 借技、倒地 70% 丢失、上限五项与公告相符；每层 12% 为推定。|
| [幽都／阴曹地府](combat-v6-youdu-mobile-migration-plan.md#L102) | 魂契共鸣／舍命渡魂 | 虚无读施放前层数，每层 3%、禁复活三回合。两终点分别处理当回合复起、付血强化，属历史口径。[法眼](../packages/game-content/src/sects/data/youdu-combat.json#L229)分档 4/5/6，重瞳对隐身物伤 +8%，与 2025-12 公告 5/6/6 和耗眼解封冲突，未证实后来回调。|
| [无相／小雷音](combat-v6-wuxiang-mobile-migration-plan.md#L14) | 业焰焚心／暗影迷心 | 开藏七回合、机锋两招减受击战意 20% 对应 11 月调整。两终点明确保留旧版额外产念，另附火纹／破冰追击，未用 2025-12 后的首目标效果。火纹 50% 为补值。|
| [白鹭／方寸山](combat-v6-bailu-mobile-migration-plan.md#L137) | 光风霁月／运转乾坤 | 前者授予清心；后者按[伤前首目标血线](../packages/game-content/src/sects/data/bailu-combat.json#L287)分支，501/500/499（上限 1000）分别增伤、无加成、增附封。基础 10% 变 13% 是本作对提高 30% 的解释，非独立实测。|
| [大雷音／化生寺](combat-v6-daleiyin-mobile-migration-plan.md#L89) | 天降莲花／我入地狱 | [群疗](../packages/game-content/src/sects/data/daleiyin-combat.json#L355)取自身最大气血 20%、受术等级×40 封顶，宠物 75% 为适配。承接最多三项、承露每项 15%，不同于[2024 全服资料](https://xys.17173.com/news/06052024/164237571.shtml)的全部转移和分档回复。方案明确多处节点补值。|
| [万窍山／须弥海](combat-v6-wanqiao-xumihai-migration-plan.md#L124) | 清音远度／一啸穿云 | 满七息切换爆发。潮势每点 2%、众声每层等级×0.30 与公告方向相符。第五目标 50%/75%，溢伤×1.20、免调息 20%；其中 75% 和溢伤倍率为补值。细听 7% 是历史 6.8% 样本取整。|
| [广寒宫／月宫](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L139) | 沧海明月／敛月清辉 | 月影额外目标 30%/满月 90%，桂花醉独立判定。团队门派冰冻 +4 点、破冰后个人月凝 +6 点；[没有对应灵兽技能](combat-v6-guanghan-yuegong-mobile-migration-plan.md#L153)，未承接宠物 +2 点。玉衡转物防 50% 与公告相符，施法快照已验证。|
| [九劫／龙宫](combat-v6-jiujie-mobile-migration-plan.md#L73) | 霆威不息／断脉雷敕 | 不足七目标增伤 12%，每多一名同宗减 4 个百分点，引雷额外 5%，对应公告。霆威 3%～10% 血线曲线为补值。[断脉](../packages/game-content/src/sects/data/jiujie-paths.json#L1075)当回合击倒另扣 15% 最大法力并减四回合冷却；[普通扣蓝](../packages/combat-core/src/damage.ts#L570)按入血伤害，余血 100、入血 1000 时扣 150 而非 15，手游是否截断尚待证实。|

## 验证范围

修复前，跨宗回归在原目标残留 1 个冰层处失败；广寒宫速度测试已通过。修复后 `pnpm run test` 六个共享包构建成功，314 个测试文件、1,232 项通过，包含新增的两项冰封承接与一项速度快照用例。`pnpm run lint`、`pnpm run typecheck`、`git diff --check` 通过。逐槽索引的 378 条说明已与配置比对。未跑完整应用构建、浏览器对局、真实存档写回或手游客户端实测。测试通过不等于同版本数值全部一致。
