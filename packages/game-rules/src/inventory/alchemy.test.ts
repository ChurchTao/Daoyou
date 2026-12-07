import { describe, expect, it } from 'vitest';
import {
  consumableFactsOf,
  BAG_CAPACITY,
  type InventoryItem,
} from '@daoyou/game-domain/inventory';
import { groupAlchemyBagMaterials } from './alchemy.js';
import { inventoryStackIdentity } from './stack-key.js';
import { addItems } from './test-helpers.js';

const herb = {
  name: '凝血草',
  type: 'herb' as const,
  rank: '凡品' as const,
  element: '木' as const,
  description: '温养经脉，缓复气血。',
};
const pill = consumableFactsOf({
  name: '养元丹',
  type: '丹药',
  quality: '凡品',
  quantity: 1,
  description: '温养元气',
  spec: {
    kind: 'pill',
    family: 'cultivation',
    operations: [
      {
        type: 'add_status',
        status: 'cultivation_boost',
        payload: { boostPercent: 1.2, retreatExpMultiplier: 2.2 },
      },
    ],
    consumeRules: { scene: 'out_of_battle_only', quotaCategory: 'cultivation' },
    alchemyMeta: {
      source: 'improvised',
      sourceMaterials: [],
      stability: 80,
      toxicityRating: 10,
      tags: [],
      version: 4,
    },
  },
});
const material = (
  id: string,
  slotIndex: number,
  quantity: number,
): InventoryItem => ({
  id,
  slotIndex,
  quantity,
  location: 'bag',
  definitionId: 'material.v1',
  instanceData: herb,
  stackKey: inventoryStackIdentity('material.v1', herb),
  revision: 0,
});
describe('alchemy inventory migration', () => {
  it('groups split stacks, excludes storage and retains distinct descriptions', () => {
    const split = [material('a', 0, 2), material('b', 1, 3)];
    const grouped = groupAlchemyBagMaterials(split);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].quantity).toBe(5);
    expect(grouped[0].members).toHaveLength(2);
    expect(
      groupAlchemyBagMaterials([
        ...split,
        { ...material('c', 2, 99), location: 'storage', slotIndex: null },
      ]),
    ).toEqual(grouped);
    expect(
      groupAlchemyBagMaterials([
        ...split,
        {
          ...material('d', 2, 1),
          instanceData: { ...herb, description: '药性不同' },
        },
      ]),
    ).toHaveLength(2);
    expect(grouped[0]).toMatchObject(herb);
  });
  it('uses storage overflow for output and rejects full-bag withdrawal', () => {
    const full = Array.from({ length: BAG_CAPACITY }, (_, i) =>
      material(`m-${i}`, i, 99),
    );
    const grant = {
      definitionId: 'consumable.v1',
      quantity: 2,
      instanceData: pill,
    };
    expect(() => addItems(full, grant, 'bag', false, () => 'pill')).toThrow();
    expect(
      addItems(full, grant, 'bag', true, () => 'pill').at(-1),
    ).toMatchObject({ location: 'storage', quantity: 2, instanceData: pill });
  });
});
