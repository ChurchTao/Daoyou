import type { SectDefinition } from '@daoyou/game-domain/sects';
import { WANQIAO_SECT_ID } from './ids.js';

/** 宗门身份与入宗设置。 */
export const WANQIAO_DEFINITION: SectDefinition = {
  id: WANQIAO_SECT_ID,
  name: '万窍山',
  description:
    '山谷有洞，风才会鸣；竹管中空，才可以成笛。万窍山门人从石隙、竹窍与人的呼吸中听取天地之声，以听入道，以息成音。一声止处，正是另一声将起之处。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 0 },
};
