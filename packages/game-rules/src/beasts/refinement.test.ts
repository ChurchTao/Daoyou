import { REALM_ORDER } from '@daoyou/constants/realms';
import { BEAST_REFINEMENT, BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { BOOKS } from '@daoyou/game-content/items/beasts';
import { expect, it } from 'vitest';
import { learnBeastSkill } from '../inventory/index.js';
import { generateCapturedBeast } from './generator.js';
import { gainBeastExp } from './progression.js';
import { projectBeastRoster } from './projection.js';
import { beastRefinementReason, refineBeast } from './refinement.js';
import { BeastSchema } from './schema.js';
import { rollBeastTraits } from './trait-generator.js';
const id = '00000000-0000-4000-8000-000000000001';
const [normal, advanced] = BEAST_REFINEMENT.items;
it('洗炼药露以物种携带境界区分，洗前等级不改变资格', () => {
  const allowed = BEAST_SPECIES.find(({ realm }) => realm === '化神')!;
  const restricted = BEAST_SPECIES.find(({ realm }) => realm === '炼虚')!;
  for (const species of [allowed, restricted]) {
    const beast = generateCapturedBeast(id, id, species.id, 100, 1);
    expect(beastRefinementReason(beast, normal.id, 180)).toBe(
      REALM_ORDER[species.realm] > REALM_ORDER['化神']
        ? '此物种需使用上品归元灵露。'
        : '',
    );
    expect(beastRefinementReason(beast, advanced.id, 180)).toBe('');
    const next = refineBeast(beast, advanced.id, 180, 42);
    expect(next.level).toBe(0);
    expect(beastRefinementReason(next, normal.id, 180)).toBe(
      beastRefinementReason(beast, normal.id, 180),
    );
    expect(() => refineBeast(beast, advanced.id, 0, 42)).toThrow('携带境界');
  }
});
it('归零、重抽，保留身份与当前寿元，旧技能不返还', () => {
  const base = generateCapturedBeast(id, id, BEAST_SPECIES[0].id, 90, 9);
  const old = BeastSchema.parse({
    ...base,
    name: '旧名字',
    exp: 300,
    unallocatedPoints: 0,
    allocatedAttributes: {
      constitution: 0,
      strength: 270,
      magic: 0,
      endurance: 0,
      agility: 0,
    },
    skills: ['beast.advanced-combo'],
    skillSlotCapacity: 1,
    currentLifespan: 0,
  });
  const before = structuredClone(old);
  const next = refineBeast(old, normal.id, 180, 42);
  expect(old).toEqual(before);
  expect(next).toMatchObject({
    ...rollBeastTraits(BEAST_SPECIES[0], 42),
    id,
    ownerCultivatorId: id,
    name: '旧名字',
    speciesId: old.speciesId,
    level: 0,
    exp: 0,
    originKind: 'baby',
    initialLevel: 0,
    unallocatedPoints: 50,
    allocatedAttributes: {
      constitution: 0,
      strength: 0,
      magic: 0,
      endurance: 0,
      agility: 0,
    },
    currentLifespan: 0,
    revision: old.revision + 1,
  });
  expect(next.skills).not.toContain('beast.advanced-combo');
  expect(next.skillSlotCapacity).toBe(next.skills.length);
  expect(gainBeastExp(next, 100, 180)).toMatchObject({
    level: 1,
    unallocatedPoints: 55,
  });
  expect(() => refineBeast(old, 'book.beast.combo', 180, 42)).toThrow(
    '不是归元灵露',
  );
});
it('洗炼可得零格或全技能池，零格灵兽仍能出战与学习', () => {
  const species = BEAST_SPECIES.find((s) => s.name === '银翅螳螂')!;
  const base = generateCapturedBeast(id, id, species.id, 60, 3);
  const pool = [...species.birthSkills.core, ...species.birthSkills.candidates];
  const seeds = Array.from({ length: 1000 }, (_, seed) => seed);
  const zeroSeed = seeds.find(
    (seed) => rollBeastTraits(species, seed).skills.length === 0,
  );
  const fullSeed = seeds.find(
    (seed) => rollBeastTraits(species, seed).skills.length === pool.length,
  );
  if (zeroSeed === undefined || fullSeed === undefined)
    throw new Error('缺少洗炼边界种子');

  const full = refineBeast(base, advanced.id, 180, fullSeed);
  expect(full.skills).toEqual(pool);
  expect(full.skillSlotCapacity).toBe(pool.length);
  const zero = refineBeast(full, advanced.id, 180, zeroSeed);
  expect(zero.skills).toEqual([]);
  expect(zero.skillSlotCapacity).toBe(0);

  const [unit] = projectBeastRoster(
    {
      beasts: [zero],
      lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
    },
    id,
    0,
    0,
    180,
  );
  expect(unit).toMatchObject({ skills: [], passives: [] });
  const learned = learnBeastSkill(zero, BOOKS[0].id, 180, 0);
  expect(learned.skills).toEqual([BOOKS[0].skillId]);
  expect(learned.skillSlotCapacity).toBe(1);
});
