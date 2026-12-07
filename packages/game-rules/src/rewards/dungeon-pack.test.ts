import { describe, expect, it } from 'vitest';
import { REWARDS_DUNGEON_DATA as raw } from '@daoyou/game-content/authoring/rewards';
import { planDungeonReward } from './dungeon.js';
import { loadDungeonRewardPack } from '@daoyou/game-content/rewards/dungeon';

describe('副本奖励数据包', () => {
  it('材料、数量及掉落配置进入最终奖励', () => {
    const data = structuredClone(raw);
    data.sources.battle = {
      bonusChances: {
        originDew: 0,
        superiorOriginDew: 0,
        superiorBook: 0,
        blueprint: 0,
      },
      chance: 1,
      quantity: 3,
      dailyExpFraction: 0.075,
      stoneHours: 1.3,
      weights: { material: 1, blueprint: 0, book: 0 },
    };
    expect(
      planDungeonReward(1, 'fight', 'battle', 60, loadDungeonRewardPack(data)),
    ).toEqual({
      key: 'fight',
      items: [],
      materialCount: 3,
      materialRealm: '金丹',
      materialSeed: `1:fight:dungeon.battle:${data.poolVersion}:material`,
    });
  });
  it('拒绝旧固定材料池、未知来源和非法概率', () => {
    const data = structuredClone(raw);
    expect(() =>
      loadDungeonRewardPack({
        ...raw,
        materials: [{ rewardId: 'material.v1', weight: 1 }],
      }),
    ).toThrow('materials');
    expect(() =>
      loadDungeonRewardPack({
        ...raw,
        sources: { ...raw.sources, extra: raw.sources.battle },
      }),
    ).toThrow('extra');
    data.sources.battle.chance = 2;
    expect(() => loadDungeonRewardPack(data)).toThrow('chance');
  });
});
