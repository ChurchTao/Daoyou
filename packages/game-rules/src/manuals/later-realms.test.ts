import { barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { CommandPolicy, CommandType, DamageKind, EffectType, EventType, SkillTag, StatusCategory, TargetSide } from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { BattleSession } from '@daoyou/combat-core/session';
import type { CreateBattleInput, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_BASE_PROJECTION_VERSIONS } from '@daoyou/game-domain/combat';
import type { ManualSlotV1 } from '@daoyou/game-domain/manuals';
import { CHARACTER_MANUALS_V1 } from '@daoyou/game-content/manuals';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { compileCharacterManualsV1 } from './compiler.js';
import { classifyManualStatuses } from './status-classification.js';

const sects = Object.values(COMBAT_V6_SECT_DEFINITIONS);
const sectSkills = sects.flatMap(sect => [
  ...sect.skills,
  ...sect.paths.flatMap(path => [
    ...(path.grantSkills ?? []), ...(path.foundationPassives ?? []),
    ...path.nodes.flatMap(node => [...(node.grantSkills ?? []), ...(node.passives ?? [])]),
  ]),
]).map(skill => skill.definition);
const sectStatuses = sects.flatMap(sect => sect.statuses);

function realSkill(id: string): SkillDef {
  const skill = sectSkills.find(skill => skill.id === id);
  if (!skill) throw new Error(`Missing sect skill ${id}`);
  return structuredClone(skill);
}

function projection(names: string[], level = 9, guaranteedChance = false) {
  const definitions = CHARACTER_MANUALS_V1.map(manual =>
    guaranteedChance && names.includes(manual.name) && ['attackDispel', 'selfCleanse'].includes(manual.mechanism.type)
      ? { ...manual, mechanism: { ...manual.mechanism, valueAt1: 0.99, valueAt9: 1 } }
      : manual,
  );
  const manuals = names.map(name => {
    const manual = definitions.find(manual => manual.name === name);
    if (!manual) throw new Error(`Missing manual ${name}`);
    return manual;
  });
  const result = compileCharacterManualsV1({
    realm: '大乘',
    state: {
      version: 1, revision: 0,
      learned: manuals.map((manual, index) => ({ manualId: manual.id, level, unlockedLevel: level <= 3 ? 3 : level <= 6 ? 6 : 9, slot: (5 + index) as ManualSlotV1 })),
      build: { slots: manuals.map((manual, index) => ({ slot: (5 + index) as ManualSlotV1, manualId: manual.id })) },
    },
  }, definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.projection;
}

const strikeId = 'lingxiao.skill.triple';
function controlledStrike(effects: SkillDef['effects'] = [{ type: EffectType.Strike, kind: 'physical' }]): SkillDef {
  const skill = realSkill(strikeId);
  return {
    ...skill, tags: [SkillTag.Physical], targeting: { side: TargetSide.Enemy, count: 1 },
    effects, successEffects: undefined, costHp: undefined, randomHpCost: undefined, costMp: undefined,
    successCostHp: undefined, successCostMp: undefined,
    requireHpRatio: undefined, requireHpAboveRatio: undefined, recoveryStatusId: undefined,
  };
}

function setup(options: {
  names?: string[]; targetNames?: string[]; level?: number; skills?: SkillDef[];
  ally?: boolean; secondary?: boolean; guaranteedChance?: boolean;
  hp?: number; mp?: number; maxMp?: number; sourceSpeed?: number; targetSpeed?: number;
  seed?: number;
  statusDefs?: StatusDef[];
} = {}) {
  const own = projection(options.names ?? [], options.level, options.guaranteedChance);
  const opponent = projection(options.targetNames ?? [], options.level, options.guaranteedChance);
  const skills = options.skills ?? [controlledStrike()];
  const attrs = { hp: options.hp ?? 10000, maxHp: 10000, mp: options.mp ?? 10000, maxMp: options.maxMp ?? 10000,
    physicalAtk: 1000, magicAtk: 1000, physicalDef: 0, magicDef: 0, speed: options.sourceSpeed ?? 20,
    critRate: 0, spellCritRate: 0, physicalFuryRate: 0 };
  const input: CreateBattleInput = {
    seed: options.seed ?? 42,
    versions: COMBAT_V6_BASE_PROJECTION_VERSIONS,
    ruleset: {
      ...createDaoyouRuleset({ formulas: {
        baseDamage: ({ source, target, coeff, power, kind, fury, furyMultiplier }) => kind === DamageKind.Fixed ? power :
          Math.max(1, ((kind === DamageKind.Spell ? source.attrs.magicAtk - target.attrs.magicDef : source.attrs.physicalAtk * (fury ? furyMultiplier ?? 1 : 1) - target.attrs.physicalDef) * coeff) + power),
        normalAttackHitChance: () => 1,
        sealHitChance: () => 1, sealChanceCeil: 1,
        fluctuationMin: 1, fluctuationMax: 1, defendPhysicalFactor: 1,
      } }),
      decideCommand: () => ({ type: CommandType.Defend }),
    },
    skills: [...skills, ...own.skills, ...opponent.skills],
    statusDefs: classifyManualStatuses([...sectStatuses, ...BEAST_STATUS_DEFS, ...(options.statusDefs ?? []), ...own.statusDefs, ...opponent.statusDefs]),
    units: [
      { id: 'a', name: 'a', side: 0, kind: 'player', level: 10, attrs,
        skills: skills.map(skill => skill.id), skillLevels: Object.fromEntries(skills.map(skill => [skill.id, 10])), passives: own.passiveSkillIds },
      { id: 'b', name: 'b', side: 1, kind: 'player', level: 10, attrs: { ...attrs, hp: 10000, speed: options.targetSpeed ?? 10 },
        skills: skills.map(skill => skill.id), skillLevels: Object.fromEntries(skills.map(skill => [skill.id, 10])), passives: opponent.passiveSkillIds },
      ...(options.ally ? [{ id: 'ally', name: 'ally', side: 0 as const, kind: 'player' as const, attrs: { ...attrs, hp: 5000, speed: 1 } }] : []),
      ...(options.secondary ? [{ id: 'secondary', name: 'secondary', side: 1 as const, kind: 'player' as const, attrs: { ...attrs, speed: 1 } }] : []),
    ],
  };
  return { battle: createBattle(input), input };
}

function cast(battle: BattleSession, skillId = strikeId, sourceId = 'a', targetIds = ['b']) {
  battle.submit(sourceId, { type: CommandType.Skill, skillId, targets: targetIds });
  battle.lockAndResolve();
}
function shield(battle: BattleSession, unitId: string, current: number) {
  placeBarrierInstance(battle.unit(unitId), { id: 'fixture', kind: 'fixture', name: 'fixture', current, sourceId: unitId, appliedRound: battle.state.round, remainingRounds: 5 });
}
function barrierTotal(battle: BattleSession, unitId: string) {
  return barriersOf(battle.unit(unitId)).reduce((sum, barrier) => sum + barrier.current, 0);
}

describe('later realm manual battle contracts', () => {
  it('西皇区分主动治疗、恢复、吸血与复活', () => {
    for (const effect of [
      {
        type: EffectType.RestoreHp,
        power: 100,
        targeting: { side: TargetSide.Self },
      },
      { type: EffectType.Strike, kind: 'physical', healInstead: true },
      { type: EffectType.Revive, hpRatio: 0.5 },
    ] satisfies SkillDef['effects']) {
      const skill = controlledStrike([effect]);
      skill.targeting = { side: TargetSide.Ally, includeDowned: true };
      const { battle } = setup({
        names: ['西皇经'],
        skills: [skill],
        hp: 5000,
      });
      cast(battle, skill.id, 'a', ['a']);
      expect(barrierTotal(battle, 'a')).toBe(0);
    }
  });

  it('万毒 reduces beast poison from a fallen enemy, while 太阴 never grants its bonus to owned pets', () => {
    const poison = BEAST_STATUS_DEFS.find(status => status.kind === 'beast.poison')!;
    const { input } = setup({ names: ['太阴真经'], targetNames: ['万毒混元身'] });
    input.units.push({ id: 'pet', name: 'pet', ownerId: 'a', side: 0, kind: 'pet',
      attrs: { hp: 1000, maxHp: 1000, physicalAtk: 1, physicalDef: 0, speed: 1 } });
    const battle = createBattle(input);
    battle.applyStatus('b', poison.id, 3, 'pet');
    battle.unit('pet').flags.dead = true;
    battle.unit('pet').attrs.hp = 0;
    battle.lockAndResolve();
    expect(10000 - battle.unit('b').attrs.hp).toBe(Math.floor(10000 * poison.onTick!.ratioOfMaxHp! * 0.7));
  });

  it('五藏 creates one capped opening barrier and restoring a snapshot does not generate it again', () => {
    const low = setup({ names: ['五藏锻元功'], maxMp: 1000, mp: 1000 });
    const high = setup({ names: ['五藏锻元功'], maxMp: 100000, mp: 1 });
    const lowShield = barrierTotal(low.battle, 'a');
    const highShield = barrierTotal(high.battle, 'a');
    expect(lowShield).toBe(240);
    expect(highShield).toBeGreaterThan(lowShield);
    expect(highShield).toBe(1200);
    expect(high.battle.unit('a').attrs.mp).toBe(1);
    const restored = restoreBattle(high.input, high.battle.snapshot(), [...high.battle.log()]);
    expect(barrierTotal(restored, 'a')).toBe(highShield);
    restored.lockAndResolve();
    expect(barrierTotal(restored, 'a')).toBeLessThanOrEqual(highShield);
    expect(restored.log().filter(event => event.type === EventType.BarrierChanged && event.sourceId === 'a')).toHaveLength(1);
  });

  it('百脉 creates one refreshed shield only after an executed defend, never from a controlled or resting command', () => {
    const normal = setup({ names: ['百脉炼宝决'] }).battle;
    normal.submit('a', { type: CommandType.Defend });
    normal.lockAndResolve();
    expect(barrierTotal(normal, 'a')).toBe(700);
    normal.submit('a', { type: CommandType.Defend });
    normal.lockAndResolve();
    expect(barrierTotal(normal, 'a')).toBe(700);
    expect(barriersOf(normal.unit('a'))).toHaveLength(1);
    const controlled = setup({ names: ['百脉炼宝决'] }).battle;
    controlled.applyStatus('a', 'lingxiao.status.recovery', 2, 'a');
    controlled.submit('a', { type: CommandType.Defend });
    controlled.lockAndResolve();
    expect(barrierTotal(controlled, 'a')).toBe(0);
    const resting = setup({ names: ['百脉炼宝决'] }).battle;
    resting.unit('a').flags.skipNextAction = true;
    resting.submit('a', { type: CommandType.Defend });
    resting.lockAndResolve();
    expect(barrierTotal(resting, 'a')).toBe(0);
  });

  it('杀戮 and 梵圣 include spell copies in one shared action budget, without treating each copy or segment as a new action', () => {
    const spell = realSkill('tianyan.skill.fire');
    spell.effects = [{ type: EffectType.Strike, kind: 'spell', hits: 3 }];
    spell.costMp = undefined;
    const repeat: SkillDef = { id: 'fixture.repeat', name: 'repeat', tags: [SkillTag.Passive],
      targeting: { side: TargetSide.Self }, effects: [], innate: { spellRepeat: { chance: 1, factor: 1 } } };
    const { input } = setup({ names: ['杀戮仙诀', '梵圣真魔功'], skills: [spell], hp: 5000 });
    input.skills!.push(repeat);
    input.units[0]!.passives!.push(repeat.id);
    const battle = createBattle(input);
    cast(battle, spell.id);
    expect(battle.unit('b').attrs.hp).toBe(4000);
    expect(battle.unit('a').attrs.hp).toBe(5350);
    expect(barrierTotal(battle, 'a')).toBe(600);
    expect(battle.log().filter(event => event.type === EventType.BarrierChanged && event.sourceId === 'a')).toHaveLength(1);
  });

  it('古神 reduces only the excess of large physical or spell hits, before shields, and leaves ordinary fixed damage unchanged', () => {
    for (const kind of ['physical', 'spell'] as const) {
      const small = setup({ targetNames: ['古神诀'], skills: [controlledStrike([{ type: EffectType.Strike, kind }])] }).battle;
      cast(small);
      expect(small.unit('b').attrs.hp).toBe(9000);
      const large = setup({ targetNames: ['古神诀'], skills: [controlledStrike([{ type: EffectType.Strike, kind, coeff: 3 }])] }).battle;
      shield(large, 'b', 500);
      cast(large);
      expect(large.unit('b').attrs.hp).toBe(8025);
    }
    const fixed = setup({ targetNames: ['古神诀'], skills: [controlledStrike([{ type: EffectType.Strike, kind: 'fixed', power: 3000 }])] }).battle;
    cast(fixed);
    expect(fixed.unit('b').attrs.hp).toBe(7000);
  });

  it('金刚 prepares on defend, weakens the next enemy whole attack after a next-round hit, and consumes the effect only once', () => {
    const twice = controlledStrike([{ type: EffectType.Strike, kind: 'physical', hits: 2 }]);
    const { battle } = setup({ names: ['金刚仙天功'], skills: [twice] });
    battle.submit('a', { type: CommandType.Defend });
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'character_manual.jingang_xian.ready')).toBe(true);
    battle.submit('a', { type: CommandType.Skill, skillId: strikeId, targets: ['b'] });
    cast(battle, strikeId, 'b', ['a']);
    expect(battle.unit('a').attrs.hp).toBe(8700);
    expect(statusesOf(battle.unit('b')).some(status => status.kind === 'character_manual.jingang_xian.weaken')).toBe(false);
    cast(battle, strikeId, 'b', ['a']);
    expect(battle.unit('a').attrs.hp).toBe(6700);
    const blocked = setup({ names: ['金刚仙天功'] }).battle;
    blocked.submit('a', { type: CommandType.Defend });
    blocked.lockAndResolve();
    shield(blocked, 'b', 5000);
    cast(blocked);
    expect(statusesOf(blocked.unit('b')).some(status => status.kind === 'character_manual.jingang_xian.weaken')).toBe(false);
  });

  it('九天保护后续伤害段并在下一回合重置', () => {
    for (const [level, hp] of [
      [1, 7120],
      [9, 7360],
    ] as const) {
      const triple = controlledStrike([
        { type: EffectType.Strike, kind: 'physical', hits: 3 },
      ]);
      const { battle } = setup({
        targetNames: ['九天十地经'],
        level,
        skills: [triple],
      });
      cast(battle);
      expect(battle.unit('b').attrs.hp).toBe(hp);
      cast(battle);
      expect(battle.unit('b').attrs.hp).toBe(2 * hp - 10000);
    }
  });

  it('不灭天功 cleans enemy ordinary numeric debuffs and HP DOT at round start while leaving seals and self-applied negatives intact', () => {
    const { battle } = setup({ names: ['不灭天功'], guaranteedChance: true });
    battle.applyStatus('a', 'youdu.status.siphon', 5, 'b');
    battle.applyStatus('a', 'youdu.status.poison', 5, 'b');
    battle.applyStatus('a', 'tianyan.status.seal', 5, 'b');
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'youdu.status.siphon')).toBe(false);
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'youdu.status.poison')).toBe(true);
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'tianyan.status.seal')).toBe(true);
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'youdu.status.poison')).toBe(false);
    expect(statusesOf(battle.unit('a')).some(status => status.id === 'tianyan.status.seal')).toBe(true);
    battle.applyStatus('a', 'youdu.status.siphon', 5, 'a');
    battle.applyStatus('a', 'youdu.status.poison', 5, 'a');
    battle.lockAndResolve();
    expect(statusesOf(battle.unit('a')).filter(status => ['youdu.status.siphon', 'youdu.status.poison'].includes(status.id))).toHaveLength(2);
  });

  it('不灭经 recovers missing HP on unhurt rounds at most three times, including rounds fully protected by shields', () => {
    const { battle } = setup({ names: ['不灭经'], hp: 5000 });
    shield(battle, 'a', 10000);
    cast(battle, strikeId, 'b', ['a']);
    expect(battle.unit('a').attrs.hp).toBe(5700);
    battle.lockAndResolve();
    battle.lockAndResolve();
    expect(battle.unit('a').attrs.hp).toBe(7100);
    battle.lockAndResolve();
    expect(battle.unit('a').attrs.hp).toBe(7100);
  });

  it('不灭经记录当回合主动支付的气血', () => {
    for (const cost of ['costHp', 'successCostHp'] as const) {
      const skill = controlledStrike();
      skill[cost] = 100;
      const { battle } = setup({
        names: ['不灭经'],
        hp: 5000,
        skills: [skill],
      });
      cast(battle);
      expect(battle.unit('a').attrs.hp).toBe(4900);
    }
  });

  it('炼神 recognizes friendly removal of ordinary seals, without rewarding hostile dispels or unremovable forced rest', () => {
    const cleanse: SkillDef = {
      id: 'test.cleanse', name: '解封', tags: ['support'],
      effects: [{ type: EffectType.ChangeStatuses, selection: { match: { dispelClasses: ['seal'], dispellable: true }, order: 'category', maxCount: 1 },
        change: { operation: 'remove', matchReplacement: true }, guard: 'group', fallbackSelf: true }],
      targeting: { side: TargetSide.Ally, count: 1 },
    };
    const friendly = setup({ names: ['炼神术'], skills: [cleanse], ally: true }).battle;
    friendly.unit('ally').skills = [cleanse.id];
    friendly.applyStatus('a', 'tianyan.status.seal', 3, 'b');
    cast(friendly, cleanse.id, 'ally', ['a']);
    expect(statusesOf(friendly.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(true);
    const hostileCleanse = { ...cleanse, targeting: { side: TargetSide.Enemy, count: 1 } };
    const hostile = setup({ names: ['炼神术'], skills: [hostileCleanse] }).battle;
    hostile.applyStatus('a', 'tianyan.status.seal', 3, 'b');
    cast(hostile, cleanse.id, 'b', ['a']);
    expect(statusesOf(hostile.unit('a')).some(status => status.id === 'tianyan.status.seal')).toBe(false);
    expect(statusesOf(hostile.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(false);
    const rest = setup({ names: ['炼神术'] }).battle;
    rest.applyStatus('a', 'lingxiao.status.recovery', 1, 'a');
    rest.lockAndResolve();
    rest.lockAndResolve();
    expect(statusesOf(rest.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(false);
    // Confusion is a removable control via commandPolicy alone.
    const confusion = { id: 'test.confusion', kind: 'test.confusion', name: '混乱',
      category: StatusCategory.Control, commandPolicy: CommandPolicy.Random };
    const confused = setup({ names: ['炼神术'], statusDefs: [confusion] }).battle;
    confused.applyStatus('a', confusion.id, 1, 'b');
    confused.lockAndResolve();
    confused.lockAndResolve();
    expect(statusesOf(confused.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(true);
    const selfApplied = setup({ names: ['炼神术'] }).battle;
    selfApplied.applyStatus('a', 'tianyan.status.seal', 1, 'a');
    selfApplied.lockAndResolve();
    selfApplied.lockAndResolve();
    expect(statusesOf(selfApplied.unit('a')).some(status => status.kind === 'character_manual.lianshen.respite')).toBe(false);
  });

  it('原始 does not recognize later segments of the first use, but resists the next whole repeated attack', () => {
    const triple = controlledStrike([{ type: EffectType.Strike, kind: 'physical', hits: 3 }]);
    const { battle } = setup({ targetNames: ['原始真解'], skills: [triple] });
    cast(battle);
    expect(battle.unit('b').attrs.hp).toBe(7000);
    cast(battle);
    expect(battle.unit('b').attrs.hp).toBe(4750);
  });
});
