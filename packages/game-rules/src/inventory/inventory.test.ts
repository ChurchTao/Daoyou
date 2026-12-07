import { describe, expect, it } from 'vitest';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { generateStarterBeast } from '../beasts/generator.js';
import { DAO_EQUIPMENT_GENERATOR_VERSION_V2 } from '@daoyou/game-domain/equipment';
import { DAO_EQUIPMENT_TEMPLATE_ID } from '@daoyou/game-content/equipment/base';
import { generateDaoEquipmentV2 } from '../equipment/generator.js';
import { type InventoryItem } from '@daoyou/game-domain/inventory';
import { BOOKS } from '@daoyou/game-content/items/beasts';
import {
  InventoryItemSchema,
  learnBeastSkill,
  sortBag,
} from './index.js';
import { addItems } from './test-helpers.js';
const item = (slotIndex = 0, quantity = 1): InventoryItem => ({
  id: `item-${slotIndex}`,
  location: 'bag',
  slotIndex,
  definitionId: BOOKS[0].id,
  quantity,
  instanceData: null,
  stackKey: `definition.v1:${BOOKS[0].id}`,
  revision: 0,
});
describe('inventory capacity and immutable facts', () => {
  it('sorts and merges without losing quantity or changing stored items', () => {
    const stored = {
      ...item(5, 5),
      id: 'stored',
      location: 'storage' as const,
      slotIndex: null,
    };
    const before = [item(7, 60), item(3, 60), item(9, 60), stored];
    const result = sortBag(before);
    expect(
      result
        .filter((i) => i.location === 'bag')
        .map((i) => [i.slotIndex, i.quantity]),
    ).toEqual([
      [0, 99],
      [1, 81],
    ]);
    expect(result.find((i) => i.id === 'stored')).toBe(stored);
    expect(result.reduce((s, i) => s + i.quantity, 0)).toBe(185);
    expect(before.map((i) => i.quantity)).toEqual([60, 60, 60, 5]);
  });
  it('fills existing stacks before slots, spills only remainder, and preserves input', () => {
    const before = Array.from({ length: 40 }, (_, i) => item(i, i ? 99 : 98));
    let id = 0;
    const next = addItems(
      before,
      { definitionId: BOOKS[0].id, quantity: 101 },
      'bag',
      true,
      () => `new-${id++}`,
    );
    expect(next.filter((i) => i.location === 'bag')).toHaveLength(40);
    expect(
      next.filter((i) => i.location === 'storage').map((i) => i.quantity),
    ).toEqual([99, 1]);
    expect(next[0].quantity).toBe(99);
    expect(next[0].revision).toBe(1);
    expect(before[0].quantity).toBe(98);
    expect(next.reduce((s, i) => s + i.quantity, 0)).toBe(
      before.reduce((s, i) => s + i.quantity, 0) + 101,
    );
    expect(() =>
      addItems(
        before,
        { definitionId: BOOKS[0].id, quantity: 2 },
        'bag',
        false,
        () => 'unused',
      ),
    ).toThrow('背包格子不足');
  });
  it('validates location, quantity and frozen equipment identity', () => {
    expect(
      InventoryItemSchema.safeParse({ ...item(), location: 'storage' }).success,
    ).toBe(false);
    expect(
      InventoryItemSchema.safeParse({ ...item(), quantity: 100 }).success,
    ).toBe(false);
    expect(
      InventoryItemSchema.safeParse({
        ...item(),
        instanceData: { name: '伪造' },
      }).success,
    ).toBe(false);
    const generated = generateDaoEquipmentV2({
      id: 'sword',
      createdAt: '2026-09-07T00:00:00Z',
      seed: 4,
      templateId: DAO_EQUIPMENT_TEMPLATE_ID.Weapon,
      equipmentLevel: 10,
      generatorVersion: DAO_EQUIPMENT_GENERATOR_VERSION_V2,
    });
    if (!generated.ok) throw new Error('fixture');
    const equipment = {
      ...item(),
      id: 'sword',
      definitionId: 'equipment.v6',
      instanceData: generated.instance,
    };
    expect(InventoryItemSchema.safeParse(equipment).success).toBe(true);
    expect(
      InventoryItemSchema.safeParse({ ...equipment, quantity: 2 }).success,
    ).toBe(false);
    expect(
      InventoryItemSchema.safeParse({ ...equipment, id: 'different' }).success,
    ).toBe(false);
    const granted = addItems(
      [],
      {
        definitionId: 'equipment.v6',
        quantity: 1,
        instanceData: generated.instance,
      },
      'bag',
      false,
      () => 'unused',
    );
    expect(granted[0].id).toBe('sword');
    expect(granted[0].instanceData).toEqual(generated.instance);
    expect(() =>
      addItems(
        [],
        { definitionId: 'equipment.v6', quantity: 1 },
        'bag',
        false,
        () => 'x',
      ),
    ).toThrow();
  });
});
describe('beast books', () => {
  const beast = generateStarterBeast(
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    BEAST_SPECIES[0].id,
    1,
    10,
  );
  it('replaces only the selected birth slot, without changing growth or capacity', () => {
    const next = learnBeastSkill(beast, BOOKS[2].id, 10, 0);
    expect(next.skills).toEqual([BOOKS[2].skillId, ...beast.skills.slice(1)]);
    expect(next.skillSlotCapacity).toBe(beast.skillSlotCapacity);
    expect(next.revision).toBe(beast.revision + 1);
    expect(next.aptitudes).toEqual(beast.aptitudes);
    expect(BEAST_SPECIES[0].birthSkills.core).toContain(beast.skills[0]);
    expect(() => learnBeastSkill(beast, BOOKS[0].id, 10, 0)).toThrow('已拥有');
    expect(() => learnBeastSkill(beast, BOOKS[2].id, 9, 0)).toThrow('不能培养');
    expect(() =>
      learnBeastSkill(beast, BOOKS[2].id, 10, beast.skillSlotCapacity),
    ).toThrow('可替换');
  });
  it('opens exactly one slot for a zero-skill beast, then only replaces it', () => {
    const empty = { ...beast, skills: [], skillSlotCapacity: 0 };
    const before = structuredClone(empty);
    const first = learnBeastSkill(empty, BOOKS[0].id, 10, 0);
    expect(first).toEqual({
      ...empty,
      skills: [BOOKS[0].skillId],
      skillSlotCapacity: 1,
      revision: empty.revision + 1,
    });
    expect(empty).toEqual(before);
    const second = learnBeastSkill(first, BOOKS[2].id, 10, 0);
    expect(second.skills).toEqual([BOOKS[2].skillId]);
    expect(second.skillSlotCapacity).toBe(1);
    expect(second.revision).toBe(first.revision + 1);
    expect(() => learnBeastSkill(first, BOOKS[0].id, 10, 0)).toThrow('已拥有');
    expect(() => learnBeastSkill(empty, BOOKS[0].id, 9, 0)).toThrow('不能培养');
    for (const slot of [-1, 0.5, 1])
      expect(() => learnBeastSkill(empty, BOOKS[0].id, 10, slot)).toThrow(
        '可替换',
      );
    expect(() => learnBeastSkill(first, BOOKS[2].id, 10, 1)).toThrow('可替换');
  });
});
