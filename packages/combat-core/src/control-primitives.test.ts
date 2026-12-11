import { readMemory } from './memory.js';
import { removeStatusInstances, statusesOf } from './effect-instances.js';
import { describe, expect, it } from 'vitest';
import {
  CommandType, DamageKind, EffectType, EventType, HookName,
  HpZeroOutcome, SkillTag, StatusCategory, StatusHit, TargetSide,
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
    physicalHitChance: () => 1,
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
    const restricted = active('restricted', [{ type: EffectType.Strike, kind: 'fixed', power: 17 }]);
    restricted.school = 'wanqiao';
    const other = active('other', [{ type: EffectType.Strike, kind: 'fixed', power: 17 }]);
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
    expect(readMemory(battle.unit('a'), 'successes')).toBe(1);
    expect(battle.unit('a').skillUses![weak.id]).toBe(1);
    expect(statusesOf(battle.unit('b')).map(status => status.id)).toEqual(['strong']);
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
    expect(statusesOf(battle.unit('b')).map(status => status.id)).toEqual(['seal']);
  });
});

describe('hostile root-action guards', () => {
  it('blocks only the first segment, later segments connect, and hostile attachments stay blocked', () => {
    const strike = active('mixed', [
      { type: EffectType.Strike, kind: 'physical', hits: 3 },
      { type: EffectType.Strike, kind: 'fixed', power: 20 },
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
    expect(statusesOf(battle.unit('b')).map(status => status.id)).toEqual(['guard']);
    expect(battle.unit('c').attrs.hp).toBe(680);
    expect(battle.unit('c').attrs.mp).toBe(290);
    expect(statusesOf(battle.unit('c')).map(status => status.id)).toEqual(['seal']);
    expect(battle.unit('a').attrs.mp).toBe(270);
    expect(battle.unit('a').cooldowns![strike.id]).toBe(4);
    expect(readMemory(battle.unit('a'), 'completed')).toBe(1);
    expect(statusesOf(battle.unit('a')).map(status => status.id)).toEqual(['buff']);
    expect(battle.log().filter(event => event.type === EventType.ActionFailed)).toEqual([]);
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
});

describe('sleep and attack restrictions', () => {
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

  it('seals command domains independently of damage tags', () => {
    for (const [scope, attack, skill, art, other] of [
      ['skills', true, false, true, true],
      ['attack', false, true, true, true],
      ['attackAndSkills', false, false, true, true],
      ['arts', true, true, false, true],
      ['all', false, false, false, false],
    ] as const) {
      const moves: SkillDef[] = [
        { ...active('untagged', []), tags: [] },
        {
          ...active('physical', [{ type: 'strike', kind: 'physical' }]),
          tags: ['physical'],
        },
        active('fixed', [{ type: 'strike', kind: 'fixed', power: 10 }]),
        { ...active('support', []), tags: ['support'] },
        {
          ...active('weapon', [{ type: 'strike', kind: 'physical' }]),
          tags: ['physical', 'art'],
        },
        {
          ...active('capture', []),
          capture: {
            asCommand: true,
            capacity: 1,
            chance: 1,
            targetMpCosts: { b: 0 },
          },
        },
        {
          ...active('capture-skill', []),
          capture: { capacity: 1, chance: 1, targetMpCosts: { b: 0 } },
        },
        {
          ...active('capture-art', []),
          tags: ['art'],
          capture: { capacity: 1, chance: 1, targetMpCosts: { b: 0 } },
        },
      ];
      const input = setup(moves);
      input.statusDefs!.push({
        id: 'restriction',
        name: scope,
        kind: scope,
        sealScope: scope,
      });
      for (const move of moves) {
        const battle = createBattle(input);
        battle.applyStatus('a', 'restriction', 2, 'b');
        const options = battle.queryCommands('a');
        const allowed =
          move.id === 'capture'
            ? other
            : move.tags.includes('art')
              ? art
              : skill;
        expect(
          options.skills.find((option) => option.skillId === move.id)?.domain,
        ).toBe(
          move.id === 'capture'
            ? 'other'
            : move.tags.includes('art')
              ? 'art'
              : 'skill',
        );
        expect(options.attackTargetIds.includes('b')).toBe(attack);
        expect(options.canDefend).toBe(other);
        expect(options.canFlee).toBe(other);
        expect(
          options.skills.find((option) => option.skillId === move.id)
            ?.canExecuteNow,
        ).toBe(allowed);
        cast(battle, move.id);
        if (!move.capture)
          expect(Boolean(battle.unit('a').skillUses?.[move.id])).toBe(allowed);
        if (!allowed) {
          expect(
            battle
              .log()
              .some(
                (event) => event.type === 'actionStart' && event.unitId === 'a',
              ),
          ).toBe(false);
          expect(battle.unit('b').attrs.hp).toBe(1000);
        }
      }
    }
  });
});

describe('triggered actors, paid casts and source history', () => {
  it('checks cast eligibility before spending the hook budget', () => {
    for (const [scope, art, allowed] of [
      ['skills', false, false],
      ['skills', true, true],
      ['arts', false, true],
      ['arts', true, false],
    ] as const) {
      const cast = active('follow-up', [
        { type: EffectType.ModifyFact, key: 'cast', value: 1 },
      ]);
      cast.targeting.side = TargetSide.Self;
      if (art) cast.tags.push(SkillTag.Art);
      const trigger = passive('trigger', [
        {
          on: HookName.BeforeActionWindow,
          sourceIsSelf: true,
          followUpCommand: 'invokedSkill',
          when: { oncePerBattle: true },
          effects: [
            { type: EffectType.ModifyFact, key: 'attached', value: 1 },
            { type: EffectType.InvokeSkill, skillId: cast.id },
          ],
        },
        {
          on: HookName.BeforeActionWindow,
          sourceIsSelf: true,
          effects: [
            { type: EffectType.ModifyFact, key: 'independent', value: 1 },
          ],
        },
      ]);
      const input = setup([cast, trigger]);
      input.statusDefs!.push({
        id: 'restriction',
        name: scope,
        kind: scope,
        sealScope: scope,
      });
      const battle = createBattle(input);
      battle.applyStatus('a', 'restriction', 1, 'b');
      battle.submit('a', { type: 'defend' });
      battle.lockAndResolve();
      expect(readMemory(battle.unit('a'), 'independent')).toBe(1);
      expect(readMemory(battle.unit('a'), 'attached')).toBe(
        allowed ? 1 : undefined,
      );
      expect(battle.unit('a').skillUses?.[cast.id] ?? 0).toBe(Number(allowed));
      expect(battle.unit('a').marks.includes('battle:trigger:0')).toBe(allowed);
      battle.lockAndResolve(); // The application round does not count against the seal duration.
      expect(
        statusesOf(battle.unit('a')).some((status) => status.id === 'restriction'),
      ).toBe(false);
      battle.submit('a', { type: 'defend' });
      battle.lockAndResolve();
      expect(battle.unit('a').skillUses?.[cast.id]).toBe(1);
    }
  });

  it('checks a newly applied seal before repeating a cast', () => {
    for (const [scope, art, hits] of [
      ['skills', false, 1],
      ['arts', false, 2],
      ['all', false, 1],
      ['attackAndSkills', true, 2],
      ['arts', true, 1],
      ['all', true, 1],
    ] as const) {
      const spell = active('spell', [{ type: 'strike', kind: 'spell' }]);
      if (art) spell.tags.push(SkillTag.Art);
      const repeat = {
        ...passive('repeat', []),
        innate: { spellRepeat: { chance: 1, factor: 1 } },
      };
      const input = setup([spell, repeat]);
      input.statusDefs!.push({
        id: 'midcast',
        name: 'midcast',
        kind: 'midcast',
        sealScope: scope,
      });
      const battle = createBattle(input);
      battle.hooks.on(HookName.AfterHit, (hook) => {
        if (hook.source?.id === 'a') battle.applyStatus('a', 'midcast', 3, 'b');
      });
      cast(battle, spell.id);
      expect(
        battle
          .log()
          .filter((event) => event.type === 'damage' && event.sourceId === 'a'),
      ).toHaveLength(hits);
    }
  });

  it('records attack and successful-hit source facts before death and distinguishes blocked attacks', () => {
    const strike = active('strike', [{ type: EffectType.Strike, kind: 'spell' }]);
    const input = setup([strike]);
    const battle = createBattle(input);
    battle.applyStatus('b', 'guard', 4, 'b');
    cast(battle, strike.id);
    expect(readMemory(battle.unit('b'), 'spellAttackedRound', 'a')).toBe(1);
    expect(readMemory(battle.unit('b'), 'spellHitRound', 'a')).toBeUndefined();
    removeStatusInstances(battle.unit('b'), statusesOf(battle.unit('b')));
    battle.unit('b').attrs.hp = 10;
    let seenOnDeath = false;
    battle.hooks.on(HookName.OnDeath, h => { seenOnDeath = readMemory(h.target!, 'spellHitRound', 'a') === 2; });
    cast(battle, strike.id);
    expect(seenOnDeath).toBe(true);
  });
});
