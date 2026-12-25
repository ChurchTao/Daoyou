import { describe, expect, it } from 'vitest';
import { auctionBlockReason } from '../auction/items.js';
import { tradeItemBlockReason } from './trade.js';
import { generateForgedEquipment } from '../equipment/forging.js';
import { recycleBlockingReason } from './recycle.js';
import {
  blueprintRecycleUnitPrice,
  equipmentRecycleUnitPrice,
} from './recyclePrice.js';

describe('回收边界', () => {
  it('背包图纸与有效未穿戴道装可以回收，报价按铸造成本计算', () => {
    const blueprint = {
      id: 'blueprint',
      definitionId: 'blueprint.weapon.10',
      location: 'bag' as const,
      instanceData: null,
    };
    expect(recycleBlockingReason(blueprint)).toBeNull();
    expect(blueprintRecycleUnitPrice(10)).toBe(5_000);
    expect(
      recycleBlockingReason({ ...blueprint, location: 'storage' }),
    ).toBeNull();
    const generated = generateForgedEquipment({
      id: 'equipment',
      createdAt: '2026-09-25T00:00:00Z',
      seed: 42,
      templateId: 'dao_equipment.standard.weapon.v1',
      equipmentLevel: 10,
      boosts: { ore: 1, essence: 0, attributes: 0 },
    });
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    const equipment = {
      id: 'equipment',
      definitionId: 'equipment.v6',
      location: 'bag' as const,
      instanceData: generated.instance,
    };
    for (const reason of [recycleBlockingReason, auctionBlockReason, tradeItemBlockReason]) {
      expect(reason({ ...equipment, isLocked: true })).toContain('锁定');
      expect(reason(equipment)).toBeNull();
    }
    expect(equipmentRecycleUnitPrice({ equipmentLevel: 10 })).toBe(3_570);
    expect(equipmentRecycleUnitPrice(generated.instance)).toBe(3_570);
    expect(
      recycleBlockingReason({ ...equipment, location: 'equipped' }),
    ).not.toBeNull();
    expect(recycleBlockingReason({ ...equipment, id: 'other' })).not.toBeNull();
  });
  it('不把未知定义或损坏的道装、消耗品当作可回收物品', () => {
    for (const definitionId of ['equipment.v6', 'unknown', 'consumable.v1']) {
      expect(
        recycleBlockingReason({
          id: 'invalid',
          definitionId,
          location: 'bag',
          instanceData: {},
        }),
      ).not.toBeNull();
    }
    expect(
      recycleBlockingReason({
        id: 'blueprint',
        definitionId: 'blueprint.weapon.10',
        location: 'bag',
        instanceData: {},
      }),
    ).not.toBeNull();
  });
});
