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
  loadMysteryBagRewards,
  mysteryBagChanceLabel,
  mysteryBagFallbackMaterial,
  rollMysteryBagItemGrant,
  rollMysteryBagReward,
} from './mystery-bags.js';

describe('神秘储物袋奖池', () => {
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
        expect(preview).toEqual({ kind: 'stones', amount: '50万–800万' });
      } else {
        expect(
          preview.kind === 'pool' &&
            preview.entries.map((entry) => entry.chance),
        ).toEqual(pool.map((entry) => mysteryBagChanceLabel(entry.chanceBps)));
      }
    }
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
