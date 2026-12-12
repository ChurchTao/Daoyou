# 地图素材清单

美术设计与验收遵循 [国画水墨地图 skill](../.agents/skills/daoyou-map-art/SKILL.md)。本清单仅记录生产素材，不保留母稿、提示词或构图模板。

| 用途 | 文件 | 静态 URL | 尺寸 | 大小 | 接入状态 |
| --- | --- | --- | --- | ---: | --- |
| 世界总览底画 | [world-overview-v1.webp](../apps/web/public/assets/maps/world-overview-v1.webp) | `/assets/maps/world-overview-v1.webp` | 1536×1024 | 566,572 bytes | 已接入 |
| 天南区域底画 | [tiannan-region-v1.webp](../apps/web/public/assets/maps/tiannan-region-v1.webp) | `/assets/maps/tiannan-region-v1.webp` | 1536×1024 | 809,114 bytes | 已接入 |
| 乱星海区域底画 | [luanxinghai-region-v1.webp](../apps/web/public/assets/maps/luanxinghai-region-v1.webp) | `/assets/maps/luanxinghai-region-v1.webp` | 1536×1024 | 557,450 bytes | 已接入 |
| 慕兰区域底画 | [mulan-region-v1.webp](../apps/web/public/assets/maps/mulan-region-v1.webp) | `/assets/maps/mulan-region-v1.webp` | 1536×1024 | 720,578 bytes | 已接入 |
| 大晋皇朝区域底画（不含南疆、北境冰原） | [dajin-region-v1.webp](../apps/web/public/assets/maps/dajin-region-v1.webp) | `/assets/maps/dajin-region-v1.webp` | 1536×1024 | 782,562 bytes | 已接入 |
| 南疆区域底画 | [nanjiang-region-v1.webp](../apps/web/public/assets/maps/nanjiang-region-v1.webp) | `/assets/maps/nanjiang-region-v1.webp` | 1536×1024 | 760,402 bytes | 已接入 |
| 北境冰原区域底画 | [northland-region-v1.webp](../apps/web/public/assets/maps/northland-region-v1.webp) | `/assets/maps/northland-region-v1.webp` | 1536×1024 | 617,564 bytes | 已接入 |

上述七张均为不透明背景图，不是节点图集，已接入 `/game/map-v2`。入口、地点、文字与命中区由交互层独立提供，锚点按各自构图确定，新版不绘制节点连线。一级地图另标注天澜草原、天沙大陆、五龙海、无边海、极西之地、飓风沙漠，均显示“未开放”并禁用进入；这六区底画尚未制作，仅标注地理名称。现有规格不约束后续素材。

## 主节点子地图

| 用途 | 文件 | 静态 URL | 尺寸 | 大小 | 接入状态 |
| --- | --- | --- | ---: | ---: | --- |
| 太岳山脚至白水渡水路 | [taiyue-baishui-v1.webp](../apps/web/public/assets/maps/taiyue-baishui-v1.webp) | `/assets/maps/taiyue-baishui-v1.webp` | 1536×1024 | 514,998 bytes | 已接入 `/game/map-v2?area=TN_YUE_01`，三个地点热点由交互层叠加 |
| 开篇故乡与矿坡河谷 | [mine-valley-v1.webp](../apps/web/public/assets/maps/mine-valley-v1.webp) | `/assets/maps/mine-valley-v1.webp` | 1536×1024 | 650,852 bytes | 已接入 `/game/map-v2?area=TN_MINE_VALLEY`，矿棚、木桥、石滩、药婆家和村口渡口由交互层叠加 |

太岳底画可见山脚石亭、柳树、同岸芦苇渡埠和对岸白墙镇落。底画覆盖接引亭至白水渡水路，太岳山其余玩法在区域地点列表中。锚点见 [主节点区域内容](../packages/game-content/src/world/areas.ts)。

矿坡河谷用河分出矿坡和村岸。木桥表示平日的道路，桥下石滩和村岸之间保留河水。桥断、遇袭和御风分别在对应的演出及战斗中呈现。药婆家和村口渡口同在村岸。

## 宗门独立舆图

| 用途 | 文件 | 静态 URL | 尺寸 | 大小 | 接入状态 |
| --- | --- | --- | --- | ---: | --- |
| 白鹿书院宗门／访宗底画 | [bailu-academy-v1.webp](../apps/web/public/assets/maps/bailu-academy-v1.webp) | `/assets/maps/bailu-academy-v1.webp` | 1536×1024 | 683,964 bytes | 已接入，15个设施热点由交互层叠加 |
| 雷音岭·须弥山宗门／访宗底画 | [daleiyin-leiyin-ridge-v2.webp](../apps/web/public/assets/maps/daleiyin-leiyin-ridge-v2.webp) | `/assets/maps/daleiyin-leiyin-ridge-v2.webp` | 1672×941 | 590,682 bytes | 14 处设施及 1 处远观千佛塔，兼作天龙院早课和首次选派演出背景 |
| 听钟院入宗场景 | [daleiyin-v2.webp](../apps/web/public/assets/sect/onboarding/daleiyin-v2.webp) | `/assets/sect/onboarding/daleiyin-v2.webp` | 1672×941 | 577,604 bytes | 世界访宗和主线接引演出共用 |
| 广寒宫·月照天池宗门／访宗底画 | [guanghan-tianchi-v1.webp](../apps/web/public/assets/maps/guanghan-tianchi-v1.webp) | `/assets/maps/guanghan-tianchi-v1.webp` | 1536×1024 | 777,836 bytes | 14 处设施与远观照月阵，共 15 个热点，照水亭接引 |
| 照水亭 | [guanghan-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-v1.webp) | `/assets/sect/onboarding/guanghan-v1.webp` | 1536×1024 | 674,294 bytes | 访宗、主线到访和投名共用，四具木人各系铜铃 |
| 试刃崖 | [guanghan-shiren-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-shiren-v1.webp) | `/assets/sect/onboarding/guanghan-shiren-v1.webp` | 1536×1024 | 643,068 bytes | 领钥匙、早课、课上选派与木人试手 |
| 临溪居 | [guanghan-linxi-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-linxi-v1.webp) | `/assets/sect/onboarding/guanghan-linxi-v1.webp` | 1536×1024 | 555,292 bytes | 入宗安顿，隔窗可见照水亭的灯 |
| 观弦阁 | [guanghan-guanxian-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-guanxian-v1.webp) | `/assets/sect/onboarding/guanghan-guanxian-v1.webp` | 1536×1024 | 602,736 bytes | 常规首次选派，左右冰壁分别对应皓月凌空和偃月云霜 |
| 望月台 | [guanghan-wangyue-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-wangyue-v1.webp) | `/assets/sect/onboarding/guanghan-wangyue-v1.webp` | 1536×1024 | 604,134 bytes | 白水镇归来后向许素简问道 |
| 桂下丹房 | [guanghan-danfang-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-danfang-v1.webp) | `/assets/sect/onboarding/guanghan-danfang-v1.webp` | 1536×1024 | 621,114 bytes | 送药、取药与筑基丹 |
| 淬冰坊 | [guanghan-cuibing-v1.webp](../apps/web/public/assets/sect/onboarding/guanghan-cuibing-v1.webp) | `/assets/sect/onboarding/guanghan-cuibing-v1.webp` | 1536×1024 | 680,048 bytes | 认炉、修器与借炉 |

广寒宫的[设施落点与人物](../packages/game-content/src/sect-organization/guanghan/definition.ts)共用一套配置。照水亭闻溪、桂华殿陆砚秋、望月台许素简、观弦阁顾清商、试刃崖沈砺、桂下丹房秦晚与淬冰坊石钧使用 512×768 透明墨像。房间与剧情按角色取同一张图，见[人物对应表](../apps/web/src/components/feature/sect/room/sectRoomPortrait.ts)。

开发环境可通过 `/game/story/preview/mine-gate-study-guanghan` 查看主线接引。后续演出使用 `/game/story/preview/mine-gate-home?sectId=guanghan` 或将脚本名换为 `mine-lesson-morning`、`mine-sparring-watch` 等。指定宗门仅影响预览。实际拜师与核名从照水亭进入。

白鹿入宗演出另使用`/assets/sect/onboarding/bailu-v1.webp`（1536×1024，633,636 bytes）。验收与接入记录见[白鹿方案第14节](combat-v6-bailu-fangcun-sect-design.md#14-专属美术接入2026-10-27)。
