import type {
  SectDefinition,
  SectPresentationTheme,
} from '@daoyou/game-domain/sects';
import { STANDARD_SECT_PRESENTATION } from '../standard/presentation.js';

export const DALEIYIN_DEFINITION: SectDefinition = {
  id: 'daleiyin',
  name: '大雷音宗',
  description:
    '大雷音宗坐落在天南越国太岳山脉南麓的雷音岭。诸院随群峰环抱须弥金顶，门人修习《侞莱大乘经》，擅长疗伤、护持与解去封缚。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};

const locations: Record<string, [label: string, left: string, top: string]> = {
  hall: ['大雄宝殿', '54%', '24%'],
  archive: ['诸天院', '19%', '49%'],
  paths: ['心禅院', '72%', '25%'],
  arena: ['天龙院', '73%', '55%'],
  affairs: ['行愿堂', '42%', '40%'],
  treasury: ['经藏库', '55%', '46%'],
  industries: ['营造院', '51%', '56%'],
  cultivation: ['松崖禅窟', '8%', '42%'],
  alchemy: ['施药院', '84%', '80%'],
  refinery: ['鸣钟坊', '90%', '53%'],
  vein: ['岭下灵脉', '7%', '86%'],
  garden: ['岭南药圃', '90%', '68%'],
  gate: ['听钟院', '49%', '76%'],
  cave: ['松下僧舍', '22%', '74%'],
};

const towerDescription =
  '金顶西侧的层檐高塔是千佛塔。相传马王神离山时留下的旧物就收在塔中。';

export const DALEIYIN_MAP_IMAGE = '/assets/maps/daleiyin-leiyin-ridge-v2.webp';

export const DALEIYIN_SECT_PRESENTATION: SectPresentationTheme = {
  sectId: DALEIYIN_DEFINITION.id,
  announcement: '听钟院照常接引，白水涨时请在桥头候钟。',
  map: {
    image: DALEIYIN_MAP_IMAGE,
    alt: '白水石桥通往听钟院，诸天院与天龙院沿山路相望，群峰环抱须弥金顶',
    aspectRatio: 1672 / 941,
    hotspots: [
      ...STANDARD_SECT_PRESENTATION.map.hotspots.map((hotspot) => {
        const [label, left, top] = locations[hotspot.id] ?? [
          hotspot.label,
          hotspot.left,
          hotspot.top,
        ];
        return {
          ...hotspot,
          label,
          left,
          top,
          ...(hotspot.id === 'gate'
            ? {
                visitor: {
                  description:
                    '过白水石桥就是听钟院。明心在此接引，问师可到廊下找苦尊者。',
                  admission: true as const,
                },
              }
            : {}),
        };
      }),
      {
        id: 'formation',
        label: '千佛塔',
        facility: 'formation',
        permission: 'sect.formation.view',
        left: '38%',
        top: '17%',
        note: towerDescription,
        locked: true,
        visitor: {
          description: towerDescription,
        },
      },
    ],
  },
  facilityLabels: {
    archive: '诸天院',
    cultivation_room: '松崖禅窟',
    workshop: '鸣钟坊',
    spirit_vein: '岭下灵脉',
    herb_garden: '岭南药圃',
    formation: '千佛塔',
  },
  lockedFacilities: ['formation'],
  scenes: {
    map: {
      title: '雷音岭·须弥山',
      description: '白水石桥连着听钟院，石阶穿过两侧院落，通往须弥金顶。',
    },
    hall: {
      title: '大雄宝殿',
      description:
        '苦尊者在殿前经办玉牒与弟子名册。沿台阶往东，便是老侞莱讲法的心禅院。',
    },
    affairs: {
      title: '行愿堂',
      description: '巡桥、采药与下山差事都在这里登记。',
    },
    archive: {
      title: '诸天院',
      description: '拂心在诸天院讲经授卷，新弟子从《侞莱大乘经》读起。',
    },
    paths: {
      title: '心禅院',
      description: '老侞莱在金顶东院讲法。弟子可在此择定流派，参悟经脉。',
    },
    arena: {
      title: '天龙院',
      description: '镜明在临崖石坪演练护阵。试法、神通与战术都可向他请教。',
    },
    treasury: { title: '经藏库' },
    industries: { title: '营造院' },
    cultivation: { title: '松崖禅窟' },
    alchemy: { title: '施药院' },
    refinery: { title: '鸣钟坊' },
    spiritVein: { title: '岭下灵脉' },
    herbGarden: { title: '岭南药圃' },
    gate: { title: '听钟院' },
    cave: { title: '松下僧舍' },
  },
  rooms: {
    hall: {
      description:
        '苦尊者手边是门人玉牒和旧录，周俸在旁案领取。老侞莱此时在东面的心禅院。',
      actors: {
        registry: {
          id: 'daleiyin-ku-zunzhe',
          name: '苦尊者',
          greeting:
            '名册和旧录都在这儿。查玉牒就报姓名，若是找同门，说说他在哪个院。',
        },
      },
    },
    archive: {
      description:
        '经塔旁的讲经廊存着六卷心法。拂心时常在廊下讲解阎摩罗王、娑竭龙王两重天的入门心境。',
      actors: {
        keeper: {
          id: 'daleiyin-fuxin',
          name: '拂心',
          greeting: '先翻《侞莱大乘经》头一页。有哪句读不通，指给我看。',
        },
      },
    },
    paths: {
      description: '东院里只铺了几张蒲团。老侞莱坐在松影下，面前留了一个位置。',
      actors: {
        guide: {
          id: 'daleiyin-lao-rulai',
          name: '老侞莱',
          greeting:
            '几个人受了伤？下一击又会落在哪里？先把人说清，再说你要学哪一路。',
        },
      },
    },
    arena: {
      description:
        '三面练习盾靠着院墙，一道木拳悬在桥板上方。镜明在闸柄旁候场。',
      actors: {
        instructor: {
          id: 'daleiyin-jingming',
          name: '镜明',
          greeting:
            '木拳落下前，看它朝哪边跨脚。马王神当年练雷音八式，落拳的地方也是先看准了的。',
        },
      },
    },
    alchemy: {
      description:
        '廊下留有一排给行人歇脚的长凳。白衣菩萨在药柜与丹炉之间值守。',
      actors: {
        keeper: {
          id: 'daleiyin-baiyi',
          name: '白衣菩萨',
          greeting:
            '药柜在这头，丹炉在里间。若是来取药，先把要送到哪里说给我听。',
        },
      },
    },
    treasury: { actors: { keeper: { id: 'daleiyin-treasury', name: '库僧' } } },
    refinery: { actors: { keeper: { name: '钟匠' } } },
    herbGarden: { actors: { keeper: { name: '看圃弟子' } } },
    gate: {
      actors: {
        keeper: {
          id: 'daleiyin-mingxin',
          name: '明心',
          greeting:
            '上山问师的？苦尊者就在廊下。桥那头还有人等着，我去接一趟。',
        },
        facility: {
          name: '听钟院',
          greeting: '雨后石桥打滑。头一声钟响先候桥，桥头弟子再鸣一声才放行。',
        },
      },
    },
  },
  terms: { returnToAffairs: '返回行愿堂' },
};
