import { describe, expect, it } from 'vitest';
import { SeededRng } from '@daoyou/combat-core/rng';
import { findItemDefinition } from '@daoyou/game-content/items';
import {
  planYieldRewards,
  YIELD_REWARD_PACK,
  YieldRewardPackSchema,
} from './yield.js';

const input = { realm: '炼气', realmStage: '初期', hoursElapsed: 24 } as const;

describe('挂机固定总量掉落', () => {
  it('八个名额抽出两张图纸后只剩六份材料', () => {
    const plan = planYieldRewards(input, (stream) => {
      const slot = Number(stream.split(':')[2]);
      return () => (slot < 2 ? 0.9 : 0);
    });
    expect(plan.materialCount).toBe(6);
    expect(plan.items).toHaveLength(2);
    expect(
      plan.items.every(
        (item) =>
          findItemDefinition(item.definitionId)?.kind === 'blueprint' &&
          item.quantity === 1,
      ),
    ).toBe(true);
  });

  it('固定随机流可复现，多个种子均保持总量', () => {
    const random = (seed: number) => (stream: string) => {
      let hash = seed;
      for (const char of stream)
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      const rng = new SeededRng(hash >>> 0);
      return () => rng.next();
    };
    for (let seed = 0; seed < 256; seed++) {
      const plan = planYieldRewards(input, random(seed));
      expect(plan).toEqual(planYieldRewards(input, random(seed)));
      expect(
        plan.materialCount +
          plan.items.reduce((sum, item) => sum + item.quantity, 0),
      ).toBe(8);
    }
  });

  it('拒绝未知、错误类型和重复灵印配置', () => {
    for (const rewardId of ['missing', 'blueprint.weapon.10']) {
      expect(
        YieldRewardPackSchema.safeParse({
          ...YIELD_REWARD_PACK,
          books: [{ rewardId, weight: 1 }],
        }).success,
      ).toBe(false);
    }
    expect(
      YieldRewardPackSchema.safeParse({
        ...YIELD_REWARD_PACK,
        books: [YIELD_REWARD_PACK.books[0], YIELD_REWARD_PACK.books[0]],
      }).success,
    ).toBe(false);
  });
});
