import { REALM_VALUES } from '@daoyou/constants/realms';
import { describe, expect, it } from 'vitest';
import { calculateRealmSectTaskReward } from './taskRewards.js';

describe('sect task rewards', () => {
  it('keeps the realm floor while guaranteeing at least five stones per exp', () => {
    for (const realm of REALM_VALUES) {
      for (const difficulty of ['easy', 'normal', 'hard', 'elite'] as const) {
        const reward = calculateRealmSectTaskReward({
          realm,
          realmStage: '中期',
          difficulty,
          cadence: 'daily',
          reward: { baseContribution: 30 },
        });
        expect(reward.spiritStones).toBeGreaterThanOrEqual(
          reward.cultivationExp * 5,
        );
        expect(reward.spiritStones % 100).toBe(0);
      }
    }
    expect(
      calculateRealmSectTaskReward({
        realm: '炼气',
        realmStage: '初期',
        difficulty: 'easy',
        cadence: 'daily',
        reward: { baseContribution: 30 },
      }).spiritStones,
    ).toBe(1_000);
    expect(
      calculateRealmSectTaskReward({
        realm: '渡劫',
        realmStage: '初期',
        difficulty: 'easy',
        cadence: 'daily',
        reward: { baseContribution: 30 },
      }).spiritStones,
    ).toBe(10_500);
  });
});
