import type { SectDefinition } from '@daoyou/game-domain/sects';
import { XIAOYUE_SECT_ID } from './ids.js';

/** 宗门身份与入宗设置。 */
export const XIAOYUE_DEFINITION: SectDefinition = {
  id: XIAOYUE_SECT_ID,
  name: '百兽崖',
  description:
    '南疆十万大山深处，百兽崖门人以山林万类为师，与灵兽平等同行。观其形、通其息，悟出吐纳与战法；临战或演化兽形，或与自己的出战灵兽相应。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};
