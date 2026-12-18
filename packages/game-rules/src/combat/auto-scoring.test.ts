import { expect, it } from 'vitest';
import type { Unit } from '@daoyou/combat-core/types';
import { strikeFormula } from '@daoyou/combat-core/expr';
import { createUnit } from '@daoyou/combat-core';
import { daoyouFormulas } from './daoyou/formulas.js';
import {
  visibleOutgoingDamage,
  visibleSealHitChance,
} from './auto-scoring.js';

function unit(partial: Partial<Unit> & Pick<Unit, 'kind'>): Unit {
  return {
    id: 'u',
    name: 'u',
    side: 0,
    slot: 0,
    level: 60,
    attrs: {
      hp: 1000,
      maxHp: 1000,
      mp: 100,
      maxMp: 100,
      physicalAtk: 100,
      physicalDef: 9999,
      magicAtk: 100,
      magicDef: 9999,
      healPower: 0,
      speed: 10,
      hit: 100,
      dodge: 9999,
      critRate: 0,
      spellCritRate: 0,
      physicalFuryRate: 0,
      sealHit: 0,
      sealResist: 9999,
      attackCultivate: 0,
      defenseCultivate: 99,
      spellCultivate: 0,
      resistSpellCultivate: 99,
    },
    skills: [],
    passives: [],
    skillLevels: {},
    skillOverrides: {},
    tags: [],
    marks: [],
    resources: [],
    effectInstances: [],
    flags: {
      dead: false,
      downed: false,
      escaped: false,
      benched: false,
      defending: false,
      auto: false,
    },
    ...partial,
  };
}

it('对敌物攻不减防御，人物法攻保留自身放大', () => {
  const pet = unit({ kind: 'pet' });
  const player = unit({ kind: 'player' });
  expect(
    visibleOutgoingDamage({
      source: pet,
      family: 'physical',
      coeff: 1,
      power: 0,
      skillLevel: 60,
      targetCount: 1,
    }),
  ).toBe(108);
  expect(
    visibleOutgoingDamage({
      source: pet,
      family: 'spell',
      coeff: 0.8,
      power: 10,
      skillLevel: 60,
      targetCount: 1,
    }),
  ).toBe(88);
  expect(
    visibleOutgoingDamage({
      source: player,
      family: 'spell',
      coeff: 1,
      power: 10,
      skillLevel: 60,
      targetCount: 1,
    }),
  ).toBe(160);
});

it('人物物理先扣防加附伤再乘倍率，狂暴不放大附伤，非人物保留原顺序', () => {
  const target = unit({ kind: 'npc' });
  target.attrs.physicalDef = 60;
  target.attrs.defenseCultivate = 0;
  const input = { source: unit({ kind: 'player' }), family: 'physical' as const, kind: 'physical' as const,
    coeff: 0.5, power: 20, skillLevel: 60, targetCount: 1, target, fury: false };
  expect(daoyouFormulas.baseDamage(input)).toBe(34); // (108 - 60 + 20) × 0.5
  expect(daoyouFormulas.baseDamage({ ...input, fury: true })).toBe(61);
  for (const kind of ['npc', 'pet'] as const)
    expect(daoyouFormulas.baseDamage({ ...input, source: unit({ kind }) })).toBe(44);
  target.attrs.physicalDef = 900;
  expect(daoyouFormulas.baseDamage(input)).toBe(15);
  target.attrs.physicalDef = 0;
  expect(visibleOutgoingDamage(input)).toBe(64);
  expect(daoyouFormulas.baseDamage(input)).toBe(64);
});

it('特殊物理公式只覆盖物理段，按气血扣除的固伤自动标记为比例伤害', () => {
  const skill = { formula: 'guardBreak' } as const;
  expect(strikeFormula({ type: 'strike', kind: 'physical' }, skill).family).toBe('guardBreak');
  expect(strikeFormula({ type: 'strike', kind: 'spell' }, skill).family).toBe('spell');
  expect(strikeFormula({ type: 'strike', kind: 'fixed',
    targetHpFraction: { basis: 'current', ratio: 0.2 } }, skill))
    .toMatchObject({ family: 'fixed', percentageDamage: true });
});

it('未知公式在实战和估分中均不能静默回退', () => {
  const input = { source: unit({ kind: 'player' }), target: unit({ kind: 'npc' }),
    kind: 'fixed' as const, family: 'fixde' as never, power: 100, coeff: 1, fury: false,
    skillLevel: 60, targetCount: 1 };
  expect(() => daoyouFormulas.baseDamage(input)).toThrow();
  expect(() => visibleOutgoingDamage(input)).toThrow();
});

it('固伤估分与零抗目标结算一致，比例与派生伤害不重复计算修炼', () => {
  const source = unit({ kind: 'player' });
  source.attrs.spellCultivate = 60;
  const target = unit({ kind: 'npc' });
  target.attrs.resistSpellCultivate = 0;
  for (const { expected, ...options } of [
    { expected: 1000 },
    { power: 0, expected: 0 },
    { spellCultivationCap: 1200, expected: 1125 },
    { spellCultivationCap: 1100, expected: 1100 },
    { percentageDamage: true, expected: 1000 },
    { origin: 'hook-derived' as const, expected: 1000 },
  ]) {
    const input = { source, family: 'fixed' as const, power: 1000, coeff: 1, skillLevel: 60, targetCount: 1, ...options };
    expect(visibleOutgoingDamage(input)).toBe(expected);
    expect(daoyouFormulas.baseDamage({ ...input, kind: 'fixed', target, fury: false })).toBe(expected);
  }
});

it('法术估分等于零防零抗目标的基础伤害', () => {
  const source = unit({ kind: 'player' });
  const target = unit({ kind: 'npc' });
  target.attrs.magicDef = target.attrs.resistSpellCultivate = 0;
  const input = {
    source, family: 'spell' as const, coeff: 0.8, power: 30, skillLevel: 60,
    targetCount: 5, splash: { perTarget: 0.1, floor: 0.5 },
  };
  expect(visibleOutgoingDamage(input)).toBe(72);
  expect(daoyouFormulas.baseDamage({ ...input, kind: 'spell', target, fury: false })).toBe(72);
});

it.each([40, 100, 180])('%i 级封印每 10 点差修正 1 个百分点，自动估算不读目标封抗', level => {
  const source = unit({ kind: 'player', level });
  const target = unit({ kind: 'player', level });
  source.attrs.sealHit = 130;
  target.attrs.sealResist = 97;
  target.attrs.resistSpellCultivate = 0;
  expect(daoyouFormulas.sealHitChance(source, target, level, 55)).toBeCloseTo(0.583, 8);
  expect(visibleSealHitChance(source, level, level, 55)).toBeCloseTo(0.68, 8);
});

it('局部封印上限与统一公式一致，且不改变普通技能的上限', () => {
  const source = unit({ kind: 'player' });
  source.attrs.sealHit = 100000;
  const target = createUnit({ id: 'target', name: '目标', kind: 'npc', side: 1, level: 60, attrs: { hp: 1000, speed: 1 } }, 0);
  const ordinary = visibleSealHitChance(source, 60, 60, 55);
  expect(ordinary).toBeLessThanOrEqual(0.95);
  expect(visibleSealHitChance(source, 60, 60, 55, 0, 1)).toBeGreaterThan(0.95);
  for (const ceiling of [0.2, 0.5, 0.95, 1]) {
    expect(visibleSealHitChance(source, 60, 60, 55, 0, ceiling))
      .toBe(daoyouFormulas.sealHitChance(source, target, 60, 55, 0, ceiling));
  }
  expect(visibleSealHitChance(source, 60, 60, 55)).toBe(ordinary);
});
