import { expect, it } from 'vitest';
import type { Unit } from '@daoyou/combat-core/types';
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
      skipNextAction: false,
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
  ).toBe(130);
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
  const input = { source: unit({ kind: 'player' }), family: 'physical', kind: 'physical' as const,
    coeff: 0.5, power: 20, skillLevel: 60, targetCount: 1, target, fury: false };
  expect(daoyouFormulas.baseDamage(input)).toBe(36); // ((100 - 60) × 1.3 + 20) × 0.5
  expect(daoyouFormulas.baseDamage({ ...input, fury: true })).toBe(68);
  for (const kind of ['npc', 'pet'] as const)
    expect(daoyouFormulas.baseDamage({ ...input, source: unit({ kind }) })).toBe(46);
  target.attrs.physicalDef = 900;
  expect(daoyouFormulas.baseDamage(input)).toBe(16);
  target.attrs.physicalDef = 0;
  expect(visibleOutgoingDamage(input)).toBe(75);
  expect(daoyouFormulas.baseDamage(input)).toBe(75);
});

it('法术估分等于零防零抗目标的基础伤害', () => {
  const source = unit({ kind: 'player' });
  const target = unit({ kind: 'npc' });
  target.attrs.magicDef = target.attrs.resistSpellCultivate = 0;
  const input = {
    source, family: 'spell', coeff: 0.8, power: 30, skillLevel: 60,
    targetCount: 5, splash: { perTarget: 0.1, floor: 0.5 },
  };
  expect(visibleOutgoingDamage(input)).toBe(72);
  expect(daoyouFormulas.baseDamage({ ...input, kind: 'spell', target, fury: false })).toBe(72);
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
