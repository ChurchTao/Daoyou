import {
  BEAST_SUPERIOR_BOOK_SKILL_IDS,
  STANDARD_SUPERIOR_BOOK_IDS,
} from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import { MYSTERY_BAG_REWARD_DATA } from '@daoyou/game-content/items/mystery-bags';
import { DAO_EQUIPMENT_SLOTS } from '@daoyou/game-domain/equipment';
import { FormationIdSchema } from '@daoyou/game-domain/formations';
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
  it.each(MYSTERY_BAG_IDS)('%s 每段概率对应恰好一项奖励', (id) => {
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
        preview.kind === 'pool' && preview.entries.map((entry) => entry.chance),
      ).toEqual(pool.map((entry) => mysteryBagChanceLabel(entry.chanceBps)));
    }
  });

  it('概率词按基点分档，边界归入较常见的一档', () => {
    expect(
      [299, 300, 999, 1000, 1499, 1500, 2999, 3000].map(mysteryBagChanceLabel),
    ).toEqual([
      '极罕见',
      '罕见',
      '罕见',
      '少见',
      '少见',
      '时见',
      '时见',
      '常见',
    ]);
  });

  it('拒绝概率总和有缺口或灵石数量上下限颠倒的奖池', () => {
    const data = structuredClone(MYSTERY_BAG_REWARD_DATA);
    const stones = data.pools['mystery-bag.common'][0]!;
    stones.chanceBps -= 1;
    expect(() => loadMysteryBagRewards(data)).toThrow('概率之和');
    stones.chanceBps += 1;
    stones.max = 1;
    expect(() => loadMysteryBagRewards(data)).toThrow('下限不能高于上限');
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

  it('普通袋的材料随品级减量，两类灵露和化生果按各袋区间发放', () => {
    const { pools } = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA);
    expect(
      pools['mystery-bag.common']
        .filter((row) => row.type === 'material')
        .map((row) => [row.rank, row.quantity, row.chanceBps]),
    ).toEqual([
      ['玄品', 12, 3000],
      ['真品', 8, 2000],
      ['地品', 4, 1300],
      ['天品', 2, 700],
    ]);
    for (const [bag, id, min, max, bps] of [
      ['mystery-bag.common', 'beast.refinement.origin-dew', 2, 10, 1200],
      [
        'mystery-bag.beastmaster',
        'beast.refinement.superior-origin-dew',
        4,
        10,
        2000,
      ],
      [
        'mystery-bag.beastmaster',
        'beast.rejuvenation.huasheng-fruit',
        1,
        2,
        1600,
      ],
    ] as const) {
      const row = pools[bag].find(
        (entry) => entry.type === 'item' && entry.item.definitionId === id,
      );
      if (row?.type !== 'item') throw new Error(`缺少 ${id}`);
      expect(row.chanceBps).toBe(bps);
      expect(rollMysteryBagItemGrant(row, () => 0)).toEqual({
        definitionId: id,
        quantity: min,
      });
      expect(rollMysteryBagItemGrant(row, (size) => size - 1)).toEqual({
        definitionId: id,
        quantity: max,
      });
    }
  });

  it('阵法袋的十种秘籍各占 6.5%，发放时已确定阵法', () => {
    const entry = rollMysteryBagReward('mystery-bag.fine', () => 0);
    if (entry.type !== 'formation_manual') throw new Error('缺少秘籍');
    const grants = FormationIdSchema.options.map((id, index) => {
      const grant = rollMysteryBagItemGrant(entry, () => index);
      expect(grant.instanceData).toEqual({ formationId: id });
      return grant;
    });
    expect(entry.chanceBps / grants.length).toBe(650);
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

  it('华贵袋的灵石区间连续，单位金额的中奖概率逐档平缓递减', () => {
    const pool = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA).pools[
      'mystery-bag.luxurious'
    ];
    let previousMax = 499_999;
    let previousDensity = 0;
    let aboveOneMillion = 0;
    let aboveFourMillion = 0;
    for (const entry of pool) {
      if (entry.type !== 'spirit_stones') throw new Error('华贵袋只产出灵石');
      expect(entry.min).toBe(previousMax + 1);
      const density = entry.chanceBps / (entry.max - entry.min + 1);
      if (previousDensity > 0) {
        expect(density).toBeLessThan(previousDensity);
        expect(density).toBeGreaterThan(previousDensity / 4);
      }
      if (entry.min > 1_000_000) aboveOneMillion += entry.chanceBps;
      if (entry.min > 4_000_000) aboveFourMillion += entry.chanceBps;
      previousDensity = density;
      previousMax = entry.max;
    }
    expect(previousMax).toBe(8_000_000);
    expect(aboveOneMillion).toBe(3000);
    expect(aboveFourMillion).toBe(200);
  });

  it('拒绝颠倒的道具数量区间与图纸境界区间', () => {
    const data = structuredClone(MYSTERY_BAG_REWARD_DATA);
    const dew = data.pools['mystery-bag.common'].find((entry) => entry.item)!;
    dew.maxQuantity = 1;
    expect(() => loadMysteryBagRewards(data)).toThrow('道具数量上限无效');
    dew.maxQuantity = 10;
    const blueprint = data.pools['mystery-bag.artificer'].find(
      (entry) => entry.type === 'blueprint',
    )!;
    blueprint.maxRealm = '金丹';
    expect(() => loadMysteryBagRewards(data)).toThrow(
      '图纸境界范围内没有可抽取的图纸',
    );
  });
});
