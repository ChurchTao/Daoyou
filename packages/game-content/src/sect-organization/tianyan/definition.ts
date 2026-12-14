import type { SectDefinition } from '@daoyou/game-domain/sects';

/** 宗门身份与入宗设置。 */
export const TIANYAN_DEFINITION: SectDefinition = {
  id: 'tianyan',
  name: '天衍圣地',
  description:
    '天衍门人兼修金木水火土，以自身法印承接前一道术式。顺其相生可延展法势、滋养生机，执其相克可破护断势；一法既出，下一法仍有不同去处。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 30 },
};
