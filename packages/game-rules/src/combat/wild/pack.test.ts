import { COMBAT_WILD_WILD_DATA as raw } from '@daoyou/game-content/authoring/combat';
import {
  BEAST_PROGRESSION,
  BEAST_RARE_SPECIES_IDS,
} from '@daoyou/game-content/beasts';
import { loadWildPack } from '@daoyou/game-content/combat/wild';
import { describe, expect, it } from 'vitest';
import { BeastSchema } from '../../beasts/schema.js';
import {
  generateWildEncounter,
  generateWildIndividual,
  wildAllocation,
} from './generator.js';

const nodeId = raw.regions[0].nodeId;
describe('野外寻觅配置与个体生成', () => {
  it('同种子一致，不同种子有数量、组合和等级变化，野生与0级宝宝同时存在', () => {
    expect(generateWildEncounter(nodeId, 72)).toEqual(
      generateWildEncounter(nodeId, 72),
    );
    const encounters = Array.from({ length: 256 }, (_, seed) =>
      generateWildEncounter(nodeId, seed),
    );
    expect(new Set(encounters.map((e) => e.length))).toEqual(
      new Set([1, 2, 3]),
    );
    expect(new Set(encounters.flat().map((c) => c.speciesId)).size).toBe(4);
    expect(encounters.flat().some((c) => c.level === 0)).toBe(true);
    expect(
      encounters
        .flat()
        .every((c) => c.level === 0 || (c.level >= 5 && c.level <= 15)),
    ).toBe(true);
    expect(() => generateWildEncounter('unknown', 0)).toThrow(
      'UNKNOWN_WILD_REGION',
    );
  });
  it('野生均衡加点有波动，所有等级点数守恒，宝宝保留50点自由属性', () => {
    for (const level of [0, 5, 9, 15, 30, 180]) {
      for (let seed = 0; seed < 100; seed++) {
        const values = Object.values(wildAllocation(level, seed));
        expect(values.reduce((a, b) => a + b, 0)).toBe(
          level * (BEAST_PROGRESSION.pointsPerLevel - 2),
        );
        const mean = (level * (BEAST_PROGRESSION.pointsPerLevel - 2)) / 5;
        values.forEach((v) => {
          expect(v).toBeGreaterThanOrEqual(Math.floor(mean * 0.7));
          expect(v).toBeLessThanOrEqual(Math.ceil(mean * 1.3));
        });
      }
    }
    expect(
      new Set(
        Array.from({ length: 30 }, (_, seed) =>
          JSON.stringify(wildAllocation(15, seed)),
        ),
      ).size,
    ).toBeGreaterThan(10);
    const cub = generateWildIndividual(
      {
        unitId: 'enemy',
        speciesId: raw.regions[0].species[0].speciesId,
        level: 0,
      },
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001',
      41,
    );
    expect(BeastSchema.parse(cub.beast).unallocatedPoints).toBe(50);
    expect(Object.values(cub.beast.allocatedAttributes)).toEqual([
      0, 0, 0, 0, 0,
    ]);
  });
});

it('稀有池必须配置概率、保留普通池，概率不得越界或引用空池', () => {
  const source = loadWildPack(raw);
  const index = source.regions.findIndex((r) => r.rareChance !== undefined);
  const missing = structuredClone(source);
  delete missing.regions[index].rareChance;
  expect(() => loadWildPack(missing)).toThrow('稀有概率');
  const emptyCommon = structuredClone(source);
  emptyCommon.regions[index].species = emptyCommon.regions[
    index
  ].species.filter((s) => BEAST_RARE_SPECIES_IDS.has(s.speciesId));
  expect(() => loadWildPack(emptyCommon)).toThrow('普通物种');
  const noRare = structuredClone(source);
  noRare.regions[0].species = noRare.regions[0].species.filter(s => !BEAST_RARE_SPECIES_IDS.has(s.speciesId));
  noRare.regions[0].rareChance = 0.008;
  expect(() => loadWildPack(noRare)).toThrow('稀有物种');
  for (const value of [-0.01, 1.01]) {
    const invalid = structuredClone(source);
    invalid.regions[index].rareChance = value;
    expect(() => loadWildPack(invalid)).toThrow('rareChance');
  }
});
