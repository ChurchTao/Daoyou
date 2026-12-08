import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const WUXIANG_DEFINITION: SectDefinition = {
  id: 'wuxiang',
  name: '无相禅宗',
  description:
    '此宗不避魔心，不弃色身。门人以皮囊为道场，以气血燃业火；佛法用来照见诸苦，魔功用来横渡诸苦。',
  raceIds: ['human'],
  configVersion: 2,
  onboarding: { initialContribution: 30 },
};
