import { describe, expect, it } from 'vitest';
import { REWARDS_WILD_DATA as raw } from '@daoyou/game-content/authoring/rewards';
import {
  WILD_INHERITANCE_POOL,
  wildItemRewards,
} from './wild.js';
import { loadWildRewardPack } from '@daoyou/game-content/rewards/wild';

describe('野外传承灵印奖励包', () => {
  it('拒绝非灵印、重复引用和额外掉落组', () => {
    for (const id of [
      'missing',
      'material.v1',
      'equipment.head.10',
      'blueprint.head.10',
      'jade.character_manual.changchun',
    ]) {
      const data = structuredClone(raw);
      data.groups[0].source.entries[0].rewardId = id;
      expect(() => loadWildRewardPack(data)).toThrow('传承灵印');
    }
    const duplicate = structuredClone(raw);
    duplicate.groups[0].source.entries.push(
      duplicate.groups[0].source.entries[0],
    );
    expect(() => loadWildRewardPack(duplicate)).toThrow('传承灵印');
    const extra = structuredClone(raw);
    extra.groups.push(extra.groups[0]);
    expect(() => loadWildRewardPack(extra)).toThrow();
  });

  it('过滤旧活动战局冻结的非灵印奖励', () => {
    const pool = {
      ...WILD_INHERITANCE_POOL,
      groups: [
        ...WILD_INHERITANCE_POOL.groups,
        ...[
          'material.v1',
          'equipment.head.10',
          'blueprint.head.10',
          'jade.character_manual.changchun',
        ].map((rewardId, index) => ({
          id: `old-${index}`,
          chance: 1,
          entries: [{ rewardId, weight: 1, quantity: { min: 1, max: 1 } }],
        })),
      ],
    };
    expect(wildItemRewards(pool, () => () => 0)).toEqual(
      wildItemRewards(WILD_INHERITANCE_POOL, () => () => 0),
    );
  });
});
