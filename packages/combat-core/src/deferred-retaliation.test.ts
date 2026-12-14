import { readMemory } from './memory.js';
import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from './session.js';
import type { CreateBattleInput, Ruleset, SkillDef } from './types.js';

const rules: Ruleset = {
  name: 'deferred-retaliation', maxRounds: 4,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    physicalBase: (attack, defense) => Math.max(1, attack - defense),
    spellBase: (attack, defense) => Math.max(1, attack - defense),
    baseDamage: ({ source, target, coeff, power }) => Math.max(1, (source.attrs.physicalAtk - target.attrs.physicalDef) * coeff + power),
    physicalHitChance: () => 1, sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: unit => unit.kind === 'player' ? 'downed' : 'dead',
  decideCommand: () => ({ type: 'defend' }),
};
const versions = { engineVersion: 'combat-v6', rulesetVersion: 'test', contentVersion: 'test', projectionVersion: 'test' } as const;
const reflect: SkillDef = {
  id: 'reflect', name: 'reflect', tags: ['passive'], targeting: { side: 'self' }, effects: [],
  hooks: [{ on: 'onBeHit', targetIsSelf: true, retaliation: true, requireKind: 'physical', aim: 'hookSource', effects: [{ type: 'strike', kind: 'fixed', power: 120 }] }],
};
const defer: SkillDef = {
  id: 'defer', name: 'defer', tags: ['passive'], targeting: { side: 'self' }, effects: [],
  modifiers: [{ deferFatalRetaliation: true }],
  hooks: [{ on: 'afterDamage', targetIsSelf: true, when: { retaliationDamage: true, requireKind: 'fixed' }, aim: 'self', effects: [{ type: 'modifyFact', key: 'reflectGain', value: 'fact.reflectGain + floor(hpDamage * 0.05)' }] }],
};
const double: SkillDef = {
  id: 'double', name: 'double', tags: ['physical'], targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'physical', coeff: 1, hits: 2 }],
};

function input(foeHp: number, skill = false): CreateBattleInput {
  return {
    seed: 11, versions, ruleset: rules, skills: [reflect, defer, double],
    units: [
      { id: 'attacker', name: 'attacker', kind: 'player', side: 0, attrs: { hp: 100, maxHp: 100, speed: 100, physicalAtk: 100 }, passives: ['defer'], skills: skill ? ['double'] : [] },
      { id: 'foe', name: 'foe', kind: 'npc', side: 1, attrs: { hp: foeHp, maxHp: foeHp, speed: 10 }, passives: ['reflect'] },
    ],
  };
}

describe('deferred fatal fixed retaliation', () => {
  it('keeps the attacker standing through a multi-hit action, then downs it and snapshots the settled state', () => {
    const setup = input(1000, true);
    const b = createBattle(setup);
    let afterAction = b.snapshot();
    b.submit('attacker', { type: 'skill', skillId: 'double', targets: ['foe'] });
    const resumed = restoreBattle(setup, JSON.parse(JSON.stringify(b.snapshot())), b.log());
    b.lockAndResolve(state => { afterAction = state; });
    resumed.lockAndResolve();
    expect(b.log().filter(event => event.type === 'damage' && event.sourceId === 'attacker')).toHaveLength(2);
    expect(b.unit('attacker').flags.downed).toBe(true);
    expect(readMemory(b.unit('attacker'), 'reflectGain')).toBe(4);
    expect(afterAction.units.find(unit => unit.id === 'attacker')?.pendingRetaliationFatal).toBeUndefined();
    expect(afterAction.units.find(unit => unit.id === 'attacker')?.flags.downed).toBe(true);
    expect(resumed.log()).toEqual(b.log());
    expect(resumed.snapshot()).toEqual(b.snapshot());
  });

  it('decides a simultaneous wipe after settling the delayed fatal hit', () => {
    const b = createBattle(input(80));
    let afterAction = b.snapshot();
    b.submit('attacker', { type: 'attack', target: 'foe' });
    b.lockAndResolve(state => { afterAction = state; });
    expect(b.state.result).toEqual({ winner: 'draw', reason: 'wipe' });
    expect(afterAction.result).toEqual(b.state.result);
    const events = b.log().map(event => event.type);
    expect(events.indexOf('unitDead')).toBeLessThan(events.indexOf('unitDowned'));
    expect(events.indexOf('unitDowned')).toBeLessThan(events.indexOf('battleEnd'));
  });
});

it.each([false, true])('attributes direct physical fatality only to the original target (%s protected)', protectedTarget => {
  const setup = input(80);
  setup.skills!.push(
    { id: 'rending', name: 'rending', tags: ['passive'], targeting: { side: 'self' }, effects: [],
      modifiers: [{ divineRevivalChanceTakenAdd: -1 }] },
    { id: 'revival', name: 'revival', tags: ['passive'], targeting: { side: 'self' }, effects: [], hooks: [
      { on: 'onFatal', targetIsSelf: true, divineRevival: true, chance: 1, aim: 'self', effects: [{ type: 'revive', hpRatio: 0.5 }] },
    ] },
  );
  setup.units[0].passives = ['rending'];
  setup.units[1].passives = ['revival'];
  if (protectedTarget) setup.units.push({ ...setup.units[1], id: 'protector' });
  const battle = createBattle(setup);
  if (protectedTarget) battle.submit('protector', { type: 'protect', target: 'foe' });
  battle.submit('attacker', { type: 'attack', target: 'foe' });
  battle.lockAndResolve();
  expect(battle.unit('foe').attrs.hp).toBe(protectedTarget ? 80 : 0);
  if (protectedTarget) expect(battle.unit('protector').attrs.hp).toBe(40);
});
