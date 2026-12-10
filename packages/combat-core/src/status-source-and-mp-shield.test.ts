import { describe, expect, it } from 'vitest';
import {
  CommandType, EffectType, EventType, HookAim, HookName,
  HpZeroOutcome, SkillTag, StatusCategory, StatusTick, TargetMode, TargetSide, TickKind,
} from './enums.js';
import { evalExpr } from './expr.js';
import { createBattle, restoreBattle } from './session.js';
import type { CreateBattleInput, Ruleset, SkillDef, StatusDef } from './types.js';

const rules: Ruleset = {
  name: 'status-source-and-mp-shield', maxRounds: 20,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    physicalBase: (attack, defense) => Math.max(1, attack - defense),
    spellBase: (attack, defense, power) => Math.max(1, attack - defense + power),
    baseDamage: ({ power }) => power,
    physicalHitChance: () => 1,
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

describe('source-bound status lifecycle', () => {
  const dot: StatusDef = {
    id: 'dot', name: 'dot', kind: 'owned_dot', category: StatusCategory.Dot,
    sourceBound: true, maxStacks: 3, ticks: StatusTick.RoundEnd,
    onTick: { type: TickKind.Dot, ratioOfMaxHp: 1, hpCap: '10*ownedTargetStatusStacks.owned_dot' },
  };

  it('stacks and refreshes only the same caster while keeping independent levels and ages', () => {
    const apply = skill('apply', [{ type: EffectType.ApplyStatus, statusId: dot.id, duration: 4 }]);
    const battle = createBattle(config([apply], [dot]));
    cast(battle, 'apply');
    cast(battle, 'apply', 'b');
    cast(battle, 'apply');
    const target = battle.unit('target');
    expect(target.statuses.map(s => [s.sourceId, s.stacks, s.appliedSkillLevel])).toEqual([['a', 2, 50], ['b', 1, 80]]);
    expect(evalExpr('ownedTargetStatusStacks.owned_dot', { source: battle.unit('a'), target, skillLevel: 0, targets: 1 })).toBe(2);
    expect(evalExpr('ownedTargetStatusRounds.owned_dot', { source: battle.unit('b'), target, skillLevel: 0, targets: 1 })).toBe(2);
    expect(evalExpr('targetStatusAge.owned_dot', { source: battle.unit('a'), target, skillLevel: 0, targets: 1, state: battle.state })).toBe(1);
    expect(evalExpr('targetStatusAge.owned_dot', { source: battle.unit('b'), target, skillLevel: 0, targets: 1, state: battle.state })).toBe(2);
    expect(target.attrs.hp).toBe(940);
  });

  it('dispels individual instances and exposes the removed snapshot to data hooks after restoration', () => {
    const buff: StatusDef = { id: 'buff', name: 'buff', kind: 'owned-buff', category: StatusCategory.Buff, sourceBound: true };
    const apply = skill('apply', [{ type: EffectType.ApplyStatus, statusId: 'buff', duration: 4 }]);
    const dispel = skill('dispel', [{ type: EffectType.Dispel, statusIds: ['buff'], maxCount: 1 }]);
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
    expect(restored.unit('target').statuses.map(s => s.sourceId)).toEqual(['b']);
    expect(restored.unit('a').combatFacts?.refund).toBe(150);
    cast(restored, 'dispel', 'ally');
    expect(restored.unit('target').statuses).toEqual([]);
    expect(restored.log().filter(e => e.type === EventType.StatusRemoved && e.reason === 'dispel').map(e => e.sourceId)).toEqual(['a', 'b']);
  });

  it('copies a selected snapshot without replacing the other caster on the recipient', () => {
    const copy = skill('copy', [{ type: EffectType.CopyStatus, kinds: [dot.kind], maxCount: 1 }]);
    copy.targeting = { side: TargetSide.Enemy, mode: TargetMode.Fill, count: 2 };
    const battle = createBattle(config([copy], [dot]));
    battle.applyStatus('target', dot.id, 4, 'a');
    battle.applyStatus('target', dot.id, 4, 'a');
    battle.applyStatus('ally', dot.id, 4, 'a');
    battle.applyStatus('ally', dot.id, 4, 'b');
    cast(battle, copy.id);
    expect(Object.fromEntries(battle.unit('ally').statuses.map(s => [s.sourceId, s.stacks]))).toEqual({ a: 2, b: 1 });
  });
});

describe('MP-funded damage absorption', () => {
  const shield: StatusDef = { id: 'mp-shield', name: 'mp-shield', kind: 'mp-shield', category: StatusCategory.Buff, mpShieldRatio: 0.5 };
  const hit = skill('hit', [{ type: EffectType.FixedHit, power: 101 }]);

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
    const battle = createBattle(config([hit], [shield]));
    battle.unit('target').attrs.hp = 10;
    battle.applyStatus('target', shield.id, 4);
    let fatalities = 0;
    battle.hooks.on(HookName.OnFatal, h => { if (h.target?.id === 'target') { fatalities++; h.target.attrs.hp = 7; } });
    cast(battle, hit.id);
    expect(battle.unit('target').attrs.hp).toBe(7);
    expect(battle.unit('target').attrs.mp).toBe(250);
    expect(fatalities).toBe(1);
    expect(battle.unit('target').flags.downed).toBe(false);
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
      battle.unit(id).barriers.push(
        { id: 'ordinary', kind: 'ordinary', name: 'ordinary', current: 10, remainingRounds: 3, appliedRound: 1 },
        { id: 'control', kind: 'control', name: 'control', current: 8, remainingRounds: 3, appliedRound: 1, absorbsHealing: true },
      );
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
    expect(battle.unit('ally').barriers.map(barrier => [barrier.id, barrier.current])).toEqual([['control', 8]]);
    expect(battle.unit('target').barriers).toEqual([]);
    expect([battle.unit('ally').attrs.mp, battle.unit('target').attrs.mp]).toEqual([280, 280]);
    expect(observe(restored)).toEqual(reactions);
    expect(restored.log()).toEqual(battle.log());
    expect(restored.snapshot()).toEqual(battle.snapshot());
  });

  it('funds each critical/native repeat strike once and leaves paid HP costs unchanged', () => {
    const spell = skill('spell', [{ type: EffectType.SpellHit, power: 100 }]);
    spell.costHp = 100;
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
    expect(battle.unit('target').barriers[0]).toMatchObject({ id: 'first', instance: 1, current: 100, remainingRounds: 1 });
    battle.applyStatus('target', reduce.id, 2);
    const restored = restoreBattle(input, JSON.parse(JSON.stringify(battle.snapshot())), battle.log());
    const checkpoint = battle.log().length;

    for (const session of [battle, restored]) {
      session.submit('a', { type: CommandType.Skill, skillId: 'refresh', targets: ['target'] });
      let refreshed = false;
      session.lockAndResolve(state => {
        const barrier = state.units.find(unit => unit.id === 'target')?.barriers[0];
        if (barrier?.current !== 120) return;
        expect(barrier).toMatchObject({ id: 'first', instance: 1, linkedStatusId: timed.id });
        refreshed = true;
      });
      expect(refreshed).toBe(true);
      expect(session.unit('target').barriers).toEqual([]);
      expect(session.unit('target').statuses.map(status => status.id)).toEqual([reduce.id]);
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
    cast(battle, shield.id);
    expect(battle.unit('target').barriers).toEqual([]);
    expect(battle.log().filter(event => event.type === 'barrierChanged').map(event => [event.reason, event.before, event.after]))
      .toEqual([['applied', 0, 20], ['decayed', 20, 0], ['expired', 0, 0]]);
  });
});
