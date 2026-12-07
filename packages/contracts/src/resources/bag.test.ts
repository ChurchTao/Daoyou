import { describe, expect, it } from 'vitest';
import { inventoryBagSchema } from './bag.js';

describe('完整背包资源契约', () => {
  const data = {
    items: [
      {
        id: 'jade',
        definitionId: 'jade.character_manual.changchun',
        location: 'bag',
        slotIndex: 7,
        quantity: 2,
        revision: 1,
        instanceData: null,
        stackKey: null,
        name: '长春功玉简',
        updatedAt: '2026-09-30T00:00:00.000Z',
        equipped: false,
      },
    ],
    equippedItems: [],
    used: 1,
    total: 1,
    capacity: 40,
    page: 0,
  };
  it('拒绝储藏室内容及越界格位冒充完整随身背包', () => {
    expect(
      inventoryBagSchema.safeParse({
        ...data,
        items: [{ ...data.items[0], location: 'storage', slotIndex: null }],
      }).success,
    ).toBe(false);
    expect(
      inventoryBagSchema.safeParse({
        ...data,
        items: [{ ...data.items[0], slotIndex: 40 }],
      }).success,
    ).toBe(false);
  });
  it('四十格满背包仍可独立携带六件穿戴道装', () => {
    const full = {
      ...data,
      items: Array.from({ length: 40 }, (_, slotIndex) => ({
        ...data.items[0],
        id: `bag-${slotIndex}`,
        slotIndex,
      })),
      used: 40,
      total: 40,
      equippedItems: Array.from({ length: 6 }, (_, index) => ({
        ...data.items[0],
        id: `equipped-${index}`,
        definitionId: 'equipment.v6',
        location: 'equipped',
        slotIndex: null,
        equipped: true,
      })),
    };
    expect(inventoryBagSchema.safeParse(full).success).toBe(true);
    expect(
      inventoryBagSchema.safeParse({
        ...full,
        equippedItems: [...full.equippedItems, full.equippedItems[0]],
      }).success,
    ).toBe(false);
    expect(
      inventoryBagSchema.safeParse({ ...full, items: [full.equippedItems[0]] })
        .success,
    ).toBe(false);
  });
});
