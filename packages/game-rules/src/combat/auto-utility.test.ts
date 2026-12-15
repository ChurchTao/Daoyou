import { appendStatusInstance, barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { storeMemory } from '@daoyou/combat-core/memory';
import { describe, expect, it } from 'vitest';
import { createBattle, createUnit } from '@daoyou/combat-core';
import type { CombatV6CommandOptions, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS } from '@daoyou/game-domain/combat';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { observeAutoBattle } from './auto-observation.js';
import { rankAutoActions } from './auto-utility.js';
import type { AutoIntent } from './auto-utility.js';

const barrierPassive: SkillDef = {
  id: 'defense-ward',
  name: '防御生盾',
  tags: ['passive'],
  targeting: { side: 'self' },
  effects: [],
  hooks: [{
    on: 'afterDefend',
    sourceIsSelf: true,
    effects: [{
      type: 'applyBarrier',
      id: 'defense-ward.barrier',
      kind: 'defense-ward',
      name: '防御护盾',
      power: 'source.maxHp * 0.07',
      duration: 2,
    }],
  }],
};

function fixture(passives = [barrierPassive.id]) {
  const source = createUnit({
    id: 'player',
    name: '人物',
    side: 0,
    kind: 'player',
    level: 60,
    passives,
    attrs: { hp: 500, maxHp: 1000, physicalAtk: 10, speed: 10 },
  }, 0);
  const enemy = createUnit({
    id: 'enemy',
    name: '敌人',
    side: 1,
    kind: 'npc',
    level: 60,
    attrs: { hp: 10000, maxHp: 10000, physicalAtk: 0, speed: 0 },
  }, 1);
  const options: CombatV6CommandOptions = {
    unitId: source.id,
    canSubmit: true,
    reasons: [],
    attackTargetIds: [enemy.id],
    protectTargetIds: [],
    canDefend: true,
    canFlee: false,
    skills: [],
  };
  function rank(skills = [barrierPassive], statusDefs: StatusDef[] = []) {
    return rankAutoActions({ round: 1, units: [source, enemy] }, source.id, skills, statusDefs, options);
  }
  return { source, enemy, options, rank };
}

function shield(unit: Unit, id: string, kind: string, current: number) {
  placeBarrierInstance(unit, { id, kind, name: id, current, remainingRounds: 2, sourceId: unit.id, appliedRound: 1 });
}

describe('实战与自动估分共享治疗规则', () => {
  it.each([
    ['普通', { type: 'heal', power: 100 }, 66],
    ['显式治疗强度', { type: 'heal', power: 'effective.healPower * 0.5' }, 165],
    ['固定', { type: 'heal', fixedBase: true, power: 100 }, 55],
    ['派生', { type: 'heal', origin: 'hook-derived', power: 100 }, 60],
    ['存活目标治疗', { type: 'revive', hp: 10, standingHeal: 100 }, 66],
    ['持续治疗', { type: 'applyStatus', statusId: 'regen', duration: 1 }, 66],
    ['直接恢复', { type: 'restoreHp', power: 100 }, 100],
  ] as const)('%s只计算一次强度和同类减疗', (_, effect, expected) => {
    const skills: SkillDef[] = [
      { id: 'cure', name: '回复', tags: ['support'], targeting: { side: 'self' }, effects: [effect] },
      { id: 'boost', name: '施疗', tags: ['passive'], targeting: { side: 'self' }, effects: [], innate: { healDealtAdd: 0.1 } },
    ];
    const statusDefs: StatusDef[] = [
      { id: 'regen', name: '持续治疗', kind: 'regen', category: 'buff', periodicHeal: { power: 100 } },
      { id: 'boosted', name: '施疗', kind: 'boosted', healDealt: 1.2 },
      { id: 'weak', name: '减疗', kind: 'reduction', sourceBound: true, healTaken: 0.8 },
      { id: 'strong', name: '减疗', kind: 'reduction', sourceBound: true, healTaken: 0.5 },
    ];
    const battle = createBattle({ seed: 1, versions: COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
      ruleset: daoyouRulesetV6, skills, statusDefs, units: [
        { id: 's', name: '施法者', kind: 'player', side: 0, skills: ['cure'], passives: ['boost'],
          attrs: { hp: 100, maxHp: 1000, speed: 100, healPower: 500 } },
        { id: 'e', name: '对手', kind: 'npc', side: 1, attrs: { hp: 1000, speed: 1 } },
      ] });
    battle.applyStatus('s', 'boosted', 3, 's');
    battle.applyStatus('s', 'weak', 3, 's');
    battle.applyStatus('s', 'strong', 3, 'e');
    const observed = observeAutoBattle(battle.snapshot(), 's', statusDefs);
    const candidate = rankAutoActions(observed, 's', skills, statusDefs, battle.queryCommands('s'))
      .find(entry => entry.command.type === 'skill')!;
    battle.submit('s', candidate.command);
    battle.submit('e', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.unit('s').attrs.hp - 100).toBe(expected);
    expect(candidate.intents.find(intent => intent.targetId === 's')?.healing).toBe(expected);
  });
});

describe('automatic defense barrier estimate', () => {
  it('can choose immediate protection over a weak attack, without mutating the observation', () => {
    const without = fixture([]);
    expect(without.rank()[0].command.type).toBe('attack');
    const withBarrier = fixture();
    const before = structuredClone(withBarrier.source);
    expect(withBarrier.rank()[0].command.type).toBe('defend');
    expect(withBarrier.source).toEqual(before);
  });

  it('does not use hidden enemy attack, defenses, speed or dodge to value defense', () => {
    const { enemy, rank } = fixture();
    const before = rank();
    Object.assign(enemy.attrs, { physicalAtk: 999999, magicAtk: 999999, physicalDef: 999999, magicDef: 999999, speed: 999999, dodge: 999999 });
    expect(rank()).toEqual(before);
  });

  it('only values a defensive follow-up if its memory lasts into the following round', () => {
    const { source, enemy, options, rank } = fixture(['prepare']);
    source.hpDamageThisRound = { round: 1, amount: 180 };
    storeMemory(source, 'blocked', true, 1, 1);
    const offense: SkillDef = {
      id: 'spell', name: '单法', tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'spell', power: 200 }],
    };
    source.skills = [offense.id];
    options.skills.push({
      skillId: offense.id, name: offense.name, domain: 'skill', canPreselect: true, preselectionReasons: [],
      canExecuteNow: true, executionReasons: [], costs: { hp: 0, mp: 0, resources: [] },
      selectableTargetIds: [enemy.id], targetMode: 'explicit', targetCount: 1,
    });
    const ready: StatusDef = { id: 'ready', kind: 'ready', name: '准备', category: 'buff' };
    const weakened: StatusDef = {
      id: 'weakened', kind: 'weakened', name: '衰弱', category: 'debuff',
      damageDealtPhysical: 0.4, damageDealtSpell: 0.4, consumeAfterDamagingAction: true,
    };
    const defense = (lifetime: number) => {
      const passive: SkillDef = {
        id: 'prepare', name: '蓄劲', tags: ['passive'], targeting: { side: 'self' }, effects: [],
        hooks: [
          { on: 'afterDefend', sourceIsSelf: true, effects: [
            { type: 'modifyFact', key: 'prepared', value: 1, valueType: 'flag', lifetime },
            { type: 'applyStatus', statusId: ready.id, duration: 1 },
          ] },
          { on: 'afterHit', sourceIsSelf: true, when: {
            requireStatusIds: [ready.id], expression: 'fact.prepared * (1 - fact.blocked)',
          }, effects: [{ type: 'applyStatus', statusId: weakened.id, duration: 1 }] },
        ],
      };
      return rank([offense, passive], [ready, weakened])
        .find(candidate => candidate.command.type === 'defend')!.benefits.survival;
    };
    const before = structuredClone(source);
    expect(defense(2)).toBeGreaterThan(defense(1));
    expect(source).toEqual(before);
  });
});

function status(unit: Unit, id: string) {
  appendStatusInstance(unit, { id, kind: id, sourceId: unit.id, remainingRounds: 2, appliedRound: 1, stacks: 1,
    speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1 });
}

describe('automatic sleep coordination', () => {
  const sleep: StatusDef = {
    id: 'sleep', kind: 'sleep', name: '睡眠', category: 'control',
    sealScope: 'all', breakOnDamage: true,
  };
  const single: SkillDef = {
    id: 'single', name: '单法', tags: ['spell'], targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'spell', power: 120 }],
  };
  const group: SkillDef = {
    id: 'group', name: '群法', tags: ['spell'], targeting: { side: 'enemy', mode: 'all' },
    effects: [{ type: 'strike', kind: 'spell', power: 150 }],
  };
  function setup() {
    const base = fixture([]);
    const awake = { ...structuredClone(base.enemy), id: 'awake', slot: 2 };
    base.source.skills = [single.id, group.id];
    base.options.attackTargetIds.push(awake.id);
    for (const skill of [single, group]) base.options.skills.push({
      skillId: skill.id, name: skill.name, domain: 'skill', canPreselect: true, preselectionReasons: [], canExecuteNow: true, executionReasons: [],
      costs: { hp: 0, mp: 0, resources: [] },
      selectableTargetIds: [base.enemy.id, awake.id],
      targetMode: skill.id === group.id ? 'all' : 'explicit',
      targetCount: skill.id === group.id ? 2 : 1,
    });
    const rank = (defs = [sleep], intents: AutoIntent[] = []) => rankAutoActions(
      { round: 1, units: [base.source, base.enemy, awake] }, base.source.id,
      [single, group], defs, base.options, intents,
    );
    return { ...base, awake, rank };
  }

  it('prefers an awake target and discounts a group spell that would wake another enemy', () => {
    const { source, enemy, awake, rank } = setup();
    status(enemy, sleep.id);
    const before = structuredClone([source, enemy, awake]);
    const candidates = rank();
    expect(candidates[0].command).toEqual({ type: 'skill', skillId: single.id, targets: [awake.id] });
    expect(candidates.find(candidate => candidate.command.type === 'skill' && candidate.command.skillId === group.id)!.benefits.control).toBeLessThan(0);
    expect([source, enemy, awake]).toEqual(before);
  });

  it('does not wake for barrier-only damage or accumulate a single-hit wake threshold across hits', () => {
    const { enemy, options, rank } = setup();
    status(enemy, sleep.id);
    shield(enemy, 'cover', 'cover', 1000);
    expect(rank().filter(candidate => candidate.intents.some(intent => intent.targetId === enemy.id && intent.damage > 0))).toHaveLength(0);
    enemy.effectInstances = enemy.effectInstances.filter(entry => 'status' in entry);
    options.skills = [];
    const threshold = { ...sleep, breakOnDamageAbove: 30 };
    expect(rank([threshold]).find(candidate => candidate.command.type === 'attack' && candidate.command.target === enemy.id)!.benefits.control).toBe(0);
    options.skills = [{ skillId: 'small-hits', name: '多段', domain: 'skill', canPreselect: true, preselectionReasons: [], canExecuteNow: true, executionReasons: [], costs: { hp: 0, mp: 0, resources: [] }, selectableTargetIds: [enemy.id], targetMode: 'explicit', targetCount: 1 }];
    const source = fixture([]).source;
    const smallHits: SkillDef = { id: 'small-hits', name: '多段', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'spell', power: 20, hits: 3 }] };
    const candidates = rankAutoActions({ round: 1, units: [source, enemy, { ...structuredClone(enemy), id: 'other', slot: 2, effectInstances: [] }] }, source.id, [smallHits], [threshold], options);
    expect(candidates.find(candidate => candidate.command.type === 'skill')!.benefits.control).toBe(0);
  });
});

describe('automatic action target context and attached recovery', () => {
  it('quotes the same restricted group recipient that receives the status in battle', () => {
    const marker: StatusDef = { id: 'marked', kind: 'marked', name: '标记', category: 'buff' };
    const blessing: StatusDef = { id: 'blessing', kind: 'blessing', name: '祝福', category: 'buff' };
    const skill: SkillDef = {
      id: 'bless-marked', name: '赐福', tags: ['spell'], targeting: { side: 'self' },
      effects: [{
        type: 'withTargets',
        select: { side: 'ally', mode: 'all', count: 1, excludeSelf: true,
          requireKinds: ['player'], requireStatusIds: [marker.id] },
        effects: [{ type: 'applyStatus', statusId: blessing.id, duration: 3 }],
      }],
    };
    const attrs = { hp: 1000, maxHp: 1000, speed: 1, physicalAtk: 1, physicalDef: 1 };
    const statusDefs = [marker, blessing];
    const battle = createBattle({
      seed: 5, versions: COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS, ruleset: daoyouRulesetV6, skills: [skill], statusDefs,
      units: [
        { id: 'caster', name: '施法者', kind: 'player', side: 0, slot: 0, attrs, skills: [skill.id] },
        { id: 'unmarked', name: '普通队友', kind: 'player', side: 0, slot: 1, attrs },
        { id: 'pet', name: '灵兽', kind: 'pet', side: 0, slot: 2, ownerId: 'caster', attrs },
        { id: 'marked', name: '标记队友', kind: 'player', side: 0, slot: 3, attrs },
        { id: 'enemy', name: '对手', kind: 'npc', side: 1, slot: 0, attrs },
      ],
    });
    battle.applyStatus('pet', marker.id, 3, 'caster');
    battle.applyStatus('marked', marker.id, 3, 'caster');
    const observed = observeAutoBattle(battle.state, 'caster', statusDefs);
    const candidate = rankAutoActions(observed, 'caster', [skill], statusDefs, battle.queryCommands('caster'))
      .find(entry => entry.command.type === 'skill')!;
    const intended = candidate.intents.filter(intent => intent.statuses.includes(blessing.id)).map(intent => intent.targetId);
    battle.submit('caster', candidate.command);
    battle.lockAndResolve();
    const recipients = battle.state.units.filter(unit => statusesOf(unit).some(entry => entry.id === blessing.id)).map(unit => unit.id);
    expect(intended).toEqual(['marked']);
    expect(recipients).toEqual(intended);
  });

  function setup(enemyCount: number, selectableCount = enemyCount) {
    const source = createUnit({ id: 'caster', name: '天衍', kind: 'player', side: 0, slot: 0, level: 100,
      attrs: { hp: 1000, maxHp: 1000, magicAtk: 1000, healPower: 0, mp: 1000, maxMp: 1000 } }, 0);
    const enemies = Array.from({ length: enemyCount }, (_, index) => createUnit({
      id: `enemy-${index}`, name: '敌人', kind: 'npc', side: 1, slot: index, level: 100,
      attrs: { hp: 100000, maxHp: 100000 },
    }, index + 1));
    const units = [source, ...enemies];
    const options: CombatV6CommandOptions = { unitId: source.id, canSubmit: true, reasons: [],
      attackTargetIds: [], protectTargetIds: [], canDefend: false, canFlee: false, skills: [] };
    function rank(skill: SkillDef, definitions: StatusDef[] = [], targetCount = 4) {
      options.skills = [{ skillId: skill.id, name: skill.name, domain: 'skill', canPreselect: true, preselectionReasons: [], canExecuteNow: true, executionReasons: [],
        costs: { hp: 0, mp: 0, resources: [] }, selectableTargetIds: enemies.slice(0, selectableCount).map(unit => unit.id),
        targetMode: 'fill', targetCount }];
      return rankAutoActions({ round: 1, units }, source.id, [skill], definitions, options)
        .find(candidate => candidate.command.type === 'skill')!;
    }
    const fire: SkillDef = { id: 'fire', name: '燎原', tags: ['spell'], targeting: { side: 'enemy', mode: 'fill', count: 4 },
      effects: [{ type: 'strike', kind: 'spell', coeff: 1, power: 100 }], modifiers: [{
        damageBonus: '0.15*if(actionTargetCount < 4,1,0)', when: { requireStatusIds: ['wood'] },
      }] };
    return { source, enemies, units, options, fire, rank };
  }

  it('values missing wildfire targets using the candidate action, with and without a wood mark across one to five enemies', () => {
    for (const count of [1, 2, 3, 4, 5]) {
      const { source, fire, rank } = setup(count);
      const bare = rank({ ...fire, modifiers: [] }, [], 3).benefits.offense;
      expect(rank(fire, [], 3).benefits.offense).toBe(bare);
      status(source, 'wood');
      const markedBare = rank({ ...fire, modifiers: [] }).benefits.offense;
      expect(rank(fire).benefits.offense).toBeCloseTo(markedBare * (count < 4 ? 1.15 : 1));
    }
  });

  function recoveryFixture(injured: number) {
    const base = setup(1);
    const allies = Array.from({ length: 2 }, (_, index) => createUnit({ id: `ally-${index}`, name: '友方', side: 0, kind: 'player', slot: index + 1,
      attrs: { hp: index < injured ? 1000 : 2000, maxHp: 2000 } }, index + 2));
    base.units.push(...allies);
    const full: StatusDef = { id: 'regrowth-single', kind: 'regrowth', name: '滋荣', category: 'buff', periodicHeal: { power: 100 } };
    const spread: StatusDef = { ...full, id: 'regrowth-spread', periodicHeal: { power: 70 } };
    const recovery: SkillDef = { id: 'recovery', name: '凝露滋荣', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{
      type: 'randomBranch', branchId: 'rain', chance: 'injuredAllyCount==1',
      targeting: { side: 'ally', mode: 'lowestHp', count: 2, preferInjured: true },
      successEffects: [{ type: 'heal', power: 100 }, { type: 'applyStatus', statusId: full.id, duration: 2 }],
      failureEffects: [{ type: 'heal', power: 70 }, { type: 'applyStatus', statusId: spread.id, duration: 2 }],
    }] };
    return { ...base, allies, recovery, definitions: [full, spread] };
  }

  it('uses full recovery for the only legal injured ally and retains the seventy-percent branch for two injured allies', () => {
    for (const count of [1, 2]) {
      const { source, units, recovery, definitions, rank } = recoveryFixture(count);
      source.attrs.healPower = 500;
      const before = structuredClone(units);
      const candidate = rank(recovery, definitions, 1);
      expect(candidate.intents.filter(intent => intent.healing > 0).reduce((sum, intent) => sum + intent.healing, 0))
        .toBe(count === 1 ? 300 : 420);
      const applied = candidate.intents.flatMap(intent => intent.statuses);
      expect(applied).toEqual(Array(count).fill(count === 1 ? 'regrowth-single' : 'regrowth-spread'));
      expect(units).toEqual(before);
    }
  });
});
