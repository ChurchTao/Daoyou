# Game Layout Ownership

通用按钮、输入、选择、菜单、Toast、弹窗与抽屉使用 `apps/web/src/components/design-system/` 的组件。选用规则以 [主流程场景 UI](../.agents/skills/daoyou-game-ui/SKILL.md) 为准。

`/game/journal` 为 `GameViewportLayout` 下的 archive 场景，展开导航提供「修仙日志」入口。正文仅包含分类和历史列表；日志事件与执行凭据见 [修仙日志](player-journal.md)。

Base UI 迁移时未覆盖 iOS Safari 软键盘、安装态 PWA 和秘境守卫、机关、推演及内嵌笔记的完整操作。复验时按[测试规范](testing.md)记录设备与结果。

## `/game` 路由归属

路由由 `apps/web/src/router.tsx` 统一组装；具体 wrapper 和场景 metadata 在 `apps/web/src/route-definitions/game.tsx` 及其布局分支。移动定义时保留原 children 顺序和自动 route ID。

- `GameGenesisLayout`：`/game/create`、`/game/reincarnate`
- `GameNarrativeLayout`：`/game/story`、`/game/sect/onboarding`、`/game/identity-reshape` 等无 HUD、无全局导航的沉浸页。`/game/story` 用剧情播放器读当前演出；本地开发另有 `/game/story/preview`：按演出编号读取同一套配置来看，不写进度。
- `GameViewportLayout`：常规主流程页，包括 `/game`、`/game/inventory`、`/game/retreat`、`/game/cultivator`、`/game/skills`、`/game/techniques`、`/game/artifacts`、`/game/craft/alchemy`、`/game/craft/refine`、`/game/beast-room`、`/game/enlightenment*`、`/game/fate-reshape`、`/game/market*`、`/game/black-market`、`/game/auction`、`/game/hunt-team`、`/game/friends`、`/game/friends/chat/:conversationId`、`/game/mentorship`、`/game/mail`、`/game/world-chat`、`/game/community`、`/game/download`、`/game/redeem`、`/game/settings/feedback`、`/game/rankings`、`/game/battle/history`、`/game/dungeon/history`
- `GameActivityLayout`：`/game/sect/gate/sweep`、`/game/sect/spirit-vein/mining` 等无 HUD、无全局导航的全屏互动玩法
- `GameCombatLayout`：`/game/battle`、`/game/battle/challenge`、`/game/battle/live/:matchId`、`/game/battle/:id`、宗门任务战斗
- `CombatV6Layout` 负责练功房、野外寻觅、主线交手及多人战斗等[战斗路由](../apps/web/src/route-definitions/combat.tsx)
- `GameMapLayout`：`/game/map`、`/game/map-v2`、访宗与外宗山门。本宗舆图及设施房间沿用原路由树，依场景元数据选择同一沉浸壳。
- `GameDungeonLayout`：`/game/dungeon`

## 共享组件归位

- `/game/friends` 的 `friends` 场景整合道友列表、私聊与置顶「系统传音」会话，以 `?chat=会话ID` 选定私聊，`?chat=system-mail` 在同一工作区查看一封一封的信件。桌面左侧列表、右侧会话，窄屏原地切换；列表不设搜索框，申请、寻访与屏蔽在管理面板。系统传音先展示精简信件目录，行内区分未读与附件状态，并保留标题、时间和简短预览；选定后在原区域阅读完整正文、预览附件及单封领取，可查看上一封、下一封或返回目录。目录滚动不标记已读，只有当前打开的信件在窗口可见、聚焦且无遮挡时才标记已读。批量领取与全部已读直接放在系统传音顶部，窄屏紧凑单行排列；返回目录、刷新和切换会话保留当前信件与阅读位置。旧 `/game/friends/chat/:conversationId` 保留 `friends-chat` 兼容场景并 replace 到统一工作区。私聊消息外观、输入器和视口测量共用 `components/feature/chat/`，会话按 ID 保留草稿、发送状态与阅读锚点。
- `/game/mentorship` 的 `mentorship` 场景负责寻师收徒、请求、结构化指导、四项出师进境和桃李记录；师徒私聊进入好友系统的同一会话。好友名片提供「发起交易」，首页收到申请时显示「交易」悬浮入口。接受后双方进入 `/game/trades/:tradeId` 独立工作区，以同一版报价锁定并确认。桌面左栏上下对照双方报价，右栏切换储物袋和灵兽袋。窄屏从我方报价的添加格打开选物抽屉，底栏用于锁定和确认。普通邮件的收件与领取继续使用系统传音。
- 核心底栏的「传音」进入 `/game/friends`。邮件未读、私聊未读和好友申请汇总为「传音」红点，置顶系统传音行显示邮件未读数；展开导航「交游」只保留师徒，师徒待办提示展开红点。世界传音由常驻聊天预览条进入；修仙日志和探险札记保留在「见闻」。完整规则及交付范围见 [师徒好友与私聊系统](mentorship-and-friends-design.md)。

- 洞府「育兽室」进入 `/game/beast-room`，复用炼丹房的 `RoomView` 设施选择界面，可分别进入灵兽袋、灵兽仓库、灵兽图鉴和灵兽融合；「储藏室」「灵田」直接进入各自页面。旧 `/game/craft` 造物仙炉汇总页已删除，炼丹房与炼器室保留独立入口。炼器室可进入装备图鉴。

- `/game/beasts` 归属 `GameViewportLayout`，使用 `GameSceneFrame` 展示灵兽袋。袋子就是携带出战编组，上限 8，首发 1 只；名册沿用原携带列表和空位，不再另设筛选。桌面左侧名册、右侧属性与技能，移动端名册在上。技能使用统一浮层，加点在面板内预分配并弹窗确认，学习兽诀抽屉复用通用物品栏；战斗中的召唤选择仍由 v6 指令组件负责。喂养、洗炼、休养、传承与融合都在本页完成，当前灵兽会先进入融合左侧。页眉可进入图鉴和灵兽仓库。
- `/game/beasts/warehouse` 为同壳仓库页，也可从育兽室进入。存放未携带的灵兽，上限 50，列表按每页 15 只向服务端读取。选中后查看与灵兽袋相同的详情，培养与融合同样在本页完成。页眉可返回灵兽袋。取出加入携带编组，存入则移出编组并取消首发。捕捉只进入灵兽袋，满袋时野外寻觅提示先空出空间。
- `/game/beasts/codex` 为同壳图鉴页，也可从育兽室进入。按境界筛选物种，展示资质与成长范围和技能，并列出野外出没地。必带说明在悬停时出现，不写概率。前往进入对应野外寻觅，准备页可返回原图鉴条目；战斗中的返回仍回地图。
- `/game/beasts/fusion` 为同壳独立融合页，从育兽室进入；灵兽袋与仓库在本页内打开同一套融合操作。左右灵兽位对照资质、成长与技能，中央水墨炉提供预览入口；移动端保持双列对照，融合操作移至下方。选择器每页向服务端读取 15 只，袋中与仓库中的灵兽都可直接作为材料。选择与确认使用辅助抽屉，结果原地展示；请求持久化至会话存储，刷新后可恢复同一次融合。查看新灵兽时，在袋中打开 `/game/beasts?beast=个体ID`，在仓库中打开 `/game/beasts/warehouse?beast=个体ID`。
- 全局地图、野外与坊市选址入口统一进入 `/game/map-v2`；旧 `/game/map` 仅作为兼容地址，通过 replace 重定向保留查询参数，旧 DOM 页面及专属组件已删除；正式地图统一登记为 `map` 场景，兼容地址不再拥有独立场景。
- `/game/map-v2` 是 Phaser 沉浸地图，接入世界总览与天南、慕兰草原、乱星海、大晋皇朝、南疆、北境冰原。地图路由拥有自身顶部控件：左上角为“关闭地图 / 返回上层”，右上角采用紧凑单行工具条，合并区域名、直接可输入的地点搜索框与类型下拉，搜索结果和类型选项在下方就地展开。关闭固定返回洞府，上层返回人界总览；只保留一个非模态节点信息与操作面板，画布负责地形、镜头与标记。`types` 保存筛选，玩法历史项的 `mapReturnTo` 保留直接返回来源。
- 世界、区域、本宗与访宗的画卷模式都用全视口底画。最小缩放覆盖整个视口，拖动限制在底图内，定位地点保留当前缩放。区域认路沿用画卷和地点名录，宗门镜头以山门为锚点。从设施房间返回时可恢复原地点。宗门设施沿用沉浸布局，按路由的场景类型使用全视口纸底，底部任务条与正文同底。房间保留底画，设施工作区可滚动。
- `/game/wild` 在 `CombatV6Layout` 中分为寻觅准备页和既有 V6 战斗页。准备页由节点配置驱动，使用统一 `Button`、`GameLoadingState`、`BeastIcon` 与语义配色；只展示本次物种、等级、野生／宝宝及两个动作。变异只标「变异」。每次寻觅消耗 2 点天地灵气，捕捉在战斗中完成。灵兽袋已满时，开战前提示先空出空间。见 [野外寻觅](combat-v6-wild-seeking.md)。
- `/game/tower` 使用主流程壳展示挑战、祝福和周榜；活动战斗跳转 `/game/tower/battle` 的既有沉浸壳，复用 v6 公共战斗组件。结算播放结束后返回幻境，不在入口正文嵌入旧战斗播放器。
- `/game/rankings` 保留榜单主流程壳；`/game/battle/challenge` 使用 v6 公共回放播放器自动逐行动播放服务端已结算的挑战，播放完成后展示名次摘要。挑战请求 UUID 保留在 URL，刷新及失败后恢复同一结果，观看不占用角色。

- v6 战斗页面、阵容、指令和逐行动播报放在 `apps/web/src/components/feature/combat-v6/`；仅复用通用 UI 和全局配色，不依赖旧 `feature/battle` 组件。协议与恢复规则见 [v6 战斗 UI](combat-v6-battle-ui.md)
- 造化/参悟共享材料选择器放在 `apps/web/src/components/feature/creation/MaterialSelector.tsx`
- `/game/cultivator` 使用「人物属性 / 宗门心法 / 先天设定 / 所修功法 / 肉身修炼 / 名片设置」六个页签。桌面左侧纵向排列，窄屏顶部每行三项，较宽的移动视口单行显示。URL 的 `tab=sect|innate|manuals|body|card` 支持直达。人物属性独占左侧墨像与右侧姓名、名号、境界、宗门和寿元，随后显示气血法力、状态、战斗属性与六维加点、修为。先天设定合并先天灵根（仅原始强度）、命格与人物志，转世重修置于该页末尾；后天灵根增益仅在肉身修炼的洗髓区域展示。所修功法复用 `ManualRoom`；肉身修炼按肉身阶位、五轨修炼、洗髓、灵根后天增益排序，以浅底色分组突出阶位与等级，五轨直接展示实际战斗收益的简短说明与进度，不设展开详情，升阶条件按需展开；洗髓保留破限操作，后天灵根突出增益并辅以先天与当前强度。名片设置编辑现有名号和最多3件道装、3只灵兽，提供对外名片预览，详见[角色名片组件](../apps/web/src/components/feature/character-card/CharacterCardView.tsx)；其余页签不重复身份资料或场景壳，以留白分组。旧功法、炼体、洗髓地址继续重定向并透传参数，旧加点地址进入人物属性加点状态。加点预览仍走只读 V6 投影接口。
- 道身长期状态与称号编辑放在 `apps/web/src/components/feature/cultivator/`
- 剧情演出播放器在 `apps/web/src/components/feature/performance/PerformancePlayer.tsx`，统一使用随主题和设置变化的纸底。配图铺满自己的那一块，不加边框和边距；手机上它只是一截辅助，字占主要位置。没有配图时不留画框，场景说明改写在简上。眼前、旁白和人物说的话三种样子分开。点简文继续，第一下只把当前句看完；选项写在简上，看完才离开这一幕。回看翻开前面的字，离开不推进剧情。本地开发的 `/game/story/preview` 用同一播放器按演出编号观看，不写进度。页面教学播放器在 `apps/web/src/components/feature/guide/GuideOverlay.tsx`，挂在主流程壳和山河舆图壳上。只有当前这一幕的配置要求这场教学时才挖孔；看完才记下，先不看不记。没有教学的幕不会因为地址上带着 `guide` 而罩住页面。新手主线「青溪初行」合并为八段演出：入宗前认识洞府、道身、储物袋与舆图；拜入宗门后由本宗丹房、器坊前辈指导备药与铸兵，再穿戴兵器、选择流派、了解加点、结缘灵兽，最后去青溪坡查看路况并回报见闻。丹房和器坊对记名弟子开放，剧情教学和日常使用共用工作区。炼制折扣从内门起生效。炼丹、炼器、穿戴、流派和灵兽教学需同时完成对应实际操作；加点先教方法，由玩家决定何时投入。教学完成后根据返回的剧情进度直接前往下一步，实际操作尚未完成时留在当前页面。青溪坡首次战斗在现有指令区解释人物与伙伴下令、回合自动提交和战报，不要求胜利或捕获。旧教程保存的确认与奖励记录继续有效，已结束的教程不重播。宗门入门与首选流派也使用同一演出播放器。
- 清扫与采掘共用的横屏、全屏进入和释放逻辑放在 `apps/web/src/lib/gameActivityImmersive.ts`；共享启动层和沉浸状态监听放在 `apps/web/src/components/feature/game-activity/`
- 清扫摇杆使用 `phaser4-rex-plugins` 的 Virtual Joystick，并由清扫 Phaser runtime 持有、渲染和销毁；采掘放索按钮仍是玩法私有 DOM 控件。各玩法 runtime 与服务端重放规则保持独立
- PWA 安装状态由应用根 Provider 统一持有；小游戏只在全屏失败时给出场景化安装提示，系统设置保留固定安装入口。展开菜单「下载游戏」进入 `/game/download`，按苹果手机、安卓手机和电脑以循环示意图说明如何添加到主屏幕；浏览器可以直接安装时，该页提供安装按钮
- 根画布只画纯色，不给 `body` 增加安全区 padding。Provider 外壳不拥有高度或背景；普通完整场景使用 `min-height:100dvh`，画布与固定工作区使用 `height:100dvh`，保留各自滚动方式。
- 系统顶部绘色层仅有 `index.html` 中 `#root` 外的 `.app-system-top`，由首帧的 iOS 独立运行标记启用；真实 fullscreen 关闭。屏幕顶部控件读取 `--app-safe-top`，左右及底部仍使用系统 inset。非纸色场景用 `AppViewportColor` 同步根底色和 theme-color，退出恢复纸色，不按 URL 另建主题注册表。
- 主流程 bottom chrome 统一拥有不透明背景、最大底部安全区留白及定位；`GameBottomDock` 只负责业务间距。main 使用实测 `--game-bottom-offset`，不再额外叠加底部 inset；聊天键盘仍由场景独立处理。Portal 弹层保留自己的安全区；`InkModal`、`InkDetailDrawer` 与 `AdminDialog` 共享可视视口测量及计数式 body 滚动锁。
- `GameTaskIndicator` 仅在当前任务的目标场景和剧情配置声明的衔接场景出现。常规壳把它悬在聊天和底栏上方，沉浸壳在底部为同一条提示留出空间。洞府正文保留当前主线入口，教学期间暂停悬浮条的跳转操作。演出、战斗和结算沿用自己的独立界面。功能页通过正常操作推进任务，可接受通用物品定位参数 `item`。
- 跨平台审计、已实施的清理规则、本地验证及真机待验收项见 [PWA 视口梳理](pwa-viewport-audit.md)。
- 冷启动壳由 `index.html` 提供首字节后的静态反馈，React Router 根路由使用同构的 `AppBootScreen` 承接懒加载与初始 loader 阶段
- `routes/game/components/` 只保留真正属于某个页面的私有组件；跨两个以上路由族复用的组件不得继续放在 `routes/**`

探险札记的列表 `/game/dungeon/history` 与详情 `/game/dungeon/history/:id` 均归属 `GameViewportLayout`，登记为独立的 archive 场景。列表按页读取摘要，点击进入完整页面；详情保留来源页码，支持直接打开与刷新。正文展示结局、权威推理评分与答案解析、实际所得、已获线索及按行动整理的调查日志；评分与日志行复用 `components/feature/dungeon/`，不使用抽屉展示整份札记。

新探险在原有归档事务中保存玩家可见的调查快照，不保存完整隐藏案卷。旧归档仅在能与本人的唯一已结束副本精确匹配时读取恢复，否则展示留存的旧式经过；读取不回写历史库。两个读取接口均按当前角色限定权限。

### 区域与地点导航

[地图入口](../apps/web/src/routes/game/map-v2/route.tsx)支持从地域进入主节点区域，用 `area`、`place` 定位地点。区域内可拖动画卷或从名录选点。见[区域导航](../apps/web/src/routes/game/map-v2/areaNavigation.ts)、[文字地图](../apps/web/src/routes/game/map-v2/AtlasTextMap.tsx)与[主线地点和通路](main-story-design.md#地点触发和通路)。

早期地图样板未覆盖真机多点触控、帧率与显存、冷加载、连续进出、断网及 WebGL 上下文丢失恢复。

## 加载体验归属

- `index.html` 持有冷启动首帧结构、宣纸背景和 `.ink-loading-bar` 关键 CSS；React 组件不得另建同名动画或复制关键帧
- `InkLoadingBar` 是玩家端唯一的未知进度动画原语，只负责 `ink`、`inverse`、`accent` 色调与 `boot`、`scene`、`inline`、`navigation` 尺寸
- `GameLoadingState` 负责 `scene`、`inline`、`immersive`、`fullscreen` 四种状态层级以及 status/live/busy 可访问性；页面只传入场景化文案
- `GameSceneLoading` 是面向既有调用方的入口，内部委托 `GameLoadingState`。
- `GameActivityLoadingOverlay` 只负责小游戏开始、运行时初始化与结算提交遮罩，并复用小游戏安全区覆盖层；玩法规则、Phaser 生命周期和任务协议不归加载组件管理
- 首次无数据时才使用页面或区域占位；后台刷新必须保留已有内容，并在对应区域显示紧凑 `inline` 状态
- 提交反馈使用 `Button` 的 `loading` 与场景化 `loadingLabel`，按钮内保留文字反馈。后台继续使用自身的布局密度。

## 禁止项

- 游戏页面不得新增 `InkPageShell` 依赖
- 失联的 `InkPageShell` 已删除；认证页面使用独立的 `components/auth/AuthPageShell.tsx`，游戏布局以 `route-definitions/**` 的真实嵌套为准，不保留路径匹配式的第二套壳注册表
- `quickActionGroups`、`QuickActionsGrid`、`useHomeViewModel` 不再作为导航或首页编排来源
- `components/game-shell/immersiveSceneDescriptor.ts` 已废弃；副本或专属页需要私有 scene descriptor 时，放在对应路由族内部

### 人物属性排版约束

人物属性顶部采用左侧透明墨像、右侧身份资料，桌面墨像约 120 × 140px，移动端约 84 × 108px。资源条通栏，战斗属性与六维根基桌面并排、窄屏堆叠，数值右对齐并使用 `font-mono`；每组内部保持固定行序，不再自动拆成多列。加点控件手机保留 44px 触控区域，窄屏变化摘要靠近确认操作。正文仅在资源状态与属性区域之间保留一条细分隔线，其余通过标题和留白分组。先天设定以浅底分组：灵根突出元素图标、名称与先天强度，品阶使用现有 `InkBadge`；命格在宽屏并列、手机堆叠，名称与品级同排并沿用品阶色，外部仅保留图标、名称、品级和详情入口，所有效果与描述均进入详情。人物志将短字段与生平长文分组，长文本自然换行，不再将所有信息铺成同权重的资料行。身份、头像、后天增益均不重复出现在先天设定中。

- `/game/divination` 使用主流程壳与独立 Phaser 案台；React 持有方向选择、SSE 签文与领取状态，Phaser 负责底画、骰子点数及掷骰演出。洞府与扩展导航提供每日占卜入口。

## 悟道室（2026-09-21）

`/game/enlightenment` 在 `GameViewportLayout` 下提供独立典籍参悟流程，由 `EnlightenmentRoom` 拥有四格选材、概率、费用确认和结果展示。洞府与展开导航提供悟道室入口；旧 `/game/enlightenment/gongfa`、`replace`、`skill` 仍沿用既有角色页重定向，不承担新典籍参悟。

悟道室右上角进入 `/game/enlightenment/codex` 功法图鉴，归属同一主流程壳的 `manual-codex` archive 场景。按境界浏览全部基础与高阶功法，切换层数查看属性增益及完整机制，展示复用共享功法规则；图鉴无需习得功法，页内可返回悟道室。

炼器室设施进入 `/game/craft/refine/codex` 装备图鉴，归属同一主流程壳的 `equipment-codex` archive 场景。基础属性按境界与部位查阅基础范围和最高范围；法兵可切换器形，物攻与法攻随之变化。器蕴与器诀单独成览，各列一次，可按部位筛选；格子点开后在浮层中查看效果与可出现部位。返回炼器室与页签同一行。

## 阵纹室（2026-09-23）

`/game/inscriptions` 归属 `GameViewportLayout`，洞府与展开导航提供入口。`InscriptionRoom` 持有绘制／合成／烙印三个页签、四格堆叠材料、背包选择、双孔操作和费用确认；桌面左右布局，手机使用物品抽屉。共享物品格与预览沿用原组件，绘制台使用独立透明水墨素材。规则见 [阵纹室](inscription-room.md)。

临时旧功法传承页 `/game/manual-migration` 属于 `GameViewportLayout`，使用 `manual-migration` scene 与 workflow 正文；洞府“洞府内”快捷区固定显示入口，无待兑换资产时在页面内展示空状态。自选与一次性兑换领取在该页面完成，工具删除边界见 `docs/manual-migration.md`。

临时旧法宝焕新页 `/game/artifact-migration` 属于 `GameViewportLayout`，使用 `artifact-migration` scene 与 workflow 正文；洞府“洞府内”快捷区固定显示入口，无待兑换资产时在页面内展示空状态。选部位、确认兑换和奖励预览在该页面完成，保留范围见 [V6 旧资产功能](combat-v6-runtime.md#保留的旧资产功能)。
