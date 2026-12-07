import { MaterialFactsSchema } from '@daoyou/game-domain/inventory';
import { describe, expect, it } from 'vitest';
import { forgingBoosts } from '../forging/rules.js';
import { groupAlchemyBagMaterials } from '../inventory/alchemy.js';
import { addItems } from '../inventory/test-helpers.js';
import { legacySeedMaterial } from '../legacy/seed-fixtures.js';
import { buildSpiritGardenSeed } from '../spirit-field/garden.js';
import { legacyMaterialUnavailableReason } from './legacy-material.js';

describe('legacy material connectivity', () => {
  it('preserves both manual categories in ordinary inventory without granting crafting uses', () => {
    let sequence = 0;
    const id = () => `material-${++sequence}`;
    let inventory: ReturnType<typeof addItems> = [];
    for (const type of ['gongfa_manual', 'skill_manual'] as const) {
      const facts = MaterialFactsSchema.parse({
        name: '旧藏残卷',
        type,
        rank: '凡品',
        element: '木',
        description: '保留原始记载。',
      });
      expect(legacyMaterialUnavailableReason(facts)).toBeUndefined();
      const grant = {
        definitionId: 'material.v1',
        quantity: 2,
        instanceData: facts,
      };
      inventory = addItems(inventory, grant, 'bag', false, id);
      inventory = addItems(inventory, grant, 'bag', false, id);
      expect(() => forgingBoosts(10, 10, [{ facts, quantity: 1 }])).toThrow();
    }
    expect(inventory).toHaveLength(2);
    expect(inventory.map((item) => item.quantity)).toEqual([4, 4]);
    expect(inventory.map((item) => item.instanceData)).toEqual([
      expect.objectContaining({
        type: 'gongfa_manual',
        element: '木',
        description: '保留原始记载。',
      }),
      expect.objectContaining({
        type: 'skill_manual',
        element: '木',
        description: '保留原始记载。',
      }),
    ]);
    expect(groupAlchemyBagMaterials(inventory)).toEqual([]);
  });

  it('routes valid old seeds to conversion while permitting current catalog seeds', () => {
    const current = buildSpiritGardenSeed('licorice', '凡品');
    const old = legacySeedMaterial();
    expect(legacyMaterialUnavailableReason(old)).toContain('转化');
    expect(legacyMaterialUnavailableReason(current)).toBeUndefined();
  });
});
