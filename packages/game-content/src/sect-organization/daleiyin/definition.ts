import type {
  SectDefinition,
  SectPresentationTheme,
} from '@daoyou/game-domain/sects';
import { STANDARD_SECT_PRESENTATION } from '../standard/presentation.js';

export const DALEIYIN_DEFINITION: SectDefinition = {
  id: 'daleiyin',
  name: '大雷音宗',
  description:
    '大雷音宗坐落在天南越国太岳山脉南麓的雷音岭。门人修习《侞莱大乘经》，擅长为同伴治伤、抵挡物理攻势和解去封缚。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};

const locations: Record<string, [label: string, left: string, top: string]> = {
  hall: ['雷音堂', '47%', '25%'],
  archive: ['诸天阁', '25%', '38%'],
  paths: ['观心台', '16%', '11%'],
  arena: ['试法坪', '76%', '39%'],
  affairs: ['行愿堂', '72%', '31%'],
  treasury: ['经藏库', '83%', '31%'],
  industries: ['营造院', '90%', '39%'],
  cultivation: ['静修石室', '10%', '30%'],
  alchemy: ['施药房', '76%', '54%'],
  refinery: ['铸钟坊', '59%', '48%'],
  vein: ['岭下灵脉', '8%', '49%'],
  garden: ['岭南药圃', '84%', '70%'],
  gate: ['听钟院', '49%', '68%'],
  cave: ['松下弟子居', '26%', '70%'],
};

export const DALEIYIN_SECT_PRESENTATION: SectPresentationTheme = {
  sectId: DALEIYIN_DEFINITION.id,
  announcement: '听钟院照常接引，白水涨时请在桥头候钟。',
  map: {
    image: '/assets/maps/daleiyin-leiyin-ridge-v1.webp',
    alt: '雷音岭水墨舆图，白水石桥通往听钟院，沿阶可至山腰雷音堂及两侧院落',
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
                    '白水石桥尽头便是听钟院。来客可在廊下歇脚，求师者可向院中掌籍问询。',
                  admission: true as const,
                },
              }
            : {}),
        };
      }),
      {
        id: 'formation',
        label: '护岭钟阵',
        facility: 'formation',
        permission: 'sect.formation.view',
        left: '81%',
        top: '13%',
        note: '暂未开放',
        locked: true,
        visitor: {
          description: '岭上的石坛刻有钟阵阵纹，来客可从听钟院远望。',
        },
      },
    ],
  },
  facilityLabels: {
    archive: '诸天阁',
    cultivation_room: '静修石室',
    workshop: '铸钟坊',
    spirit_vein: '岭下灵脉',
    herb_garden: '岭南药圃',
    formation: '护岭钟阵',
  },
  lockedFacilities: ['formation'],
  scenes: {
    map: {
      title: '雷音岭',
      description: '白水石桥连着听钟院，沿石阶上行可至雷音堂。',
    },
    hall: {
      title: '雷音堂',
      description: '掌籍与司俸在此经办弟子名册、晋升和周俸。',
    },
    affairs: {
      title: '行愿堂',
      description: '巡桥、采药与下山差事都在这里登记。',
    },
    archive: {
      title: '诸天阁',
      description: '六卷心法分架收存，新弟子从《侞莱大乘经》读起。',
    },
    paths: {
      title: '观心台',
      description: '慈航普济为多人疗伤，金刚承厄为关键同伴护阵。',
    },
    arena: {
      title: '试法坪',
      description: '门人来此试招，也可向教习请教神通与战术。',
    },
    treasury: { title: '经藏库' },
    industries: { title: '营造院' },
    cultivation: { title: '静修石室' },
    alchemy: { title: '施药房' },
    refinery: { title: '铸钟坊' },
    spiritVein: { title: '岭下灵脉' },
    herbGarden: { title: '岭南药圃' },
    gate: { title: '听钟院' },
    cave: { title: '松下弟子居' },
  },
  rooms: {
    hall: {
      actors: {
        registry: {
          name: '掌籍僧',
          greeting: '名册就在案上。你是来查玉牒，还是要找哪位同门？',
        },
      },
    },
    archive: {
      actors: {
        keeper: {
          name: '守卷教习',
          greeting: '《侞莱大乘经》在中间那一架。其余五卷，你想先看哪一本？',
        },
      },
    },
    paths: {
      actors: {
        guide: {
          name: '观心教习',
          greeting: '想先学稳住一队人的气息，还是先替一人挡下重击？',
        },
      },
    },
    arena: {
      actors: {
        instructor: {
          name: '护阵教习',
          greeting: '先看神通和战术。都备齐了，再上试法坪。',
        },
      },
    },
    gate: {
      actors: {
        keeper: {
          name: '听钟弟子',
          greeting: '上岭来问师的，在廊下稍坐。桥那头还有人，我去接一趟就回。',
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
