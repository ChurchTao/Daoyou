import { readMemory } from './memory.js';
import { barrierRounds, barrierStatusOf, barriersOf, placeBarrierInstance, statusesOf } from './effect-instances.js';
import { describe, expect, it } from 'vitest';
import type { BattleContext } from './context.js';
import { recoverHp, resolveStrike } from './damage.js';
import {
  CommandType, DamageKind, DamageOrigin, EffectType, EventType, HookAim, HookName,
  HpZeroOutcome, SkillTag, StatusCategory, StatusTick, TargetMode, TargetSide, TickKind,
} from './enums.js';
import { evalExpr } from './expr.js';
import { changeResource } from './resources.js';
import { SeededRng } from './rng.js';
import { createBattle, restoreBattle } from './session.js';
import { statusCandidates } from './status-selection.js';
import type { BattleEvent, CreateBattleInput, Ruleset, SkillDef, StatusDef } from './types.js';

const rules: Ruleset = {
  name: 'status-source-and-mp-shield', maxRounds: 20,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    baseDamage: ({ power }) => power,
    normalAttackHitChance: () => 1,
    sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: () => HpZeroOutcome.Downed,
  decideCommand: () => ({ type: CommandType.Defend }),
};

function skill(id: string, effects: SkillDef['effects']): SkillDef {
  return { id, name: id, tags: [SkillTag.Spell], targeting: { side: TargetSide.Enemy, count: 1 }, effects };
}

function config(skills: SkillDef[] = [], statusDefs: StatusDef[] = []): CreateBattleInput {
  return {
    seed: 17, ruleset: rules, skills, statusDefs,
    versions: { engineVersion: 'combat-v6', rulesetVersion: 'daoyou_rules_v1', contentVersion: 'empty_content_v1', projectionVersion: 'character_panel_v1' },
    units: ['a', 'b', 'target', 'ally'].map((id, index) => ({
      id, name: id, side: index < 2 ? 0 : 1, kind: 'player', level: 100,
      skills: skills.filter(s => !s.tags.includes(SkillTag.Passive)).map(s => s.id),
      skillLevels: Object.fromEntries(skills.map(s => [s.id, index === 0 ? 50 : 80])),
      attrs: { hp: 1000, maxHp: 1000, mp: 300, maxMp: 300, speed: 40 - index, physicalAtk: 100, physicalDef: 0 },
    })),
  };
}

function cast(battle: ReturnType<typeof createBattle>, id: string, actor = 'a', target = 'target') {
  battle.submit(actor, { type: CommandType.Skill, skillId: id, targets: [target] });
  battle.lockAndResolve();
}

describe('shared recovery and resource settlement', () => {
  function fixture() {
    const input = config();
    const battle = createBattle(input);
    const events: BattleEvent[] = [];
    const ctx: BattleContext = {
      state: battle.state, skills: new Map(), statusDefs: new Map(),
      rules: { ...rules, hpRecoveryMultiplier: () => 0.5 },
      hooks: battle.hooks, rng: new SeededRng(input.seed),
      emit: event => events.push(event),
      applyHpZero: () => false, checkEnd: () => {}, invokeAttackSkills: () => {},
    };
    return { ctx, events, source: battle.unit('a'), target: battle.unit('target') };
  }

  it('settles heal, exact restoration and revival through the same HP write with distinct hooks', () => {
    const { ctx, events, source, target } = fixture();
    const afterHeal: number[] = [];
    ctx.hooks.on(HookName.AfterHeal, ({ heal }) => afterHeal.push(heal ?? 0));
    source.attrs.healPower = 100;
    target.attrs.hp = 400;
    target.wound = 100;
    const control = { id: 'control', kind: 'control', name: 'control', current: 30, remainingRounds: 3, appliedRound: 1, absorbsHealing: true };
    placeBarrierInstance(target, control);
    expect(recoverHp(ctx, source, target, 140, { mode: 'heal' }))
      .toEqual({ accepted: true, restored: 40, netHpGain: 40, revived: false });

    placeBarrierInstance(target, { ...control, current: 15 });
    expect(recoverHp(ctx, source, target, 40, { mode: 'restore' }).restored).toBe(20);
    expect(barriersOf(target)[0]?.current).toBe(15);

    target.attrs.hp = 0;
    target.flags.downed = true;
    expect(recoverHp(ctx, source, target, 70, { mode: 'revive' }).revived).toBe(true);
    expect(target.flags.downed).toBe(false);
    expect(target.attrs.hp).toBe(35);
    expect(afterHeal).toEqual([40, 20]);
    expect(events.map(event => event.type)).toEqual([
      EventType.BarrierChanged, EventType.Heal, EventType.Heal, EventType.UnitRevived, EventType.Heal,
    ]);
  });

  it('distinguishes mana pay, drain and recovery from HP cost and scalar overflow', () => {
    const { ctx, events, source, target } = fixture();
    target.attrs.mp = 35;
    target.attrs.maxMp = 40;
    target.attrs.hp = 2;
    expect(changeResource(ctx, source, target, { kind: 'mp', operation: 'drain', amount: 10.9 }).after).toBe(25);
    expect(changeResource(ctx, source, target, { kind: 'mp', operation: 'restore', amount: 30 }))
      .toEqual({ before: 25, after: 40, overflow: 15, reachedMax: true });
    changeResource(ctx, target, target, { kind: 'mp', operation: 'pay', amount: 0 });
    changeResource(ctx, target, target, { kind: 'mp', operation: 'pay', amount: 5 });
    expect(changeResource(ctx, target, target, { kind: 'hp', operation: 'pay', amount: 9 }).after).toBe(1);
    expect(target.hpLossThisRound?.amount).toBe(1);
    const resource = { id: 'example', name: 'Example', current: 0, max: 4 };
    expect(changeResource(ctx, source, target, { kind: 'scalar', resource, operation: 'add', amount: 5 }))
      .toEqual({ before: 0, after: 4, overflow: 1, reachedMax: true });
    expect(events.map(event => event.type)).toEqual([
      EventType.MpDamage, EventType.MpRestore, EventType.MpCost, EventType.HpCost, EventType.ResourceChanged,
    ]);
  });
});

describe('source-bound status lifecycle', () => {
  const dot: StatusDef = {
    id: 'dot', name: 'dot', kind: 'owned_dot', category: StatusCategory.Dot,
    sourceBound: true, maxStacks: 3, ticks: StatusTick.RoundEnd,
    onTick: { type: TickKind.Dot, ratioOfMaxHp: 1, hpCap: '10*ownedTargetStatusStacks.owned_dot' },
  };

  it('倒地保留普通状态并继续计时，持续伤害只在复活后结算', () => {
    const hit = skill('hit', [{ type: 'strike', kind: 'fixed', power: 2000 }]);
    const revive: SkillDef = { ...skill('revive', [{ type: 'revive', hp: 500 }]), targeting: { side: 'ally', includeDowned: true } };
    const battle = createBattle(config([hit, revive], [dot,
      { id: 'buff', name: '增益', kind: 'buff', category: 'buff', expireSameRound: true },
      { id: 'seal', name: '封印', kind: 'seal', category: 'control', isSeal: true },
      { id: 'lost', name: '倒地清除', kind: 'lost', defeatPolicy: 'removeOnDowned' },
    ]));
    const target = battle.unit('target');
    battle.applyStatus('target', 'buff', 2);
    battle.applyStatus('target', 'seal', 4, 'a');
    battle.applyStatus('target', 'lost', 4);
    battle.applyStatus('target', dot.id, 4, 'b');
    let ticks = 0;
    battle.hooks.on(HookName.OnDotCalc, () => { ticks++; });
    cast(battle, 'hit');
    expect(target.flags.downed).toBe(true);
    expect(statusesOf(target).map(s => s.id)).toEqual(['buff', 'seal', 'dot']);
    battle.lockAndResolve();
    expect(ticks).toBe(0);
    expect(statusesOf(target).map(s => [s.id, s.remainingRounds])).toEqual([['seal', 3], ['dot', 2]]);
    cast(battle, 'revive', 'ally');
    expect(target.attrs.hp).toBe(490);
    expect(ticks).toBe(1);
    expect(statusesOf(target).find(s => s.id === dot.id)).toMatchObject({ sourceId: 'b', remainingRounds: 1 });
  });

  it('持续伤害击倒时清除独立护盾，附属护盾随增益一起到期', () => {
    const battle = createBattle(config([], [dot, { id: 'ward', name: '守护', kind: 'ward', category: 'buff' }]));
    const target = battle.unit('target');
    target.attrs.hp = 1;
    battle.applyStatus('target', 'ward', 1, 'a');
    const shield = { id: 'shield', name: '护盾', kind: 'shield', sourceId: 'a', current: 30, remainingRounds: 3, appliedRound: 1 };
    placeBarrierInstance(target, shield);
    placeBarrierInstance(target, { ...shield, id: 'linked', linkedStatusId: 'ward' });
    battle.applyStatus('target', dot.id, 1, 'a');
    battle.lockAndResolve();
    expect(target.flags.downed).toBe(true);
    expect(barriersOf(target).map(b => b.id)).toEqual(['linked']);
    battle.lockAndResolve();
    expect(statusesOf(target)).toEqual([]);
    expect(barriersOf(target)).toEqual([]);
  });

  it('stacks and refreshes only the same caster while keeping independent levels and ages', () => {
    const apply = skill('apply', [{ type: EffectType.ApplyStatus, statusId: dot.id, duration: 4 }]);
    const battle = createBattle(config([apply], [dot]));
    cast(battle, 'apply');
    cast(battle, 'apply', 'b');
    cast(battle, 'apply');
    const target = battle.unit('target');
    expect(statusesOf(target).map(s => [s.sourceId, s.stacks, s.appliedSkillLevel])).toEqual([['a', 2, 50], ['b', 1, 80]]);
    expect(evalExpr('ownedTargetStatusStacks.owned_dot', { source: battle.unit('a'), target, skillLevel: 0, targets: 1 })).toBe(2);
    expect(evalExpr('ownedTargetStatusRounds.owned_dot', { source: battle.unit('b'), target, skillLevel: 0, targets: 1 })).toBe(2);
    expect(evalExpr('targetStatusAge.owned_dot', { source: battle.unit('a'), target, skillLevel: 0, targets: 1, state: battle.state })).toBe(1);
    expect(evalExpr('targetStatusAge.owned_dot', { source: battle.unit('b'), target, skillLevel: 0, targets: 1, state: battle.state })).toBe(2);
    expect(target.attrs.hp).toBe(940);
  });

  it('dispels individual instances and exposes the removed snapshot to data hooks after restoration', () => {
    const buff: StatusDef = { id: 'buff', name: 'buff', kind: 'owned-buff', category: StatusCategory.Buff, sourceBound: true };
    const apply = skill('apply', [{ type: EffectType.ApplyStatus, statusId: 'buff', duration: 4 }]);
    const dispel = skill('dispel', [{ type: EffectType.ChangeStatuses, guard: 'group', fallbackSelf: true,
      selection: { match: { statusIds: ['buff'], dispellable: true }, maxCount: 1, order: 'category' },
      change: { operation: 'remove', matchReplacement: true } }]);
    dispel.targeting.side = TargetSide.Any;
    const observe: SkillDef = {
      id: 'observe', name: 'observe', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [],
      hooks: [{ on: HookName.OnStatusRemoved, sourceIsSelf: true, aim: HookAim.Self,
        when: { removedStatusKind: 'owned-buff', statusRemoveReason: 'dispel' },
        effects: [{ type: EffectType.ModifyFact, key: 'refund', value: 'removedStatusRounds*removedStatusSkillLevel' }] }],
    };
    const input = config([apply, dispel, observe], [buff]);
    input.units[0]!.passives = ['observe'];
    const battle = createBattle(input);
    cast(battle, 'apply');
    cast(battle, 'apply', 'b');
    const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
    cast(restored, 'dispel', 'ally');
    expect(statusesOf(restored.unit('target')).map(s => s.sourceId)).toEqual(['b']);
    expect(readMemory(restored.unit('a'), 'refund')).toBe(150);
    cast(restored, 'dispel', 'ally');
    expect(statusesOf(restored.unit('target'))).toEqual([]);
    expect(restored.log().filter(e => e.type === EventType.StatusRemoved && e.reason === 'dispel').map(e => e.sourceId)).toEqual(['a', 'b']);
  });

  it('copies a selected snapshot without replacing the other caster on the recipient', () => {
    const copy = skill('copy', [{ type: EffectType.ChangeStatuses,
      selection: { match: { kinds: [dot.kind] }, maxCount: 1, order: 'oldest' }, change: { operation: 'copy' } }]);
    copy.targeting = { side: TargetSide.Enemy, mode: TargetMode.Fill, count: 2 };
    const battle = createBattle(config([copy], [dot]));
    battle.applyStatus('target', dot.id, 4, 'a');
    battle.applyStatus('target', dot.id, 4, 'a');
    battle.applyStatus('ally', dot.id, 4, 'a');
    battle.applyStatus('ally', dot.id, 4, 'b');
    cast(battle, copy.id);
    expect(Object.fromEntries(statusesOf(battle.unit('ally')).map(s => [s.sourceId, s.stacks]))).toEqual({ a: 2, b: 1 });
  });
});

describe('status selection and settlement', () => {
  it('shuffles all eligible statuses before applying the cap and reports only successful removals', () => {
    const effect: Extract<SkillDef['effects'][number], { type: 'changeStatuses' }> = {
      type: EffectType.ChangeStatuses, guard: 'group', fallbackSelf: true,
      selection: { match: { categories: [StatusCategory.Buff], dispellable: true },
        deprioritizeStatusIds: ['d-buff'], random: true, maxCount: 2 },
      change: { operation: 'remove', matchReplacement: true, chance: 0.1 },
      afterStatusGroup: [{ type: EffectType.ModifyFact, key: 'dispelled', value: 'changedStatusCount' }],
    };
    const dispel = skill('dispel', [effect]);
    const statusDefs = ['a-buff', 'd-buff', 'b-buff', 'c-buff', 'kept'].map(id => ({
      id, name: id, kind: id, category: StatusCategory.Buff, dispellable: id !== 'kept',
    }));
    const battle = createBattle(config([dispel], statusDefs));
    for (const { id } of statusDefs) battle.applyStatus('target', id, 5);

    const initialRng = battle.snapshot().rngState;
    const statusContext = { statusDefs: new Map(statusDefs.map(def => [def.id, def])) };
    expect(statusCandidates(statusContext, battle.unit('target'), effect.selection, { mode: 'ordered' }).map(status => status.id))
      .toEqual(['a-buff', 'b-buff', 'c-buff', 'd-buff']);
    expect(battle.snapshot().rngState).toBe(initialRng);
    cast(battle, dispel.id);

    expect(battle.log().flatMap(event => event.type === EventType.ChanceResolved
      ? [[event.branchId, event.success]] : [])).toEqual([
      ['dispel.dispel.d-buff', false], ['dispel.dispel.b-buff', true],
    ]);
    const expectedRng = new SeededRng(initialRng);
    for (let i = 0; i < 5; i++) expectedRng.next();
    expect(battle.snapshot().rngState).toBe(expectedRng.state);
    expect(statusesOf(battle.unit('target')).map(status => status.id)).toEqual(['a-buff', 'd-buff', 'c-buff', 'kept']);
    expect(readMemory(battle.unit('a'), 'dispelled')).toBe(1);
  });

  it('quotes the exact transferable instances and commits them with their original source and order', () => {
    const transfer = skill('transfer', [{
      type: EffectType.ChangeStatuses, requireCandidates: true,
      selection: { match: { categories: ['debuff', 'dot'], source: 'enemy', temporary: true }, maxCount: 2, order: 'cleanse' },
      change: { operation: 'transfer' },
    }]);
    transfer.targeting.side = TargetSide.Ally;
    const statusDefs = ['blocked', 'first', 'second'].map(id => ({
      id, name: id, kind: id, category: StatusCategory.Debuff,
    }));
    const battle = createBattle(config([transfer], statusDefs));
    battle.applyStatus('a', 'blocked', 5, 'target');
    for (const { id } of statusDefs) battle.applyStatus('b', id, 5, 'target');
    const originals = statusesOf(battle.unit('b')).slice(1);

    const initialRng = battle.snapshot().rngState;
    const option = battle.queryCommands('a').skills.find(item => item.skillId === transfer.id);
    expect(option?.targetNotes?.b).toBe('first、second');
    expect(battle.snapshot().rngState).toBe(initialRng);

    const firstEvent = battle.log().length;
    cast(battle, transfer.id, 'a', 'b');
    const moved = statusesOf(battle.unit('a')).slice(1);
    expect(moved).toEqual(originals);
    expect(moved[0]).toBe(originals[0]);
    expect(moved[1]).toBe(originals[1]);
    expect(moved.map(status => [status.id, status.sourceId])).toEqual([['first', 'target'], ['second', 'target']]);
    expect(statusesOf(battle.unit('b')).map(status => status.id)).toEqual(['blocked']);
    expect(battle.log().slice(firstEvent)
      .filter(event => event.type === EventType.StatusRemoved || event.type === EventType.StatusApplied)
      .map(event => [event.type, event.statusId, event.unitId])).toEqual([
      [EventType.StatusRemoved, 'first', 'b'], [EventType.StatusApplied, 'first', 'a'],
      [EventType.StatusRemoved, 'second', 'b'], [EventType.StatusApplied, 'second', 'a'],
    ]);
  });
});

describe('MP-funded damage absorption', () => {
  const shield: StatusDef = { id: 'mp-shield', name: 'mp-shield', kind: 'mp-shield', category: StatusCategory.Buff, mpShieldRatio: 0.5 };
  const hit = skill('hit', [{ type: EffectType.Strike, kind: 'fixed', power: 101 }]);

  it('settles protection, sharing and shields in order and returns only the selected target result', () => {
    const redirect: StatusDef = { id: 'redirect', name: 'redirect', kind: 'redirect',
      redirectTaken: { keep: 0.6, toCaster: 0.4, activeHostileOnly: true } };
    const input = config([], [shield, redirect]);
    input.units[1]!.side = 1;
    const battle = createBattle(input);
    const source = battle.unit('a');
    const target = battle.unit('target');
    const protector = battle.unit('ally');
    protector.flags.protecting = target.id;
    protector.attrs.hp = 20;
    target.attrs.hp = 5;
    target.attrs.mp = 20;
    battle.applyStatus('target', redirect.id, 4, 'b');
    battle.applyStatus('target', shield.id, 4);
    for (const barrier of [
      { id: 'ordinary', kind: 'ordinary', name: 'ordinary', current: 10, remainingRounds: 3, appliedRound: 1 },
      { id: 'control', kind: 'control', name: 'control', current: 10, remainingRounds: 3, appliedRound: 1, absorbsHealing: true }
    ]) placeBarrierInstance(target, barrier);
    const damageEvents: BattleEvent[] = [];
    const ctx: BattleContext = {
      state: battle.state,
      rules: { ...rules, protectionTargetRatio: 0.75 },
      rng: new SeededRng(input.seed), hooks: battle.hooks, skills: new Map(),
      statusDefs: new Map([[shield.id, shield], [redirect.id, redirect]]),
      emit: event => damageEvents.push(event),
      applyHpZero: unit => { unit.flags.downed = true; return true; },
      checkEnd: () => {}, invokeAttackSkills: () => {},
    };
    const result = resolveStrike(ctx, { source, target, kind: DamageKind.Physical, coeff: 1, power: 100,
      trackTargetBalance: true });
    if (result.outcome !== 'hit') throw new Error(`Expected a confirmed hit, got ${result.outcome}`);
    expect(result.targetBalanceLoss).toBe(15);
    expect(result.targetDamage).toEqual({ amount: 45, hpDamage: 5, defeated: true, overkill: 3 });
    expect(damageEvents).toMatchObject([
      { type: EventType.ProtectTrigger, protectorId: 'ally', originalTargetId: 'target' },
      { type: EventType.Hit, sourceId: 'a', targetId: 'target' },
      { type: EventType.Damage, targetId: 'ally', amount: 25, hpAfter: 0 },
      { type: EventType.Damage, targetId: 'b', amount: 30, hpAfter: 970 },
      { type: EventType.BarrierChanged, unitId: 'target', barrierId: 'ordinary', before: 10, after: 0, reason: 'absorbed' },
      { type: EventType.MpCost, unitId: 'target', amount: 17, mpAfter: 3, absorbedDamage: 17, statusId: shield.id },
      { type: EventType.BarrierChanged, unitId: 'target', barrierId: 'control', before: 10, after: 0, reason: 'absorbed' },
      { type: EventType.Damage, targetId: 'target', amount: 8, hpAfter: 0 },
    ]);
    expect([protector, battle.unit('b'), target].map(unit => unit.hpDamageThisRound?.amount)).toEqual([20, 30, 5]);
    expect(protector.flags.downed).toBe(true);
    expect(target.flags.downed).toBe(true);
    expect(barriersOf(target)).toEqual([]);
  });

  it('counts a linked control barrier removed by the interception reaction in the segment group', () => {
    const guard: StatusDef = { id: 'guard', name: 'guard', kind: 'guard',
      category: StatusCategory.Buff, interceptHostileAction: true };
    const consume: SkillDef = {
      id: 'consume-guard', name: 'consume-guard', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self },
      effects: [], hooks: [{ on: HookName.OnHostileActionIntercepted, targetIsSelf: true, aim: HookAim.Self,
        effects: [{ type: EffectType.ChangeStatuses, guard: 'effect', selection: { match: { statusIds: [guard.id] }, order: 'oldest' },
          change: { operation: 'remove', reason: 'consumed', matchReplacement: true } }] }],
    };
    const probe = skill('probe', [{ type: EffectType.Strike, kind: 'spell', power: 100,
      afterHits: [{ type: EffectType.ModifyFact, key: 'segments', value: 'resolvedHits' }] }]);
    const input = config([probe, consume], [guard]);
    input.units[2]!.passives = [consume.id];
    const battle = createBattle(input);
    battle.applyStatus('target', guard.id, 3, 'target');
    placeBarrierInstance(battle.unit('target'), { id: 'guard-barrier', kind: 'guard', name: 'guard', current: 10,
      sourceId: 'target', linkedStatusId: guard.id, absorbsHealing: true, remainingRounds: 3, appliedRound: 1 });
    cast(battle, probe.id);
    expect(battle.unit('target').attrs.hp).toBe(1000);
    expect(barriersOf(battle.unit('target'))).toEqual([]);
    expect(readMemory(battle.unit('a'), 'segments')).toBe(1);
  });

  it('distinguishes ordinary and control absorption in the segment group when HP stays full', () => {
    const probe = skill('probe', [{ type: EffectType.Strike, kind: 'spell', power: 100,
      afterHits: [{ type: EffectType.ModifyFact, key: 'segments', value: 'resolvedHits' }] }]);
    for (const absorbsHealing of [false, true]) {
      const battle = createBattle(config([probe]));
      const target = battle.unit('target');
      placeBarrierInstance(target, { id: 'barrier', kind: 'barrier', name: 'barrier', current: 200,
        remainingRounds: 3, appliedRound: 1, absorbsHealing });
      cast(battle, probe.id);
      expect(target.attrs.hp).toBe(1000);
      expect(barriersOf(target)[0].current).toBe(100);
      expect(readMemory(battle.unit('a'), 'segments')).toBe(absorbsHealing ? 1 : 0);
    }
  });

  it('spends available MP at most once', () => {
    for (const [mp, damage, spent] of [
      [0, 101, 0],
      [1, 100, 1],
      [20, 81, 20],
      [300, 51, 50],
    ] as const) {
      const battle = createBattle(config([hit], [shield]));
      battle.unit('target').attrs.mp = mp;
      battle.applyStatus('target', shield.id, 4);
      cast(battle, hit.id);
      expect(battle.unit('target').attrs.hp).toBe(1000 - damage);
      expect(battle.unit('target').attrs.mp).toBe(mp - spent);
      const costs = battle
        .log()
        .filter((e) => e.type === EventType.MpCost && e.unitId === 'target');
      expect(
        costs.map((e) => [e.amount, e.absorbedDamage, e.statusId]),
      ).toEqual(spent ? [[spent, spent, shield.id]] : []);
    }
  });

  it('absorbs ordinary barriers before funding the remainder, without paying for shielded damage', () => {
    const barrier = skill('barrier', [{ type: EffectType.ApplyBarrier, id: 'barrier', kind: 'barrier', name: 'barrier', power: 61, duration: 4 }]);
    barrier.targeting = { side: TargetSide.Self };
    const battle = createBattle(config([hit, barrier], [shield]));
    battle.applyStatus('target', shield.id, 4);
    cast(battle, barrier.id, 'target', 'target');
    cast(battle, hit.id);
    expect(battle.unit('target').attrs.hp).toBe(980);
    expect(battle.unit('target').attrs.mp).toBe(280);
  });

  it('charges nominal overkill damage and lets the existing fatal rescue run exactly once', () => {
    const strike = skill('measured-hit', [{
      type: EffectType.Strike, kind: 'fixed', power: 101,
      afterStrike: [
        { type: EffectType.ModifyFact, key: 'actual-loss', value: 'hpDamage' },
        { type: EffectType.ModifyFact, key: 'overkill', value: 'strikeOverkill' },
        { type: EffectType.ModifyFact, key: 'defeated', value: 'strikeDefeated' },
      ],
    }]);
    const battle = createBattle(config([strike], [shield]));
    battle.unit('target').attrs.hp = 10;
    battle.applyStatus('target', shield.id, 4);
    const fatalHp: number[] = [];
    battle.hooks.on(HookName.OnFatal, h => {
      if (h.target?.id !== 'target') return;
      fatalHp.push(h.target.attrs.hp);
      h.target.attrs.hp = 7;
    });
    cast(battle, strike.id);
    expect(battle.unit('target').attrs.hp).toBe(7);
    expect(battle.unit('target').attrs.mp).toBe(250);
    expect(fatalHp).toEqual([0]);
    expect(battle.unit('target').flags.downed).toBe(false);
    expect(['actual-loss', 'overkill', 'defeated'].map(key => readMemory(battle.unit('a'), key))).toEqual([10, 0, 0]);
  });

  it('applies independently to both recipients of redirected damage and to DOT', () => {
    const redirect: StatusDef = { id: 'redirect', name: 'redirect', kind: 'redirect', redirectTaken: { keep: 0.5, toCaster: 0.5 } };
    const dot: StatusDef = { id: 'dot', name: 'dot', kind: 'dot', ticks: StatusTick.RoundEnd, onTick: { type: TickKind.Dot, ratioOfMaxHp: 0.1 } };
    const battle = createBattle(config([hit], [shield, redirect, dot]));
    battle.applyStatus('target', shield.id, 4);
    battle.applyStatus('ally', shield.id, 4);
    battle.applyStatus('target', redirect.id, 4, 'ally');
    cast(battle, hit.id);
    expect([battle.unit('target').attrs.hp, battle.unit('ally').attrs.hp]).toEqual([975, 975]);
    expect([battle.unit('target').attrs.mp, battle.unit('ally').attrs.mp]).toEqual([275, 275]);
    battle.applyStatus('target', dot.id, 1, 'a');
    battle.lockAndResolve();
    expect([battle.unit('target').attrs.hp, battle.unit('ally').attrs.hp]).toEqual([950, 950]);
    expect([battle.unit('target').attrs.mp, battle.unit('ally').attrs.mp]).toEqual([250, 250]);
  });

  it.each([false, true])('settles the redirected portion first and preserves its reaction policy (%s)', activeHostileOnly => {
    const redirect: StatusDef = { id: 'redirect', name: 'redirect', kind: 'redirect',
      redirectTaken: { keep: 0.5, toCaster: 0.5, activeHostileOnly } };
    const input = config([hit], [shield, redirect]);
    const battle = createBattle(input);
    for (const id of ['target', 'ally']) {
      battle.applyStatus(id, shield.id, 4);
      for (const barrier of [
      { id: 'ordinary', kind: 'ordinary', name: 'ordinary', current: 10, remainingRounds: 3, appliedRound: 1 },
      { id: 'control', kind: 'control', name: 'control', current: 8, remainingRounds: 3, appliedRound: 1, absorbsHealing: true }
    ]) placeBarrierInstance(battle.unit(id), barrier);
    }
    battle.applyStatus('target', redirect.id, 4, 'ally');
    const restored = restoreBattle(input, JSON.parse(JSON.stringify(battle.snapshot())), battle.log());
    const observe = (session: typeof battle) => {
      const reactions: string[] = [];
      for (const hook of [HookName.OnBeHit, HookName.OnDamageReceived, HookName.AfterDamage]) {
        session.hooks.on(hook, event => reactions.push(`${hook}:${event.target?.id}`));
      }
      cast(session, hit.id);
      return reactions;
    };
    const reactions = observe(battle);
    expect(reactions).toEqual([
      ...(!activeHostileOnly ? ['afterDamage:ally'] : []),
      'onBeHit:target', 'onDamageReceived:target', 'afterDamage:target',
    ]);
    expect(battle.log().filter(event => event.type === 'damage').map(event => [event.targetId, event.amount])).toEqual([
      ['ally', 20], ['target', 12],
    ]);
    expect(barriersOf(battle.unit('ally')).map(barrier => [barrier.id, barrier.current])).toEqual([['control', 8]]);
    expect(barriersOf(battle.unit('target'))).toEqual([]);
    expect([battle.unit('ally').attrs.mp, battle.unit('target').attrs.mp]).toEqual([280, 280]);
    expect(observe(restored)).toEqual(reactions);
    expect(restored.log()).toEqual(battle.log());
    expect(restored.snapshot()).toEqual(battle.snapshot());
  });

  it('funds each critical/native repeat strike once and leaves paid HP costs unchanged', () => {
    const spell = skill('spell', [{ type: EffectType.Strike, kind: 'spell', power: 100 }]);
    spell.costHp = 100;
    spell.resolutionEffects = [
      { type: EffectType.ModifyFact, key: 'native-hits', value: 'nativeSpellHits' },
      { type: EffectType.ModifyFact, key: 'native-impact', value: 'nativeImpactDamage' },
    ];
    const repeat: SkillDef = { ...skill('repeat', []), tags: [SkillTag.Passive], innate: { spellRepeat: { chance: 1, factor: 0.4 } } };
    const input = config([spell, repeat], [shield]);
    input.units[0]!.passives = [repeat.id];
    input.units[0]!.attrs.spellCritRate = 1;
    const battle = createBattle(input);
    battle.applyStatus('a', shield.id, 4);
    battle.applyStatus('target', shield.id, 4);
    cast(battle, spell.id);
    expect([battle.unit('target').attrs.hp, battle.unit('target').attrs.mp]).toEqual([860, 160]);
    expect([battle.unit('a').attrs.hp, battle.unit('a').attrs.mp]).toEqual([900, 300]);
    expect(['native-hits', 'native-impact'].map(key => readMemory(battle.unit('a'), key))).toEqual([1, 200]);
  });
});

describe('barrier lifetime', () => {
  it('refreshes the same linked shield and removes it once after its status expires', () => {
    const timed: StatusDef = { id: 'timed', name: 'timed', kind: 'timed', sourceBound: true, expireSameRound: true };
    const reduce: StatusDef = { id: 'reduce', name: 'reduce', kind: 'reduce', reduceNewBarrier: { percent: 50, consume: true } };
    const ward = (id: string, power: number) => skill(id, [{ type: EffectType.ApplyBarrier, id,
      name: id, kind: 'ward', duration: 4, power, decayPerRound: 0.5, linkedStatusId: timed.id }]);
    const input = config([ward('first', 100), ward('refresh', 120)], [timed, reduce]);
    const battle = createBattle(input);
    battle.applyStatus('target', timed.id, 2, 'a');
    cast(battle, 'first');
    const owner = battle.unit('target');
    const shield = barriersOf(owner)[0];
    expect(shield).toMatchObject({ id: 'first', instance: 1, current: 100 });
    expect(shield).not.toHaveProperty('remainingRounds');
    expect(shield).not.toHaveProperty('linkedStatusId');
    expect(barrierRounds(owner, shield)).toBe(1);
    battle.applyStatus('target', reduce.id, 2);
    const snapshot = JSON.parse(JSON.stringify(battle.snapshot())) as typeof battle.state;
    expect(snapshot.units.find(unit => unit.id === 'target')?.effectInstances).toMatchObject([
      { status: { id: timed.id, sourceId: 'a' }, barriers: [{ id: 'first', instance: 1, current: 100 }] },
      { status: { id: reduce.id } },
    ]);
    const storedShield = barriersOf(snapshot.units.find(unit => unit.id === 'target'))![0];
    Object.assign(storedShield, { linkedStatusId: timed.id, remainingRounds: 4 });
    const restored = restoreBattle(input, snapshot, battle.log());
    const checkpoint = battle.log().length;

    for (const session of [battle, restored]) {
      session.submit('a', { type: CommandType.Skill, skillId: 'refresh', targets: ['target'] });
      let refreshed = false;
      session.lockAndResolve(state => {
        const target = state.units.find(unit => unit.id === 'target')!;
        const barrier = barriersOf(target)[0];
        if (barrier?.current !== 120) return;
        expect(barrier).toMatchObject({ id: 'first', instance: 1 });
        expect(barrierStatusOf(target, barrier)?.id).toBe(timed.id);
        refreshed = true;
      });
      expect(refreshed).toBe(true);
      expect(barriersOf(session.unit('target'))).toEqual([]);
      expect(statusesOf(session.unit('target')).map(status => status.id)).toEqual([reduce.id]);
    }
    expect(battle.log().slice(checkpoint).flatMap(event => {
      if (event.type === 'barrierChanged') return [[event.reason, event.barrierId, event.before, event.after]];
      if (event.type === 'statusRemoved') return [[event.reason, event.statusId, event.sourceId]];
      if (event.type === 'roundEnd') return [['roundEnd']];
      return [];
    })).toEqual([['refreshed', 'first', 100, 120], ['roundEnd'], ['expired', 'first', 120, 0], ['expired', timed.id, 'a']]);
    expect(restored.log()).toEqual(battle.log());
    expect(restored.snapshot()).toEqual(battle.snapshot());
  });

  it('records decay and natural expiry in order when both happen in the same clock step', () => {
    const shield = skill('shield', [{ type: EffectType.ApplyBarrier, id: 'shield', kind: 'shield', name: 'shield',
      power: 20, duration: 1, decayPerRound: 1, expireSameRound: true }]);
    const battle = createBattle(config([shield]));
    battle.submit('a', { type: CommandType.Skill, skillId: shield.id, targets: ['target'] });
    let installed = false;
    battle.lockAndResolve(state => {
      if (installed) return;
      const target = state.units.find(unit => unit.id === 'target');
      if (!barriersOf(target)?.length) return;
      expect(target?.effectInstances).toMatchObject([
        { barrier: { id: 'shield', instance: 1, current: 20 } },
      ]);
      installed = true;
    });
    expect(installed).toBe(true);
    expect(barriersOf(battle.unit('target'))).toEqual([]);
    expect(battle.log().filter(event => event.type === 'barrierChanged').map(event => [event.reason, event.before, event.after]))
      .toEqual([['applied', 0, 20], ['decayed', 20, 0], ['expired', 0, 0]]);
  });
});
