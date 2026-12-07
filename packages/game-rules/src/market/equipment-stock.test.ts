import { describe, expect, it } from 'vitest';
import { equipmentRecycleUnitPrice } from '../inventory/recyclePrice.js';
import {
  equipmentMarketPurchasePrice,
  sampleEquipmentMarketStock,
} from './equipment-stock.js';

const input = {
  equipmentLevel: 10,
  seed: 17,
  createdAt: '2026-10-06T00:00:00.000Z',
} as const;

describe('成品道装坊市', () => {
  it('相同输入重现完整货架，不修改输入或共用装备对象', () => {
    const before = structuredClone(input);
    const first = sampleEquipmentMarketStock(input);
    const second = sampleEquipmentMarketStock(input);
    expect(first).toEqual(second);
    expect(input).toEqual(before);
    first[0].instanceData.baseStats[0].value = -1;
    expect(second[0].instanceData.baseStats[0].value).toBeGreaterThan(0);
  });

  it('折后售价高于回收价', () => {
    for (const equipmentLevel of [10, 30] as const) {
      const basePrice = equipmentLevel === 10 ? 4500 : 14000;
      const recyclePrice = equipmentRecycleUnitPrice({ equipmentLevel });
      expect(equipmentMarketPurchasePrice(basePrice, equipmentLevel)).toBe(
        basePrice,
      );
      expect(equipmentMarketPurchasePrice(basePrice, equipmentLevel, 0.8)).toBe(
        Math.floor(basePrice * 0.8),
      );
      for (const multiplier of [0.5, 0, -1]) {
        const price = equipmentMarketPurchasePrice(
          basePrice,
          equipmentLevel,
          multiplier,
        );
        expect(price).toBe(recyclePrice + 1);
        expect(price).toBeGreaterThan(recyclePrice);
      }
      expect(equipmentMarketPurchasePrice(basePrice, equipmentLevel, 1.5)).toBe(
        Math.round(basePrice * 1.5),
      );
    }
  });
});
