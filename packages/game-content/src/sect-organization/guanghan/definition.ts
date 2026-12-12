import type {
  SectDefinition,
  SectPresentationTheme,
} from '@daoyou/game-domain/sects';
import { STANDARD_SECT_PRESENTATION } from '../standard/presentation.js';

export const GUANGHAN_DEFINITION: SectDefinition = {
  id: 'guanghan',
  name: '广寒宫',
  description:
    '云梦山月照天池下，广寒宫门人临冰习刃。新月凝霜制敌，满月循痕连斩。弟子可修皓月凌空，专攻群敌，也可修偃月云霜，破冰再封。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};

const locations: Record<string, [label: string, left: string, top: string]> = {
  hall: ['桂华殿', '51%', '30%'],
  archive: ['望月台', '20%', '13%'],
  paths: ['观弦阁', '83%', '18%'],
  arena: ['试刃崖', '78%', '48%'],
  affairs: ['值事堂', '39%', '40%'],
  treasury: ['封藏院', '18%', '49%'],
  industries: ['营造院', '71%', '62%'],
  cultivation: ['静水院', '18%', '33%'],
  alchemy: ['桂下丹房', '20%', '69%'],
  refinery: ['淬冰坊', '89%', '38%'],
  vein: ['寒石洞', '91%', '67%'],
  garden: ['桂下药圃', '16%', '82%'],
  gate: ['照水亭', '50%', '78%'],
  cave: ['临溪居', '75%', '81%'],
};

export const GUANGHAN_MAP_IMAGE = '/assets/maps/guanghan-tianchi-v1.webp';

export const GUANGHAN_SECT_PRESENTATION: SectPresentationTheme = {
  sectId: GUANGHAN_DEFINITION.id,
  announcement: '天池放水，照水亭前石阶易滑。夜归的弟子可向闻溪借灯。',
  map: {
    image: GUANGHAN_MAP_IMAGE,
    alt: '天池下泄成溪，照水亭横跨溪上，西岸的望月台与东岸的试刃崖隔水相望',
    aspectRatio: 3 / 2,
    hotspots: [
      ...STANDARD_SECT_PRESENTATION.map.hotspots.map((spot) => {
        const [label, left, top] = locations[spot.id] ?? [
          spot.label,
          spot.left,
          spot.top,
        ];
        return {
          ...spot,
          label,
          left,
          top,
          ...(spot.id === 'gate'
            ? {
                visitor: {
                  admission: true as const,
                  description:
                    '闻溪提灯等在桥头。求师的客人可随她去亭中见掌籍的陆砚秋。',
                },
              }
            : {}),
        };
      }),
      {
        id: 'formation',
        label: '照月阵',
        facility: 'formation',
        permission: 'sect.formation.view',
        left: '54%',
        top: '8%',
        locked: true,
        note: '冰壁映月，护住天池下山的石径。',
        visitor: {
          description: '冰瀑下水声如雷，池心那轮月亮却连边也没颤一下。',
        },
      },
    ],
  },
  facilityLabels: {
    archive: '望月台',
    cultivation_room: '静水院',
    workshop: '淬冰坊',
    spirit_vein: '寒石洞',
    herb_garden: '桂下药圃',
    formation: '照月阵',
  },
  lockedFacilities: ['formation'],
  scenes: {
    map: {
      title: '广寒宫·月照天池',
      description: '沿溪过照水亭，西上望月台读卷，东去试刃崖练刀。',
    },
    hall: {
      title: '桂华殿',
      description: '门人名册收在殿中，廊下另设一案发放周俸。',
    },
    affairs: {
      title: '值事堂',
      description: '西廊下分设三席，分别经办日常、周常与晋升试炼。',
    },
    treasury: {
      title: '封藏院',
      description: '环廊尽头两扇库门半开，司库执事在檐下点货。',
    },
    industries: {
      title: '营造院',
      description: '水车吱呀转着，院中木架上摊开了各处院阁的修造图。',
    },
    cultivation: {
      title: '静水院',
      description: '小院背山，合上门便听不见瀑声了。',
    },
    gate: {
      title: '照水亭',
      description: '石桥上罩着一层薄霜，亭下悬着近日的山门告示。',
    },
    archive: {
      title: '望月台',
      description: '六卷心法沿窗排开，窗外便是月照天池。',
    },
    paths: {
      title: '观弦阁',
      description: '石桥尽头，阁中两面冰壁，一面刀痕交错，一面霜花未消。',
    },
    arena: {
      title: '试刃崖',
      description: '木人肩头系着铜铃，站在对岸的照水亭也听得清。',
    },
    alchemy: {
      title: '桂下丹房',
      description: '老桂树旁架着一座丹炉，药圃就在下一级石阶旁。',
    },
    refinery: {
      title: '淬冰坊',
      description: '雪水沿石槽穿过炉前，隔墙便是试刃崖。',
    },
    spiritVein: {
      title: '寒石洞',
      description: '矿道掩在东崖下，洞口的木梁上结了一串冰棱。',
    },
    herbGarden: {
      title: '桂下药圃',
      description: '几畦药草沿山势排开，桂花落了一地。',
    },
    cave: {
      title: '临溪居',
      description: '山脚几间弟子居舍背靠石壁，推窗就能望见照水亭的灯。',
    },
  },
  rooms: {
    gate: {
      description: '闻溪把纸灯挂回檐下，挪开长凳，露出背后的告示板。',
      actors: {
        keeper: {
          id: 'guanghan-wenxi',
          name: '闻溪',
          greeting: '又落了一地桂花。扫阶的竹帚就在亭后，你先看看今日谁来了。',
        },
      },
    },
    hall: {
      description: '陆砚秋将从照水亭带回的名帖一一归档。领周俸的弟子排在旁案。',
      actors: {
        registry: {
          id: 'guanghan-yanqiu',
          name: '陆砚秋',
          greeting:
            '来查自己的玉牒，还是找同门？名字里哪个字难写，你给我比画比画。',
        },
      },
    },
    archive: {
      description: '许素简把六卷书往里挪了挪，窗沿上还搁着几张压平的桂叶。',
      actors: {
        keeper: {
          id: 'guanghan-sujian',
          name: '许素简',
          greeting:
            '头一回来？先翻《时之月》。读到哪一页，就拿片桂叶夹在那儿。',
        },
      },
    },
    paths: {
      description: '顾清商转动手中铜镜，冰壁上的刀痕与霜花先后映入镜中。',
      actors: {
        guide: {
          id: 'guanghan-qingshang',
          name: '顾清商',
          greeting:
            '想让月光追着刀痕走，还是趁月缺冻住对手？两路的经脉图都在这里。',
        },
      },
    },
    arena: {
      description:
        '沈砺给木人换了根系铃的红绳。试手簿摊在棚下，旁边留着观战的长凳。',
      actors: {
        instructor: {
          id: 'guanghan-li',
          name: '沈砺',
          greeting: '光听铃响可不够。待会儿木人一转身，你瞧瞧第二刀落在哪儿。',
        },
      },
    },
    alchemy: {
      description: '秦晚把新摘的草叶摊在竹匾里，伸手试了试炉口的热气。',
      actors: {
        keeper: {
          id: 'guanghan-wan',
          name: '秦晚',
          greeting: '药篓搁在外头就好。来，开炉前先看看今日的火候。',
        },
      },
    },
    refinery: {
      description:
        '石钧搁下炉钳，给你腾出一张锻台。墙上挂着一排刻有门牌的铜片。',
      actors: {
        keeper: {
          id: 'guanghan-jun',
          name: '石钧',
          greeting: '站这边，省得火星子溅上衣裳。要用炉子，先让我瞧瞧炉火。',
        },
      },
    },
  },
};
