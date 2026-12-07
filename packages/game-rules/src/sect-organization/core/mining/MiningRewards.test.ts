import { describe, expect, it } from 'vitest';
import { calculateRealmSectTaskReward } from '../organization/taskRewards.js';
import { scaleMiningTaskReward } from './MiningRewards.js';

describe('sect spirit mining rewards', () => {
  it('scales all numeric rewards monotonically and preserves stone floor', () => {
    const base = calculateRealmSectTaskReward({
      realm: '金丹',
      realmStage: '初期',
      difficulty: 'normal',
      cadence: 'daily',
      reward: { baseContribution: 30 },
    });
    const rewards = ['D', 'C', 'B', 'A', 'S'].map((tier) =>
      scaleMiningTaskReward(base, tier as 'D' | 'C' | 'B' | 'A' | 'S'),
    );

    for (let index = 1; index < rewards.length; index += 1) {
      expect(rewards[index]!.contribution).toBeGreaterThanOrEqual(
        rewards[index - 1]!.contribution,
      );
      expect(rewards[index]!.cultivationExp).toBeGreaterThanOrEqual(
        rewards[index - 1]!.cultivationExp,
      );
    }
    for (const reward of rewards) {
      expect(reward.spiritStones % 100).toBe(0);
      expect(reward.spiritStones).toBeGreaterThanOrEqual(
        reward.cultivationExp * 5,
      );
    }
  });
});
