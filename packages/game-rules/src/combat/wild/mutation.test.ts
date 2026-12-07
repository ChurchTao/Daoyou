import { expect, it } from 'vitest';
import { generateWildEncounter } from './generator.js';
import { loadWildPack, WILD_PACK } from '@daoyou/game-content/combat/wild';

const nodeId = WILD_PACK.regions[0].nodeId;

it('变异概率为千分之八，边界可控且不扰动物种和数量，变异均为0级', () => {
  expect(WILD_PACK.encounter.mutantChance).toBe(0.008);
  for (const bad of [-0.1, 1.1])
    expect(() =>
      loadWildPack({
        ...WILD_PACK,
        encounter: { ...WILD_PACK.encounter, mutantChance: bad },
      }),
    ).toThrow();
  for (const cubChance of [0, 1]) {
    const normalPack = {
      ...WILD_PACK,
      encounter: { ...WILD_PACK.encounter, cubChance, mutantChance: 0 },
    };
    const mutantPack = {
      ...normalPack,
      encounter: { ...normalPack.encounter, mutantChance: 1 },
    };
    for (let seed = 0; seed < 100; seed++) {
      const normal = generateWildEncounter(nodeId, seed, normalPack);
      const mutant = generateWildEncounter(nodeId, seed, mutantPack);
      expect(normal.every((c) => !c.isMutant)).toBe(true);
      expect(mutant).toEqual(
        normal.map((c) => ({ ...c, level: 0, isMutant: true })),
      );
      expect(generateWildEncounter(nodeId, seed, mutantPack)).toEqual(mutant);
    }
  }
});
