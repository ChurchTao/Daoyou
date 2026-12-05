import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { WILD_REGIONS } from '@daoyou/game-content/combat/wild';
import { BOOKS } from '@daoyou/game-content/items/beasts';
import { BEASTMASTER_EXCLUSIVE_SKILL_IDS, BEAST_SUPERIOR_BOOK_SKILL_IDS } from '@daoyou/game-content/beasts';
import {
  REWARDS_WILD_DATA as raw,
  REWARDS_WILD_SCHEMA as schema,
} from '@daoyou/game-content/authoring/rewards';
import {
  WILD_DROP_POOLS,
  WILD_INHERITANCE_POOL,
  wildItemRewards,
} from './wild.js';
import {
  WildRewardPackShape,
  compileWildRewardPool,
  loadWildRewardPack,
} from '@daoyou/game-content/rewards/wild';

describe('野外传承灵印奖励包', () => {
  it('Schema 同步', () =>
    expect(z.toJSONSchema(WildRewardPackShape, { reused: 'ref' })).toEqual(
      schema,
    ));
  it('完整覆盖灵印且保留3%概率和普通/上品权重', () => {
    const group = WILD_INHERITANCE_POOL.groups[0];
    expect(group.chance).toBe(0.03);
    expect(group.entries.map((e) => e.rewardId)).toEqual(
      BOOKS.filter((book) => !BEASTMASTER_EXCLUSIVE_SKILL_IDS.has(book.skillId)).map((book) => book.id),
    );
    for (const entry of group.entries)
      expect(entry.weight).toBe(
        BEAST_SUPERIOR_BOOK_SKILL_IDS.has(entry.rewardId.replace(/^book\./, ''))
          ? 4
          : 24,
      );
    const total = group.entries.reduce((sum, e) => sum + e.weight, 0);
    let offset = 0;
    for (const entry of group.entries) {
      const point = (offset + entry.weight / 2) / total;
      let call = 0;
      expect(
        wildItemRewards(
          WILD_INHERITANCE_POOL,
          () => () => (call++ === 0 ? 0 : point),
        ),
      ).toEqual([{ definitionId: entry.rewardId, quantity: 1 }]);
      offset += entry.weight;
    }
  });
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
  it('关闭灵印掉落概率后无物品奖励', () => {
    const data = structuredClone(raw);
    data.groups[0].chance = 0;
    expect(
      wildItemRewards(
        compileWildRewardPool(loadWildRewardPack(data)),
        () => () => 0.5,
      ),
    ).toEqual([]);
  });

  it('每个野外栖息地使用同一份灵印掉落池', () => {
    expect(Object.keys(WILD_DROP_POOLS).sort()).toEqual(
      WILD_REGIONS.map((region) => region.nodeId).sort(),
    );
    for (const pool of Object.values(WILD_DROP_POOLS)) {
      expect(pool).toEqual(WILD_INHERITANCE_POOL);
      expect(wildItemRewards(pool, () => () => 0.99)).toEqual([]);
    }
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
