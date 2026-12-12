import type { SectDefinition, SectPresentationTheme } from '@daoyou/game-domain/sects';
import { STANDARD_SECT_PRESENTATION } from '../standard/presentation.js';

export const GUANGHAN_DEFINITION: SectDefinition = {
  id: 'guanghan',
  name: '广寒宫',
  description: '云梦山月照天池下，广寒宫门人临冰习刃。新月凝霜制敌，满月循痕连斩。弟子可修皓月凌空，专攻群敌，也可修偃月云霜，破冰再封。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};

const places: Record<string, string> = {
  gate: '照水亭',
  archive: '望月台',
  paths: '观弦阁',
  arena: '试刃崖',
};

export const GUANGHAN_SECT_PRESENTATION: SectPresentationTheme = {
  sectId: 'guanghan',
  announcement: '天池放水，登望月台请走照水亭东侧石阶。',
  map: {
    ...STANDARD_SECT_PRESENTATION.map,
    alt: '广寒宫山门与各处院阁',
    hotspots: [...STANDARD_SECT_PRESENTATION.map.hotspots.map(spot => ({
      ...spot,
      label: places[spot.id] ?? spot.label,
      ...(spot.id === 'gate' ? {
        visitor: { admission: true as const, description: '天池水从亭下流过，接引弟子在岸边等候问道之人。' },
      } : {}),
    })), {
      id: 'formation', label: '照月阵', facility: 'formation', permission: 'sect.formation.view',
      left: '38%', top: '17%', locked: true, note: '冰壁映月，护住天池下山的石径。',
      visitor: { description: '月色沿冰壁流淌，山风过境，水中却不生一丝涟漪。' },
    }],
  },
  facilityLabels: { archive: '望月台', formation: '照月阵' },
  lockedFacilities: ['formation'],
  scenes: {
    gate: { title: '照水亭', description: '溪上铺着薄冰，亭下悬着近日的山门告示。' },
    archive: { title: '望月台', description: '六卷心法沿窗排开，窗外便是月照天池。' },
    paths: { title: '观弦阁', description: '阁中两面冰壁，一面刀痕交错，一面霜花未消。' },
    arena: { title: '试刃崖', description: '崖畔冰壁前立着几具木人，供门人试招。' },
  },
};
