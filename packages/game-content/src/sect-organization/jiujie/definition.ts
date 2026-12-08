import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const JIUJIE_DEFINITION: SectDefinition = {
  id: 'jiujie',
  name: '九劫天宫',
  description:
    '九劫天宫以劫雷淬体，以雷律御法。修士可纳雷入兵、近身摧岳，亦可敕令九霄、以雷印牵引天罚。雷威愈盛，驾驭之险亦愈深。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 30 },
};
