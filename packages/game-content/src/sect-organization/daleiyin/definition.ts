import type {
  SectDefinition,
  SectPresentationTheme,
} from '@daoyou/game-domain/sects';
import { STANDARD_SECT_PRESENTATION } from '../standard/presentation.js';

export const DALEIYIN_DEFINITION: SectDefinition = {
  id: 'daleiyin',
  name: '大雷音宗',
  description:
    '南疆山道上的听钟院常年接济受伤的过客。大雷音宗弟子以《侞莱大乘经》定息持身，擅长为同伴治伤、抵挡物理攻势和解去封缚。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};

export const DALEIYIN_SECT_PRESENTATION: SectPresentationTheme = {
  sectId: DALEIYIN_DEFINITION.id,
  announcement: '听钟院照常接引，需治伤的行人可在前院歇脚。',

  map: {
    alt: '大雷音宗设施导航',
    hotspots: [
      ...STANDARD_SECT_PRESENTATION.map.hotspots.map((hotspot) =>
        hotspot.id === 'gate'
          ? {
              ...hotspot,
              label: '听钟院',
              visitor: {
                description:
                  '钟院门前留着长凳，走山路的人常在此歇脚。想拜师可向守门弟子打听。',
              },
            }
          : hotspot,
      ),
      {
        id: 'formation',
        label: '护宗大阵',
        facility: 'formation',
        permission: 'sect.formation.view',
        left: '0',
        top: '0',
        note: '暂未开放',
        locked: true,
        visitor: { description: '护宗大阵尚未开放，可从钟院远望。' },
      },
    ],
  },
  scenes: {
    map: {
      title: '大雷音宗',
      description: '石阶沿溪而上。听钟院有门人接引，传承阁收有六卷心法。',
    },
    gate: { title: '听钟院' },
    archive: {
      title: '传承阁',
      description: '先读《侞莱大乘经》，再到各架参阅护阵、度厄和渡云的法门。',
    },
    paths: {
      title: '悟道处',
      description: '慈航普济善于稳住多人血线，金刚承厄善于护住关键同伴。',
    },
  },
  rooms: {
    gate: {
      actors: {
        keeper: {
          name: '听钟弟子',
          greeting:
            '你若来问入门的事，先在阶上等一等，我替这位行脚人换完药就来。',
        },
      },
    },
  },
};
