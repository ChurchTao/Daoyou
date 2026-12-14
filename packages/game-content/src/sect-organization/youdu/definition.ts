import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const YOUDU_DEFINITION: SectDefinition = {
  id: 'youdu',
  name: '幽都',
  description:
    '幽都门人通晓三魂七魄，以术伤侵形、魂伤越防，并用蚀魂逐层削弱敌人的气血上限、攻防与治疗。其术起势缓慢，却最擅长让强敌在不知不觉间失去还手之力。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 30 },
};
