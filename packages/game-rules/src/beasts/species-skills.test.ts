import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { expect, it } from 'vitest';
import { generateCapturedBeast, generateStarterBeast } from './generator.js';
import { canDeployBeast, projectBeastRoster } from './projection.js';
import { rollBeastTraits } from './trait-generator.js';
const id = '00000000-0000-4000-8000-000000000001';

it('宝宝仍受物种携带门槛约束，达标后投影天赋', () => {
  for (const [speciesId, threshold] of [
    ['combat.wild.species.mimi', 5],
    ['combat.wild.species.nether-tiger', 85],
  ] as const) {
    const beast = generateCapturedBeast(id, id, speciesId, 0, 42);
    expect(canDeployBeast(beast, threshold - 1)).toBe(false);
    expect(canDeployBeast(beast, threshold)).toBe(true);
    const roster = {
      beasts: [beast],
      lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
    };
    expect(projectBeastRoster(roster, id, 0, 0, threshold - 1)).toEqual([]);
    const [unit] = projectBeastRoster(roster, id, 0, 0, threshold);
    expect(new Set([...unit.skills!, ...unit.passives!])).toEqual(
      new Set(beast.skills),
    );
    if (speciesId === 'combat.wild.species.nether-tiger') {
      expect(unit.skills).toContain('beast.spirit-flame');
      expect(unit.passives).toContain('beast.advanced-exorcism');
    }
  }
});

it('物种出生与捕获遵循同一核心技能、候选池和资质边界', () => {
  for (const species of BEAST_SPECIES) {
    const before = structuredClone(species);
    const { core, candidates } = species.birthSkills;
    for (const seed of [0, 42]) {
      const born = generateStarterBeast(id, id, species.id, seed);
      const captured = generateCapturedBeast(id, id, species.id, 60, seed);
      const traits = rollBeastTraits(species, seed);
      expect(born).toMatchObject(traits);
      expect(captured).toMatchObject(traits);
      expect(born.skills.slice(0, core.length)).toEqual(core);
      expect(
        born.skills
          .slice(core.length)
          .every((skill) => candidates.includes(skill)),
      ).toBe(true);
      expect(new Set(born.skills).size).toBe(born.skillSlotCapacity);
      expect(captured.skillSlotCapacity).toBe(born.skillSlotCapacity);
      expect(Object.values(captured.allocatedAttributes)).toEqual([
        0, 0, 0, 0, 0,
      ]);
      expect(captured.unallocatedPoints).toBe(180);
      for (const key of Object.keys(
        traits.aptitudes,
      ) as (keyof typeof traits.aptitudes)[]) {
        expect(traits.aptitudes[key]).toBeGreaterThanOrEqual(
          species.aptitudes[key].min,
        );
        expect(traits.aptitudes[key]).toBeLessThanOrEqual(
          species.aptitudes[key].max,
        );
      }
      expect(traits.growth).toBeGreaterThanOrEqual(
        species.growthMilli.min / 1000,
      );
      expect(traits.growth).toBeLessThanOrEqual(species.growthMilli.max / 1000);
      expect(rollBeastTraits(species, seed)).toEqual(traits);
    }
    expect(species).toEqual(before);
  }
});

it('改变技能抽取配置不改变资质与成长，数值配置不改变出生技能', () => {
  const original = BEAST_SPECIES[0];
  const skillsChanged = structuredClone(original);
  skillsChanged.birthSkills.candidates = [];
  const statsChanged = structuredClone(original);
  statsChanged.aptitudes.attack = { min: 1000, max: 1000 };
  statsChanged.growthMilli = { min: 1200, max: 1200 };
  for (const seed of [0, 42, 99]) {
    const base = rollBeastTraits(original, seed);
    const changed = rollBeastTraits(skillsChanged, seed);
    expect(changed.aptitudes).toEqual(base.aptitudes);
    expect(changed.growth).toBe(base.growth);
    expect(rollBeastTraits(statsChanged, seed).skills).toEqual(base.skills);
  }
});
