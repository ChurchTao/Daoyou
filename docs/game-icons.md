# 统一图标

灵兽头像的美术方向、固定参考、生成与视觉验收见 [灵兽头像规范](../.agents/skills/daoyou-beast-design/references/beast-avatar.md)。本文负责渲染和资源管理约定。

技能图标的美术设计与风格验收遵循 [水墨技能图腾](../.agents/skills/daoyou-skill-totems/SKILL.md)，以已验收的三枚固定参考保持构形与笔墨一致。两批共 41 枚技能图腾已验收并接入，覆盖 65 条技能配置；生产素材使用 `-totem-v2.webp` 版本路径，业务图标名称保持不变。

第三轮新增技能采用六枚独立 `-totem-v1.webp` 水墨图腾：横扫四方、灵息激发、宝相庄严、风起龙游、招财进宝、十日横空。飞行／高级飞行共用 🪽，幸运／高级幸运共用 🌟，号令／高级号令共用 🚩。素材、提示词与小尺寸验收见[第三轮图标记录](beast-skill-totems-third-round.md)。

React 图标入口为 `apps/web/src/components/ui/GameIcon.tsx`。普通字符串直接显示（主要用于 emoji）；`icon:名称` 只查询集中注册的 SVG／WebP／PNG 图片，不拼接路径、不加载远程地址、不注入 SVG 字符串。未知名称和空值显示 `❔`。

```tsx
<GameIcon value="🦊" />
<GameIcon value="icon:beast-silverwing-mantis" className="text-5xl" />
<GameIcon value="icon:beast-thunder-peng" label="雷鹏" />
```

图标默认一 em 见方，通过字号控制大小，图片保持原始比例。默认作为装饰对读屏隐藏；单独表达含义时传 `label`，旁边已有名称时省略。颜色来自素材本身，以保证物种辨识度。

## 新增与使用

1. 图标文件统一放进 `apps/web/public/assets/icons/`。头像优先使用 256×256 透明 WebP；灵兽头像裁掉透明外边距后等比贴合，宽或高一边尽量占满画布，另一边居中，保留完整轮廓和内部留白。简洁图形可用 SVG，也支持 PNG。检查小尺寸轮廓与透明边缘；SVG 采用正方形 viewBox，禁用脚本、外链和 foreignObject。
2. 在 `apps/web/src/components/ui/icons/registry.ts` 显式注册稳定名称及 `/assets/icons/文件名` 静态路径，业务配置填写 `icon:名称`。名称按类别加前缀，例如 `beast-`。
3. 调用方只使用 `GameIcon`；不自行解析协议、不直接引用资源、不创建第二份注册表。删除或更名时同时检索配置引用。
4. 业务适配组件只负责从领域 ID 取图标值，例如共享的 `feature/beasts/BeastIcon.tsx`，渲染始终交给 `GameIcon`。

初始灵兽选择、灵兽名册与详情头像统一通过 `BeastIcon` 渲染。新增或改动图标使用同一入口；灵兽头像的当前写意墨像素材见 [生成记录](beast-avatar-generation.md)。

灵兽技能两批采用 41 枚水墨图腾，导出为 256×256 RGBA 无损 WebP，保留验收稿的透明安全边距。注册名称统一为 `beast-skill-技能标识`，技能配置在 `packages/game-content/src/beasts/data/skills.json` 中填写 `icon:beast-skill-技能标识`；首批 25 枚覆盖 37 条配置，第二批 16 枚覆盖 28 条配置，全部 14 个特殊技能均已接入。普通与高级的同家族技能共用主体，仍由名称和分级样式区分。

第二批选稿记录见 `output/imagegen/beast-skill-totems-round2-2026-10-05/manifest.json`；摧山、必杀、水击采用 `revisions/` 中的修订 v2 稿，其余 13 枚采用该记录中的选稿。生产文件统一为 `beast-skill-技能标识-totem-v2.webp`。此次仅替换图标，技能内容修订保持 19；剩余 11 个题材、16 条 emoji 技能配置见 [盘点清单](art/skill-icon-emoji-audit.md)。

共享 `BeastSkillTile` 使用 `GameIcon`，覆盖灵兽详情、图鉴、合成和交易详情；战斗技能选择也沿用同一入口。技能图标按界面图标正常显示，不受人物墨像的图片透明度设置影响。

静态文件随 Vite 构建复制到 `dist/assets/icons/`。新增或替换后检查注册路径与部署产物；同名图标更新素材时可给文件名添加版本号并更新注册路径，业务图标名称不变，避免旧缓存。

Phaser 等 Canvas 渲染器通过 `GameIcon.resolveSource(iconValue)` 获取同一注册资源，再交给纹理加载器；协议解析仍由 `GameIcon.tsx` 集中处理，业务侧不拼接图标路径。新版地图的五类单一用途节点、筛选项和详情共用这一套透明 WebP 资源。

地图图标使用图片生成的国画彩墨素材区分灵兽、秘境石门、坊市摊亭、宗门山门与山川地标。母版按网格分割、透明边界裁切和统一留边后交付为 160×160 RGBA 无损 WebP；区域地图使用左侧大徽头、右侧细胶囊的一体标签：图标固定在左侧，常规显示 40px，秘境菱徽内为 32px；徽头最小高度 52px，文字胶囊比徽头低 16px。灵兽采用苔绿圆徽、秘境采用烟紫菱徽、坊市采用赭金圆角方徽、宗门采用青碧六角徽、山川采用石青拱徽。徽头和文字底均不透明，选中统一使用朱砂描边；密集处保留类别徽头，悬停或选中展开名称。


| 素材 | 用途 | 规格 | 接入 |
| --- | --- | --- | --- |
| `apps/web/public/assets/icons/map-wild.webp` | 灵兽出没地 | 160×160，RGBA | 地图、筛选、查找、详情 |
| `apps/web/public/assets/icons/map-dungeon.webp` | 秘境 | 160×160，RGBA | 地图、筛选、查找、详情 |
| `apps/web/public/assets/icons/map-market.webp` | 坊市 | 160×160，RGBA | 地图、筛选、查找、详情 |
| `apps/web/public/assets/icons/map-sect.webp` | 宗门 | 160×160，RGBA | 地图、筛选、查找、详情 |
| `apps/web/public/assets/icons/map-landmark.webp` | 山川地标 | 160×160，RGBA | 地图、筛选、查找、详情 |

## 网页图片显示强度

网页图片底层统一使用 `components/ui/GameImage.tsx`。它读取浏览器 `game-setting` 中的 `imageOpacity`（0～1，默认1），只影响 `purpose="artwork"` 的图片；旧设置缺少此字段时保持原图。游戏设置中的滑杆即时更新并保存，同源标签页同步，存储不可用时保留当前会话设置。

- `GameImage` 默认 `purpose="artwork"`，用于人物立绘、插画、宗门底图及独立网页背景。
- `GameIcon.value` 始终只接受字符串：emoji 或 `icon:名称`，不接受 React 元素。默认 `purpose="interface"`，导航图标保持清晰；作为设施插画或人物墨像时显式传 `purpose="artwork"`。
- `GameIcon` 在 `purpose="artwork"` 时统一淡化内部 emoji、注册图片及缺失图标占位；美术层与 `GameImage` 共用透明度计算，内部图片不重复应用设置。外层动画与禁用效果继续独立叠加。
- 灵兽通过 `BeastIcon` / `BeastPortrait` 自动按美术图标处理。
- 物品格与物品预览直接使用 `GameIcon purpose="artwork"`，物品图标契约也限定为字符串；普通与上品归元灵露统一使用 💧，名称保留原有分级颜色。名称、数量、状态角标、空格提示不受影响。
- 已有基础透明度使用 `style={{ opacity: 0.55 }}`，由 `GameImage` 与玩家设置相乘；不要在图片本身使用 `opacity-*` 类或透明度动画。脉冲、淡入及禁用效果放在外层，避免覆盖图片透明度。`GameIcon` 自带外层，原有图标动画可继续使用。
- 0%保留布局、替代文本和点击区域；图片仍会加载。需要文字地图时继续使用独立的地图显示设置。
- CSS 场景背景迁移为同级独立 `GameImage`，文字和按钮不要包入图片效果层。宣纸底纹、Phaser 画布、登录与启动画面暂不受影响。

```tsx
<CultivatorMeditation gender="男" alt="静坐修士" className="size-56" />
<GameIcon value="icon:earthfire-furnace" purpose="artwork" />
<GameIcon value="icon:map-market" />
```

新增网页美术图片沿用以上入口，页面不单独订阅图片设置或计算透明度。Canvas 仍通过 `GameIcon.resolveSource()` 获取素材，不接入网页透明度。
