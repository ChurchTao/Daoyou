# Web 弹窗使用场景清单

基于 `ebc6dff86` 的 `apps/web/src` 静态盘点。用于按玩家任务找到同类弹窗，再核对外观和交互。未修改 UI，未逐页运行验收。源码链接定位面板声明，行号随代码变动。

## 范围与计数

122 个文件有 **167 处面板声明**。其中玩家端及公共区域 157 处（含 3 处待确认），后台 10 处（含一个复用外壳）。同一面板可按状态承载多种任务，同一任务也可在多个入口独立声明。以下数字不能用作可达弹窗总数。

| 实现 | 声明数 | 现有外观与行为 |
| --- | ---: | --- |
| [Dialog.Surface](../apps/web/src/components/design-system/dialog.tsx) | 76 | 居中宣纸，默认 max-w-md，标题用标题字体，正文独立滚动且最高受 60dvh 和可视高度共同限制。可选页头操作与底栏，未在面板上配置统一进退场过渡。 |
| [AlertDialog.Surface](../apps/web/src/components/design-system/dialog.tsx) | 17 | 与普通对话框共用尺寸、标题、遮罩和正文样式。使用 Base UI 警示对话框语义，关闭与确认操作由业务提供。 |
| [Drawer.Surface](../apps/web/src/components/design-system/drawer.tsx) | 67 | 窄屏底部弹出，默认最高 88% 可视高度。md 起右侧全高，四档宽度。默认页头「收起」，正文滚动，底栏可选，motion-safe 下 200ms 位移过渡。 |
| 自组 Dialog.Popup | 7 | 首发选择、名片、炼丹大会、后台共 4 处复用 Frame。推理、机关、笔记本共 3 处自行 Portal。 |

另列 12 处 `AdminDialog` 调用、4 处浏览器原生确认及其他浮层。扫描 JSX 标签并回查动态标题、共享组件、调用位置、Portal、ARIA、固定定位及原生 API。`Root`、触发器、列表实例和同一 handle 传入的内容不重复相加。动态分支合并在用途列，未对每条路径做可达性证明。

## 统一前最值得对照的场景

| 同类任务 | 对照样本 | 要核对的差异 |
| --- | --- | --- |
| 确认购买或兑换 | 坊市、拍卖、黑市用 AlertDialog，游商、宗门和天骄宝库用 Dialog | 相同纸面下的外点、Esc、取消与提交中保护。金额、数量、代价须在提交前可见。 |
| 不可逆操作与未保存退出 | 丢弃物品和删除墨像用 AlertDialog，放生和注销用 Dialog，名片和经脉草稿用 Drawer | 风险级别、默认焦点、取消后能否恢复原选择。不能仅按标题含「确认」分类。 |
| 看详情与选物 | 聊天展示和宗门移交可达 max-w-5xl，再打开 sm 选物抽屉。交易申请随搜索改变宽度。物品格另有锚定预览 | 比较内容是否同时可见，第二层关闭后回到哪个对象，底层是否仍可滚动。 |
| 多步工作区 | 地点→交谈、队伍→布阵、师徒→意向、灵田→选物或回执 | 「返回」可能只退一步。地点高度从 58% 到 74%，队伍从 86% 到 94%。保留草稿、滚动位置、键盘与焦点。 |
| 遮罩与动效 | [通用遮罩](../apps/web/src/components/design-system/overlay.tsx) 为黑色 30%／暗色 55%，地图用 ink/20，讨伐内队伍可透明 | [大会](../apps/web/src/routes/game/alchemy-contest/contest.css#L444) 弹窗 210ms、材料抽屉另加 230ms 动画。[秘境](../apps/web/src/routes/game/dungeon/components/mystery-scenes.css#L3) 场景入场 350ms。需实测叠层、退出及减少动态效果。 |
| 标题与关闭位置 | 普通 Dialog 允许无标题，交易申请有头部关闭，在线验证在正文放「稍后验证」，抽屉默认右上收起 | 76 处普通 Dialog 中 15 处未传 footer，可能在正文内提供操作。核对长文、软键盘下的可见性。 |
| 等待、失败与恢复 | [DialogSubmit](../apps/web/src/components/design-system/dialog-submit.tsx) 管理防重、等待、错误和完成回调。神秘储物袋和后台忙时取消关闭事件，师徒与灵田另拦截 Esc 和外点 | 分开检查提交按钮与容器能否关闭。关闭按钮、外点、Esc、滑动需分别验证。 |

## 逐项索引

「底栏」代表传入 footer 属性，可能随状态隐藏。「自定外观」代表传入面板或正文样式，实际覆盖效果需看运行时。抽屉标注宽度档位。后台复用明细不再计入 167 处。

### 账号、安装与全局入口（11）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 登录、注册、找回与重置密码的错误或结果反馈 | Dialog | 底栏 | [useAuthFeedback.tsx:27](../apps/web/src/components/auth/useAuthFeedback.tsx#L27) |
| 添加到主屏幕说明 | Dialog | 底栏 | [PwaInstallProviderRoot.tsx:48](../apps/web/src/components/providers/PwaInstallProviderRoot.tsx#L48) |
| 在线验证小游戏、核验与稍后验证 | Dialog | 自定外观、限制外点 | [PlayVerificationDialog.tsx:138](../apps/web/src/components/feature/play-verification/PlayVerificationDialog.tsx#L138) |
| 退出登录 | Dialog | 底栏 | [AccountSettingsTab.tsx:245](../apps/web/src/routes/game/settings/components/AccountSettingsTab.tsx#L245) |
| 永久注销账号，输入确认文字 | Dialog | 底栏 | [AccountSettingsTab.tsx:492](../apps/web/src/routes/game/settings/components/AccountSettingsTab.tsx#L492) |
| 底栏展开「万界行止」 | Drawer md | 条件限制外点 | [GameBottomDock.tsx:146](../apps/web/src/components/game-shell/GameBottomDock.tsx#L146) |
| 场景帮助（闭关、兑换码、命格重塑、社群、榜单、反馈等） | Dialog | 底栏 | [GameSceneSection.tsx:38](../apps/web/src/components/game-shell/GameSceneSection.tsx#L38) |
| HUD 境界 | Dialog | 底栏 | [useGameHudDialogs.tsx:110](../apps/web/src/components/game-shell/useGameHudDialogs.tsx#L110) |
| HUD 修为进度 | Dialog | 底栏 | [useGameHudDialogs.tsx:160](../apps/web/src/components/game-shell/useGameHudDialogs.tsx#L160) |
| HUD 感悟 | Dialog | 底栏 | [useGameHudDialogs.tsx:244](../apps/web/src/components/game-shell/useGameHudDialogs.tsx#L244) |
| HUD 天地灵气与恢复 | Dialog | 底栏 | [useGameHudDialogs.tsx:288](../apps/web/src/components/game-shell/useGameHudDialogs.tsx#L288) |

### 创角、角色与修行（16）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 创角查看根基 | Drawer md | — | [create/route.tsx:656](../apps/web/src/routes/game/create/route.tsx#L656) |
| 命格详情（创角、命格重塑、人物生平经 FateDetailModal 打开） | Dialog | — | [ItemShowcaseModal.tsx:50](../apps/web/src/components/ui/ItemShowcaseModal.tsx#L50) |
| 快捷查看角色状态 | Drawer sm | — | [CharacterQuickDock.tsx:68](../apps/web/src/components/feature/cultivator/CharacterQuickDock.tsx#L68) |
| 管理加点方案 | Drawer sm | — | [AttributePlansDrawer.tsx:173](../apps/web/src/components/feature/cultivator/AttributePlansDrawer.tsx#L173) |
| 六维说明、全部战斗属性 | Drawer md | — | [CultivatorStatsPanel.tsx:501](../apps/web/src/components/feature/cultivator/CultivatorStatsPanel.tsx#L501) |
| 确认分配根基 | Dialog | 底栏 | [CultivatorStatsPanel.tsx:547](../apps/web/src/components/feature/cultivator/CultivatorStatsPanel.tsx#L547) |
| 启封洗点道具 | AlertDialog | 底栏 | [CultivatorStatsPanel.tsx:256](../apps/web/src/components/feature/cultivator/CultivatorStatsPanel.tsx#L256) |
| 轮回重修 | AlertDialog | 底栏 | [CultivatorReincarnation.tsx:39](../apps/web/src/components/feature/cultivator/CultivatorReincarnation.tsx#L39) |
| 定制名号 | Dialog | — | [TitleEditorModal.tsx:29](../apps/web/src/components/feature/cultivator/TitleEditorModal.tsx#L29) |
| 头像收藏 | Drawer md | 底栏、自定页头 | [AvatarGallery.tsx:149](../apps/web/src/components/feature/avatar/AvatarGallery.tsx#L149) |
| 删除墨像 | AlertDialog | 底栏 | [AvatarGallery.tsx:351](../apps/web/src/components/feature/avatar/AvatarGallery.tsx#L351) |
| 查看与领取外出历练收益 | Dialog | 底栏 | [YieldCard.tsx:169](../apps/web/src/components/feature/cultivator/YieldCard.tsx#L169) |
| 炼丹、闭关、秘境等消耗天地灵气 | Dialog | 底栏 | [useQiActionConfirm.tsx:51](../apps/web/src/components/feature/cultivator/useQiActionConfirm.tsx#L51) |
| 突破确认 | Dialog | 底栏 | [BreakthroughConfirmModal.tsx:34](../apps/web/src/components/feature/retreat/BreakthroughConfirmModal.tsx#L34) |
| 闭关或突破结果 | Dialog | 底栏、自定外观 | [RetreatResultModal.tsx:68](../apps/web/src/components/feature/retreat/RetreatResultModal.tsx#L68) |
| 客栈引泉疗伤 | Dialog | 底栏 | [inn/route.tsx:208](../apps/web/src/routes/game/inn/route.tsx#L208) |

### 名片、好友、聊天与师徒（13）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 查看公开名片、预览名片及名片内操作（好友、队伍、榜单等） | Frame + Popup | 指定初始焦点、指定返回焦点、自定外观 | [CharacterCardDialog.tsx:32](../apps/web/src/components/feature/character-card/CharacterCardDialog.tsx#L32) |
| 名片设置查看灵兽 | Dialog | — | [CharacterCardSettings.tsx:76](../apps/web/src/components/feature/character-card/CharacterCardSettings.tsx#L76) |
| 选择展示道装、灵兽、成就 | Drawer md | 底栏 | [CharacterCardSettings.tsx:714](../apps/web/src/components/feature/character-card/CharacterCardSettings.tsx#L714) |
| 离开前处理未保存的名片 | Drawer sm | 底栏 | [CharacterCardSettings.tsx:873](../apps/web/src/components/feature/character-card/CharacterCardSettings.tsx#L873) |
| 结识道友、好友申请与私聊（好友页、队伍、世界频道） | Dialog | — | [FriendTargetModal.tsx:101](../apps/web/src/components/feature/friends/FriendTargetModal.tsx#L101) |
| 道友往来管理 | Dialog | 底栏、自定外观 | [FriendsManagement.tsx:189](../apps/web/src/routes/game/friends/components/FriendsManagement.tsx#L189) |
| 聊天展示物品或灵兽 | Dialog | 自定外观 | [ChatShowcaseDialog.tsx:166](../apps/web/src/components/feature/chat/ChatShowcaseDialog.tsx#L166) |
| 展示时选随身物品 | Drawer sm | — | [ChatShowcaseDialog.tsx:298](../apps/web/src/components/feature/chat/ChatShowcaseDialog.tsx#L298) |
| 打开消息中的展示详情 | Dialog | — | [ChatShowcaseMessage.tsx:72](../apps/web/src/components/feature/chat/ChatShowcaseMessage.tsx#L72) |
| 发灵石红包 | Drawer sm | 底栏、条件限制外点 | [WorldChatRedPacketDialog.tsx:121](../apps/web/src/components/feature/world-chat/WorldChatRedPacketDialog.tsx#L121) |
| 查看或领取红包 | Drawer sm | 底栏 | [WorldChatRedPacketDialog.tsx:344](../apps/web/src/components/feature/world-chat/WorldChatRedPacketDialog.tsx#L344) |
| 待退款红包 | Drawer sm | — | [WorldChatRedPacketDialog.tsx:510](../apps/web/src/components/feature/world-chat/WorldChatRedPacketDialog.tsx#L510) |
| 规则、招徒资料、师父与关系详情、请求、接受、出师、解除关系 | Drawer 动态 | 底栏、动态返回、自定外观、条件限制外点、忙时拦截 Esc | [mentorship/route.tsx:493](../apps/web/src/routes/game/mentorship/route.tsx#L493) |

### 组队、讨伐、战斗与野外（15）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 队伍、申请、邀请、传音、布阵与阵图 | Drawer 动态 | 自定页头、自定遮罩、动态返回、自定外观 | [PartyWorkspace.tsx:111](../apps/web/src/components/feature/party/PartyWorkspace.tsx#L111) |
| 邀请好友入队 | Dialog | 底栏 | [PartyFriendInviteDialog.tsx:132](../apps/web/src/components/feature/party/PartyFriendInviteDialog.tsx#L132) |
| 委任、请离或离队 | Dialog | 底栏 | [PartyRoster.tsx:408](../apps/web/src/components/feature/party/PartyRoster.tsx#L408) |
| 结伴讨伐大厅 | Drawer md | — | [HuntLobbyDrawer.tsx:46](../apps/web/src/components/feature/hunts/HuntLobbyDrawer.tsx#L46) |
| 讨伐所得 | Dialog | — | [HuntResult.tsx:50](../apps/web/src/components/feature/hunts/HuntResult.tsx#L50) |
| 入侵提前开阵 | Dialog | 底栏 | [InvasionParty.tsx:48](../apps/web/src/routes/game/invasion/InvasionParty.tsx#L48) |
| 入侵玩法规则 | Drawer sm | — | [invasion/route.tsx:411](../apps/web/src/routes/game/invasion/route.tsx#L411) |
| 战斗单位属性与状态 | Drawer sm | 自定页头 | [CombatV6Details.tsx:40](../apps/web/src/components/feature/combat-v6/CombatV6Details.tsx#L40) |
| 召唤灵兽与预览 | Drawer lg | 底栏、自定外观 | [CombatV6PetChoice.tsx:42](../apps/web/src/components/feature/combat-v6/CombatV6PetChoice.tsx#L42) |
| 神通或器诀选择 | Drawer lg | 底栏、自定外观 | [CombatV6SkillChoice.tsx:94](../apps/web/src/components/feature/combat-v6/CombatV6SkillChoice.tsx#L94) |
| 战斗指令遇到灵兽袋已满 | Dialog | 底栏 | [CombatV6Commands.tsx:253](../apps/web/src/components/feature/combat-v6/CombatV6Commands.tsx#L253) |
| 野外遇到灵兽袋已满 | Dialog | 底栏 | [wild/route.tsx:222](../apps/web/src/routes/game/wild/route.tsx#L222) |
| 引妖香状态 | Drawer md | — | [WildLureStatus.tsx:91](../apps/web/src/routes/game/wild/WildLureStatus.tsx#L91) |
| 放弃野外战斗 | AlertDialog | 底栏 | [wild/route.tsx:279](../apps/web/src/routes/game/wild/route.tsx#L279) |
| 放弃训练 | AlertDialog | 底栏 | [training-room/route.tsx:218](../apps/web/src/routes/game/training-room/route.tsx#L218) |

### 灵兽袋、仓库与融合（15）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 快捷灵兽面板 | Drawer sm | 底栏 | [BeastQuickDock.tsx:285](../apps/web/src/components/feature/beasts/BeastQuickDock.tsx#L285) |
| 快捷更换首发 | Frame + Popup | 指定返回焦点、自定外观 | [BeastQuickDock.tsx:462](../apps/web/src/components/feature/beasts/BeastQuickDock.tsx#L462) |
| 单只或多只休养 | Dialog | 底栏 | [BeastRestButton.tsx:66](../apps/web/src/components/feature/beasts/BeastRestButton.tsx#L66) |
| 培养或管理灵兽 | Drawer md | — | [BeastPanel.tsx:406](../apps/web/src/routes/game/beasts/BeastPanel.tsx#L406) |
| 确认分配属性 | Dialog | 底栏 | [BeastPanel.tsx:530](../apps/web/src/routes/game/beasts/BeastPanel.tsx#L530) |
| 改名 | Dialog | 底栏 | [BeastRenameModal.tsx:34](../apps/web/src/routes/game/beasts/BeastRenameModal.tsx#L34) |
| 放生 | Dialog | 底栏 | [BeastActionDrawer.tsx:25](../apps/web/src/routes/game/beasts/BeastActionDrawer.tsx#L25) |
| 喂养、洗炼、洗点、领悟传承选物（兽袋与仓库共用） | Drawer md | 底栏 | [BeastBookDrawer.tsx:333](../apps/web/src/routes/game/beasts/BeastBookDrawer.tsx#L333) |
| 培养操作二次确认 | Dialog | 底栏 | [BeastBookDrawer.tsx:551](../apps/web/src/routes/game/beasts/BeastBookDrawer.tsx#L551) |
| 灵兽页存入仓库 | Dialog | 底栏 | [beasts/route.tsx:383](../apps/web/src/routes/game/beasts/route.tsx#L383) |
| 仓库页从灵兽袋选择 | Drawer md | — | [warehouse/route.tsx:412](../apps/web/src/routes/game/beasts/warehouse/route.tsx#L412) |
| 仓库页确认存入 | Dialog | 底栏 | [warehouse/route.tsx:204](../apps/web/src/routes/game/beasts/warehouse/route.tsx#L204) |
| 融合选择左侧或右侧灵兽 | Drawer md | — | [BeastPickerDrawer.tsx:41](../apps/web/src/routes/game/beasts/fusion/BeastPickerDrawer.tsx#L41) |
| 融合预览与提交 | Drawer lg | 底栏、条件限制外点 | [FusionPreview.tsx:40](../apps/web/src/routes/game/beasts/fusion/FusionPreview.tsx#L40) |
| 融合须知 | Drawer sm | — | [FusionWorkspace.tsx:303](../apps/web/src/routes/game/beasts/fusion/FusionWorkspace.tsx#L303) |

### 物品、仓储与旧物迁移（12）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 随身物品选择 | Drawer sm | — | [InventoryView.tsx:88](../apps/web/src/routes/game/inventory/components/InventoryView.tsx#L88) |
| 筛选物品 | Dialog | 底栏 | [InventoryFilters.tsx:69](../apps/web/src/components/feature/items/InventoryFilters.tsx#L69) |
| 丢弃物品 | AlertDialog | 底栏 | [InventoryV6.tsx:261](../apps/web/src/routes/game/inventory/InventoryV6.tsx#L261) |
| 引妖香余效确认 | Dialog | 底栏 | [ConsumableUseActions.tsx:51](../apps/web/src/components/feature/items/ConsumableUseActions.tsx#L51) |
| 神秘储物袋开奖 | Dialog | 底栏、指定初始焦点、自定外观、开奖中拒绝关闭 | [MysteryBagLotteryDialog.tsx:206](../apps/web/src/routes/game/inventory/MysteryBagLotteryDialog.tsx#L206) |
| 从洞府宝库取物 | Drawer sm | — | [VaultWithdrawal.tsx:33](../apps/web/src/components/feature/forging/VaultWithdrawal.tsx#L33) |
| 兑换旧法宝 | Dialog | 底栏 | [artifact-migration/route.tsx:216](../apps/web/src/routes/game/artifact-migration/route.tsx#L216) |
| 焕新所得 | Dialog | 底栏 | [artifact-migration/route.tsx:309](../apps/web/src/routes/game/artifact-migration/route.tsx#L309) |
| 兑换旧功法 | Dialog | 底栏 | [manual-migration/route.tsx:249](../apps/web/src/routes/game/manual-migration/route.tsx#L249) |
| 传承所得 | Dialog | 底栏 | [manual-migration/route.tsx:430](../apps/web/src/routes/game/manual-migration/route.tsx#L430) |
| 转化旧灵种 | Dialog | 底栏 | [seed-migration/route.tsx:251](../apps/web/src/routes/game/seed-migration/route.tsx#L251) |
| 转化所得 | Dialog | 底栏 | [seed-migration/route.tsx:332](../apps/web/src/routes/game/seed-migration/route.tsx#L332) |

### 炼丹、造物与功法（12）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 选择本炉丹方 | Drawer lg | 底栏 | [FormulaPickerModal.tsx:42](../apps/web/src/components/feature/alchemy/FormulaPickerModal.tsx#L42) |
| 丹方档案详情 | Drawer md | 底栏 | [FormulaArchiveView.tsx:227](../apps/web/src/components/feature/alchemy/facilities/FormulaArchiveView.tsx#L227) |
| 删除丹方 | AlertDialog | 底栏 | [useAlchemyFormulaLibrary.tsx:136](../apps/web/src/components/feature/alchemy/useAlchemyFormulaLibrary.tsx#L136) |
| 炼丹材料 | Drawer md | — | [FurnaceWorkspace.tsx:114](../apps/web/src/components/feature/alchemy/facilities/FurnaceWorkspace.tsx#L114) |
| 选择功法典籍 | Drawer md | 底栏 | [EnlightenmentRoom.tsx:418](../apps/web/src/components/feature/enlightenment/EnlightenmentRoom.tsx#L418) |
| 确认参悟 | Dialog | 底栏 | [EnlightenmentRoom.tsx:434](../apps/web/src/components/feature/enlightenment/EnlightenmentRoom.tsx#L434) |
| 选择图纸与灵材 | Drawer md | 底栏 | [ForgingRoom.tsx:391](../apps/web/src/components/feature/forging/ForgingRoom.tsx#L391) |
| 确认开炉 | Dialog | 底栏 | [ForgingRoom.tsx:407](../apps/web/src/components/feature/forging/ForgingRoom.tsx#L407) |
| 阵纹工坊选物 | Drawer md | — | [InscriptionRoom.tsx:1301](../apps/web/src/components/feature/inscriptions/InscriptionRoom.tsx#L1301) |
| 阵纹绘制、合成、烙印、取下或替换确认 | Dialog | 底栏 | [InscriptionRoom.tsx:1311](../apps/web/src/components/feature/inscriptions/InscriptionRoom.tsx#L1311) |
| 选择功法玉简或参悟功法 | Drawer md | — | [ManualRoom.tsx:542](../apps/web/src/components/feature/manuals/ManualRoom.tsx#L542) |
| 遗忘功法 | AlertDialog | 底栏 | [ManualRoom.tsx:291](../apps/web/src/components/feature/manuals/ManualRoom.tsx#L291) |

### 大会、榜单与灵田（9）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 炼丹大会规则 | Drawer md | — | [alchemy-contest/route.tsx:86](../apps/web/src/routes/game/alchemy-contest/route.tsx#L86) |
| 参赛材料 | Drawer md | 「返回丹炉」、自定外观 | [ContestWorkbench.tsx:313](../apps/web/src/routes/game/alchemy-contest/ContestWorkbench.tsx#L313) |
| 逐炉验丹、提前结算 | Frame + Popup | 指定初始焦点、自定外观、限制外点 | [ContestModal.tsx:27](../apps/web/src/routes/game/alchemy-contest/ContestModal.tsx#L27) |
| 百晓会规则 | Drawer md | — | [baixiao-meet/route.tsx:138](../apps/web/src/routes/game/baixiao-meet/route.tsx#L138) |
| 炼丹成绩明细 | Drawer md | 「返回榜单」、自定外观 | [AlchemyScoreDetail.tsx:170](../apps/web/src/routes/game/rankings/AlchemyScoreDetail.tsx#L170) |
| 百晓会成绩明细 | Drawer md | 「返回榜单」 | [BaixiaoRanking.tsx:95](../apps/web/src/routes/game/rankings/BaixiaoRanking.tsx#L95) |
| 入侵队伍战绩 | Drawer sm | — | [InvasionRanking.tsx:233](../apps/web/src/routes/game/rankings/InvasionRanking.tsx#L233) |
| 灵田近况、单条事件与日志 | Dialog | 底栏、指定返回焦点、自定外观 | [GardenIncidentReport.tsx:294](../apps/web/src/routes/game/spirit-field/components/GardenIncidentReport.tsx#L294) |
| 灵植详情、栽种、选物、宝库、成株和分支（含批量）、蜕变、暂存、图鉴、永久移除、清理、铲除、回执 | Drawer 动态 | 底栏、自定外观、条件限制外点、忙时拦截 Esc | [spirit-field/route.tsx:751](../apps/web/src/routes/game/spirit-field/route.tsx#L751) |

### 坊市、拍卖、游商与交易（20）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 选择坊市 | Drawer sm | — | [market/route.tsx:502](../apps/web/src/routes/game/market/route.tsx#L502) |
| 储物袋 | Drawer sm | — | [market/route.tsx:550](../apps/web/src/routes/game/market/route.tsx#L550) |
| 坊市购买 | AlertDialog | 底栏 | [market/route.tsx:227](../apps/web/src/routes/game/market/route.tsx#L227) |
| 回收筛选待售物品 | Dialog | — | [recycle/route.tsx:774](../apps/web/src/routes/game/market/recycle/route.tsx#L774) |
| 求购单选随身物品 | Drawer sm | — | [AuctionBuyOrderForm.tsx:559](../apps/web/src/components/auction/AuctionBuyOrderForm.tsx#L559) |
| 寄售 | Drawer sm | 底栏、自定页头、「取消」、自定外观 | [AuctionConsignmentDrawer.tsx:137](../apps/web/src/components/auction/AuctionConsignmentDrawer.tsx#L137) |
| 拍卖列表灵兽详情 | Dialog | 底栏 | [AuctionListings.tsx:67](../apps/web/src/components/auction/AuctionListings.tsx#L67) |
| 交易灵兽预览 | Dialog | — | [BeastTradePreview.tsx:142](../apps/web/src/components/feature/beasts/BeastTradePreview.tsx#L142) |
| 向求购单供货 | Dialog | 底栏、自定外观 | [AuctionSupplyDialog.tsx:190](../apps/web/src/components/auction/AuctionSupplyDialog.tsx#L190) |
| 拍卖购入 | AlertDialog | 底栏 | [auction/route.tsx:332](../apps/web/src/routes/game/auction/route.tsx#L332) |
| 走近黑市摊位 | AlertDialog | 底栏 | [black-market/route.tsx:308](../apps/web/src/routes/game/black-market/route.tsx#L308) |
| 暗巷议价成交 | AlertDialog | 底栏 | [BlackMarketConversation.tsx:66](../apps/web/src/routes/game/black-market/BlackMarketConversation.tsx#L66) |
| 云游商人 | Drawer lg | 「告辞」 | [WandererDrawer.tsx:358](../apps/web/src/components/feature/wanderer/WandererDrawer.tsx#L358) |
| 向游商交付 | Dialog | 底栏 | [WandererDrawer.tsx:167](../apps/web/src/components/feature/wanderer/WandererDrawer.tsx#L167) |
| 买下引妖香 | Dialog | 底栏 | [WandererDrawer.tsx:213](../apps/web/src/components/feature/wanderer/WandererDrawer.tsx#L213) |
| 游商购买确认 | Dialog | 底栏 | [WandererDrawer.tsx:255](../apps/web/src/components/feature/wanderer/WandererDrawer.tsx#L255) |
| 买下灵露 | Dialog | 底栏 | [WandererDrawer.tsx:313](../apps/web/src/components/feature/wanderer/WandererDrawer.tsx#L313) |
| 交易申请、搜索与处理 | Dialog | 底栏、页头操作、自定外观 | [TradeInboxDialog.tsx:152](../apps/web/src/components/feature/trades/TradeInboxDialog.tsx#L152) |
| 选择交易资产 | Drawer lg | 底栏 | [TradeAssets.tsx:259](../apps/web/src/routes/game/trades/TradeAssets.tsx#L259) |
| 编辑灵石或调整报价 | Dialog | — | [trades/route.tsx:411](../apps/web/src/routes/game/trades/route.tsx#L411) |

### 地图、宗门与经脉（21）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 移动地图查找地点 | Drawer sm | 「完成」、自定外观 | [AtlasMobileToolbar.tsx:138](../apps/web/src/routes/game/map-v2/AtlasMobileToolbar.tsx#L138) |
| 选择地点 | Drawer sm | — | [map-v2/route.tsx:656](../apps/web/src/routes/game/map-v2/route.tsx#L656) |
| 区域舆图 | Drawer sm | 底栏 | [map-v2/route.tsx:723](../apps/web/src/routes/game/map-v2/route.tsx#L723) |
| 区域名录 | Drawer sm | 自定遮罩 | [AtlasArea.tsx:298](../apps/web/src/routes/game/map-v2/AtlasArea.tsx#L298) |
| 地图节点详情 | Drawer sm | 自定遮罩 | [AtlasArea.tsx:314](../apps/web/src/routes/game/map-v2/AtlasArea.tsx#L314) |
| 地点详情 | Drawer sm | 自定遮罩 | [AtlasArea.tsx:336](../apps/web/src/routes/game/map-v2/AtlasArea.tsx#L336) |
| 地点人员、设施与 NPC 对话（地图、宗门、入门、拜访） | Drawer 动态 | 底栏、自定遮罩、动态返回、自定外观 | [MapLocationDrawer.tsx:51](../apps/web/src/components/feature/map/MapLocationDrawer.tsx#L51) |
| 宗门地图点位 | Drawer sm | 底栏 | [SectMap.tsx:322](../apps/web/src/components/feature/sect/SectMap.tsx#L322) |
| 设施名录 | Drawer lg | — | [SectMap.tsx:346](../apps/web/src/components/feature/sect/SectMap.tsx#L346) |
| 宗门玉牒 | Dialog | 底栏 | [useSectIdentityDialog.tsx:15](../apps/web/src/components/feature/sect/useSectIdentityDialog.tsx#L15) |
| 放弃宗门任务 | AlertDialog | 底栏 | [SectTaskActions.tsx:145](../apps/web/src/components/feature/sect/SectTaskActions.tsx#L145) |
| 揭榜或委托回执 | Dialog | 底栏 | [SectTaskOutcomeRenderers.tsx:80](../apps/web/src/components/feature/sect/SectTaskOutcomeRenderers.tsx#L80) |
| 委托结清 | Dialog | 底栏 | [SectTaskOutcomeRenderers.tsx:115](../apps/web/src/components/feature/sect/SectTaskOutcomeRenderers.tsx#L115) |
| 任务移交 | Dialog | 自定外观 | [SectTaskSubmissionDialog.tsx:245](../apps/web/src/components/feature/sect/SectTaskSubmissionDialog.tsx#L245) |
| 移交时选物 | Drawer sm | — | [SectTaskSubmissionDialog.tsx:323](../apps/web/src/components/feature/sect/SectTaskSubmissionDialog.tsx#L323) |
| 经脉节点详情 | Drawer sm | — | [MeridianEditor.tsx:381](../apps/web/src/components/feature/sect-v6/MeridianEditor.tsx#L381) |
| 解锁下一层 | Drawer sm | — | [MeridianEditor.tsx:394](../apps/web/src/components/feature/sect-v6/MeridianEditor.tsx#L394) |
| 未保存经脉修改 | Drawer sm | — | [MeridianEditor.tsx:426](../apps/web/src/components/feature/sect-v6/MeridianEditor.tsx#L426) |
| 转宗启封道具 | AlertDialog | 底栏 | [transfer/route.tsx:148](../apps/web/src/routes/game/sect/transfer/route.tsx#L148) |
| 宗门宝库兑换 | Dialog | 底栏 | [treasury/route.tsx:111](../apps/web/src/routes/game/sect/treasury/route.tsx#L111) |
| 天骄宝库兑换 | Dialog | 底栏 | [tianjiao-vault/route.tsx:135](../apps/web/src/routes/game/tianjiao-vault/route.tsx#L135) |

### 云游探秘与除祟（10）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 除祟收手、结束探索、放走对手 | AlertDialog | 底栏 | [useDungeonActions.tsx:89](../apps/web/src/lib/hooks/dungeon/useDungeonActions.tsx#L89) |
| 调查中打开案情板 | Drawer md | — | [DungeonMystery.tsx:624](../apps/web/src/routes/game/dungeon/components/DungeonMystery.tsx#L624) |
| 出示线索、使用物品、选择作用对象 | Drawer sm | — | [DungeonMystery.tsx:707](../apps/web/src/routes/game/dungeon/components/DungeonMystery.tsx#L707) |
| 与人物交谈 | Drawer md | 底栏 | [MysteryTalkDrawer.tsx:55](../apps/web/src/routes/game/dungeon/components/MysteryTalkDrawer.tsx#L55) |
| 守卫拦路，选择应战、化解或退开 | Dialog | — | [MysteryGuardCard.tsx:71](../apps/web/src/routes/game/dungeon/components/MysteryGuardCard.tsx#L71) |
| 机关全屏场景 | Portal + Popup | 自定外观、限制外点、处理中拒绝关闭 | [MysteryMechanismScene.tsx:92](../apps/web/src/routes/game/dungeon/components/MysteryMechanismScene.tsx#L92) |
| 推理全屏场景 | Portal + Popup | 自定外观、限制外点、处理中拒绝关闭 | [DungeonMysteryDeduction.tsx:279](../apps/web/src/routes/game/dungeon/components/DungeonMysteryDeduction.tsx#L279) |
| 推理中打开案情板 | Drawer md | — | [DungeonMysteryDeduction.tsx:403](../apps/web/src/routes/game/dungeon/components/DungeonMysteryDeduction.tsx#L403) |
| 确认提交推理 | Dialog | 底栏 | [DungeonMysteryDeduction.tsx:87](../apps/web/src/routes/game/dungeon/components/DungeonMysteryDeduction.tsx#L87) |
| 非模态笔记本 | Portal + Popup | 自定外观、限制外点、非模态 | [MysteryNotebook.tsx:26](../apps/web/src/routes/game/dungeon/components/MysteryNotebook.tsx#L26) |

### 后台独立入口与共享外壳（10）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| AdminDialog 外壳，下节展开调用 | Frame + Popup | 自定外观、限制外点、忙时拒绝关闭 | [AdminDialog.tsx:40](../apps/web/src/routes/admin/_components/AdminDialog.tsx#L40) |
| 强制下线 | AlertDialog | 底栏 | [accounts/route.tsx:345](../apps/web/src/routes/admin/accounts/route.tsx#L345) |
| 解除封禁 | AlertDialog | 底栏 | [accounts/route.tsx:467](../apps/web/src/routes/admin/accounts/route.tsx#L467) |
| 剧本详情 | Drawer lg | 底栏 | [dungeon-scenarios/route.tsx:703](../apps/web/src/routes/admin/dungeon-scenarios/route.tsx#L703) |
| 启停来源服务器 | Dialog | 底栏 | [TransferSettings.tsx:332](../apps/web/src/routes/admin/transfers/TransferSettings.tsx#L332) |
| 通过转入或驳回 | Dialog | 底栏 | [transfers/route.tsx:436](../apps/web/src/routes/admin/transfers/route.tsx#L436) |
| 查看灵石红包 | Dialog | 底栏 | [world-chat/route.tsx:477](../apps/web/src/routes/admin/world-chat/route.tsx#L477) |
| 清屏或系统发言 | Dialog | 底栏 | [world-chat/route.tsx:562](../apps/web/src/routes/admin/world-chat/route.tsx#L562) |
| 发言管理 | Dialog | 底栏 | [world-chat/route.tsx:699](../apps/web/src/routes/admin/world-chat/route.tsx#L699) |
| 批量禁言 | Dialog | 底栏 | [world-chat/route.tsx:858](../apps/web/src/routes/admin/world-chat/route.tsx#L858) |

### 后台 AdminDialog 调用明细（12）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 声望商店、宗门商店新增或编辑商品 | AdminDialog | 底栏 | [ItemExchangeShopAdminPage.tsx:280](../apps/web/src/routes/admin/_components/ItemExchangeShopAdminPage.tsx#L280) |
| 选择或生成奖励道具 | AdminDialog | 底栏 | [RewardItemPicker.tsx:257](../apps/web/src/routes/admin/_components/RewardItemPicker.tsx#L257) |
| 批量导入题目 | AdminDialog | 底栏 | [BaixiaoImportDialog.tsx:105](../apps/web/src/routes/admin/baixiao-meet/BaixiaoImportDialog.tsx#L105) |
| 答题试玩器 | AdminDialog | 底栏 | [BaixiaoPractice.tsx:51](../apps/web/src/routes/admin/baixiao-meet/BaixiaoPractice.tsx#L51) |
| 系统邮件新建、复制或编辑 | AdminDialog | 底栏 | [SystemMailEditor.tsx:220](../apps/web/src/routes/admin/broadcast/game-mail/SystemMailEditor.tsx#L220) |
| 系统邮件详情 | AdminDialog | 底栏 | [game-mail/route.tsx:216](../apps/web/src/routes/admin/broadcast/game-mail/route.tsx#L216) |
| 验证事件详情 | AdminDialog | — | [CaptchaEventDialog.tsx:69](../apps/web/src/routes/admin/captcha/CaptchaEventDialog.tsx#L69) |
| 新增或编辑材料 | AdminDialog | 底栏 | [item-library/route.tsx:507](../apps/web/src/routes/admin/item-library/route.tsx#L507) |
| 批量生成 | AdminDialog | 底栏 | [item-library/route.tsx:619](../apps/web/src/routes/admin/item-library/route.tsx#L619) |
| 每日生成设置 | AdminDialog | 底栏 | [item-library/route.tsx:731](../apps/web/src/routes/admin/item-library/route.tsx#L731) |
| 兑换码详情 | AdminDialog | 底栏 | [RedeemCodesTable.tsx:238](../apps/web/src/routes/admin/redeem-codes/_components/RedeemCodesTable.tsx#L238) |
| 功德订单详情 | AdminDialog | 底栏 | [OrdersPanel.tsx:238](../apps/web/src/routes/admin/sponsorship/OrdersPanel.tsx#L238) |

### 待确认的历史入口（3）

| 场景与分支 | 容器 | 结构与例外 | 源码 |
| --- | --- | --- | --- |
| 灵根说明，未找到 LingGen 调用 | Dialog | 底栏 | [LingGen.tsx:66](../apps/web/src/components/func/LingGen.tsx#L66) |
| 物品通用详情，仅找到 ItemDetailModal 的导出 | Dialog | — | [ItemDetailModal.tsx:106](../apps/web/src/components/feature/items/ItemDetailModal.tsx#L106) |
| 消耗品详情，仅找到上行组件调用 | Dialog | — | [ConsumableDetailModal.tsx:31](../apps/web/src/components/feature/consumables/ConsumableDetailModal.tsx#L31) |

## 其他会弹出的界面

| 类型 | 入口 | 范围与区别 |
| --- | --- | --- |
| 浏览器原生确认 | 功德订单 [撤销记录](../apps/web/src/routes/admin/sponsorship/OrdersPanel.tsx#L83)、[查看支付快照](../apps/web/src/routes/admin/sponsorship/OrdersPanel.tsx#L118)，手工处理 [转移订阅](../apps/web/src/routes/admin/sponsorship/ManualPanel.tsx#L80)、[补记历史功德](../apps/web/src/routes/admin/sponsorship/ManualPanel.tsx#L113) | 4 处 window.confirm，浏览器掌控视觉与按钮。PWA 的系统安装提示另由平台控制。 |
| [新手引导](../apps/web/src/components/feature/guide/GuideOverlay.tsx#L390) | 游戏布局与战斗布局 | 自绘 role=dialog，按高亮目标决定 aria-modal。保留目标操作和跨步定位。 |
| [小游戏覆盖层](../apps/web/src/components/feature/game-activity/GameActivityImmersiveGate.tsx#L131) | [山门清扫](../apps/web/src/routes/game/sect/gate/sweep/route.tsx#L362)、[灵索采矿](../apps/web/src/routes/game/sect/spirit-vein/mining/route.tsx#L383) | 启动与全屏引导、加载、异常、结算。覆盖游戏舞台，需要单独检查输入阻断。 |
| [秘境揭晓](../apps/web/src/routes/game/dungeon/components/MysteryAtmosphere.tsx#L82) | 点击推进的全屏演出 | 自建 Portal。事件闪光、异常氛围、模式切换等纯视觉层不作确认窗统计。 |
| [物品格预览](../apps/web/src/components/feature/items/ItemSlot.tsx#L289) | 背包、装备、交易、拍卖、奖励、邮件、名片、造物与后台选物等 | Popover，含触屏长按 350ms、键盘关闭和预览互斥。保留预览和直接操作的区分。 |
| [InfoPopover 与 Tooltip](../apps/web/src/components/design-system/popover.tsx) | 14 处说明覆盖灵兽、战斗、角色、技能、锻造、图鉴、塔等。2 处 Tooltip 均在移动地图工具栏 | 补充说明或标签。按触屏、悬停和键盘检查，避免把费用风险仅放在此层。 |
| [操作菜单](../apps/web/src/components/design-system/menu.tsx) | [背包](../apps/web/src/routes/game/inventory/InventoryV6.tsx#L499)、[名片关系](../apps/web/src/components/feature/character-card/CharacterCardRelationshipActions.tsx#L55)、[秘境正文](../apps/web/src/routes/game/dungeon/components/MysteryProse.tsx#L146)、[地图设置](../apps/web/src/routes/game/map-v2/AtlasMobileToolbar.tsx#L107) | 4 处 Menu.Root，随触发器定位。 |
| 控件与通知 | [Select](../apps/web/src/components/design-system/select.tsx)、[Combobox](../apps/web/src/components/design-system/combobox.tsx)、[Toast](../apps/web/src/components/design-system/toast.tsx) | 下拉候选与短时反馈按控件归类，未逐个列业务调用。固定导航、聊天键盘适配、路由整页和装饰遮罩也不计作弹窗。 |

## 后续实测样本

优先对照同一任务的不同实现。每组在桌面和 360px 窄屏记录打开、等待、失败、成功与关闭后的状态，补测暗色、减少动态效果、触屏、Tab、Esc 和软键盘。战斗只作为独立样本，保留指令时序和目标选择。

- 坊市购买、游商购买、功德撤销。比较三种确认方式的遮罩、按钮顺序、初始焦点与误触保护。
- 名片展示、任务移交、聊天展示。检查长内容滚动、选物返回和底层焦点恢复。
- 地点交谈、队伍布阵、师徒请求、灵田选物。对比同层切换与再开一层，确认返回不丢草稿。
- 推理场景、案情板、笔记本。确认非模态笔记可并行使用，最上层关闭不会连退多层。
- 炼丹大会验丹、闭关结果、神秘储物袋。检查演出结束后的操作、重复提交和关闭时机。
