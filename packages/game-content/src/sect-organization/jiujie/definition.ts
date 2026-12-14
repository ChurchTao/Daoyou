import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const JIUJIE_DEFINITION: SectDefinition = {
  id: 'jiujie',
  name: '九劫天宫',
  description:
    '九劫天宫以劫雷淬体，以雷律御法。弟子能敕下天雷，同时击敌数人，也能将雷纹聚于一处，留下妨碍疗伤的劫痕。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 30 },
};
