import { describe, expect, it } from 'vitest';
import {
  CommandType, DamageKind, DamageOrigin, EffectType, EventType, HookAim, HookName,
  HpZeroOutcome, SkillTag, StatusCategory, StatusHit, StatusTick, TargetSide, TickKind,
} from './enums.js';
import { createBattle, restoreBattle } from './session.js';
import { SeededRng } from './rng.js';
import type { Command, CreateBattleInput, Ruleset, SkillDef, StatusDef } from './types.js';

const rules: Ruleset = {
  name: 'control-primitives', maxRounds: 30,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    critMultiplier: 2, furyAtkMultiplier: 1, defendPhysicalFactor: 1,
    physicalBase: (attack, defense) => Math.max(1, attack - defense),
    spellBase: (attack, defense, power) => Math.max(1, attack - defense + power),
    baseDamage: ({ kind, source, coeff, power }) => kind === DamageKind.Fixed ? power :
      (kind === DamageKind.Spell ? source.attrs.magicAtk : source.attrs.physicalAtk) * coeff + power,
    physicalHitChance: () => 1, spellHitChance: () => 1,
    sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: unit => unit.kind === 'player' ? HpZeroOutcome.Downed : HpZeroOutcome.Dead,
  decideCommand: () => ({ type: CommandType.Defend }),
};

function active(id: string, effects: SkillDef['effects']): SkillDef {
  return { id, name: id, tags: [SkillTag.Spell], targeting: { side: TargetSide.Enemy, count: 1 }, effects };
}

function passive(id: string, hooks: SkillDef['hooks']): SkillDef {
  return { id, name: id, tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks };
}

const statuses: StatusDef[] = [
  { id: 'seal', name: 'seal', kind: 'control', category: StatusCategory.Control, sealScope: 'skills' },
  { id: 'strong', name: 'strong', kind: 'control', category: StatusCategory.Control, sealScope: 'skills', priority: 2 },
  { id: 'weak', name: 'weak', kind: 'control', category: StatusCategory.Control, sealScope: 'skills', priority: 1 },
  { id: 'guard', name: 'guard', kind: 'guard', category: StatusCategory.Buff, interceptHostileAction: true },
  { id: 'sleep', name: 'sleep', kind: 'sleep', category: StatusCategory.Control, sealScope: 'all', breakOnDamage: true, breakOnDamageAbove: 30 },
  { id: 'buff', name: 'buff', kind: 'buff', category: StatusCategory.Buff },
  { id: 'immune', name: 'immune', kind: 'immune', category: StatusCategory.Buff, immuneToSeal: true },
  { id: 'harmful', name: 'harmful', kind: 'harmful', category: StatusCategory.Debuff },
];

function setup(skills: SkillDef[] = []): CreateBattleInput {
  return {
    seed: 17, ruleset: rules, skills, statusDefs: [...statuses],
    versions: { engineVersion: 'combat-v6', rulesetVersion: 'daoyou_rules_v1', contentVersion: 'empty_content_v1', projectionVersion: 'character_panel_v1' },
    units: [
      { id: 'a', name: 'a', side: 0, kind: 'player', level: 50,
        skills: skills.filter(skill => !skill.tags.includes(SkillTag.Passive)).map(skill => skill.id),
        passives: skills.filter(skill => skill.tags.includes(SkillTag.Passive)).map(skill => skill.id),
        attrs: { hp: 1000, maxHp: 1000, mp: 300, speed: 30, physicalAtk: 100, magicAtk: 100, physicalDef: 0 } },
      { id: 'b', name: 'b', side: 1, kind: 'player', level: 50,
        attrs: { hp: 1000, maxHp: 1000, mp: 300, speed: 10, physicalAtk: 100, physicalDef: 0 } },
    ],
  };
}

function cast(battle: ReturnType<typeof createBattle>, skillId: string, targets = ['b']) {
  battle.submit('a', { type: CommandType.Skill, skillId, targets });
  battle.lockAndResolve();
}

describe('status outcomes', () => {
  it('restricts only skills from named schools while preserving other skills and basic commands', () => {
    const restricted = active('restricted', [{ type: EffectType.FixedHit, power: 17 }]);
    restricted.school = 'wanqiao';
    const other = active('other', [{ type: EffectType.FixedHit, power: 17 }]);
    other.school = 'tianyan';
    const input = setup([restricted, other]);
    input.statusDefs!.push({ id: 'school-rest', name: 'school-rest', kind: 'school-rest',
      category: StatusCategory.Buff, school: 'wanqiao', selfRestriction: 'schoolSkills' });
    const battle = createBattle(input);
    battle.applyStatus('a', 'school-rest', 2, 'a');
    const options = battle.queryCommands('a');
    expect(options.skills.find(skill => skill.skillId === restricted.id)?.canExecuteNow).toBe(false);
    expect(options.skills.find(skill => skill.skillId === other.id)?.canExecuteNow).toBe(true);
    expect(options.attackTargetIds).toContain('b');
    expect(options.canDefend).toBe(true);
    cast(battle, other.id);
    expect(battle.unit('b').attrs.hp).toBe(983);
  });

  it('reports actual application and priority rejection with independent command success', () => {
    const observe = passive('observe', [{ on: HookName.OnStatusResolved, sourceIsSelf: true,
      when: { statusHit: StatusHit.Seal, resolvedStatusKinds: ['control'], statusResults: ['applied'] },
      effects: [{ type: EffectType.ModifyFact, key: 'successes', value: 'fact.successes+1' }] }]);
    const strong = active('strong-cast', [{ type: EffectType.ApplyStatus, statusId: 'strong', duration: 4, hit: StatusHit.Seal }]);
    const weak = active('weak-cast', [{ type: EffectType.ApplyStatus, statusId: 'weak', duration: 2, hit: StatusHit.Seal }]);
    const battle = createBattle(setup([strong, weak, observe]));
    const results: string[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => results.push(`${h.statusId}:${h.statusResult}:${h.statusReason ?? ''}`));
    cast(battle, strong.id);
    cast(battle, weak.id);
    expect(results).toEqual(['strong:applied:', 'weak:rejected:priority']);
    expect(battle.unit('a').combatFacts!.successes).toBe(1);
    expect(battle.unit('a').skillUses![weak.id]).toBe(1);
    expect(battle.unit('b').statuses.map(status => status.id)).toEqual(['strong']);
  });

  it('distinguishes a random miss from absolute immunity', () => {
    const seal = active('seal-cast', [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 3, hit: StatusHit.Seal }]);
    const input = setup([seal]);
    input.ruleset = { ...rules, formulas: { ...rules.formulas, sealHitChance: () => 0 } };
    const battle = createBattle(input);
    const results: string[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => {
      if (h.statusId === 'seal') results.push(h.statusResult!);
    });
    cast(battle, seal.id);
    battle.applyStatus('b', 'immune', 3, 'b');
    cast(battle, seal.id);
    expect(results).toEqual(['miss', 'immune']);
    expect(battle.unit('a').skillUses![seal.id]).toBe(2);
  });

  it('forwards a local ceiling through the formula and final multiplier without changing other skills', () => {
    const high = active('high', [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 2, hit: StatusHit.Seal }]);
    high.sealChanceCeil = 0.8;
    high.modifiers = [{ when: { skillIds: ['high'] }, sealChanceCeilAdd: 0.1, sealChanceFactor: 2 }];
    const ordinary = active('ordinary', high.effects);
    const ceilings: Array<number | undefined> = [];
    const input = setup([high, ordinary]);
    input.ruleset = { ...rules, formulas: { ...rules.formulas, sealChanceCeil: 0.5,
      sealHitChance: (_source, _target, _level, _base, _add, ceiling) => {
        ceilings.push(ceiling); return ceiling!;
      } } };
    const battle = createBattle(input);
    const chances: number[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => chances.push(h.statusChance!));
    cast(battle, high.id);
    cast(battle, ordinary.id);
    expect(ceilings).toEqual([0.9, 0.5]);
    expect(chances).toEqual([0.9, 0.5]);
  });

  it('uses conditional guaranteed seals while keeping innate resistance and absolute immunity distinct', () => {
    const seal = active('seal-cast', [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 2, hit: StatusHit.Seal }]);
    seal.modifiers = [{ when: { targetHasNegativeSpellResistance: false }, sealAlwaysHit: true }];
    const resistant = passive('resistant', []);
    resistant.innate = { sealHitTakenFactor: 0.7 };
    const input = setup([seal, resistant]);
    input.units[0]!.passives = [];
    input.ruleset = { ...rules, formulas: { ...rules.formulas, sealChanceCeil: 0.5, sealHitChance: () => 0 } };
    const battle = createBattle(input);
    const results: string[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => { if (h.statusId === 'seal') results.push(h.statusResult!); });
    cast(battle, seal.id);
    battle.unit('b').passives.push('resistant');
    cast(battle, seal.id);
    battle.unit('b').passives = [];
    battle.applyStatus('b', 'immune', 3, 'b');
    cast(battle, seal.id);
    expect(results).toEqual(['applied', 'miss', 'immune']);
  });

  it('keeps independent negative-spell resistance unless an explicit bypass is enabled', () => {
    const seal = active('seal-cast', [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 2, hit: StatusHit.Seal }]);
    seal.modifiers = [{ sealAlwaysHit: true }];
    const resistance = passive('resistance', []);
    resistance.innate = { negativeSpellResistance: 0.25 };
    const input = setup([seal, resistance]);
    input.units[0]!.passives = [];
    input.units[1]!.passives = ['resistance'];
    input.seed = Array.from({ length: 100 }, (_, index) => index + 1).find(seed => new SeededRng(seed).next() < 0.25)!;
    const battle = createBattle(input);
    const results: string[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => results.push(h.statusResult!));
    cast(battle, seal.id);
    seal.modifiers[0]!.bypassNegativeSpellResistance = true;
    cast(battle, seal.id);
    expect(results).toEqual(['immune', 'applied']);
  });

  it('retries once with the event skill parameters and a fraction of the ordinary chance', () => {
    const seal = active('seal-cast', [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 3, hit: StatusHit.Seal }]);
    seal.sealBase = 80;
    const retry = passive('retry', [{ on: HookName.OnStatusResolved, sourceIsSelf: true,
      effectSkill: 'eventSkill', limitConsumption: 'onAttempt',
      when: { resolvedStatusIds: ['seal'], statusResults: ['miss'], oncePerBattle: true },
      effects: [{ type: EffectType.ApplyStatus, statusId: 'seal', duration: 3, hit: StatusHit.Seal, chanceFactor: 0.5 }] }]);
    const input = setup([seal, retry]);
    input.units[0]!.skillLevels = { [seal.id]: 72 };
    const levels: Array<number | undefined> = [];
    input.ruleset = { ...rules, formulas: { ...rules.formulas,
      sealHitChance: (_source, _target, level, base) => { levels.push(level); return (base ?? 10) / 100; } } };
    input.seed = Array.from({ length: 1000 }, (_, index) => index + 1).find(seed => {
      const rng = new SeededRng(seed); return rng.next() >= 0.8 && rng.next() < 0.4;
    })!;
    const battle = createBattle(input);
    const chances: number[] = [];
    const durations: number[] = [];
    battle.hooks.on(HookName.OnStatusResolved, h => { chances.push(h.statusChance!); durations.push(h.statusDuration!); });
    cast(battle, seal.id);
    expect(levels).toEqual([72, 72]);
    expect(chances.sort()).toEqual([0.4, 0.8]);
    expect(durations).toEqual([3, 3]);
    expect(battle.unit('b').statuses.map(status => status.id)).toEqual(['seal']);
  });
});

describe('hostile root-action guards', () => {
  it('blocks only the first segment, later segments connect, and hostile attachments stay blocked', () => {
    const strike = active('mixed', [
      { type: EffectType.PhysicalHit, hits: 3 },
      { type: EffectType.FixedHit, power: 20 },
      { type: EffectType.ApplyStatus, statusId: 'seal', duration: 2, hit: StatusHit.Seal },
      { type: EffectType.DamageMp, power: 10 },
      { type: EffectType.ApplyStatus, statusId: 'buff', duration: 3, self: true },
      { type: EffectType.ModifyFact, key: 'completed', value: 1 },
    ]);
    strike.targeting.count = 2;
    strike.costMp = 30;
    strike.cooldownRounds = 3;
    const input = setup([strike]);
    input.units.push({ ...input.units[1]!, id: 'c', name: 'c', slot: 1 });
    const battle = createBattle(input);
    battle.applyStatus('b', 'guard', 4, 'b');
    const intercepted: string[] = [];
    battle.hooks.on(HookName.OnHostileActionIntercepted, h => intercepted.push(h.target!.id));
    cast(battle, strike.id, ['b', 'c']);
    expect(intercepted).toEqual(['b']);
    expect(battle.unit('b').attrs.hp).toBe(800);
    expect(battle.unit('b').attrs.mp).toBe(300);
    expect(battle.unit('b').statuses.map(status => status.id)).toEqual(['guard']);
    expect(battle.unit('c').attrs.hp).toBe(680);
    expect(battle.unit('c').attrs.mp).toBe(290);
    expect(battle.unit('c').statuses.map(status => status.id)).toEqual(['seal']);
    expect(battle.unit('a').attrs.mp).toBe(270);
    expect(battle.unit('a').cooldowns![strike.id]).toBe(4);
    expect(battle.unit('a').combatFacts!.completed).toBe(1);
    expect(battle.unit('a').statuses.map(status => status.id)).toEqual(['buff']);
    expect(battle.log().filter(event => event.type === EventType.ActionFailed)).toEqual([]);
  });

  it.each(['spell-repeat', 'invoked-skills'] as const)('retains protection across %s in one command', mode => {
    const spell = active('spell', [{ type: EffectType.SpellHit, hits: 2 }]);
    const physical = active('physical', [{ type: EffectType.PhysicalHit, hits: 2 }]);
    physical.tags = [SkillTag.Spell, SkillTag.Physical];
    const invoke = active('invoke', [{ type: EffectType.InvokeAttackSkills }]);
    invoke.tags = [SkillTag.Art];
    const repeat = passive('repeat', []);
    repeat.innate = { spellRepeat: { chance: 1, factor: 0.5 } };
    const battle = createBattle(setup([spell, physical, invoke, repeat]));
    battle.applyStatus('b', 'guard', 4, 'b');
    cast(battle, mode === 'spell-repeat' ? 'spell' : 'invoke');
    expect(battle.unit('b').attrs.hp).toBeLessThan(1000);
    expect(battle.log().filter(event => event.type === EventType.MechanicTriggered && event.mechanicId === 'guard')).toHaveLength(1);
  });

  it('shares the round budget through status refresh and snapshot restoration', () => {
    const input = setup();
    input.units.push({ ...input.units[0]!, id: 'd', name: 'd', slot: 1, attrs: { ...input.units[0]!.attrs, speed: 20 } });
    const battle = createBattle(input);
    battle.applyStatus('b', 'guard', 4, 'b');
    battle.hooks.on(HookName.AfterAction, h => { if (h.source?.id === 'a') battle.applyStatus('b', 'guard', 4, 'b'); });
    battle.submit('a', { type: CommandType.Attack, target: 'b' });
    battle.submit('d', { type: CommandType.Attack, target: 'b' });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp).toBe(900);
    battle.unit('b').flags.hostileActionGuardRound = battle.state.round;
    const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
    restored.submit('a', { type: CommandType.Attack, target: 'b' });
    restored.lockAndResolve();
    expect(restored.unit('b').attrs.hp).toBe(800);
  });

  it('does not spend protection on periodic or explicitly derived damage', () => {
    const derived = active('derived', [{ type: EffectType.FixedHit, power: 31, origin: DamageOrigin.HookDerived }]);
    const input = setup([derived]);
    input.statusDefs!.push({ id: 'dot', name: 'dot', kind: 'dot', category: StatusCategory.Dot,
      ticks: StatusTick.RoundEnd, onTick: { type: TickKind.Dot, ratioOfMaxHp: 0.02 } });
    const battle = createBattle(input);
    battle.applyStatus('b', 'guard', 4, 'b');
    battle.applyStatus('b', 'dot', 3, 'a');
    cast(battle, derived.id);
    expect(battle.unit('b').attrs.hp).toBe(949);
    expect(battle.unit('b').flags.hostileActionGuardRound).toBeUndefined();
  });

  it('does not treat source-owned mark cleanup on other targets as an attack', () => {
    const transfer = active('transfer', [
      { type: EffectType.RemoveStatus, kinds: ['mark'], ownedOnly: true, targeting: { side: TargetSide.Enemy, mode: 'all' } },
      { type: EffectType.FixedHit, power: 20 },
    ]);
    const input = setup([transfer]);
    input.statusDefs!.push({ id: 'mark', name: 'mark', kind: 'mark', category: StatusCategory.Debuff, sourceBound: true });
    input.units.push({ ...input.units[1]!, id: 'c', name: 'c', slot: 1 });
    const battle = createBattle(input);
    battle.applyStatus('c', 'guard', 4, 'c');
    battle.applyStatus('c', 'mark', 4, 'a');
    cast(battle, transfer.id);
    expect(battle.unit('c').flags.hostileActionGuardRound).toBeUndefined();
    expect(battle.unit('c').statuses.map(status => status.id)).toEqual(['guard']);
    expect(battle.unit('b').attrs.hp).toBe(980);
  });
});

describe('sleep and attack restrictions', () => {
  it.each([
    { power: 30, shield: 0, awake: false },
    { power: 31, shield: 0, awake: true },
    { power: 45, shield: 15, awake: false },
    { power: 46, shield: 15, awake: true },
    { power: 31, shield: 100, awake: false },
  ])('uses actual single-strike HP loss for $power damage with $shield shield', ({ power, shield, awake }) => {
    const strike = active('strike', [{ type: EffectType.FixedHit, power }]);
    const battle = createBattle(setup([strike]));
    battle.applyStatus('b', 'sleep', 4, 'a');
    if (shield) battle.unit('b').barriers.push({ id: 'shield', name: 'shield', kind: 'shield', current: shield, remainingRounds: 3, sourceId: 'b', appliedRound: 1 });
    cast(battle, strike.id);
    expect(battle.unit('b').statuses.some(status => status.id === 'sleep')).toBe(!awake);
  });

  it.each(['explicit', 'timeout'] as const)('keeps a sealed %s attack until execution', mode => {
    const input = setup();
    input.ruleset = { ...rules, decideCommand: () => ({ type: 'attack', target: 'b' }) };
    input.statusDefs!.push({ id: 'block', name: 'block', kind: 'block', sealScope: 'attack' });
    const battle = createBattle(input);
    battle.applyStatus('a', 'block', 3, 'b');
    if (mode === 'explicit') battle.submit('a', { type: 'attack', target: '' });
    battle.lockAndResolve();
    expect(battle.unit('a').lastCommand).toEqual({ type: 'attack', target: 'b' });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 'a', reason: 'seal-attack' }));
  });

  it.each(['auto', 'timeout'] as const)('preserves a pet’s remembered skill and target through %s and a faster cleanse', mode => {
    const move = active('move', [{ type: 'fixedHit', power: 55 }]);
    const cleanse: SkillDef = { ...active('cleanse', [{ type: 'dispel', categories: ['control'] }]), targeting: { side: 'ally' } };
    const input = setup([move, cleanse]);
    input.units.push({ ...input.units[0]!, id: 'pet', kind: 'pet', ownerId: 'a', skills: [move.id], attrs: { hp: 1000, speed: 1 } });
    const battle = createBattle(input);
    const chosen: Command = { type: 'skill', skillId: move.id, targets: ['b'] };
    battle.submit('pet', chosen);
    battle.lockAndResolve();
    battle.applyStatus('pet', 'seal', 3, 'b');
    if (mode === 'auto') battle.submit('pet', { type: 'auto' });
    else battle.unit('pet').flags.auto = true;
    battle.submit('a', { type: 'skill', skillId: cleanse.id, targets: ['pet'] });
    battle.lockAndResolve();
    expect(battle.unit('pet').lastCommand).toEqual(chosen);
    expect(battle.unit('pet').skillUses?.move).toBe(2);
    expect(battle.unit('b').attrs.hp).toBe(890);
  });

  it.each([true, false])('定身时预选普攻，到速度位按解封结果行动（解封 %s）', cleanseFirst => {
    const cleanse = { ...active('cleanse', [{ type: 'dispel', categories: ['control'] }]), targeting: { side: TargetSide.Ally } };
    const input = setup([cleanse]);
    input.ruleset = { ...rules, deferredPlayerCommands: true };
    input.statusDefs!.push({ id: 'bind', kind: 'bind', name: '定身', category: 'control', sealScope: 'attackAndSkills' });
    input.units.push({ ...input.units[0]!, id: 'ally', slot: 1, skills: [cleanse.id], attrs: { ...input.units[0]!.attrs, speed: 100 } });
    const battle = createBattle(input);
    battle.applyStatus('a', 'bind', 3, 'b');
    expect(battle.queryCommands('a', 'preselect').attackTargetIds).toContain('b');
    expect(battle.queryCommands('a').attackTargetIds).toEqual([]);
    if (cleanseFirst) battle.submit('ally', { type: 'skill', skillId: cleanse.id, targets: ['a'] });
    battle.submit('a', { type: 'attack', target: 'b' });
    battle.lockAndResolve();
    expect(battle.unit('b').attrs.hp < 1000).toBe(cleanseFirst);
    if (!cleanseFirst) expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 'a', reason: 'seal-attackAndSkills' }));
  });

  it('全封时保留所有合法预选项，实际生效时逐类跳过', () => {
    const moves: SkillDef[] = [
      active('move', []),
      { ...active('art', []), tags: ['art'] },
      { ...active('capture', []), capture: { asCommand: true, capacity: 1, chance: 1, targetMpCosts: { b: 0 } } },
    ];
    const input = setup(moves);
    input.ruleset = { ...rules, deferredPlayerCommands: true };
    const pet = { ...input.units[0]!, kind: 'pet' as const, ownerId: 'a', skills: [] };
    input.units.push({ ...pet, id: 'pet', slot: 1 }, { ...pet, id: 'reserve', slot: 2, benched: true });
    const commands: Command[] = [
      { type: 'attack', target: 'b' }, { type: 'defend' }, { type: 'protect', target: 'pet' },
      { type: 'summon', petId: 'reserve' }, { type: 'recall' }, { type: 'flee' },
      ...moves.map(move => ({ type: 'skill' as const, skillId: move.id, targets: ['b'] })),
    ];
    for (const command of commands) {
      const battle = createBattle(input);
      battle.applyStatus('a', 'sleep', 3, 'b');
      const options = battle.queryCommands('a', 'preselect');
      expect(options).toMatchObject({
        canSubmit: true, attackTargetIds: ['b'], protectTargetIds: ['pet'],
        canDefend: true, canRecall: true, canFlee: true, summonablePets: [{ id: 'reserve' }],
      });
      expect(options.skills.map(move => [move.canPreselect, move.canExecuteNow, move.executionReasons])).toEqual(moves.map(() => [true, false, ['seal-all']]));
      battle.submit('a', command);
      battle.lockAndResolve();
      expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionSkip', unitId: 'a', reason: 'seal-all' }));
      expect(battle.log()).not.toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 'a' }));
    }
  });

  it('预选忽略封印时仍保留冷却和单独的宗门施术限制', () => {
    const restricted = { ...active('restricted', []), school: 'wanqiao' };
    const input = setup([restricted, active('cooling', []), active('available', [])]);
    input.ruleset = { ...rules, deferredPlayerCommands: true };
    input.statusDefs!.push(
      { id: 'rest', name: 'rest', kind: 'rest', school: 'wanqiao', selfRestriction: 'schoolSkills' },
      { id: 'recovering', name: 'recovering', kind: 'recovering', selfRestriction: 'rest' },
    );
    const battle = createBattle(input);
    battle.applyStatus('a', 'recovering', 3, 'a');
    battle.applyStatus('a', 'seal', 3, 'b');
    battle.applyStatus('a', 'rest', 3, 'a');
    battle.unit('a').cooldowns = { cooling: 4 };
    const options = battle.queryCommands('a', 'preselect');
    expect(options.skills.map(move => move.canPreselect)).toEqual([false, false, true]);
    expect(options.skills[0]?.preselectionReasons).toContain('command-restricted');
    expect(options.skills[1]?.preselectionReasons).toContain('cooldown');
  });

  it('preselected skill resolves after a faster ally removes its seal while a separate attack seal persists', () => {
    const move = { ...active('move', [{ type: 'fixedHit', power: 55 }]), costMp: 30 };
    const cleanse: SkillDef = { ...active('cleanse', [{ type: 'dispel', categories: ['control'], maxCount: 1 }]),
      targeting: { side: 'ally' } };
    const input = setup([move, cleanse]);
    input.ruleset = { ...rules, deferredPlayerCommands: true };
    input.statusDefs!.push({ id: 'block-attack', name: '禁普攻', kind: 'block-attack', category: 'debuff', sealScope: 'attack' });
    input.units.push({ ...input.units[0]!, id: 'ally', slot: 1, skills: [cleanse.id], attrs: { ...input.units[0]!.attrs, speed: 100 } });
    const battle = createBattle(input);
    battle.applyStatus('a', 'seal', 3, 'b');
    battle.applyStatus('a', 'block-attack', 3, 'b');
    const before = battle.queryCommands('a');
    expect(before.skills.find(option => option.skillId === move.id)).toMatchObject({ canPreselect: true, canExecuteNow: false, executionReasons: ['seal-skills'] });
    expect(before.attackTargetIds).toEqual([]);
    battle.submit('ally', { type: 'skill', skillId: cleanse.id, targets: ['a'] });
    cast(battle, move.id);
    expect(battle.unit('b').attrs.hp).toBe(945);
    expect(battle.unit('a').attrs.mp).toBe(270);
    expect(battle.queryCommands('a').attackTargetIds).toEqual([]);
  });

  it.each([
    ['skills', true, false, true, true],
    ['attack', false, true, true, true],
    ['attackAndSkills', false, false, true, true],
    ['arts', true, true, false, true],
    ['all', false, false, false, false],
  ] as const)('%s seals command domains independently of damage tags', (scope, attack, skill, art, other) => {
    const moves: SkillDef[] = [
      { ...active('untagged', []), tags: [] },
      { ...active('physical', [{ type: 'physicalHit' }]), tags: ['physical'] },
      active('fixed', [{ type: 'fixedHit', power: 10 }]),
      { ...active('support', []), tags: ['support'] },
      { ...active('weapon', [{ type: 'physicalHit' }]), tags: ['physical', 'art'] },
      { ...active('capture', []), capture: { asCommand: true, capacity: 1, chance: 1, targetMpCosts: { b: 0 } } },
      { ...active('capture-skill', []), capture: { capacity: 1, chance: 1, targetMpCosts: { b: 0 } } },
      { ...active('capture-art', []), tags: ['art'], capture: { capacity: 1, chance: 1, targetMpCosts: { b: 0 } } },
    ];
    const input = setup(moves);
    input.statusDefs!.push({ id: 'restriction', name: scope, kind: scope, sealScope: scope });
    for (const move of moves) {
      const battle = createBattle(input);
      battle.applyStatus('a', 'restriction', 2, 'b');
      const options = battle.queryCommands('a');
      const allowed = move.id === 'capture' ? other : move.tags.includes('art') ? art : skill;
      expect(options.skills.find(option => option.skillId === move.id)?.domain).toBe(move.id === 'capture' ? 'other' : move.tags.includes('art') ? 'art' : 'skill');
      expect(options.attackTargetIds.includes('b')).toBe(attack);
      expect(options.canDefend).toBe(other);
      expect(options.canFlee).toBe(other);
      expect(options.skills.find(option => option.skillId === move.id)?.canExecuteNow).toBe(allowed);
      cast(battle, move.id);
      if (!move.capture) expect(Boolean(battle.unit('a').skillUses?.[move.id])).toBe(allowed);
      if (!allowed) {
        expect(battle.log().some(event => event.type === 'actionStart' && event.unitId === 'a')).toBe(false);
        expect(battle.unit('b').attrs.hp).toBe(1000);
      }
    }
  });
});

describe('triggered actors, paid casts and source history', () => {
  it('applies an owned-pet hook as that pet while retaining its owner budget and spell level', () => {
    const spell = active('spell', [{ type: EffectType.SpellHit }]);
    const teach = passive('teach', [{ on: HookName.AfterStrike, sourceIsOwnedPet: true, effectSource: 'eventSource',
      requireKind: DamageKind.Spell, aim: HookAim.HookTarget, when: { oncePerRound: true, excludeSpellRepeat: true },
      effects: [{ type: EffectType.ApplyStatus, statusId: 'pet-seal', duration: 2, hit: StatusHit.Seal }] }]);
    const input = setup([spell, teach]);
    input.statusDefs!.push({ id: 'pet-seal', name: 'pet-seal', kind: 'pet-seal', category: StatusCategory.Control, attrMods: { physicalDef: 'skillLevel' } });
    input.units.push(
      { ...input.units[0]!, id: 'own-pet', name: 'own-pet', ownerId: 'a', kind: 'pet', level: 40, passives: [], skills: ['spell'], skillLevels: { spell: 17 }, attrs: { ...input.units[0]!.attrs, speed: 40 } },
      { ...input.units[0]!, id: 'ally', name: 'ally', slot: 1, skills: [], passives: [] },
      { ...input.units[0]!, id: 'other-pet', name: 'other-pet', ownerId: 'ally', kind: 'pet', slot: 1, passives: [], skills: ['spell'], attrs: { ...input.units[0]!.attrs, speed: 50 } },
    );
    const battle = createBattle(input);
    battle.submit('own-pet', { type: CommandType.Skill, skillId: 'spell', targets: ['b'] });
    battle.submit('other-pet', { type: CommandType.Skill, skillId: 'spell', targets: ['b'] });
    battle.lockAndResolve();
    const seal = battle.unit('b').statuses.find(status => status.id === 'pet-seal')!;
    expect(seal.sourceId).toBe('own-pet');
    expect(seal.attrMods.physicalDef).toBe(17);
    expect(battle.unit('a').marks.filter(mark => mark.includes('teach'))).toHaveLength(1);
    expect(battle.unit('own-pet').marks).not.toContain('round:1:teach:0');
  });

  it.each([
    ['skills', false, false], ['skills', true, true],
    ['arts', false, true], ['arts', true, false],
  ] as const)('gates the declared cast and its attached effects before spending the hook budget (%s, art %s)', (scope, art, allowed) => {
    const cast = active('follow-up', [{ type: EffectType.ModifyFact, key: 'cast', value: 1 }]);
    cast.targeting.side = TargetSide.Self;
    if (art) cast.tags.push(SkillTag.Art);
    const trigger = passive('trigger', [
      { on: HookName.BeforeActionWindow, sourceIsSelf: true, followUpCommand: 'invokedSkill', when: { oncePerBattle: true },
        effects: [{ type: EffectType.ModifyFact, key: 'attached', value: 1 }, { type: EffectType.InvokeSkill, skillId: cast.id }] },
      { on: HookName.BeforeActionWindow, sourceIsSelf: true,
        effects: [{ type: EffectType.ModifyFact, key: 'independent', value: 1 }] },
    ]);
    const input = setup([cast, trigger]);
    input.statusDefs!.push({ id: 'restriction', name: scope, kind: scope, sealScope: scope });
    const battle = createBattle(input);
    battle.applyStatus('a', 'restriction', 1, 'b');
    battle.submit('a', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.unit('a').combatFacts!.independent).toBe(1);
    expect(battle.unit('a').combatFacts!.attached).toBe(allowed ? 1 : undefined);
    expect(battle.unit('a').skillUses?.[cast.id] ?? 0).toBe(Number(allowed));
    expect(battle.unit('a').marks.includes('battle:trigger:0')).toBe(allowed);
    battle.lockAndResolve(); // The application round does not count against the seal duration.
    expect(battle.unit('a').statuses.some(status => status.id === 'restriction')).toBe(false);
    battle.submit('a', { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.unit('a').skillUses?.[cast.id]).toBe(1);
  });

  it.each(['paid', 'insufficient', 'sealed'] as const)('triggered casts respect %s eligibility without replacing the normal action', mode => {
    const support = active('support', [{ type: EffectType.ApplyStatus, statusId: 'buff', duration: 3, self: true }]);
    support.targeting.side = TargetSide.Self;
    support.costMp = 50;
    const trigger = passive('trigger', [{ on: HookName.BeforeActionWindow, sourceIsSelf: true, when: { oncePerBattle: true },
      effects: [{ type: EffectType.InvokeSkill, skillId: support.id }] }]);
    const battle = createBattle(setup([support, trigger]));
    if (mode === 'insufficient') battle.unit('a').attrs.mp = 40;
    if (mode === 'sealed') battle.applyStatus('a', 'seal', 3, 'b');
    battle.submit('a', { type: CommandType.Attack, target: 'b' });
    battle.lockAndResolve();
    expect(battle.unit('a').statuses.some(status => status.id === 'buff')).toBe(mode === 'paid');
    expect(battle.unit('a').attrs.mp).toBe(mode === 'paid' ? 250 : mode === 'insufficient' ? 40 : 300);
    expect(battle.unit('b').attrs.hp).toBe(900);
  });

  it.each([
    ['skills', false, 1], ['arts', false, 2], ['all', false, 1],
    ['attackAndSkills', true, 2], ['arts', true, 1], ['all', true, 1],
  ] as const)('checks a newly applied %s seal before a repeat (art %s)', (scope, art, hits) => {
    const spell = active('spell', [{ type: 'spellHit' }]);
    if (art) spell.tags.push(SkillTag.Art);
    const repeat = { ...passive('repeat', []), innate: { spellRepeat: { chance: 1, factor: 1 } } };
    const input = setup([spell, repeat]);
    input.statusDefs!.push({ id: 'midcast', name: 'midcast', kind: 'midcast', sealScope: scope });
    const battle = createBattle(input);
    battle.hooks.on(HookName.AfterHit, hook => {
      if (hook.source?.id === 'a') battle.applyStatus('a', 'midcast', 3, 'b');
    });
    cast(battle, spell.id);
    expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 'a')).toHaveLength(hits);
  });

  it('records attack and successful-hit source facts before death and distinguishes blocked attacks', () => {
    const strike = active('strike', [{ type: EffectType.SpellHit }]);
    const input = setup([strike]);
    const battle = createBattle(input);
    battle.applyStatus('b', 'guard', 4, 'b');
    cast(battle, strike.id);
    expect(battle.unit('b').combatFacts![`spellAttackedRound:a`]).toBe(1);
    expect(battle.unit('b').combatFacts![`spellHitRound:a`]).toBeUndefined();
    battle.unit('b').statuses = [];
    battle.unit('b').attrs.hp = 10;
    let seenOnDeath = false;
    battle.hooks.on(HookName.OnDeath, h => { seenOnDeath = h.target!.combatFacts![`spellHitRound:a`] === 2; });
    cast(battle, strike.id);
    expect(seenOnDeath).toBe(true);
  });
});
