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

  it('灵兽收购价逐单上涨并在封顶后保持可成交', () => {
    for (const { price: start } of MYSTERY_BAGS) {
      let price: number = start;
      let sold = 0;
      while (price < 99_990_000) {
        expect(wandererBagPrice(start, sold++)).toBe(price);
        price = Math.min(99_990_000, Math.round((price * 108) / 100));
      }
      expect(wandererBagPrice(start, sold)).toBe(price);
      expect(wandererBagPrice(start, 2_000_000_000)).toBe(price);
    }
  });
});
