import type { SectDefinition } from '@daoyou/game-domain/sects';
import { BAILU_SECT_ID } from './ids.js';

/** 宗门身份与入宗设置。 */
export const BAILU_DEFINITION: SectDefinition = {
  id: BAILU_SECT_ID,
  name: '白鹿书院',
  description:
    '白鹿书院以经义修心，以浩气立身。门人一言可止争，一笔可诛邪；先以正言约束敌手，再以文章显化攻势。欲使言行天地，须先使身心无愧。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};
