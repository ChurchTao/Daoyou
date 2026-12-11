import { statusesOf } from './effect-instances.js';
import { describe, expect, it } from "vitest"
import { CommandType, EffectType, EventType, HookName, HpZeroOutcome, SkillTag, TargetSide } from './enums.js';
import { createBattle, restoreBattle } from './session.js';
import { type CreateBattleInput, type Ruleset, type SkillDef } from './types.js';

// The host supplies version stamps; core primitives do not depend on game content.
const COMBAT_V6_BASE_PROJECTION_VERSIONS = {
  engineVersion: 'combat-v6',
  rulesetVersion: 'daoyou_rules_v1',
  contentVersion: 'empty_content_v1',
  projectionVersion: 'character_panel_v1',
};

const ruleset: Ruleset = {
  name: "phase-3-primitives",
  maxRounds: 10,
  formulas: {
    fluctuationMin: 1,
    fluctuationMax: 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
    critMultiplier: 2,
    furyAtkMultiplier: 1,
    defendPhysicalFactor: 0.5,
    physicalBase: (attack, defense) => Math.max(1, attack - defense),
    spellBase: (attack, defense, power) => Math.max(1, attack - defense + power),
    baseDamage: ({ source, target, coeff, power }) =>
      Math.max(1, (source.attrs.physicalAtk - target.attrs.physicalDef) * coeff + power),
    physicalHitChance: () => 1,
    sealHitChance: () => 1,
    fleeChance: () => 0,
  },
  hpZeroOutcome: () => HpZeroOutcome.Dead,
  decideCommand: ({ enemies }) =>
    enemies[0]
      ? { type: CommandType.Attack, target: enemies[0].id }
      : { type: CommandType.Defend },
}

function skill(overrides: Partial<SkillDef> = {}): SkillDef {
  return {
    id: "resource-strike",
    name: "资源打击",
    tags: [SkillTag.Physical],
    targeting: { side: TargetSide.Enemy, count: 1 },
    effects: [
      { type: EffectType.Strike, kind: 'physical', coeff: 1, defenseIgnore: 0.5 },
      { type: EffectType.ModifyResource, resourceId: "sword_intent", amount: 2 },
    ],
    ...overrides,
  }
}

function battleWith(skillDef = skill()) {
  return createBattle({
    seed: 1,
    versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
    ruleset,
    skills: [skillDef],
    units: [
      {
        id: "source",
        name: "source",
        side: 0,
        kind: "player",
        skills: [skillDef.id],
        resources: [{ id: "sword_intent", name: "剑意", current: 10, max: 11 }],
        attrs: { hp: 100, speed: 10, physicalAtk: 100, physicalDef: 0 },
      },
      {
        id: "target",
        name: "target",
        side: 1,
        kind: "npc",
        attrs: { hp: 200, speed: 1, physicalAtk: 1, physicalDef: 40 },
      },
    ],
  })
}

describe("combat-v6 phase 3 generic primitives", () => {
  it('stops a status reaction cycle and settles later independent applications after restore', () => {
    const reaction = skill({ tags: ['passive'], effects: [], hooks: [
      { on: 'onStatusResolved', aim: 'self', targetIsSelf: true, when: { resolvedStatusIds: ['first'] },
        effects: [{ type: 'applyStatus', statusId: 'second', duration: 2 }] },
      { on: 'onStatusResolved', aim: 'self', targetIsSelf: true, when: { resolvedStatusIds: ['second'] },
        effects: [{ type: 'applyStatus', statusId: 'first', duration: 2 }] },
    ] });
    const input: CreateBattleInput = {
      seed: 26, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset, skills: [reaction],
      statusDefs: ['first', 'second'].map(id => ({ id, kind: id, name: id })),
      units: [
        { id: 'a', side: 0, kind: 'player', name: '甲', passives: [reaction.id], attrs: { hp: 100 } },
        { id: 'b', side: 1, kind: 'npc', name: '乙', attrs: { hp: 100 } },
      ],
    };
    const battle = createBattle(input);
    const applications = () => battle.log().flatMap(event => event.type === 'statusApplied' ? [event.statusId] : []);
    battle.applyStatus('a', 'first', 3);
    expect(applications()).toEqual(['first', 'second', 'first']);
    const resumed = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    for (const session of [battle, resumed]) session.applyStatus('a', 'first', 3);
    expect(applications()).toEqual(['first', 'second', 'first', 'first', 'second', 'first']);
    expect(resumed.snapshot()).toEqual(battle.snapshot());
    expect(resumed.log()).toEqual(battle.log());
  });

  it('shares an effect budget across the main list, a branch and a passive response', () => {
    const budget = { oncePerRound: true, limitKey: 'shared' };
    const notice = (mechanicId: string): SkillDef['effects'][number] => ({
      type: 'emitMechanic', mechanicId, name: mechanicId, when: budget,
    });
    const active = skill({ effects: [
      { type: 'chooseEffects', choices: [{ effects: [notice('nested'), notice('duplicate')] }] },
      notice('direct'),
    ], hooks: [{ on: 'afterAction', sourceIsSelf: true, effects: [notice('hook')] }] });
    const battle = battleWith(active);
    for (let round = 0; round < 2; round++) {
      battle.submit('source', { type: 'skill', skillId: active.id, targets: ['target'] });
      battle.submit('target', { type: 'defend' });
      battle.lockAndResolve();
    }
    expect(battle.log().flatMap(event => event.type === 'mechanicTriggered' ? [event.mechanicId] : []))
      .toEqual(['nested', 'nested']);
  });

  it('reserves a passive trigger before a nested listener tries to use its budget', () => {
    const when = { oncePerRound: true, limitKey: 'shared' };
    const active = skill({ effects: [{ type: 'applyStatus', statusId: 'first', duration: 2, self: true }], hooks: [
      { on: 'onStatusResolved', targetIsSelf: true, aim: 'self', when: { ...when, resolvedStatusIds: ['first'] },
        effects: [{ type: 'applyStatus', statusId: 'second', duration: 2 }] },
      { on: 'onStatusResolved', targetIsSelf: true, aim: 'self', when: { ...when, resolvedStatusIds: ['second'] },
        effects: [{ type: 'applyStatus', statusId: 'third', duration: 2 }] },
    ] });
    const battle = createBattle({
      seed: 30, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset, skills: [active],
      statusDefs: ['first', 'second', 'third'].map(id => ({ id, kind: id, name: id })),
      units: [
        { id: 'a', side: 0, kind: 'player', name: '甲', skills: [active.id], attrs: { hp: 100 } },
        { id: 'b', side: 1, kind: 'npc', name: '乙', attrs: { hp: 100 } },
      ],
    });
    battle.applyStatus('a', 'first', 3);
    expect(statusesOf(battle.unit('a')).map(status => status.id)).toEqual(['first', 'second']);
  });

  it('bounds recursive resource overflow and exposes the result for effect conditions', () => {
    const gain = { type: 'modifyResource', resourceId: 'sword_intent', amount: 3 } as const;
    const active = skill({ effects: [gain] });
    const reaction = skill({ id: 'overflow', tags: ['passive'], effects: [], resourceGainReactions: [{
      resourceId: gain.resourceId, on: 'overflow', when: { expression: 'resourceOverflow > 0' },
      effects: [gain, { type: 'emitMechanic', mechanicId: 'overflow', name: '溢出', when: { expression: 'resourceOverflow > 0' } }],
    }] });
    const input: CreateBattleInput = {
      seed: 91, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset, skills: [active, reaction],
      units: [
        { id: 'a', side: 0, kind: 'player', name: '甲', skills: [active.id], passives: [reaction.id], attrs: { hp: 100 },
          resources: [{ id: gain.resourceId, name: '剑意', current: 1, max: 1 }] },
        { id: 'b', side: 1, kind: 'npc', name: '乙', attrs: { hp: 100 } },
      ],
    };
    const battle = createBattle(input);
    const play = (session: ReturnType<typeof createBattle>) => {
      session.submit('a', { type: 'skill', skillId: active.id, targets: ['b'] });
      session.submit('b', { type: 'defend' });
      session.lockAndResolve();
    };
    play(battle);
    const restored = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    play(battle);
    play(restored);
    expect(battle.log().filter(event => event.type === 'mechanicTriggered')).toHaveLength(2);
    expect(restored.snapshot()).toEqual(battle.snapshot());
    expect(restored.log()).toEqual(battle.log());
  });

  it('updates a changed stack count from the applied attribute snapshot after restoration', () => {
    const statusId = 'test.stacking';
    const reduce = skill({ tags: ['support'], targeting: { side: 'self' },
      effects: [{ type: 'modifyStatusStacks', statusId, stacks: 1 }] });
    const input: CreateBattleInput = {
      seed: 1, versions: COMBAT_V6_BASE_PROJECTION_VERSIONS, ruleset, skills: [reduce],
      statusDefs: [{ id: statusId, kind: statusId, name: '叠层', maxStacks: 5,
        attrMods: { physicalAtk: 10 }, attrModsPerStack: { physicalAtk: 'level' }, damageTakenPhysical: 0.8 }],
      units: [
        { id: 'a', side: 0, kind: 'player', name: '甲', level: 5, skills: [reduce.id], attrs: { hp: 100, speed: 10 } },
        { id: 'b', side: 1, kind: 'npc', name: '乙', attrs: { hp: 100 } },
      ],
    };
    const original = createBattle(input);
    original.applyStatus('a', statusId, 9);
    original.applyStatus('a', statusId, 9);
    const battle = restoreBattle(input, structuredClone(original.snapshot()), [...original.log()]);
    battle.unit('a').level = 30;
    battle.submit('a', { type: 'skill', skillId: reduce.id, targets: ['a'] });
    battle.submit('b', { type: 'defend' });
    battle.lockAndResolve();
    const status = statusesOf(battle.unit('a')).find(instance => instance.id === statusId);
    expect(status).toMatchObject({ stacks: 1, attrMods: { physicalAtk: 15 } });
    expect(status?.damageTakenPhysical).toBeCloseTo(0.8);
  });

  it('prechecks aggregated resource costs, falls back, and emits successful deductions', () => {
    const costly = skill({
      id: 'costly',
      resourceCosts: [
        { resourceId: 'sword_intent', amount: 3 },
        { resourceId: 'sword_intent', amount: 4 },
      ],
      effects: [{ type: EffectType.Strike, kind: 'physical', coeff: 2 }],
    });
    const failed = battleWith(costly);
    failed.unit('source').resources[0]!.current = 6;
    failed.submit('source', {
      type: CommandType.Skill,
      skillId: costly.id,
      targets: ['target'],
    });
    failed.submit('target', { type: CommandType.Defend });
    failed.lockAndResolve();
    expect(failed.log()).toContainEqual({
      type: EventType.ActionFailed,
      unitId: 'source',
      reason: 'resource-requirement:sword_intent',
    });
    expect(failed.unit('source').resources[0]?.current).toBe(6);

    const succeeded = battleWith(costly);
    succeeded.submit('source', {
      type: CommandType.Skill,
      skillId: costly.id,
      targets: ['target'],
    });
    succeeded.submit('target', { type: CommandType.Defend });
    succeeded.lockAndResolve();
    expect(succeeded.unit('source').resources[0]?.current).toBe(3);
    expect(succeeded.log()).toContainEqual({
      type: EventType.ResourceChanged,
      sourceId: 'source',
      unitId: 'source',
      resourceId: 'sword_intent',
      before: 10,
      after: 3,
    });
  });

  it('exposes actual hp loss and caps repeated gains within one action', () => {
    const capped = skill({
      id: 'capped',
      effects: [
        {
          type: EffectType.ModifyResource,
          resourceId: 'sword_intent',
          amount: 15,
          maxGainPerAction: 30,
        },
        {
          type: EffectType.ModifyResource,
          resourceId: 'sword_intent',
          amount: 15,
          maxGainPerAction: 30,
        },
        {
          type: EffectType.ModifyResource,
          resourceId: 'sword_intent',
          amount: 15,
          maxGainPerAction: 30,
        },
      ],
    });
    const battle = battleWith(capped);
    battle.unit('source').resources[0]!.current = 0;
    battle.unit('source').resources[0]!.max = 100;
    battle.submit('source', {
      type: CommandType.Skill,
      skillId: capped.id,
      targets: ['target'],
    });
    battle.submit('target', { type: CommandType.Defend });
    battle.lockAndResolve();
    expect(battle.unit('source').resources[0]?.current).toBe(30);

    const lethal = battleWith(
      skill({ effects: [{ type: EffectType.Strike, kind: 'physical', coeff: 10 }] }),
    );
    lethal.unit('target').attrs.hp = 30;
    lethal.unit('target').attrs.maxHp = 200;
    let hpDamage = -1;
    lethal.hooks.on(HookName.OnBeHit, (context) => {
      hpDamage = context.hpDamage ?? -1;
    });
    lethal.submit('source', {
      type: CommandType.Skill,
      skillId: 'resource-strike',
      targets: ['target'],
    });
    lethal.lockAndResolve();
    expect(hpDamage).toBe(30);
    expect(lethal.unit('target').hpDamageThisRound).toEqual({
      round: 1,
      amount: 30,
    });
    const snapshot = lethal.snapshot();
    snapshot.units.find((u) => u.id === 'target')!.hpDamageThisRound!.amount =
      1000;
    expect(lethal.unit('target').hpDamageThisRound!.amount).toBe(30);
  });

  it('uses resource thresholds and applies physical defense ignore before formulas', () => {
    const conditional = skill({
      effects: [
        {
          type: EffectType.Strike, kind: 'physical',
          coeff: 1,
          defenseIgnore: 0.5,
          when: { sourceResource: { id: 'sword_intent', min: 10 } },
        },
      ],
    });
    const battle = battleWith(conditional);
    battle.submit('source', {
      type: CommandType.Skill,
      skillId: conditional.id,
      targets: ['target'],
    });
    battle.submit('target', { type: CommandType.Protect, target: 'target' });
    battle.lockAndResolve();

    expect(battle.unit('target').attrs.hp).toBe(120);
  });

  it('passes the defeating source and skill to fatal and death hooks', () => {
    const lethal = skill({
      effects: [
        { type: EffectType.Strike, kind: 'physical', coeff: 10 },
        {
          type: EffectType.ModifyResource,
          resourceId: 'sword_intent',
          amount: 0,
          mode: 'set',
        },
      ],
    });
    const battle = battleWith(lethal);
    const seen: Array<{
      hook: string;
      source?: string;
      target?: string;
      skillId?: string;
    }> = [];
    battle.hooks.on(HookName.OnFatal, ({ source, target, skillId }) => {
      seen.push({
        hook: HookName.OnFatal,
        source: source?.id,
        target: target?.id,
        skillId,
      });
    });
    battle.hooks.on(HookName.OnDeath, ({ source, target, skillId }) => {
      seen.push({
        hook: HookName.OnDeath,
        source: source?.id,
        target: target?.id,
        skillId,
      });
    });
    battle.submit('source', {
      type: CommandType.Skill,
      skillId: lethal.id,
      targets: ['target'],
    });
    battle.lockAndResolve();

    expect(seen).toEqual([
      {
        hook: HookName.OnFatal,
        source: 'source',
        target: 'target',
        skillId: lethal.id,
      },
      {
        hook: HookName.OnDeath,
        source: 'source',
        target: 'target',
        skillId: lethal.id,
      },
    ]);
    expect(battle.unit('source').resources[0]?.current).toBe(0);
  });
})
