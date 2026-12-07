import { settleBeastVitals } from './progression.js';
import {
  BEAST_PROGRESSION,
  BEAST_REFINEMENT,
  BEAST_SPECIES,
} from '@daoyou/game-content/beasts';
import { BOOKS } from '@daoyou/game-content/items/beasts';
import { expect, it } from 'vitest';
import { learnBeastSkill } from '../inventory/index.js';
import { generateCapturedBeast, generateStarterBeast } from './generator.js';
import {
  beastAttributes,
  beastPanel,
  beastVitals,
  projectBeastRoster,
} from './projection.js';
import { refineBeast } from './refinement.js';
import { BeastSchema } from './schema.js';
import { rollBeastTraits } from './trait-generator.js';

const id = '00000000-0000-4000-8000-000000000001';

it('变异只提升资质与成长，技能抽签保持一致', () => {
  for (const species of BEAST_SPECIES) {
    for (const seed of [0, 42, 99]) {
      const normal = rollBeastTraits(species, seed);
      const mutant = rollBeastTraits(species, seed, true);
      for (const key of Object.keys(
        normal.aptitudes,
      ) as (keyof typeof normal.aptitudes)[])
        expect(mutant.aptitudes[key]).toBe(
          Math.round((normal.aptitudes[key] * 105) / 100),
        );
      expect(mutant.growth).toBe(
        Math.round((Math.round(normal.growth * 1000) * 105) / 100) / 1000,
      );
      expect(mutant.skills).toEqual(normal.skills);
      expect(rollBeastTraits(species, seed, false)).toEqual(normal);
    }
  }
});

it('变异基础点与资质成长加成各应用一次', () => {
  const species = BEAST_SPECIES.find(({ name }) => name === '咪咪')!;
  for (const level of [0, 180]) {
    const normal = {
      ...generateCapturedBeast(id, id, species.id, level, 42),
      skills: [],
      skillSlotCapacity: 0,
    };
    const mutant = {
      ...generateCapturedBeast(id, id, species.id, level, 42, true),
      skills: [],
      skillSlotCapacity: 0,
    };
    const b = beastPanel(mutant);
    const normalized = {
      ...mutant,
      isMutant: false,
      allocatedAttributes: {
        constitution: 10,
        strength: 10,
        magic: 10,
        endurance: 10,
        agility: 10,
      },
      unallocatedPoints: mutant.unallocatedPoints - 50,
    };
    expect(beastAttributes(mutant)).toEqual(beastAttributes(normalized));
    expect(beastPanel(normalized)).toEqual(b);
    expect(beastPanel(normal).maxHp).toBeLessThan(b.maxHp);
  }
});

it('历史变异数值保留，洗炼使用新加成且不累乘；传承不改变数值', () => {
  const species = BEAST_SPECIES.find((s) => s.name === '咪咪')!;
  const base = generateCapturedBeast(id, id, species.id, 10, 42, true);
  const normal = rollBeastTraits(species, 42);
  for (const key of Object.keys(
    base.aptitudes,
  ) as (keyof typeof base.aptitudes)[])
    base.aptitudes[key] = Math.round((normal.aptitudes[key] * 11) / 10);
  base.growth = Math.round((Math.round(normal.growth * 1000) * 11) / 10) / 1000;
  const before = structuredClone(base);
  expect(BeastSchema.parse(base)).toEqual(before);
  expect(learnBeastSkill(base, BOOKS[0].id, 180, 0)).toMatchObject({
    aptitudes: before.aptitudes,
    growth: before.growth,
  });
  const item = BEAST_REFINEMENT.items[0].id;
  const first = refineBeast(base, item, 180, 9);
  const second = refineBeast(first, item, 180, 9);
  expect(base).toEqual(before);
  expect(first.isMutant).toBe(true);
  expect(first).toMatchObject(rollBeastTraits(species, 9, true));
  expect(second).toEqual({ ...first, revision: first.revision + 1 });
  const zero = { ...first, skills: [], skillSlotCapacity: 0 };
  const learned = learnBeastSkill(zero, BOOKS[0].id, 180, 0);
  expect(learned).toMatchObject({
    isMutant: true,
    aptitudes: first.aptitudes,
    growth: first.growth,
    skillSlotCapacity: 1,
  });
});

it('常驻战斗保留灵兽的零法力，阵亡回满并扣寿，满状态战斗独立装配', () => {
  const pet = generateStarterBeast(id, id, BEAST_SPECIES[0].id, 42);
  const injured = settleBeastVitals(pet, { hp: 12, mp: 0, died: false });
  const roster = {
    beasts: [injured],
    lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
  };
  const caps = beastVitals(pet);
  expect(
    projectBeastRoster(roster, id, 0, 0, 180, 'persistent')[0].attrs,
  ).toMatchObject({ hp: 12, mp: 0 });
  expect(
    projectBeastRoster(roster, id, 0, 0, 180, 'full')[0].attrs,
  ).toMatchObject({ hp: caps.maxHp, mp: caps.maxMp });
  const dead = settleBeastVitals(injured, { hp: 0, mp: 0, died: true });
  expect(dead.vitals).toEqual({ hp: caps.maxHp, mp: caps.maxMp });
  expect(dead.currentLifespan).toBe(
    pet.currentLifespan - BEAST_PROGRESSION.lifespan.deathLoss,
  );
  expect(injured.currentLifespan).toBe(pet.currentLifespan);
});
