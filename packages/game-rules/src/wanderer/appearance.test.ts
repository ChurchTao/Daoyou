import { MYSTERY_BAGS } from '@daoyou/game-content/items/mystery-bags';
import { describe, expect, it } from 'vitest';
import {
  wandererAppearance,
  wandererBagPrice,
  wandererWindow,
} from './appearance.js';

const noon = Date.UTC(2026, 9, 14, 4, 0, 0);
const beforeNoon = Date.UTC(2026, 9, 14, 3, 59, 59, 999);

describe('云游商人刷新', () => {
  it('按北京时间 12 点换窗，窗口内身份不变', () => {
    const current = wandererWindow(noon);
    const previous = wandererWindow(beforeNoon);
    expect(current.startsAt).toBe(noon);
    expect(previous.expiresAt).toBe(noon);
    expect(current.id).not.toBe(previous.id);
    expect(wandererAppearance(noon + 60_000)).toEqual(wandererAppearance(noon));
    expect(wandererAppearance(noon).id).toBe(current.id);
    expect(wandererAppearance(beforeNoon).id).toBe(previous.id);
  });

  it('稀有物种的变异灵兽按当日基础报价的 5 倍回收', () => {
    const appearance = wandererAppearance(Date.UTC(2026, 9, 16, 4));
    const bottlesBySpecies = new Map(
      appearance.offers.map(({ speciesId, bottles }) => [speciesId, bottles]),
    );

    expect(appearance.wantedSpeciesId).toBe('combat.wild.species.taotie');
    expect(bottlesBySpecies.get('combat.wild.species.taotie')).toBe(60);
    expect(bottlesBySpecies.get('combat.wild.species.mimi')).toBe(30);
    expect(bottlesBySpecies.get('combat.wild.species.baize')).toBe(10);
  });

  it.each([
    ['mystery-bag.common', 120_000, 209_881],
    ['mystery-bag.fine', 1_100_000, 2_685_548],
    ['mystery-bag.luxurious', 1_200_000, 2_098_808],
    ['mystery-bag.beastmaster', 1_000_000, 2_441_406],
    ['mystery-bag.artificer', 1_500_000, 3_662_110],
  ] as const)('%s 按起售价和逐单取整后的阶梯价出售', (id, first, fifth) => {
    const bag = MYSTERY_BAGS.find((entry) => entry.id === id)!;
    expect(wandererBagPrice(bag, 0)).toBe(first);
    expect(wandererBagPrice(bag, 4)).toBe(fifth);
  });

  it('储物袋价格到达上限后保持不变', () => {
    const bag = { price: 90_000_000, purchaseMarkupPercent: 15 };
    expect(wandererBagPrice(bag, 0)).toBe(90_000_000);
    expect(wandererBagPrice(bag, 1)).toBe(99_990_000);
    expect(wandererBagPrice(bag, 2_000_000_000)).toBe(99_990_000);
  });
});
