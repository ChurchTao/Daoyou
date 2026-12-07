import { afterEach, describe, expect, it, vi } from 'vitest';
import data from '@daoyou/game-content/authoring/equipment/forging' with { type: 'json' };
import { loadEquipmentForgingPack } from '@daoyou/game-domain/equipment/authoring/forging';
import {
  DAO_EQUIPMENT_ARTS_V1,
  DAO_EQUIPMENT_ESSENCES_V1,
} from '@daoyou/game-content/equipment/special';

const definitions = {
  arts: DAO_EQUIPMENT_ARTS_V1,
  essences: DAO_EQUIPMENT_ESSENCES_V1,
};
describe('equipment forging pack', () => {
  it('拒绝非法铸造配置', () => {
    for (const [_, mutate, field] of [
      [
        'probability sum',
        (p) => {
          p.generation.essenceCountProbabilities = [0.9, 0.2, 0];
        },
        'essenceCountProbabilities',
      ],
      [
        'unknown essence',
        (p) => {
          p.generation.essencePool[0] = 'missing';
        },
        'missing',
      ],
      [
        'duplicate art',
        (p) => {
          p.generation.artPool[1] = p.generation.artPool[0];
        },
        'artPool.1',
      ],
      [
        'short pool',
        (p) => {
          p.generation.essencePool = [p.generation.essencePool[0]];
        },
        '可用内容不足',
      ],
      [
        'duplicate level',
        (p) => {
          p.forging.costs[1].level = 10;
        },
        'costs.1.level',
      ],
      [
        'missing level',
        (p) => {
          p.forging.costs.pop();
        },
        'costs',
      ],
      [
        'negative cost',
        (p) => {
          p.forging.costs[0].spiritStones = -1;
        },
        'spiritStones',
      ],
      [
        'too many materials',
        (p) => {
          p.forging.costs[0].quantity = 6;
        },
        'quantity',
      ],
      [
        'invalid quality',
        (p) => {
          p.forging.costs[0].rank = '极品';
        },
        'rank',
      ],
      [
        'invalid reroll probability',
        (p) => {
          p.forging.boostPerMaterial = 0.21;
        },
        'boostPerMaterial',
      ],
    ] satisfies readonly [string, (p: typeof data) => void, string][]) {
      const copy = structuredClone(data);
      mutate(copy);
      expect(() => loadEquipmentForgingPack(copy, definitions)).toThrow(
        'equipment-forging.json',
      );
      expect(() => loadEquipmentForgingPack(copy, definitions)).toThrow(field);
    }
  });
});

afterEach(() => {
  vi.doUnmock('@daoyou/game-content/authoring/equipment/forging');
  vi.resetModules();
});

it('shares edited generation, pool, cost and material boost configuration', async () => {
  const copy = structuredClone(data);
  copy.generation.essenceCountProbabilities = [0, 0, 1];
  copy.generation.artChance = 1;
  copy.generation.essencePool = copy.generation.essencePool.slice(0, 2);
  copy.generation.artPool = copy.generation.artPool.slice(0, 1);
  copy.forging.boostPerMaterial = 0.2;
  copy.forging.costs[0].spiritStones = 321;
  vi.resetModules();
  vi.doMock('@daoyou/game-content/authoring/equipment/forging', () => ({ default: copy }));
  const { generateDaoEquipmentV2 } = await import('./generator.js');
  const { generateForgedEquipment, FORGING_BOOST_PER_MATERIAL } =
    await import('./forging.js');
  const { forgingCost } = await import('../forging/rules.js');
  const input = {
    id: 'edited',
    createdAt: '2026-09-11',
    seed: 13,
    templateId: 'dao_equipment.standard.weapon.v1',
    equipmentLevel: 10,
  };
  for (const result of [
    generateDaoEquipmentV2({
      ...input,
      generatorVersion: 'dao_equipment_generator_v2',
    }),
    generateForgedEquipment({
      ...input,
      boosts: { ore: 0, essence: 5, attributes: 0 },
    }),
  ]) {
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('generation failed');
    expect([...result.instance.essenceIds].sort()).toEqual(
      [...copy.generation.essencePool].sort(),
    );
    expect(result.instance.artId).toBe(copy.generation.artPool[0]);
  }
  expect(FORGING_BOOST_PER_MATERIAL).toBe(0.2);
  expect(forgingCost(10).spiritStones).toBe(321);
});
