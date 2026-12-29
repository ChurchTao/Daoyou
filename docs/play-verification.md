# 在线玩法验证

有活跃角色的实时连接为当前登录会话取得短期在线资格。账号每累计在线一小时进入待验证，挂机、重登、重连与多设备并行都沿用同一轮。到期弹窗独立挂在 RouterProvider 旁，关闭后仍可使用未受限的玩法。通过后回到原界面，由玩家再次确认需要购买或消耗资源的操作。

## 首版入口

| 动作 | POST 路径 |
| --- | --- |
| 领取红包 | /api/world-chat/red-packets/:id/claim |
| 坊市购买 | /api/market/:nodeId/buy |
| 拍卖行上架 | /api/auction/list、/api/auction/list-beast |
| 丹方推演首付款 | /api/alchemy/formulas/:formulaId/analyze |
| 即兴开炉 | /api/craft，仅 improvised（含省略模式）；formula 尾款走原结算 |
| 寻觅灵兽 | /api/combat-v6/wild/explorations |

新增受限动作时，在已鉴权的 Nest 写入方法上标注 `@RequiresOnlinePlay()`。守卫读取 AccessGuard 验证过的账号与会话，离线返回 409 / PLAY_OFFLINE，到期返回 428 / PLAY_VERIFICATION_REQUIRED。对共用接口，先用现有 schema 解析业务模式，再按模式调用同一个 PlayVerificationService.admit。前端通过现有 apiFetch 接收通知，保留路由和表单。

## 计时与奖励

Redis 按连接登记带过期时间的租约。PostgreSQL 按账号锁定并累计多个连接覆盖的时段，实例异常退出时最多计至最后一次租约到期。客户端用服务端下发的剩余时间提示玩家。受限动作始终重新核对服务端时钟。完成轮次、当前角色的灵气入账和资源变更在同一事务中提交；同一答题回执可安全重试。每轮最多 2 点，获得数量受灵气溢出上限约束。

先应用迁移 0100 再发布 API 与 Web。需要临时关闭时，设置 PLAY_VERIFICATION=off 并重启所有 API 实例。同一部署中的实例应使用相同设置。恢复后继续原有轮次。

## 隐形 Cap 核验

配置 `CAP_SECRET` 后，每次选完符印自动执行一次隐形 Cap，与百晓盛会共用自动化检测策略。未配置时只判定小游戏。所有 API 实例须保持配置一致，启用前先更新 Web，旧页面需刷新。

签发和兑换时校验当前账号、在线会话、轮次及题目，核验结果仅对该题有效，最迟随题目过期。服务端判题前一次性消费通过记录，核验失败不计答错、不发奖，也不解除限制。已结算的同一会话回执仍可重试。后台人机验证按「在线玩法验证」单独统计。Cap 可拦截识别出的自动化行为，无法保证识别所有 AI 代答。

## 新增题型

1. 在 contracts/play-verification 的 puzzle 联合类型中加入带版本的题型与公开题面字段。
2. 在 API 的 play-verification/games.ts 注册出题和判定函数，服务端保留答案。服务端在已注册的题型中随机选择，已签发的题目到期前可重复获取。题目绑定账号、登录会话和轮次，答错后失效，连续答错三次进入 30 秒冷却。
3. 在 Web 的 PlayVerificationDialog 题型表中登记标题和交互组件。组件接收公开题面，提交玩家选择。新增题型宜先发布可识别它的 Web，再启用服务端出题。

辨符从两张 ImageGen 透明九宫格图集的 18 枚符印中抽取 6 枚不同候选。每个目标和候选独立在 0–359° 之间均匀取角度，并各有一半概率左右镜像。匹配按符印身份与点选顺序判定。API 将当轮题面合成为一张图，前端使用原生图片显示，题图和六个点选区域共用同一个等比容器。

<details>
<summary>符印图集的 ImageGen 提示词</summary>

A single production sprite atlas for Chinese ink cultivation game. Square canvas divided into an invisible exact 3-column 3-row regular grid. Nine separate chunky black ink pictogram seals each centered in its own equally sized square with generous identical empty margins. In reading order: crescent moon, three mountain peaks, flame, spiral shell, folded bird, sprouting leaf, lightning bolt, concentric sun, fish. Bold minimal original sumi-e silhouettes with just one or two negative cuts, extremely distinct at 32 pixels. No grids, frames, text, characters, letters, labels, shadows, backgrounds, extra marks or decoration. Transparent background. Use the full canvas uniformly, aligned 3x3 like a game spritesheet.

新增九枚的提示词

A square transparent sprite sheet for a Chinese ink cultivation game. Exact regular 3 columns by 3 rows, centered at the center of each invisible equal cell. Exactly nine distinct, bold black sumi-e pictograms with large clear margins inside each cell, 65% cell width or height. Reading order: (1) double-bulbed gourd with crooked stem, (2) open folding hand fan with broad scalloped edge and three white radiating cuts, (3) squat three-legged incense cauldron with two loop handles, (4) antique key with one large hollow circular bow and two teeth, (5) single angular antler with three tines, (6) broad lotus blossom seen from the side with round cup and four petals, (7) tied Chinese scroll half unrolled with its rolled ends, (8) one Chinese knotted cord with square open diamond center and two tassels, (9) single turtle viewed from above with four legs and head. Each item has a unique readable silhouette even when viewed upside down or in a mirror. Bold solid black brush shapes with only one or two broad negative-space cuts, readable even at 32 px. No paper, texture background, boxes, grid lines, text, labels, shadows or extra objects. Transparent background.

</details>
