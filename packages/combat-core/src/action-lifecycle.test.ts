import { readMemory, snapshotUnitMemory } from './memory.js';
import { barriersOf, placeBarrierInstance, statusesOf } from './effect-instances.js';
import { describe, expect, it } from 'vitest';
import {
  CommandType, DamageKind, DamageOrigin, EffectType, HookName,
  HpZeroOutcome, SkillTag, StatusCategory, StatusTick, TargetMode, TargetSide, TickKind,
} from './enums.js';
import { evalExpr } from './expr.js';
import { prepareBattleDefinition } from './definitions.js';
import { createBattle, restoreBattle } from './session.js';
import type { CreateBattleInput, Ruleset, SkillDef } from './types.js';

const ruleset: Ruleset = {
  name: 'action-lifecycle',
  maxRounds: 20,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1,
    physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    baseDamage: ({ kind, source, coeff, power }) =>
      kind === DamageKind.Fixed ? power : source.attrs.physicalAtk * coeff + power,
    normalAttackHitChance: () => 1,
    sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: () => HpZeroOutcome.Dead,
  decideCommand: () => ({ type: CommandType.Defend }),
};

function active(id: string, effects: SkillDef['effects']): SkillDef {
  return { id, name: id, tags: [SkillTag.Physical], targeting: { side: TargetSide.Enemy, count: 1 }, effects };
}

function input(skills: SkillDef[] = []): CreateBattleInput {
  return {
    seed: 17,
    versions: { engineVersion: 'combat-v6', rulesetVersion: 'test', contentVersion: 'test', projectionVersion: 'test' },
    ruleset,
    skills,
    statusDefs: [{ id: 'stun', name: 'stun', kind: 'stun', category: StatusCategory.Control, sealScope: 'all', isSeal: true },
      { id: 'rest', name: '休息', kind: 'rest', selfRestriction: 'rest', dispellable: false, immuneToSeal: true }],
    units: [
      { id: 'a', name: 'a', side: 0, kind: 'player', skills: skills.filter(s => !s.tags.includes(SkillTag.Passive)).map(s => s.id),
        passives: skills.filter(s => s.tags.includes(SkillTag.Passive)).map(s => s.id),
        attrs: { hp: 1000, maxHp: 1000, mp: 100, speed: 20, physicalAtk: 100, physicalDef: 0 } },
      { id: 'b', name: 'b', side: 1, kind: 'player', attrs: { hp: 1000, maxHp: 1000, mp: 100, speed: 1, physicalAtk: 1, physicalDef: 0 } },
    ],
  };
}

describe('generic action lifecycle and damage facts', () => {
  it('rolls once for a normal attack even when a kill repeats its segment on another target', () => {
    const setup = input();
    setup.units[1].attrs!.hp = 1;
    setup.units.push({ id: 'c', name: 'c', side: 1, kind: 'npc', attrs: { hp: 500, maxHp: 500 } });
    setup.statusDefs!.push({ id: 'follow', name: 'follow', kind: 'follow', category: StatusCategory.Buff, physicalKillFollowUp: 0.5 });
    let rolls = 0;
    setup.ruleset = { ...ruleset, formulas: { ...ruleset.formulas, normalAttackHitChance: () => ++rolls === 1 ? 1 : 0 } };
    const battle = createBattle(setup);
    battle.applyStatus('a', 'follow', 3);
    battle.submit('a', { type: CommandType.Attack, target: 'b' });
    battle.lockAndResolve();
    expect(rolls).toBe(1);
    expect(battle.unit('c').attrs.hp).toBe(450);
  });

  it('keeps typed memory in its declared scope and expires it across a restored round', () => {
    const skill = active('remember', [
      { type: EffectType.ModifyFact, key: 'opened', scope: 'action', lifetime: 'action', valueType: 'flag', value: 1 },
      { type: EffectType.ModifyFact, key: 'flash', lifetime: 1, valueType: 'flag', value: 'actionFact.opened' },
      { type: EffectType.ModifyFact, key: 'mark', scope: 'targetFromSource', lifetime: 2, valueType: 'integer', value: 2 },
      { type: EffectType.ModifyFact, key: 'seen', lifetime: 'battle', valueType: 'flag', value: 'actionFact.opened' },
    ]);
    const setup = input([skill]);
    let battle = createBattle(setup);
    battle.submit('a', { type: CommandType.Skill, skillId: skill.id, targets: ['b'] });
    let captured = false;
    battle.lockAndResolve(checkpoint => {
      const actor = checkpoint.units[0];
      if (readMemory(actor, 'seen') !== 1) return;
      captured = true;
      expect(actor.memory?.unit?.flash).toEqual({ value: true, expiresAfterRound: 1 });
      expect(readMemory(actor, 'opened')).toBeUndefined();
    });
    expect(captured).toBe(true);
    expect(readMemory(battle.unit('a'), 'flash')).toBeUndefined();
    expect(readMemory(battle.unit('b'), 'mark', 'a')).toBe(2);
    expect(readMemory(battle.unit('b'), 'mark', 'b')).toBeUndefined();

    battle = restoreBattle(setup, JSON.parse(JSON.stringify(battle.snapshot())), [...battle.log()]);
    battle.submit('a', { type: CommandType.Defend });
    battle.lockAndResolve();
    expect(readMemory(battle.unit('b'), 'mark', 'a')).toBeUndefined();
    expect(readMemory(battle.unit('a'), 'seen')).toBe(1);
  });

  it('preserves resource eligibility priority and the separate fallback rule for an unaffordable cost', () => {
    for (const requiresResource of [true, false]) {
      const strike = active('resource-strike', [{ type: EffectType.Strike, kind: 'fixed', power: 40 }]);
      strike.failWithoutFallback = true;
      strike.costMp = 101;
      strike.resourceCosts = [{ resourceId: 'payment', amount: 1 }];
      if (requiresResource) strike.resourceRequirements = [{ resourceId: 'eligibility', min: 1 }];

      const battle = createBattle(input([strike]));
      const payment = 'resource-requirement:payment';
      const eligibility = 'resource-requirement:eligibility';
      expect(battle.queryCommands('a').skills[0].executionReasons).toEqual(
        [...(requiresResource ? [eligibility] : []), payment, 'insufficient-mp'],
      );
      battle.submit('a', { type: CommandType.Skill, skillId: strike.id, targets: ['b'] });
      battle.lockAndResolve();
      expect(battle.log().filter(event => event.type === 'actionFailed').map(event => event.reason)).toEqual(
        [requiresResource ? eligibility : payment],
      );
      expect(battle.log().some(event =>
        event.type === 'actionStart' && event.unitId === 'a' && event.command.type === 'attack',
      )).toBe(requiresResource);
    }
  });

  it('spends the same target limit across a cast, its selected children, and an action reaction', () => {
    const when = { oncePerRoundTarget: true, limitKey: 'shared' };
    const targeting = { side: TargetSide.Enemy };
    const skill = active('place-marks', [
      { type: EffectType.ModifyFact, key: 'cast', value: 1, affectTarget: true, when, targeting },
      { type: EffectType.WithTargets, perTarget: true, effects: [
        { type: EffectType.ModifyFact, key: 'child', value: 1, affectTarget: true, when },
      ] },
    ]);
    skill.targeting.count = 2;
    skill.hooks = [{ on: HookName.AfterAction, sourceIsSelf: true,
      targeting: { ...targeting, mode: TargetMode.All }, effects: [
        { type: EffectType.ModifyFact, key: 'reaction', value: 1, affectTarget: true, when },
      ],
    }];
    const setup = input([skill]);
    setup.units.push(...['c', 'd'].map(id => ({ ...setup.units[1], id })));
    const battle = createBattle(setup);
    battle.submit('a', { type: CommandType.Skill, skillId: skill.id, targets: ['b', 'c'] });
    const restored = restoreBattle(setup, JSON.parse(JSON.stringify(battle.snapshot())), battle.log());
    for (const session of [battle, restored]) session.lockAndResolve();
    expect(['b', 'c', 'd'].map(id => snapshotUnitMemory(battle.unit(id)))).toEqual([{ cast: 1 }, { child: 1 }, { reaction: 1 }]);
    expect(restored.log()).toEqual(battle.log());
    expect(restored.snapshot()).toEqual(battle.snapshot());
  });

  it('isolates admitted definitions, policy reads, and round checkpoints from external writes', () => {
    const base = active('strike', [{ type: EffectType.Strike, kind: 'fixed', power: 40 }]);
    const override = active('strike', [
      { type: EffectType.Strike, kind: 'fixed', power: 60 },
      { type: EffectType.ApplyStatus, statusId: 'stun', duration: 2 },
    ]);
    const setup = input([base]);
    setup.units[0].skillOverrides = [override];
    setup.units[1].skills = [base.id];
    setup.ruleset = { ...setup.ruleset, reselectCommand(view) {
      // A strategy can derive its own view and return a different command.
      view.state.units[1].attrs.hp = 1;
      return { type: CommandType.Skill, skillId: 'strike', targets: ['b'] };
    } };
    const battle = createBattle(setup);
    base.effects.length = 0;
    override.effects.length = 0;
    setup.statusDefs![0].sealScope = undefined;
    battle.submit('a', { type: CommandType.Defend, reselectPolicy: 'test' });
    battle.submit('b', { type: CommandType.Skill, skillId: base.id, targets: ['a'] });
    const checkpoint = battle.snapshot();
    const restored = restoreBattle({
      ...setup, skills: [active('strike', [{ type: EffectType.Strike, kind: 'fixed', power: 40 }])],
      statusDefs: input().statusDefs,
    }, JSON.parse(JSON.stringify(checkpoint)), battle.log());
    checkpoint.units[0].skillOverrides.strike = base;
    for (const session of [battle, restored]) session.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(940);
    expect(battle.unit('a').attrs.hp).toBe(1000);
    expect(restored.log()).toEqual(battle.log());
    expect(JSON.parse(JSON.stringify(restored.snapshot()))).toEqual(JSON.parse(JSON.stringify(battle.snapshot())));
  });

  it('shares a prepared definition across battles while leaving the author input independent', () => {
    const author = active('strike', [{ type: EffectType.Strike, kind: 'fixed', power: 40 }]);
    const prepared = prepareBattleDefinition(author);
    expect(prepareBattleDefinition(prepared)).toBe(prepared);
    expect(Object.isFrozen(prepared.effects[0])).toBe(true);
    author.effects.length = 0;
    const setup = input([prepared]);
    for (const battle of [createBattle(setup), createBattle(setup)]) {
      battle.submit('a', { type: CommandType.Skill, skillId: prepared.id, targets: ['b'] });
      battle.lockAndResolve();
      expect(battle.unit('b').attrs.hp).toBe(960);
    }
  });

  it('closes one action window for each command and only fires AfterDefend on completed defense', () => {
    for (const mode of [
      'defend',
      'rest',
      'control',
      'no-command',
      'cancelled',
    ] as const) {
      const battle = createBattle(input());
      const windows: string[] = [];
      let defenses = 0;
      battle.hooks.on(HookName.BeforeActionWindow, (h) => {
        if (h.source?.id === 'a') windows.push('before');
      });
      battle.hooks.on(HookName.AfterActionWindow, (h) => {
        if (h.source?.id === 'a') windows.push('after');
      });
      battle.hooks.on(HookName.AfterDefend, (h) => {
        if (h.source?.id === 'a') defenses += 1;
      });
      if (mode === 'rest') battle.applyStatus('a', 'rest', 1);
      if (mode === 'control') battle.applyStatus('a', 'stun', 2, 'b');
      if (mode === 'no-command' || mode === 'cancelled')
        battle.hooks.on(HookName.BeforeAction, (h) => {
          if (h.source?.id !== 'a') return;
          if (mode === 'no-command') h.source.command = undefined;
          else h.cancelled = true;
        });
      battle.submit('a', { type: CommandType.Defend });
      battle.lockAndResolve();
      expect(windows).toEqual(['before', 'after']);
      expect(defenses).toBe(mode === 'defend' || mode === 'rest' ? 1 : 0);
    }
  });

  it('counts full rounds across restore, summon and recall, blocking new seals through round end', () => {
    const setup = input([active('strike', [{ type: 'strike', kind: 'fixed', power: 10 }])]);
    setup.ruleset = { ...ruleset, deferredPlayerCommands: true };
    setup.units.push({ id: 'pet', name: 'pet', kind: 'pet', side: 0, ownerId: 'a', benched: true, attrs: { hp: 100 } });
    const battle = createBattle(setup);
    battle.applyStatus('a', 'rest', 2);
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a'))[0].remainingRounds).toBe(2);
    const resumed = restoreBattle(setup, JSON.parse(JSON.stringify(battle.snapshot())), battle.log());
    for (const session of [battle, resumed]) {
      for (const mode of ['preselect', 'current'] as const) {
        expect(session.queryCommands('a', mode)).toMatchObject({
          canDefend: true, canFlee: false, attackTargetIds: [], protectTargetIds: [],
          summonablePets: [{ id: 'pet' }], skills: [{ preselectionReasons: ['rest'] }],
        });
      }
      session.submit('a', { type: 'summon', petId: 'pet' });
      session.lockAndResolve();
      expect(session.queryCommands('a').canRecall).toBe(true);
      expect(statusesOf(session.unit('a'))[0].remainingRounds).toBe(1);
      session.submit('a', { type: 'recall' });
      session.hooks.on(HookName.OnRoundEnd, () => session.applyStatus('a', 'stun', 2, 'b'));
      session.lockAndResolve();
      expect(session.unit('pet').flags.benched).toBe(true);
      expect(statusesOf(session.unit('a'))).toEqual([]);
      expect(readMemory(session.unit('a'), 'lastRestRound')).toBe(3);
      expect(session.queryCommands('a').attackTargetIds).toEqual(['b']);
      session.applyStatus('a', 'stun', 2, 'b');
      expect(session.queryCommands('a').canDefend).toBe(false);
    }
    expect(resumed.log()).toEqual(battle.log());
    expect(resumed.snapshot()).toEqual(battle.snapshot());
  });

  it('resists dispels and guaranteed seals without blocking unrelated debuffs', () => {
    const setup = input([active('control', [
      { type: 'changeStatuses', selection: { match: { kinds: ['rest'] }, order: 'category' } },
      { type: 'applyStatus', statusId: 'stun', duration: 1, hit: 'seal', forceSeal: 1 },
      { type: 'applyStatus', statusId: 'stun', duration: 1, delivery: 'attached' },
      { type: 'applyStatus', statusId: 'slow', duration: 2 },
    ])]);
    setup.statusDefs!.push({ id: 'slow', kind: 'slow', name: 'slow', category: 'debuff', speedMod: -2 });
    const battle = createBattle(setup);
    battle.applyStatus('b', 'rest', 1);
    battle.submit('a', { type: 'skill', skillId: 'control', targets: ['b'] });
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('b')).map(s => s.id)).toEqual(['rest', 'slow']);
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'miss', targetId: 'b', kind: 'seal' }));
  });

  it('keeps counting down through an existing full seal and a failed summon', () => {
    const setup = input();
    setup.statusDefs![0].consumeOnSkippedAction = true;
    const battle = createBattle(setup);
    battle.lockAndResolve();
    battle.applyStatus('a', 'stun', 2, 'b');
    battle.applyStatus('a', 'rest', 1);
    battle.submit('a', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.log()).toContainEqual({ type: 'actionSkip', unitId: 'a', reason: 'seal-all' });
    expect(statusesOf(battle.unit('a')).map(s => s.id)).toEqual(['rest']);
    battle.submit('a', { type: 'summon', petId: 'missing' });
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a'))).toEqual([]);
  });

  it('sums native main-target actual HP loss without shield, percentage, derived or secondary damage', () => {
    const strike = active('mixed', [
      { type: EffectType.Strike, kind: 'fixed', power: 100 },
      { type: EffectType.Strike, kind: 'fixed', power: 100, percentageDamage: true },
      { type: EffectType.Strike, kind: 'fixed', power: 100, origin: DamageOrigin.HookDerived },
      { type: EffectType.Strike, kind: 'physical', hits: 3 },
    ]);
    strike.targeting.count = 2;
    const setup = input([strike]);
    setup.units.push({ id: 'c', name: 'c', side: 1, kind: 'player', attrs: { hp: 1000, speed: 1, physicalAtk: 1, physicalDef: 0 } });
    const battle = createBattle(setup);
    placeBarrierInstance(battle.unit('b'), { id: 'shield', kind: 'shield', name: 'shield', current: 50, remainingRounds: 3, appliedRound: 1 });
    const flags: boolean[] = [];
    let total = 0;
    battle.hooks.on(HookName.AfterHit, h => { if (h.source?.id === 'a') flags.push(Boolean(h.percentageDamage)); });
    battle.hooks.on(HookName.AfterAction, h => { if (h.source?.id === 'a') total = h.hpDamage ?? 0; });
    battle.submit('a', { type: CommandType.Skill, skillId: strike.id, targets: ['b', 'c'] });
    battle.lockAndResolve();
    expect(total).toBe(350);
    expect(flags.filter(Boolean)).toHaveLength(2);
    expect(battle.unit('b').attrs.hp).toBe(450);

    const lethal = createBattle(input([active('triple', [{ type: EffectType.Strike, kind: 'physical', hits: 3 }])]));
    lethal.unit('b').attrs.hp = 70;
    lethal.hooks.on(HookName.AfterAction, h => { if (h.source?.id === 'a') total = h.hpDamage ?? 0; });
    lethal.submit('a', { type: CommandType.Skill, skillId: 'triple', targets: ['b'] });
    lethal.lockAndResolve();
    expect(total).toBe(70);
  });

  it('freezes repeated incoming skill and focus memory across all segments, preserving forced rest', () => {
    const triple = active('triple', [{ type: EffectType.Strike, kind: 'physical', hits: 3 }]);
    const focus: SkillDef = { id: 'focus', name: 'focus', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks: [
      { on: HookName.OnHitCalc, sourceIsSelf: true, when: { sameAttackTarget: true, previousAttackKind: DamageKind.Physical }, effects: [{ type: EffectType.ModifyStrike, factor: 2 }] },
    ] };
    const recognize: SkillDef = { ...focus, id: 'recognize', hooks: [
      { on: HookName.OnHitCalc, targetIsSelf: true, when: { repeatedIncomingSkill: true }, effects: [{ type: EffectType.ModifyStrike, factor: 0.25 }] },
    ] };
    triple.resolutionEffects = [{ type: 'applyStatus', statusId: 'rest', duration: 1, self: true }];
    const setup = input([triple, focus, recognize]);
    setup.units[0]!.passives = ['focus'];
    setup.units[1]!.passives = ['recognize'];
    const battle = createBattle(setup);
    battle.submit('a', { type: CommandType.Skill, skillId: 'triple', targets: ['b'] });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(700);
    battle.submit('a', { type: CommandType.Attack, target: 'b' });
    battle.lockAndResolve();
    battle.submit('a', { type: CommandType.Skill, skillId: 'triple', targets: ['b'] });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(550);
    const snapshot = battle.snapshot();
    const restored = restoreBattle(setup, snapshot, [...battle.log()]);
    expect(restored.snapshot()).toEqual(snapshot);
    snapshot.units[0]!.actionHistory!.lastAttackTargetId = 'changed';
    expect(battle.unit('a').actionHistory!.lastAttackTargetId).toBe('b');
    battle.submit('a', { type: CommandType.Defend });
    battle.lockAndResolve();
    expect(battle.unit('a').actionHistory!.lastAttackTargetId).toBeUndefined();
  });

  it('modifies capped natural HP DOT once, preserving shield bypass and MP tick values', () => {
    const damage: SkillDef = { id: 'dot-power', name: 'dot-power', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks: [
      { on: HookName.OnDotCalc, sourceIsSelf: true, when: { dotStatusIds: ['poison'] }, effects: [{ type: EffectType.ModifyStrike, factor: 2 }] },
    ] };
    const resist: SkillDef = { ...damage, id: 'dot-resist', hooks: [
      { on: HookName.OnDotCalc, targetIsSelf: true, effects: [{ type: EffectType.ModifyStrike, factor: 0.75 }] },
    ] };
    const setup = input([damage, resist]);
    setup.units[0]!.passives = ['dot-power'];
    setup.units[1]!.passives = ['dot-resist'];
    setup.statusDefs!.push({ id: 'poison', name: 'poison', kind: 'poison', category: StatusCategory.Dot, ticks: StatusTick.RoundEnd, onTick: { type: TickKind.Dot, ratioOfMaxHp: 0.1, hpCap: 40, ratioOfMaxMp: 0.1 } });
    const battle = createBattle(setup);
    placeBarrierInstance(battle.unit('b'), { id: 'shield', kind: 'shield', name: 'shield', current: 500, remainingRounds: 3, appliedRound: 1 });
    battle.applyStatus('b', 'poison', 2, 'a');
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(940);
    expect(battle.unit('b').attrs.mp).toBe(90);
    expect(barriersOf(battle.unit('b'))[0]!.current).toBe(500);
  });

  it('records HP costs and self-loss even when later recovery restores full HP', () => {
    const selfCost = active('self-cost', [
      { type: EffectType.LoseHp, power: 20, targeting: { side: TargetSide.Self } },
      { type: EffectType.RestoreHp, power: 1000, targeting: { side: TargetSide.Self } },
    ]);
    selfCost.costHp = 30;
    const battle = createBattle(input([selfCost]));
    let loss = 0;
    let damage = 0;
    battle.hooks.on(HookName.OnRoundEnd, () => {
      const env = { state: battle.state, source: battle.unit('a'), skillLevel: 1, targets: 1 };
      loss = evalExpr('roundHpLoss', env);
      damage = evalExpr('roundHpDamage', env);
    });
    battle.submit('a', { type: CommandType.Skill, skillId: selfCost.id, targets: ['b'] });
    battle.lockAndResolve();
    expect(battle.unit('a').attrs.hp).toBe(1000);
    expect(loss).toBe(50);
    expect(damage).toBe(20);
  });

  it('excludes invoked child skills from root-only hooks while allowing ordinary direct casts', () => {
    const strike = active('strike', [{ type: EffectType.Strike, kind: 'physical' }]);
    const invoke = active('invoke', [{ type: EffectType.InvokeAttackSkills }]);
    invoke.tags = [SkillTag.Art];
    const direct: SkillDef = { id: 'direct', name: 'direct', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks: [
      { on: HookName.OnHitCalc, sourceIsSelf: true, when: { rootActionOnly: true }, effects: [{ type: EffectType.ModifyStrike, factor: 2 }] },
    ] };
    const battle = createBattle(input([strike, invoke, direct]));
    battle.submit('a', { type: CommandType.Skill, skillId: 'invoke', targets: ['b'] });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(900);
    battle.submit('a', { type: CommandType.Skill, skillId: 'strike', targets: ['b'] });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(700);
  });

  it('filters removable status classes without treating rule statuses or locked numeric states as ordinary debuffs', () => {
    const cleanse = active('cleanse-numeric', [{ type: EffectType.ChangeStatuses, guard: 'group', fallbackSelf: true,
      selection: { match: { dispelClasses: ['numeric'], dispellable: true }, order: 'category', maxCount: 1 },
      change: { operation: 'remove', matchReplacement: true } }]);
    cleanse.targeting.side = TargetSide.Self;
    const observe: SkillDef = { id: 'observe', name: 'observe', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks: [
      { on: HookName.BeforeAction, sourceIsSelf: true, when: { sourceStatusDispelClasses: ['numeric'] }, effects: [{ type: EffectType.ModifyFact, key: 'numeric', value: 1 }] },
      { on: HookName.OnHitCalc, sourceIsSelf: true, when: { targetStatusDispelClasses: ['numeric'] }, effects: [{ type: EffectType.ModifyStrike, factor: 2 }] },
    ] };
    const setup = input([cleanse, observe]);
    setup.statusDefs!.push(
      { id: 'numeric', name: 'numeric', kind: 'numeric', category: StatusCategory.Debuff, dispelClass: 'numeric' },
      { id: 'rule', name: 'rule', kind: 'rule', category: StatusCategory.Debuff },
      { id: 'locked-numeric', name: 'locked-numeric', kind: 'locked-numeric', category: StatusCategory.Debuff, dispelClass: 'numeric', dispellable: false },
    );
    const battle = createBattle(setup);
    for (const statusId of ['numeric', 'rule', 'locked-numeric']) battle.applyStatus('a', statusId, 3);
    battle.applyStatus('b', 'locked-numeric', 3);
    battle.submit('a', { type: CommandType.Skill, skillId: cleanse.id, targets: ['a'] });
    battle.lockAndResolve();
    expect(readMemory(battle.unit('a'), 'numeric')).toBe(1);
    expect(statusesOf(battle.unit('a')).map(s => s.id)).toEqual(['rule', 'locked-numeric']);
    battle.submit('a', { type: CommandType.Attack, target: 'b' });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(900);
  });

  it.each([
    [undefined, ['guard', 'roll.buff', 'buff', 'linked', 'roll.linked']],
    [true, ['roll.buff', 'buff', 'linked', 'guard']],
  ])('settles grouped dispel with the configured checks %s', (resolvePerTarget, expected) => {
    const dispel = active('dispel', [{
      type: EffectType.ChangeStatuses, fallbackSelf: true, guard: resolvePerTarget ? 'target' : 'group',
      selection: { match: { categories: [StatusCategory.Buff], dispellable: true }, order: 'category' },
      change: { operation: 'remove', chance: 1, matchReplacement: resolvePerTarget ? undefined : true },
      afterStatusGroup: [{ type: EffectType.ModifyFact, key: 'dispelledDirectly', value: 'changedStatusCount' }],
    }]);
    dispel.targeting = { side: TargetSide.Enemy, mode: 'all' };
    const setup = input([dispel]);
    setup.units.push({ ...setup.units[1], id: 'c' });
    setup.statusDefs!.push(
      { id: 'buff', kind: 'buff', name: 'buff', category: StatusCategory.Buff, removeLinkedStatuses: ['linked'] },
      { id: 'linked', kind: 'linked', name: 'linked', category: StatusCategory.Buff },
      { id: 'guard', kind: 'guard', name: 'guard', category: StatusCategory.Buff, interceptHostileAction: true },
    );
    const battle = createBattle(setup);
    battle.applyStatus('b', 'buff', 3);
    battle.applyStatus('b', 'linked', 3);
    battle.applyStatus('c', 'guard', 3);
    const resumed = restoreBattle(setup, JSON.parse(JSON.stringify(battle.snapshot())), battle.log());
    for (const session of [battle, resumed]) {
      session.submit('a', { type: CommandType.Skill, skillId: dispel.id, targets: ['b'] });
      session.lockAndResolve();
    }
    expect(battle.log().flatMap(event => {
      if (event.type === 'mechanicTriggered') return [event.mechanicId];
      if (event.type === 'statusRemoved') return [event.statusId];
      if (event.type === 'chanceResolved') return ['roll.' + event.branchId.split('.').at(-1)];
      return [];
    })).toEqual(expected);
    expect(statusesOf(battle.unit('b'))).toHaveLength(0);
    expect(statusesOf(battle.unit('c')).map(status => status.id)).toEqual(['guard']);
    expect(readMemory(battle.unit('a'), 'dispelledDirectly')).toBe(1);
    expect(resumed.log()).toEqual(battle.log());
    expect(JSON.parse(JSON.stringify(resumed.snapshot()))).toEqual(JSON.parse(JSON.stringify(battle.snapshot())));
  });
});
