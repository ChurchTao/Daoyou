import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const LINGXIAO_DEFINITION: SectDefinition = {
  id: 'lingxiao',
  name: '红尘剑宗',
  description:
    '从红尘中学剑，向红尘中还剑。门人于斩尘证道、万剑归一两道中自定剑途，一路务求先手，一路讲究守势反攻。',
  raceIds: ['human'],
  configVersion: 4,
  onboarding: { initialContribution: 30 },
};
