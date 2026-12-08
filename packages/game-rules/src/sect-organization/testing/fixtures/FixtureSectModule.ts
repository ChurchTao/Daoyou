import { StandardSectModule } from '../../core/index.js';
import type { CultivatorSectState } from '../../core/index.js';

export const FIXTURE_SECT_MODULE = new StandardSectModule({
  id: 'fixture-sect',
  name: '样例宗门',
  description: '仅用于验证宗门横向扩展。',
  raceIds: ['human'],
  configVersion: 1,
  onboarding: { initialContribution: 30 },
});

export function fixtureSectState(): CultivatorSectState {
  return {
    membershipId: 'fixture-membership',
    sectId: 'fixture-sect',
    status: 'active',
    contribution: 30,
    configVersion: 1,
  };
}
