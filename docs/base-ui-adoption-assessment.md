# 万界道友 Base UI 引入与迁移评估

评估日期 2026-12-08 · 仓库基线 `c09973fbd` · [实施与验收](#实施与验收)

## 结论

**建议引入 `@base-ui/react`，在 `apps/web/src/components/design-system/` 建立独立组件目录。首批完整迁移弹窗、抽屉、Toast、Select、Menu、Button、Input 七类组件。** 对有状态的组件，业务调用直接使用带游戏样式的 Base UI 组合件，状态、事件和组件组合遵循官方接口。切换时删除对应旧组件、通知协议、全局弹窗协议和失效的 CSS。新组件的主题以文字、水墨、宣纸为核心。

这是一轮前端调用和交互迁移，工作量由调用点和场景差异决定。建议在同一迁移分支内分组实施和验收，首批七类全部达到退出条件后合并。因为共享调用跨越整个 Web，建议把后台、登录注册和 PWA 入口一并纳入调用迁移。后台沿用自身布局密度，玩法特例可保留语义和表现。

当前 npm 稳定版 `1.9.0` 为 MIT，`react` 和 `react-dom` 的 peer 范围覆盖项目 React 19，支持组件子路径导入。Base UI 自带交互与可访问性能力，样式由项目使用 Tailwind 4、CSS 变量和状态属性实现。兼容判断来自公开文档、npm 元数据与项目依赖，构建和实际浏览器行为待迁移验证。[Base UI 样式文档](https://base-ui.com/react/handbook/styling) · [无障碍文档](https://base-ui.com/react/overview/accessibility) · [npm 包元数据](https://registry.npmjs.org/@base-ui%2freact/latest) · [Web 依赖](../apps/web/package.json)

## 实际迁移范围

静态扫描 `apps/web/src` 的 831 个 `.ts`、`.tsx` 文件。下表统计源码中直接写出的 JSX 标签和函数调用，包含共享实现内部和各路由，别名与间接引用需在实施时继续追踪。

| 组件 | 现有入口与调用规模 | 迁移判断 |
| --- | --- | --- |
| 弹窗 | `InkModal` 47 处、`InkDialog` 10 处、`openDialog()` 36 处。另有 `AdminDialog` 12 处调用，全站共 5 处原生 `<dialog>` 实现。 | 风险最高。全局配置型调用要重新归属到玩法、HUD 或 PWA 的 React 树。核对角色名片、战斗、验证与后台的原生模态。 |
| 抽屉 | `InkDetailDrawer` 67 处，覆盖队伍、交易、地图等。 | 风险高。共享焦点、关闭、滚动和视口行为需要整体迁移，按场景验证返回位置及草稿。 |
| Toast | `pushToast()` 215 处，涉及 72 个文件，跨玩法和后台。 | 工作量主要在调用迁移。旧 Provider 同时持有 Toast 和弹窗状态，两条调用链均迁完才可删除整个 Provider。 |
| Select | `InkSelect` 66 处，`InkDropdownSelect` 9 处，另有散落的原生选择框。 | 按值类型、空值、表单提交和触屏需求逐处迁移。拍卖行自绘下拉适合验证定位和紧凑标签，后台表单适合验证提交。 |
| Menu | `MysteryProse` 已手写正文内的操作菜单、定位和关闭。角色名片的关系管理是另一个可验证的动作列表。 | 数量少，重点验证多触发器、菜单项引出的确认弹窗及焦点回到正确入口。资料折叠与跨页导航继续用各自的语义。 |
| Button | `InkButton` 1049 处，涉及 269 个文件。外加原生按钮和 `InkChoiceButton` 等选择控件。 | 数量最大。按普通操作、表单提交、链接、等待、图标操作分组替换，保留战斗指令、田块等玩法控件的交互语义。 |
| Input | `InkInput` 102 处，`InkQuantityInput` 16 处，旧 `InkField` 也服务 Select。 | 同步迁移字段的标签、描述和错误关联。多行输入、数字编辑、搜索和登录自动填充需要各自验证。数量步进和「最多」的业务行为需延续。 |

旧共享控件和 Provider 可在基线 `c09973fbd` 的 `components/ui`、`components/layout`、`components/providers` 下查阅。场景样本见 [探秘正文菜单](../apps/web/src/routes/game/dungeon/components/MysteryProse.tsx) 与 [后台弹窗](../apps/web/src/routes/admin/_components/AdminDialog.tsx)。

## 目录与调用方式

- **新组件在独立目录。** 用 `@app/components/design-system/dialog`、`/alert-dialog`、`/drawer`、`/toast`、`/select`、`/menu`、`/button`、`/input` 和 `/field` 子路径作为业务入口。样式与组件同目录，跨组件的外观变量来自现有全局主题。旧 `components/ui` 的导出入口只服务旧存量，迁完一类即删掉该类导出。新组件直接依赖 Base UI 子路径、主题变量及 `GameIcon`、`PaperSurface` 等无旧交互协议的基础模块，避免通过旧目录的聚合导出引入实现。
- **保留官方组件结构。** 按组件导出主题化的 `Root`、`Trigger`、`Portal`、`Popup`、`Title` 等分件，采用原有的受控值、事件、关闭原因、`render` 和 ref 约定。依赖 Base UI 管理键盘、焦点、定位、ARIA 与 Toast 生命周期。业务自己持有选中对象、操作结果、费用、提交和草稿状态。Trigger 与主题按钮组合走 `render={<Button />}`，要求 Button 转发 ref 及相关 DOM 属性。[Base UI 组合文档](https://base-ui.com/react/handbook/composition)
- **统一样式入口。** 主题层提供有限的变体、尺寸、焦点和状态样式。页面通过父容器安排宽度、间距与位置，通过内容组合表达玩法。`AGENTS.md` 与游戏 UI 技能以一份选用表为准。Web ESLint 约束业务从新目录导入组件，并限制 Base UI 原包由设计系统消费。迁移完成后用禁用导入规则和代码搜索检查旧路径、旧符号与单独的旧样式引用。[现有 ESLint 配置](../eslint.config.js) · [项目 UI 技能](../.agents/skills/daoyou-game-ui/SKILL.md)

## 七类组件的目标接口

| 组件 | 目标调用与取舍 |
| --- | --- |
| Dialog | 常用模式为 `Dialog.Root`、`Trigger`、`Portal`、`Popup`、`Title`、`Close`。只需点击开启时采用局部 Trigger。根据业务状态开启时用 `open`、`onOpenChange`，多个离散触发器共享同一弹窗时用官方 `createHandle` 和类型化 `payload`。重要且需要显式响应的确认使用 `AlertDialog`。异步提交由业务决定何时关闭，失败在当前弹窗展示。HUD 弹窗归 HUD，安装说明归 PWA，操作确认归各玩法，以此拆掉全局 `openDialog({ content, onConfirm })`。 |
| Drawer | 需要滑动手势或吸附点的详情面板采用 `Drawer.Root`、`Portal`、`Viewport`、`Popup`、`Content`，由样式控制底部或侧边的位置，由 `swipeDirection` 控制手势。纯定位的边缘面板可以使用 Dialog 的布局变体，遵循官方对 Drawer 的适用条件。移动端表单验证 `VirtualKeyboardProvider`，重点检查固定底部操作区、草稿、返回与手势关闭。 |
| Toast | 在 App 挂统一的 `Toast.Provider`、`Portal`、`Viewport`。React 内直接用 `Toast.useToastManager()` 的 `add`、`update`、`close`、`promise`。确有 React 树外通知时，按官方方式用同一 Provider 的 `Toast.createToastManager()`。逐处把消息迁为 `title` 或 `description`，映射 `type`、`timeout`、`actionProps`，删除 `pushToast`、`dismissToast` 和手写计时队列。版本更新等需要保留的通知用 `timeout: 0` 并提供操作。 |
| Select | 用 `Select.Root`、`Trigger`、`Value`、`Portal`、`Positioner`、`Popup`、`Item` 等组合，按官方 `value`、`onValueChange`、`name` 等属性接入。拍卖行使用 `alignItemWithTrigger={false}` 避免菜单覆盖触发器，保留窄屏能读的标签。逐处核对 `null`、空串和「全部」业务值、禁用项、表单序列化。确实依赖系统原生选择器的场景使用同一新目录下独立的原生控件，并在迁移清单记明理由。 |
| Menu | 用 `Menu.Root`、`Trigger`、`Positioner`、`Popup` 和 `Item` 表达动作。先迁探秘正文动作菜单。带确认的操作可由菜单项更新受控弹窗状态，并用打开前的入口作为关闭后的焦点落点。 |
| Button | 新的主题按钮以 Base UI Button 为底座，支持官方 `type`、`disabled`、`focusableWhenDisabled` 和 `render`。提交按钮显式声明 `type="submit"`。旧 `InkButton href` 改成按项目路由规则渲染的 `AppLink`，与新 Button 共用外观变体。等待、禁用和图标文案使用明确的可访问名称。 |
| Input | 用 `Field.Root`、`Label`、`Description`、`Error` 组织字段，用 Base UI Input 的 `value`、`onValueChange` 绑定普通输入。多行使用新主题样式的原生 `textarea`，保持原生表单属性和输入法行为。专用步进组合可保留玩法行为，通过新的 Input、Field 和 Button 实现共享基础样式。 |

[Dialog](https://base-ui.com/react/components/dialog) · [Alert Dialog](https://base-ui.com/react/components/alert-dialog) · [Drawer](https://base-ui.com/react/components/drawer) · [Toast](https://base-ui.com/react/components/toast) · [Select](https://base-ui.com/react/components/select) · [Menu](https://base-ui.com/react/components/menu) · [Button](https://base-ui.com/react/components/button) · [Input](https://base-ui.com/react/components/input) · [Field](https://base-ui.com/react/components/field)

Toast 的业务写法示例，`Toast` 从新主题目录导入，`add` 接收官方选项：

```tsx
const toast = Toast.useToastManager();

toast.add({
  id: 'app-update',
  title: '有新版本可用',
  type: 'default',
  timeout: 0,
  actionProps: {
    children: '刷新进入新版本',
    onClick: reloadIntoLatestVersion,
  },
});
```

## 文字、水墨与宣纸

- **文字。** 正文和控件继承霞鹜文楷，马善政用于场景识别层，数值沿用 Tailwind `font-mono`。共享按钮保留方括号文字与主次变体，统一字重、命中区域、键盘焦点、等待和禁用态。图标沿用 `GameIcon`，图标按钮提供可访问名称。[全局主题](../apps/web/src/index.css) · [数字排版](numeric-typography.md) · [图标规范](game-icons.md)
- **水墨。** 复用 `ink`、`ink-secondary`、`crimson`、`teal`、`ink-border`。朱红服务主操作、选中和风险，青玉用于收益和完成，同时提供文字或状态标识。浅色纯纸底上现有青玉小字约为 4.39:1，可在成功 Toast 用墨色书写正文，青玉用于图标或边线。[全局主题](../apps/web/src/index.css) · [WCAG 文字对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- **宣纸。** 复用 `PaperSurface` 与既有纹理资产，弹层可用淡纹，密集选项与输入字段使用清晰纯纸底，夜间沿用松烟墨底。Portal 会继承根主题变量，局部纹理由新 Popup 自身应用。样式集中覆盖选中、键盘焦点、禁用、错误、等待和减少动态效果的设置。[宣纸样式](../apps/web/src/components/design-system/PaperSurface.css) · [主题切换](../apps/web/src/lib/game-setting.ts) · [Base UI Portal 设置](https://base-ui.com/react/overview/quick-start#portals)

## 实施顺序与退出条件

| 顺序 | 在同一迁移分支完成的工作 | 代表性验收 |
| --- | --- | --- |
| 1. 定主题与基础控件 | 建独立目录，落定 Button、Input、Field、Select、Menu 的结构与变体。分组迁移通用调用，记录原生语义特例。 | 登录或注册表单验证提交、密码自动填充、错误关联和中文输入法。拍卖行校验分类、排序和查询；探秘动作菜单验证键盘、禁用项和焦点回原触发器。 |
| 2. 换 Toast 生产与渲染 | 在根层接入 Toast，把玩法、后台和订阅回调全部切到官方 manager API。将百晓会对旧 Toast 宿主的 CSS 覆盖迁成新 `Viewport` 的位置配置。 | 短时消息、重连、同 ID 更新、积压消息、读屏播报和版本更新的常驻动作。百晓会桌面和窄屏的提示位置正确。 |
| 3. 完成模态与抽屉切换 | 将共享和各入口的普通 Dialog、重要确认与 Drawer 落到各自所属的 React 树，迁完 PWA、HUD、后台、名片及玩法调用。队伍布阵使用显式布局变体，替换旧抽屉类名选择器。完成原生模态审查、移除旧 Provider 和焦点／滚动实现。 | 角色名片关系确认、背包或队伍抽屉内 Select、聊天输入软键盘、后台表单确认、PWA 安装说明与验证弹窗。验证只关最上层、焦点回到正确入口、背景滚动复原、风险和费用提交前可见。 |

**代码验收。** 首批七类的旧共享实现、Provider、旧 props 和兼容别名全部删掉。全 Web 对 `useInkUI`、`pushToast`、`dismissToast`、`openDialog`、`closeDialog` 以及 `InkModal`、`InkDialog`、`InkDetailDrawer`、`InkToast`、`InkSelect`、`InkDropdownSelect`、`InkButton`、`InkInput` 的旧引用归零。旧 Overlay、Toast Host 及 Drawer 的 DOM 选择器、动画和样式一并清点。`InkField` 与 `inkFieldStyles` 随最后一个调用退役，`InkQuantityInput` 迁成复用新字段和按钮的数量组合，保留步进、范围和「最多」等业务行为。`GameIcon`、`PaperSurface`、项目路由和未纳入首批的可独立组件仍可共享。每种确有专用语义的原生控件须能解释归属和验证方式。[百晓会 Toast 定位](../apps/web/src/routes/game/baixiao-meet/baixiao.css) · [队伍阵图抽屉布局](../apps/web/src/components/feature/party/formation-diagram.css) · [PWA 安装说明](../apps/web/src/components/providers/PwaInstallProviderRoot.tsx)

**浏览器退出条件。** 普通 Portal 若位于原生 `showModal()` 顶层之外，会被遮挡且无法正常接收交互。阶段内应优先迁移常见嵌套链路；保留原生模态的特殊场景需验证内部浮层挂载容器。覆盖桌面、360px、浅／深主题、触屏和键盘，并在真实 iOS Safari 与安装态 PWA 检查软键盘、安全区、HUD、底栏、世界传音和缓存更新。执行 `pnpm run lint`、`pnpm run typecheck`、`pnpm run build`，比较首屏及受影响路由产物，再按项目规范做浏览器／Playwright 验收。[MDN 原生 Dialog 顶层](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal) · [现有浮层视口处理](../apps/web/src/lib/hooks/useOverlayViewport.ts) · [测试规范](testing.md)

## 评估阶段验证范围

评估时执行 `git status`、`git rev-parse`、`rg`、Python 静态调用统计与 Markdown 结构和链接检查，并核对 npm 元数据及官方 API 文档。应用验证记录见下节。

## 首批实施与验收

迁移分支 `codex/base-ui-design-system` 已在 [独立设计系统](../apps/web/src/components/design-system/) 实现七类组件。弹层按触发方归属，Toast 调用官方 manager，文字按钮与路由链接各自保留正确语义。原生复选框、单选框、滑杆和文件选择继续承载专用表单交互。源码审查确认七类旧组件、`InkUIProvider`、旧全局调用和浮层选择器已经清除。

- 在已提交的项目基线与本次 Web 改动组成的隔离快照中，`pnpm run build`、`pnpm run typecheck`、`pnpm run lint` 全部通过。共享工作区最后一次复跑时，并行的战斗内核改动在 `passives.ts` 出现 `WhenScope.hitResourceFactor` 类型错误。
- Chromium 桌面和触屏 WebKit 360px 使用已验证的本地角色。检查了登录、拍卖行排序与 URL 更新、下拉边界、输入值转换、Toast 显示和关闭，以及窄屏导航抽屉。测试了名片动作菜单打开二级确认、Escape 关闭顶层、焦点回到关系管理。生产构建预览中检查了浅色与深色宣纸弹窗、键盘焦点回退及 Chromium Service Worker 注册。
- 与 `c09973fbd` 基线使用同一工具链对照 Vite manifest。以静态依赖闭包的 JS 和 CSS gzip 总量计算，入口由 316.30 KiB 增至 338.11 KiB（+21.81 KiB），入口加拍卖行路由由 696.15 KiB 增至 772.88 KiB（+76.73 KiB）。PWA 预缓存均为 11 个条目、522.91 KiB。
- 实机 iOS Safari 软键盘、安装态 PWA 和完整玩法操作矩阵待实机验收。无领域规则变更，本轮未跑纯领域单元测试。


## 第二批实施

| 场景 | 共享实现与迁移边界 |
| --- | --- |
| 说明、标签、物品预览 | 技能和说明使用可点击的 Popover。图标的补充标签使用 Tooltip。物品格保留桌面悬停、键盘聚焦、触屏轻点与快捷入口长按的交互，由 Popover 负责避让、滚动边界和浮层关闭。 |
| 页签、开关和选择 | 同页内容使用 Tabs 的 Root、List、Tab、Panel；筛选使用 Toggle Group，跨路由导航使用链接。开关、复选、复选组、单选组统一使用 Base UI 的状态与事件。 |
| 折叠与成组详情 | 简单说明使用主题 `Disclosure` 和 `DisclosureSummary`，保留原生展开语义。物品预览、灵田和后台价格规则使用 Accordion 或 Collapsible。 |
| 地图搜索、滑块和计数 | 桌面和手机搜索使用 Combobox，地图业务保留地点筛选、定位和跨区域导航。单值、离散值、双端范围使用 Slider，数量步进使用 Number Field。 |
| 滚动与主题容器 | 水平和垂直滚动使用 Scroll Area 的溢出状态。宣纸、卡片和常驻提示从独立设计系统统一样式。 |

旧的共享实现和对应导出已移除。业务入口、主题 CSS 和控件选用规则见 [设计系统目录](../apps/web/src/components/design-system/) 与 [游戏 UI 技能](../.agents/skills/daoyou-game-ui/SKILL.md)。

### 第二批验收

- 在首批提交与本批 Web 改动组成的隔离快照中，`pnpm run lint`、`pnpm run typecheck` 和 `pnpm run build` 均通过。源码检查确认旧组件导入、旧原生预览入口和业务原生复选框、单选框、滑杆已清除。
- 生产预览在 Chromium 桌面和 360px 触屏 WebKit 通过设置页签、开关与主题单选、滑块、地图搜索选中定位、物品浮层避让与单开、回收数量步进和背包双端筛选。另在 Chromium 验证物品浮层的键盘焦点与模拟触屏长按，确认松手只保留预览，轻点只执行快捷选择；两个浏览器都检查了灵兽技能说明的打开与关闭。
- 未进行 iOS 真机或安装态 PWA 验收。本批为 Web UI 迁移，未运行领域单元测试。

实现参照 [Base UI Tabs](https://base-ui.com/react/components/tabs)、[Combobox](https://base-ui.com/react/components/combobox) 和 [Number Field](https://base-ui.com/react/components/number-field)。


## 第三批实施

- 可量化进度和资源存量使用 Progress 与 Meter。加载等待使用 InkLoadingBar，React 启动页与 HTML 启动壳共享原有样式。
- 共用分页只负责按钮、禁用态与页码排列，各场景维护页码、链接和数据来源。小头像使用 Avatar 的加载和缺图回退。普通标签与品阶共用 Badge 样式。
- 储物袋使用位置选择条和操作工具栏，浏览时显示筛选与多选，刷新和整理归入「管理」。批量处理中显示选中数、全选、转存、丢弃和完成。
- 秘境的守卫、机关、推演和笔记使用 Dialog 组合。推演内部挂载案情板、笔记与确认层，键盘关闭与焦点恢复由 Base UI 管理。地图显示模式菜单使用 Menu.RadioGroup。
- 丹方挑选使用 Combobox，先前的数量步进与角色加点共享 Number Field 的输入、增减和禁用态。后台编辑器已接入 Form 与 Fieldset。
- 主题组件按语义组合。去掉居中抽屉、紧凑页签、双套横滚提示、Select 的窄屏替代文案和混用选择与操作的按钮分支。说明浮层接收可组合触发器，技能详情的折叠由内容负责。

### 第三批验收

- 独立快照通过 `pnpm run lint`、`pnpm run typecheck` 和 `pnpm run build`。工作区通过 `git diff --check`。31 处分页统一使用共享组件。
- Chromium 桌面与 360px 触屏 WebKit 通过储物袋工具栏、管理菜单、筛选弹窗嵌套选择、批量选择与储藏室分页；通过修为和气血语义、丹方选择、数量步进和属性加点。WebKit 另验证了地图模式切换及菜单关闭。检查了两个尺寸下的储物袋布局。
- 本地没有进行中的秘境，守卫、机关、推演与内嵌笔记的完整流程待实机验收。本批未运行领域单测，也未进行 iOS 真机或安装态 PWA 验收。
