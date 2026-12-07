import { loadStoryRewardPack } from '@daoyou/game-content/rewards/story';
import { materialFactsOf } from '@daoyou/game-domain/inventory';
import { describe, expect, it } from 'vitest';
import { calculateAlchemyCost } from '../alchemy/alchemyCost.js';
import { rollAlchemyYieldProfile } from '../alchemy/alchemyYield.js';
import { scaleFateAdjustedCost } from '../character/fates.js';
import { forgingCost } from '../forging/rules.js';
import { storyReward } from './grants.js';

describe('story rewards', () => {
  it('supplies enough material and funds for the introductory craft lessons', () => {
    const lesson = storyReward('first-furnace-lesson', 'cultivator-a');
    const herb = lesson.items.find(
      (item) => item.definitionId === 'material.v1',
    )!;
    const facts = materialFactsOf(herb.instanceData);
    // One herb with three active properties in risky mode reaches these bounds.
    const factors = { synergyScore: 0, conflictScore: 0.3, stability: 44 };
    const yieldProfile = (dose: number) =>
      rollAlchemyYieldProfile({
        materials: [{ rank: facts.rank, type: facts.type, dose }],
        factors,
        rng: () => 0,
      });
    expect(yieldProfile(1).totalQuantity).toBe(0);
    expect(yieldProfile(3).totalQuantity).toBe(0);
    expect(yieldProfile(herb.quantity).totalQuantity).toBeGreaterThanOrEqual(1);
    // A new candidate pool has at most one dual-sided fate; its maximum
    // system surcharge is 43%, including the generation variance.
    const alchemyCost = scaleFateAdjustedCost(
      calculateAlchemyCost(facts.rank),
      1.43,
    );
    const weaponLesson = storyReward('first-weapon', 'cultivator-a');
    expect(lesson.spiritStones).toBeGreaterThanOrEqual(alchemyCost);
    expect(
      lesson.spiritStones + weaponLesson.spiritStones,
    ).toBeGreaterThanOrEqual(alchemyCost + forgingCost(10).spiritStones);
  });

  it('rejects a reward the drop table cannot resolve', () => {
    expect(() =>
      loadStoryRewardPack({
        formatVersion: 1,
        contentRevision: 1,
        materials: {},
        payouts: [
          {
            id: 'broken',
            poolVersion: 1,
            groups: [
              {
                id: 'one',
                chance: 1,
                entries: [
                  {
                    rewardId: 'not-a-real-item',
                    weight: 1,
                    quantity: { min: 1, max: 1 },
                  },
                ],
              },
            ],
          },
        ],
      }),
    ).toThrow('奖励无法识别');
  });
});
