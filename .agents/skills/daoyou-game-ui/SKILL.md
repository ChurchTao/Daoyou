---
name: daoyou-game-ui
description: 万界道友常规游戏场景的 UI 规范。用于实现、重构或评审 GameViewportLayout 常规壳及其场景正文的层级、排版、导航与组件职责。独立战斗、地图沉浸、创角和后台使用各自的布局规范。
---

# 主流程场景 UI

先遵守适用于所有玩法的 [UI 设计原则](../daoyou-game-ui-principles/SKILL.md)，确定信息优先级、当前操作重心与披露时机。本技能补充常规场景的布局、控件和职责约束。

先查 `apps/web/src/route-definitions/` 的布局嵌套和 `handle={scene(...)}`。在 `GameViewportLayout` 下，`chrome: 'immersive'` 走 `GameMapLayout`，返回入口由对应场景负责。下面的三层规则适用于常规壳。其他布局及 HUD、底栏、世界聊天的归属见 [布局规范](../../../docs/game-layout-ownership.md)。V6 战斗与回放另查 [战斗 UI](../../../docs/combat-v6-battle-ui.md)，展示使用服务端权威结果。

## 场景结构

- **身份**由顶部识别层承担。每页只设一个场景级标题，场景名、上下文、正文分节应有明确层级。特殊字体留给身份层。
- **任务**由正文承担。用场景描述、操作文案和必要提示，让玩家首屏就知道能做什么。正文标题用于定位步骤、组织内容或总结结果，控件已说明的内容无需再写一遍。精确代价、概率和风险默认放在确认层或二级说明，首屏决策直接依赖的数值可以提前展示。只保留当前操作需要的角色、资源状态，其余留在原属页面或 HUD。
- **导航**由稳定的全局入口承担。当前任务的操作留在正文，跨场景捷径收束到导航层。
- 边框、虚线、底纹和强调色各有语义。相邻层级不要重复分隔，激活态与结构分隔用不同样式，交互高亮不压过内容。

## 通用控件与颜色

- 常规操作使用 `design-system/button` 的 `Button`，导航使用同模块的 `ButtonLink`。主要操作用 `primary`，普通操作用默认变体，返回、取消和次级管理用 `secondary`。尺寸、字体、括号、颜色和交互外观由主题变体负责。
- 正文和名称用 `ink`，说明、时间和未达成状态用 `ink-secondary`；主要操作、选中态、待确认的重要决策与风险用 `crimson`；收成、正向收益和已完成状态用 `teal`。`wood` 是棕色，不替代收益或完成状态色。颜色均取自全局主题，不在场景内复制一套近似色。
- 选择面复用 `ChoiceButton`、`OptionStrip` 等主题控件。田块和图录等专属控件的选中与键盘焦点沿用朱红语义，并保留文字或形状提示。插画、地图和场景底纹可以有独立美术色彩，不将其延伸为通用控件色板。
- 常规按钮保持共享字号，不缩为 `text-xs`；辅助文案以 `text-xs` 为基线。数量沿用 `font-mono`，窄屏通过换行和布局适配，不靠缩小控件文字塞入一行。

| 场景用途 | 设计系统入口 |
| --- | --- |
| 输入、标签和错误 | `input` 的 `Input`、`InputField`、`Textarea` 与 `TextareaField`。底线式输入控件共用 `fieldBackground`，默认铺 3% 主题墨色，聚焦时加深至 5% 并使用朱红下划线。空值可显示占位提示。字段标签、提示及错误通过 `field` 组合，宽度由外层布局负责 |
| 下拉选择与带搜索的选择 | `select` 的 `SelectField` 和 `SelectOption`。自定义组合使用同模块的 `Select.Trigger`、`Select.Surface` 等部件。触发器用淡墨底、细下划线和居中的小三角，展开时下划线转朱红。选项浮层共用游戏宣纸。尺寸用 `sm` 或默认 `md`，粗指针设备适当增加高度，外层布局负责定位。带候选列表的搜索用 `combobox` 的 `Combobox` |
| 即时开关、勾选、组内单选 | `choices` 的 `Switch`、`Checkbox`、`CheckboxGroup`、`RadioGroup`、`Radio`，分别绑定 `onCheckedChange` 或 `onValueChange` |
| 同页内容与筛选条 | `tabs` 的 `Tabs.Root`、`Tabs.List`、`Tabs.Tab`、`Tabs.Panel` 组织同页内容，常规横排使用 `TabStrip`。更新同一列表或频道使用 `OptionStrip`，纵排和多选可用 `Options.Group` / `Options.Item`。统一用墨色字，选中时用小朱印和淡朱纸底。场景组合排列和业务标记，控件外观由主题组件管理 |
| 简短说明与补充标签 | `popover` 的 `InfoPopover` 支持悬停、触屏和展开内容；已有可访问名称的图标可用 `Tooltip` 补充视觉标签 |
| 折叠详情 | `disclosure` 的 `Disclosure` 与 `DisclosureSummary` 用于普通说明。受控或成组内容用 `Collapsible`、`Accordion`，表格行和其他已有内容区可以用 `DisclosureButton`。入口默认使用文字和左侧同色小三角，收起朝右，展开朝下。已有图标的入口可用 `icon={false}` 隐藏三角，也可传入自定义装饰图标。入口继承正文颜色，触屏点击高度至少 44px，场景负责展开内容的排版 |
| 步进数量与滑动范围 | 数量、属性加点和自动战术数值统一使用 `quantity-input` 的 `QuantityInput`，整组共用输入底线和聚焦底色，按需隐藏「最多」。与 `InputField` 并排时使用 `size="lg"` 对齐底线，空间不足时换行。`slider` 的 `ValueSlider`、`NodeSlider`、`RangeSlider` |
| 宣纸、卡片、常驻提示与滚动区 | `paper-surface` 的 `PaperSurface`、`card` 的 `Card`、`notice` 的 `Notice`、`scroll-area` 的 `HorizontalScroll` 与 `VerticalScroll` |
| 内容空态、筛选无结果与读取失败 | `content-state` 的 `ContentState`，分别用 `empty`、`no-results` 和 `error`。文案写明当前区域的状态，可在 `action` 组合已有的按钮或导航。表格单元格、抽屉和浮层由场景负责布局。字段错误、短时反馈、加载和专用恢复流程各用对应入口 |
| 操作菜单 | `menu` 的 `Menu.Root`、`Menu.Trigger`、`Menu.Surface`、`Menu.Item` |
| 模态详情和确认 | `dialog` 的 `Dialog`、`AlertDialog`，状态由触发组件或业务流程维护 |
| 边缘抽屉 | `drawer` 的 `Drawer`，保留场景所需的关闭、返回和滚动行为 |
| 工具栏与分页 | `toolbar` 的 `Toolbar.Root`、`Toolbar.Button` 用于同一任务的操作组；`pagination` 提供页码与前后翻页按钮，取数与 URL 由调用方管理 |
| 进度与资源存量 | `progress` 的 `Progress` 表达可量化的任务进度，`Meter` 表达气血、法力等存量。两者用 `size` 控制轨道厚度，默认 `regular`（4px），列表细线用 `thin`（2px），HUD 用 `compact`（3px），需突出的总览或主进度用 `thick`（6px）。加载等待使用 `InkLoadingBar` 或场景加载状态 |
| 头像与标签 | 用 `avatar` 的 `Avatar.Root/Image/Fallback` 共享加载状态。`badge` 提供三种外观：名称旁用 `Badge` 或 `TierBadge` 的括号，卡片或列表边缘用 `StatusLabel` 的纯文字，未读和待处理数量用 `CountBadge` 的淡朱数字角标。同一内容的外形由使用位置决定，颜色随语义。物品数量、玩法印章和可操作的筛选控件沿用各自入口 |
| 表单分组 | `form` 的 `Form` 和 `Fieldset` 配合 `Field`；纯数字编辑用 `number-field` 分件 |
| 短时操作反馈 | `toast` 的 `Toast.useToastManager()`，使用 `add`、`update`、`close`。宣纸通知在窄屏顶部居中、宽屏右上角堆叠，悬停或键盘聚焦时向下展开，可向上或向右滑动关闭。持续阻断当前任务的错误在任务区提供恢复入口 |

文字、水墨与宣纸为主题基础。原子组件采用统一的外观、尺寸和状态语义。主体布局、可选操作和业务条件在场景组合，主题变体只用于有一致意义的跨场景差异。新控件从 `@app/components/design-system/*` 导入，玩法专属的地图控件、战斗指令、田块和图鉴保留其语义及布局。字段错误就地显示，异步成功或短时反馈使用 Toast，费用、损失、概率和重要后果在提交前可见。

## 实现与验收

- 优先复用 `apps/web/src/components/game-shell/` 的原语与 `apps/web/src/lib/resources/` 的状态入口。局部样式在拥有职责的组件里解决，避免新增壳层透传参数、全局 CSS 或分散在调用方的特判。共享组件进入正文时遵守正文层级，必要时增加范围明确的展示分支。
- 新增或迁移场景时，核对路由嵌套、scene handle、文档标题及 `gameNavigation.ts` 中的场景登记。需要全局导航入口时，核对对应的 dock 文案和 href。
- 角色面板沿用 `packages/game-rules/src/character/display.ts`。物品预览的字段与决策层级见 [物品预览规范](../daoyou-item-preview/SKILL.md)。
- 按 [主流程验收清单](references/viewport-checklist.md) 检查受影响的入口。
