import {
  BEAST_SUPERIOR_BOOK_SKILL_IDS,
  STANDARD_SUPERIOR_BOOK_IDS,
} from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import { MYSTERY_BAG_REWARD_DATA } from '@daoyou/game-content/items/mystery-bags';
import { DAO_EQUIPMENT_SLOTS } from '@daoyou/game-domain/equipment';
import { MYSTERY_BAG_IDS } from '@daoyou/game-domain/inventory';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { describe, expect, it } from 'vitest';
import {
  describeMysteryBagRewards,
  formatMysteryBagSpiritStones,
  loadMysteryBagRewards,
  mysteryBagChanceLabel,
  mysteryBagFallbackMaterial,
  mysteryBagMaxSpiritStones,
  rollMysteryBagItemGrant,
  rollMysteryBagReward,
  shouldAnnounceMysteryBagReward,
} from './mystery-bags.js';

describe('神秘储物袋奖池', () => {
  it('传闻按整档道具概率和单袋灵石数量判定', () => {
    const book = { type: 'special_book', quantity: 1 } as const;
    expect(shouldAnnounceMysteryBagReward({ ...book, chanceBps: 800 })).toBe(
      true,
    );
    expect(shouldAnnounceMysteryBagReward({ ...book, chanceBps: 801 })).toBe(
      false,
    );
    const stones = { type: 'spirit_stones', chanceBps: 100 } as const;
    expect(
      shouldAnnounceMysteryBagReward({ ...stones, quantity: 4_999_999 }),
    ).toBe(false);
    expect(
      shouldAnnounceMysteryBagReward({ ...stones, quantity: 5_000_000 }),
    ).toBe(true);
  });

  it('各档储物袋按互斥的概率区间产出一份奖励', () => {
    for (const id of MYSTERY_BAG_IDS) {
      const pool = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA).pools[id];
      let first = 0;
      for (const entry of pool) {
        const last = first + entry.chanceBps - 1;
        expect(rollMysteryBagReward(id, () => first)).toEqual(entry);
        expect(rollMysteryBagReward(id, () => last)).toEqual(entry);
        first = last + 1;
      }
      expect(first).toBe(10_000);
      const preview = describeMysteryBagRewards(id);
      if (id === 'mystery-bag.luxurious') {
        expect(preview).toEqual({ kind: 'stones', amount: '20万–8000万' });
      } else {
        expect(
          preview.kind === 'pool' &&
            preview.entries.map((entry) => entry.chance),
        ).toEqual(pool.map((entry) => mysteryBagChanceLabel(entry.chanceBps)));
      }
    }
  });

  it.each([
    ['mystery-bag.common', 1800, 54_000, 500_000],
    ['mystery-bag.fine', 3500, 490_000, 2_000_000],
    ['mystery-bag.luxurious', 10_000, 691_800, 80_000_000],
    ['mystery-bag.beastmaster', 2500, 300_000, 2_000_000],
    ['mystery-bag.artificer', 1800, 360_000, 3_000_000],
  ] as const)('%s 的灵石中奖率、期望和最高奖', (id, chance, mean, max) => {
    const pool = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA).pools[id];
    const stones = pool.filter((entry) => entry.type === 'spirit_stones');
    expect(stones.reduce((sum, entry) => sum + entry.chanceBps, 0)).toBe(
      chance,
    );
    expect(
      stones.reduce((sum, entry) => sum + entry.quantity * entry.chanceBps, 0),
    ).toBe(mean * 10_000);
    expect(mysteryBagMaxSpiritStones(id)).toBe(max);
  });

  it('华贵袋最后五个基点直接命中 8000 万', () => {
    const id = 'mystery-bag.luxurious';
    expect(rollMysteryBagReward(id, () => 9994)).toMatchObject({
      type: 'spirit_stones',
      quantity: 30_000_000,
    });
    expect(rollMysteryBagReward(id, () => 9995)).toEqual({
      type: 'spirit_stones',
      chanceBps: 5,
      quantity: 80_000_000,
    });
  });

  it('灵石档位显示精确值，并拒绝区间、超限金额和重复档位', () => {
    expect(formatMysteryBagSpiritStones(200_000)).toBe('20万');
    expect(formatMysteryBagSpiritStones(200_001)).toBe('200,001');

    const data = structuredClone(MYSTERY_BAG_REWARD_DATA);
    const pool = data.pools['mystery-bag.luxurious'];
    const first = pool[0]!;
    const { quantity, ...entry } = first;
    expect(() =>
      loadMysteryBagRewards({
        ...data,
        pools: {
          ...data.pools,
          'mystery-bag.luxurious': [
            { ...entry, min: quantity, max: quantity },
            ...pool.slice(1),
          ],
        },
      }),
    ).toThrow();
    first.quantity = 99_990_001;
    expect(() => loadMysteryBagRewards(data)).toThrow();
    first.quantity = pool[1]!.quantity;
    expect(() => loadMysteryBagRewards(data)).toThrow('灵石档位数量不能重复');
  });

  it('拒绝未知道具与能再次抽奖的储物袋', () => {
    const data = structuredClone(MYSTERY_BAG_REWARD_DATA);
    const entry = data.pools['mystery-bag.common'].find((entry) => entry.item)!;
    entry.item!.definitionId = 'missing.item';
    expect(() => loadMysteryBagRewards(data)).toThrow('未知物品定义');
    entry.item!.definitionId = 'mystery-bag.fine';
    expect(() => loadMysteryBagRewards(data)).toThrow('奖池不能包含神秘储物袋');
  });

  it('御兽师袋的常规灵印含高级号令，七枚专属上品灵印等权抽取', () => {
    const pool = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA).pools[
      'mystery-bag.beastmaster'
    ];
    for (const type of ['superior_book', 'special_book'] as const) {
      const entry = pool.find((row) => row.type === type)!;
      if (entry.type !== type) throw new Error('缺少灵印');
      const count = type === 'special_book' ? 7 : 36;
      const ids = Array.from(
        { length: count },
        (_, index) =>
          rollMysteryBagItemGrant(entry, (size) => {
            expect(size).toBe(count);
            return index;
          }).definitionId,
      );
      expect(new Set(ids).size).toBe(count);
      expect(entry.chanceBps).toBe(type === 'special_book' ? 800 : 3100);
      if (type === 'special_book') {
        expect(new Set(ids)).toEqual(
          new Set(
            [
              'sweeping-strike',
              'mind-shatter',
              'bloodthirsty-pursuit',
              'barrier-breaker',
              'karmic-retribution',
              'spirit-guard',
              'wind-strike',
            ].map((id) => `book.beast.${id}`),
          ),
        );
        for (const id of ids) {
          const definition = findItemDefinition(id);
          expect(definition?.kind).toBe('beast_book');
          expect(
            BEAST_SUPERIOR_BOOK_SKILL_IDS.has(definition?.skillId ?? ''),
          ).toBe(true);
          expect(STANDARD_SUPERIOR_BOOK_IDS).not.toContain(id);
        }
      } else {
        expect(ids).toContain('book.beast.advanced-coordination');
        expect(ids).toEqual(STANDARD_SUPERIOR_BOOK_IDS);
      }
    }
  });

  it('炼器师袋分境界抽取等权部位图纸，材料限定同品级矿石', () => {
    const pool = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA).pools[
      'mystery-bag.artificer'
    ];
    const blueprints = pool.filter((row) => row.type === 'blueprint');
    expect(blueprints.map((row) => [row.minRealm, row.chanceBps])).toEqual([
      ['化神', 2000],
      ['炼虚', 1200],
      ['合体', 700],
      ['大乘', 400],
      ['渡劫', 100],
    ]);
    for (const entry of blueprints) {
      for (let i = 0; i < DAO_EQUIPMENT_SLOTS.length; i++) {
        const grant = rollMysteryBagItemGrant(entry, (count) => {
          expect(count).toBe(DAO_EQUIPMENT_SLOTS.length);
          return i;
        });
        expect(
          getLevelRealmStage(findItemDefinition(grant.definitionId)!.level!)
            .realm,
        ).toBe(entry.minRealm);
      }
    }
    for (const row of pool.filter((row) => row.type === 'material')) {
      expect(row.materialType).toBe('ore');
      expect(mysteryBagFallbackMaterial(row.rank)).toMatchObject({
        type: 'ore',
        rank: row.rank,
      });
    }
  });
});
