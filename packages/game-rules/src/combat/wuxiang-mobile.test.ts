import { describe, expect, it, vi } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core';
import type { BattleSession, Command, LineupUnit, Ruleset, SkillDef } from '@daoyou/combat-core';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { WUXIANG_PATH_ID as PATH, WUXIANG_RESOURCE_ID as RESOURCE, WUXIANG_SKILL_ID as SKILL, WUXIANG_STATUS_ID as STATUS, WUXIANG_V6_DEFINITION as SECT } from '@daoyou/game-content/sects/wuxiang';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { createEmptySectCombatProgressV6 } from '../sects/build-state.js';
import { connectedMeridianSelection } from '../sects/meridian-selection.js';
import { observeAutoBattle } from './auto-observation.js';
import { visibleOutgoingDamage, visibleSealHitChance } from './auto-scoring.js';
import { rankAutoActions } from './auto-utility.js';
import { daoyouRulesetV6 } from './daoyou/index.js';

const ruleset: Ruleset = { ...daoyouRulesetV6,
  formulas: { ...daoyouRulesetV6.formulas, fluctuationMin: 1, fluctuationMax: 1, sealHitChance: () => 1, sealChanceCeil: 1 } };
const foe = (id: string, slot: number): LineupUnit => ({
  id, name: id, side: 1, kind: 'player', slot, level: 120,
  attrs: { hp: 30000, maxHp: 30000, magicDef: 400, speed: 100 },
});
const heal = { id: 'test.heal', name: '化冰', tags: ['support' as const], targeting: { side: 'ally' as const },
  effects: [{ type: 'heal' as const, power: 9999, fixedBase: true }] };

function setup(seed = 1, pathId: string = PATH.Compassion, slots: number[] = [], level = 120) {
  const path = SECT.paths.find(item => item.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('wuxiang', path.id, Object.fromEntries(SECT.methods.map(method => [method.id, level])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(loadout => loadout.pathId === pathId)!.nodeIds =
    slots.map((slot, i) => path.nodes.find(item => item.layer === i + 1 && item.slot === slot)!.id);
  const compiled = compileSectDefinitionV6({ definition: SECT, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const build = compiled.projection;
  return {
    seed, ruleset, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    skills: [...build.skills, heal], statusDefs: build.statusDefs,
    units: [
      { id: 's', name: '无相', side: 0, kind: 'player', slot: 0, level, resources: [
        ...build.resources, { id: 'combat.resource.rage', name: '战意', current: 130, max: 150 },
      ], attrs: { hp: 30000, maxHp: 30000, mp: 8000, maxMp: 8000, magicAtk: 500, speed: 70 },
      skills: build.activeSkillIds, passives: build.passiveSkillIds, skillLevels: build.skillLevels,
      skillOverrides: Object.fromEntries(build.skillOverrides.map(skill => [skill.id, skill])) },
      { id: 'a', name: '同伴', side: 0, kind: 'player', slot: 1, level: 120,
        attrs: { hp: 30000, maxHp: 30000, speed: 150, physicalAtk: 5000 } },
      foe('e', 0), { ...foe('f', 1), skills: [heal.id] }, foe('g', 2), foe('h', 3), foe('i', 4), foe('j', 5),
    ] satisfies LineupUnit[],
  };
}

function cast(skillId: string, ...targets: string[]): Command {
  return { type: 'skill', skillId, targets };
}

function round(battle: BattleSession, skill: Command, commands: Record<string, Command> = {}) {
  battle.submit('s', skill);
  for (const id of ['a', 'e', 'f', 'g', 'h', 'i', 'j']) {
    if (!battle.unit(id).flags.dead && !battle.unit(id).flags.downed) {
      battle.submit(id, commands[id] ?? (id === 'a' ? { type: 'defend' } : { type: 'attack', target: 's' }));
    }
  }
  const cursor = battle.log().length;
  battle.lockAndResolve();
  return battle.log().slice(cursor);
}

const count = (battle: BattleSession, color: string) => battle.unit('s').resources.find(value => value.id === color)!;

describe('无相禅宗手游规则', () => {
  it('两派第六层各列都连向唯一中心终点，默认战术只用新技能', () => {
    for (const path of SECT.paths) {
      const choices = path.nodes.filter(node => node.layer === 7 && !node.automatic);
      expect(choices).toHaveLength(1);
      expect(choices[0].slot).toBe(2);
      for (const slot of [1, 2, 3]) {
        const route = path.nodes.filter(node => node.layer < 7 && node.slot === slot);
        expect(connectedMeridianSelection(path, [...route.map(node => node.id), choices[0].id])).toContain(choices[0].id);
      }
      const defaults = defaultAutoStrategy(path.id);
      expect(defaults?.rules.every(rule => rule.action.type !== 'skill' ||
        SECT.skills.map(skill => skill.definition.id).includes(rule.action.skillId))).toBe(true);
    }
  });

  it('混色依入队先后溢出，跨回合恢复保留顺序，护盾使用施放时念数', () => {
    const input = setup();
    const battle = createBattle(input);
    round(battle, cast(SKILL.Pierce, 'e'));
    round(battle, cast(SKILL.Strike, 'e'));
    expect(count(battle, RESOURCE.Still).positions).toEqual([0]);
    expect(count(battle, RESOURCE.Fierce).positions).toEqual([1]);

    const restored = restoreBattle(input, battle.snapshot(), battle.log());
    const events = round(restored, cast(SKILL.Strike, 'e'));
    expect(events).toEqual(round(battle, cast(SKILL.Strike, 'e')));
    expect(count(restored, RESOURCE.Fierce).positions).toEqual([0, 1]);
    expect(events.some(event => event.type === 'mechanicTriggered' && event.name === '寂念溢出')).toBe(true);
    round(restored, cast(SKILL.Ward, 'a'));
    const ward = restored.unit('a').statuses.find(effect => effect.id === STATUS.Ward);
    expect(ward?.damageTakenSpell).toBeCloseTo(0.9);
    expect(restored.unit('a').barriers[0]?.current).toBe(1050);
    expect(count(restored, RESOURCE.Fierce).current).toBe(2);
  });

  it('开藏期间只有斩业火本体享受开藏的法防忽视', () => {
    const battle = createBattle(setup());
    round(battle, cast(SKILL.Open, 's'));
    for (let i = 0; i < 3; i++) round(battle, cast(SKILL.Pierce, 'e'));
    expect(count(battle, RESOURCE.Still).current).toBe(3);

    const events = round(battle, cast(SKILL.Pierce, 'e'));
    const damage = events.flatMap(event => event.type === 'damage' && event.sourceId === 's'
      ? [[event.targetId, event.amount]] : []);
    expect(damage).toEqual([['e', 465], ['f', 465], ['g', 427]]);
  });

  it('已有冰封与休息重合时，同一次主行动消耗冰封', () => {
    const battle = createBattle(setup());
    round(battle, cast(SKILL.Strike, 'e'));
    expect(battle.unit('e').statuses.some(effect => effect.id === STATUS.Ice)).toBe(true);
    battle.unit('e').flags.skipNextAction = true;

    const events = round(battle, { type: 'defend' });
    expect(events).toContainEqual({ type: 'statusRemoved', unitId: 'e', statusId: STATUS.Ice, reason: 'consumed' });
    expect(events).toContainEqual({ type: 'actionSkip', unitId: 'e', reason: 'rest' });
    expect(round(battle, { type: 'defend' })).toContainEqual(expect.objectContaining({ type: 'actionStart', unitId: 'e' }));
  });

  it('按两枚寂念扣五个目标的法力，并保留另一色', () => {
    const battle = createBattle(setup());
    round(battle, cast(SKILL.Pierce, 'e'));
    round(battle, cast(SKILL.Pierce, 'e'));
    const quote = battle.queryCommands('s').skills.find(option => option.skillId === SKILL.Stars)!;
    expect([quote.targetCount, quote.costs.mp]).toEqual([5, 250]);
    const events = round(battle, cast(SKILL.Stars, 'e'));
    expect(events.filter(e => e.type === 'damage' && e.sourceId === 's').map(e => e.amount)).toEqual([606, 606, 606, 606, 606]);
    expect(count(battle, RESOURCE.Still).current).toBe(0);
  });

  it.each([[SKILL.Strike, 14], [SKILL.Burn, 18]] as const)(
    '%s 的有效段数以百分数传入实战与自动估分的封印公式',
    (skillId, basePercent) => {
      const input = setup();
      const sealHitChance = vi.fn(daoyouRulesetV6.formulas.sealHitChance);
      input.ruleset = { ...ruleset, formulas: { ...daoyouRulesetV6.formulas, sealHitChance } };
      const battle = createBattle(input);
      const observed = observeAutoBattle(battle.snapshot(), 's', input.statusDefs);
      const candidate = rankAutoActions(observed, 's', input.skills, input.statusDefs, battle.queryCommands('s'))
        .find(({ command }) => command.type === 'skill' && command.skillId === skillId && command.targets[0] === 'e')!;
      const source = observed.units.find(unit => unit.id === 's')!;
      expect(candidate.benefits.control).toBeCloseTo(14 * visibleSealHitChance(source, 120, 120, basePercent));

      round(battle, cast(skillId, 'e'));
      expect(sealHitChance).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 's' }), expect.objectContaining({ id: 'e' }),
        120, basePercent, 0, daoyouRulesetV6.formulas.sealChanceCeil,
      );
    },
  );

  it('一劫为魔的附伤与当段法伤一起承受结果减免', () => {
    const input = setup();
    const mitigation: SkillDef = {
      id: 'test.spell-mitigation', name: '承伤减免', tags: ['passive'], targeting: { side: 'self' }, effects: [],
      modifiers: [{ when: { requireKind: 'spell', damageOrigins: ['action-direct'] }, damageTakenBonus: -0.08 }],
    };
    input.skills.push(mitigation);
    input.units[2].passives = [mitigation.id];
    const events = round(createBattle(input), cast(SKILL.Burn, 'e'));
    expect(events.filter(event => event.type === 'damage' && event.sourceId === 's').map(event => event.amount))
      .toEqual([242, 242, 242]);
  });

  it('自动估分只给魔临无间命中本人火纹的寂念伤害加成', () => {
    const input = setup();
    const battle = createBattle(input);
    const observed = observeAutoBattle(battle.snapshot(), 's', input.statusDefs);
    const source = observed.units.find(unit => unit.id === 's')!;
    const target = observed.units.find(unit => unit.id === 'e')!;
    const options = battle.queryCommands('s');
    const offense = () => rankAutoActions(observed, 's', input.skills, input.statusDefs, options)
      .find(({ command }) => command.type === 'skill' && command.skillId === SKILL.Overload && command.targets[0] === 'e')!
      .benefits.offense;
    const baseline = offense();
    const fire = {
      id: STATUS.Fire, kind: 'wuxiang.fire_mark', sourceId: 'a', remainingRounds: 4, stacks: 1,
      appliedRound: 1, speedMod: 0, attrMods: {}, damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
    };
    target.statuses.push(fire);
    expect(offense()).toBe(baseline);

    fire.sourceId = source.id;
    const stillDamage = visibleOutgoingDamage({ source, family: 'spell', coeff: 0.50, targetCount: 1, power: 72, skillLevel: 120 });
    expect(offense() - baseline).toBeCloseTo(stillDamage * 0.10 / source.attrs.maxHp * 100);
  });

  it('开藏扩为三格，终点与开藏只合并判一次，驱散保留最早两念', () => {
    const dispel = { id: 'test.dispel', name: '驱散', tags: ['support' as const],
      targeting: { side: 'enemy' as const },
      effects: [{ type: 'dispel' as const, statusIds: [STATUS.Open], maxCount: 1 }] };
    const input = setup(1, PATH.Compassion, [1, 1, 1, 1, 1, 1, 2]);
    input.skills.push(dispel);
    input.units[3].skills = [dispel.id];
    const battle = createBattle(input);
    round(battle, cast(SKILL.Open, 's'));
    expect(count(battle, RESOURCE.Still).max).toBe(3);
    const charge = round(battle, cast(SKILL.Pierce, 'e'));
    expect(charge.filter(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.extra_thought'))
      .toEqual([expect.objectContaining({ chance: 0.70 })]);
    for (let i = 0; i < 2 && count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current < 3; i++) {
      round(battle, cast(SKILL.Strike, 'e'));
    }
    expect(count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current).toBe(3);
    const events = round(battle, { type: 'defend' }, { f: cast(dispel.id, 's') });
    expect(count(battle, RESOURCE.Still).max).toBe(2);
    expect(count(battle, RESOURCE.Still).current + count(battle, RESOURCE.Fierce).current).toBe(2);
    expect(events.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.overflow')).toBe(false);
  });

  it('破冰追击享受开藏的法防忽视，不扣费或产念，治疗化冰不会追击', () => {
    let followed = false;
    let observedMelt = false;
    for (let seed = 1; seed <= 24 && (!followed || !observedMelt); seed++) {
      const input = setup(seed, PATH.Wrath, [1, 1, 1, 1, 1, 1, 2]);
      const battle = createBattle(input);
      round(battle, cast(SKILL.Open, 's'));
      round(battle, cast(SKILL.Strike, 'e'));
      expect(battle.unit('e').statuses.some(s => s.id === STATUS.Ice)).toBe(true);
      if (!observedMelt) {
        const healing = createBattle(input);
        round(healing, cast(SKILL.Strike, 'e'));
        // 治疗者在目标之前行动，冰层不会被该目标的主行动先消耗。
        healing.unit('f').attrs.speed = 170;
        const log = round(healing, { type: 'defend' }, { f: cast(heal.id, 'e') });
        observedMelt = log.some(event => event.type === 'statusRemoved' && event.reason === 'barrier-melted');
        expect(log.some(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.ice_followup')).toBe(false);
      }
      const before = count(battle, RESOURCE.Fierce).current;
      const log = round(battle, { type: 'defend' }, { a: { type: 'attack', target: 'e' } });
      if (!log.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.ice_followup')) continue;
      followed = true;
      const damage = log.flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []);
      expect(damage).toEqual([250, 250]);
      expect(count(battle, RESOURCE.Fierce).current).toBe(before);
      expect(log.some(event => event.type === 'mpCost' && event.unitId === 's')).toBe(false);
    }
    expect([followed, observedMelt]).toEqual([true, true]);
  });

  it('火纹只附首目标，额外蓄念和绝技的费用均按各自入口结算', () => {
    let marked = false;
    for (let seed = 1; seed <= 16 && !marked; seed++) {
      const battle = createBattle(setup(seed, PATH.Compassion, [1, 1, 1, 1, 1, 1, 2]));
      const charge = round(battle, cast(SKILL.Pierce, 'e'));
      expect(charge.find(event => event.type === 'chanceResolved' && event.branchId === 'wuxiang.extra_thought')).toMatchObject({ chance: 0.30 });
      const next = round(battle, cast(SKILL.Stars, 'e'));
      marked = next.some(event => event.type === 'statusApplied' && event.statusId === STATUS.Fire);
      if (marked) expect(next.filter(e => e.type === 'statusApplied' && e.statusId === STATUS.Fire)).toEqual([{ type: 'statusApplied', unitId: 'e', statusId: STATUS.Fire, duration: 4 }]);
      const castUltimate = round(battle, cast(SKILL.Overload, 'e'));
      expect(castUltimate.some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'wuxiang.ultimate')).toBe(true);
      expect(castUltimate.find(e => e.type === 'resourceChanged' && e.resourceId === 'combat.resource.rage')).toMatchObject({ before: 130, after: 0 });
    }
    expect(marked).toBe(true);
  });
});
