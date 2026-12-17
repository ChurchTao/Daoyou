import { combatV6Units } from '../combat/presentation.js';
import { readMemory } from '@daoyou/combat-core/memory';
import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { isResting, barriersOf, statusesOf, effectiveAttrs, healTakenFactor } from '@daoyou/combat-core/units';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

const sect = structuredClone(LINGXIAO_V6_DEFINITION);
for (const path of sect.paths) path.requiresConnectedNodes = false; // Test individual effects independently of their prerequisite branches.
const S = (id: string) => 'lingxiao.skill.' + id;
const T = (id: string) => 'lingxiao.status.' + id;
const rage = 'combat.resource.rage';
const ruleset = { ...createDaoyouRuleset({ formulas: {
  normalAttackHitChance: () => 1, sealHitChance: () => 1, sealChanceCeil: 1,
  physicalFluctuationMin: 1, physicalFluctuationMax: 1,
  fluctuationMin: 1, fluctuationMax: 1, defendPhysicalFactor: 1,
  baseDamage: ({ source, target, coeff, power, kind }) => kind === 'fixed' || kind === 'spell' ? power
    : Math.max(1, Math.floor((source.attrs.physicalAtk - target.attrs.physicalDef + power) * coeff)),
} }), deferredPlayerCommands: true, protectionTargetRatio: .5 };
const magic: SkillDef = { id: 'spell', name: '破盾法术', tags: ['spell'], targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'spell', power: 2700 }] };
const revive: SkillDef = { id: 'revive', name: '复活', tags: ['support'], targeting: { side: 'ally', includeDowned: true }, effects: [{ type: 'revive', hpRatio: .5 }] };

function setup({ path = 'guiyi', nodes = [], level = 120, seed = 12, statusDefs = [], extras = [] }: {
  path?: 'guiyi' | 'zhanchen'; nodes?: string[]; level?: number; seed?: number; statusDefs?: StatusDef[]; extras?: SkillDef[];
} = {}) {
  const progress = createEmptySectCombatProgressV6(sect.id, 'lingxiao.path.' + path,
    Object.fromEntries(sect.methods.map(method => [method.id, level])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(loadout => loadout.pathId === progress.activePathId)!.nodeIds =
    nodes.map(node => 'lingxiao.node.' + path + '.' + node);
  const compiled = compileSectDefinitionV6({ definition: sect, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const p = compiled.projection;
  const source: LineupUnit = { id: 's', name: '剑修', kind: 'player', side: 0, slot: 0, level: 180,
    attrs: { hp: 10000, maxHp: 10000, mp: 10000, speed: 100, physicalAtk: 1000, physicalDef: 0, physicalFuryRate: 0, critRate: 0 },
    skills: p.activeSkillIds, passives: p.passiveSkillIds, skillLevels: p.skillLevels, skillOverrides: p.skillOverrides,
    resources: [{ id: rage, name: '战意', current: 150, max: 150 }] };
  const input = { seed, versions, ruleset, skills: [...p.skills, magic, revive, ...extras], statusDefs: [...p.statusDefs, ...statusDefs],
    units: [source, ...Array.from({ length: 4 }, (_, i): LineupUnit => ({
      id: 't' + i, name: '敌方 ' + i, kind: 'player', side: 1, slot: i, level: 180,
      attrs: { hp: 10000, maxHp: 10000, speed: 15 - i, physicalAtk: 200, physicalDef: 100, physicalFuryRate: 0, critRate: 0 },
      skills: [magic.id, revive.id],
    }))] };
  return { b: createBattle(input), input };
}
type Battle = ReturnType<typeof setup>['b'];
const defend: Command = { type: 'defend' };
const attack = (target = 's'): Command => ({ type: 'attack', target });
const cast = (name: string, target = 't0'): Command => ({ type: 'skill', skillId: S(name), targets: [target] });
const option = (b: Battle, name: string) => b.queryCommands('s').skills.find(skill => skill.skillId === S(name))!;
const status = (b: Battle, id: string, name: string) => statusesOf(b.unit(id)).find(status => status.id === T(name));
const damage = (b: Battle, source: string, target: string) =>
  b.log().flatMap(event => event.type === 'damage' && event.sourceId === source && event.targetId === target ? [event.amount] : []);
const round = (b: Battle, command = defend, others: Record<string, Command> = {}) => {
  for (const u of b.state.units) {
    if (!u.flags.dead && !u.flags.downed) b.submit(u.id, u.id === 's' ? command : others[u.id] ?? defend);
  }
  b.lockAndResolve();
};

function formalBattle(options: Parameters<typeof setup>[0] = {}) {
  const { input } = setup(options);
  return createBattle({ ...input, ruleset: createDaoyouRuleset({ formulas: {
    physicalFluctuationMin: 1, physicalFluctuationMax: 1, defendPhysicalFactor: 1,
  } }) });
}

describe('红尘剑宗手游机制', () => {
  it.each([
    { path: 'zhanchen', node: 'keen_edge', name: '惊锋', bonus: '4%' },
    { path: 'guiyi', node: 'mad_blade', name: '狂戈', bonus: '72点' },
  ] as const)('$name 仅在击倒后显示，倒地清空', ({ path, node, name, bonus }) => {
    const { b, input } = setup({ path, nodes: [node] });
    const shown = () => combatV6Units(b.snapshot(), input.statusDefs)[0]!.statuses.find(s => s.name === name);
    expect(shown()).toBeUndefined();
    for (const target of ['t0', 't1']) {
      b.unit(target).attrs.hp = 1;
      round(b, cast('shadow_strike', target));
    }
    expect(shown()).toMatchObject({ stacks: 2, untilBattleEnd: true, description: expect.stringContaining(bonus) });
    b.unit('s').attrs.hp = 1;
    round(b, defend, { t2: { type: 'skill', skillId: magic.id, targets: ['s'] } });
    expect(b.unit('s').flags.downed).toBe(true);
    expect(shown()).toBeUndefined();
  });

  it('正式公式下断尘各段共用破防门槛，临渊分伤先于修炼平值', () => {
    const run = (name: string) => {
      const b = formalBattle();
      b.unit('s').attrs.attackCultivate = 12;
      for (const id of ['t0', 't1', 't2', 't3']) b.unit(id).attrs.physicalDef = 1000;
      round(b, cast(name));
      return b.log().flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
    };
    // 物攻 1000 × 1.08，保底 108 后加 120。修炼乘 1.1 后加 25。
    const expected = (factor: number) => Math.floor(228 * factor * 1.1 + 25);
    expect(run('triple')).toEqual([1, 1.1, 1.2].map(expected));
    expect(run('formation')).toEqual([1, 0.85, 0.6, 0.5].map(expected));
  });

  it.each([60, 90, 120, 180])('万锋归一按心法 %i 级逐段加附伤再乘 60%%，修炼平值不折减', level => {
    const b = formalBattle({ level });
    b.unit('s').attrs.attackCultivate = 12;
    b.unit('t0').attrs.physicalDef = 500;
    round(b, cast('rage_finisher'));
    const perHit = Math.floor((580 + level) * 0.6 * 1.1 + 25);
    expect(damage(b, 's', 't0')).toEqual(Array(5).fill(perHit));
  });

  it('正式公式下惊雷反击和惊鸿首击无附伤，长驱的重创独立结算', () => {
    const b = formalBattle();
    round(b, cast('waiting', 's'), { t0: attack() });
    expect(damage(b, 's', 't0')).toEqual([980]);
    b.unit('t1').attrs.hp = 1;
    round(b, cast('shadow_strike', 't1'));
    expect(damage(b, 's', 't1')).toEqual([980]);
    round(b, cast('long_drive', 't2'));
    expect(damage(b, 's', 't2')).toEqual([1320, 360]);
  });

  it('正式公式下破极先加物攻，四剑击倒后按各段结果半伤追击', () => {
    const b = formalBattle({ path: 'zhanchen', nodes: ['invincible'] });
    round(b, cast('sword_aura', 's'));
    b.unit('t0').attrs.hp = 1;
    b.unit('t1').attrs.hp = 9000;
    round(b, cast('triple'));
    const base = (1000 + 120) * 1.08 - 100 + 120;
    expect(damage(b, 's', 't0')).toEqual([Math.floor(base * 0.85)]);
    expect(damage(b, 's', 't1')).toEqual([0.85, 0.95, 1.05, 1.15].map(k => Math.floor(base * k * 0.5)));
  });

  it('断尘半血可用，费用只抽一次，逐段先扣防加附伤再乘倍率，下一回合剑息', () => {
    const { b } = setup();
    b.unit('s').attrs.hp = 4999;
    expect(option(b, 'triple').executionReasons).toContain('hp-requirement');
    round(b, cast('triple'));
    expect(damage(b, 's', 't0')).toEqual([]);
    expect(b.unit('s').attrs.hp).toBe(4999);
    b.unit('s').attrs.hp = 5000;
    expect(option(b, 'triple').costs).toMatchObject({ hp: 1300, hpRange: [700, 1300], mp: 0 });
    round(b, cast('triple'));
    expect(damage(b, 's', 't0')).toEqual([1020, 1122, 1224]);
    expect(b.log().filter(event => event.type === 'hpCost')).toHaveLength(1);
    expect((5000 - b.unit('s').attrs.hp) % 100).toBe(0);
    expect(isResting(b.unit('s'))).toBe(true);
    round(b, cast('triple'));
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'rest' }));
  });

  it.each([50, 150])('剑息在休息行动前后均免疫封印（敌方速度 %i）', (speed) => {
    const seal: SkillDef = { id: 'test.seal', name: '封印', tags: ['seal'], targeting: { side: 'enemy' },
      effects: [{ type: 'applyStatus', statusId: 'test.sealed', hit: 'seal', duration: 2 }] };
    const sealed: StatusDef = { id: 'test.sealed', name: '封印', kind: 'test.sealed', category: 'control', isSeal: true, sealScope: 'all' };
    const { input } = setup({ extras: [seal], statusDefs: [sealed] });
    input.units[1].skills!.push(seal.id);
    input.units[1].attrs.speed = speed;
    const b = createBattle(input);
    const sealCommand: Command = { type: 'skill', skillId: seal.id, targets: ['s'] };

    round(b, cast('triple'));
    const cursor = b.log().length;
    round(b, attack('t0'), { t0: sealCommand });
    const recoveryTurn = b.log().slice(cursor);
    expect(recoveryTurn).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'rest' }));
    expect(recoveryTurn).toContainEqual(expect.objectContaining({ type: 'miss', sourceId: 't0', targetId: 's', kind: 'seal' }));
    expect(statusesOf(b.unit('s')).some(effect => effect.id === sealed.id)).toBe(false);

    round(b, defend, { t0: sealCommand });
    expect(statusesOf(b.unit('s')).some(effect => effect.id === sealed.id)).toBe(true);
  });

  it('无敌替换整组倍率，山河每次施放仅判一次且保持三段', () => {
    const four = setup({ path: 'zhanchen', nodes: ['invincible'] }).b;
    round(four, cast('triple'));
    expect(damage(four, 's', 't0')).toEqual([867, 969, 1071, 1173]);
    expect(isResting(four.unit('s'))).toBe(true);
    const outcomes = new Set<boolean>();
    for (let seed = 1; seed <= 24; seed += 1) {
      const { b } = setup({ nodes: ['mountains'], seed });
      round(b, cast('triple'));
      const rolls = b.log().filter(event => event.type === 'chanceResolved' && event.branchId === S('triple') + '.recovery');
      expect(rolls).toHaveLength(1);
      expect(rolls[0]).toMatchObject({ chance: .15, success: !isResting(b.unit('s')) });
      if (rolls[0].type === 'chanceResolved' && rolls[0].success)
        expect(b.log().some(event => event.type === 'statusApplied' && event.statusId === T('recovery'))).toBe(false);
      outcomes.add(isResting(b.unit('s')));
      expect(damage(b, 's', 't0')).toHaveLength(3);
    }
    expect(outcomes.size).toBe(2);
  });

  it('临渊按合法目标数收费，80 级开始选中第四个目标', () => {
    const early = setup({ level: 79 }).b;
    expect(option(early, 'formation')).toMatchObject({ targetCount: 3, costs: { mp: 120 } });
    const { b } = setup({ level: 80, path: 'zhanchen', nodes: ['breach'] });
    expect(option(b, 'formation')).toMatchObject({ targetCount: 4, costs: { mp: 160 } });
    b.unit('s').attrs.mp = 159;
    round(b, cast('formation', 't3'));
    expect(b.unit('s').attrs.mp).toBe(159);
    expect(damage(b, 's', 't3')).toHaveLength(0);
    b.unit('t2').flags.downed = true;
    b.unit('s').attrs.mp = 120;
    round(b, cast('formation', 't3'));
    expect(b.unit('s').attrs.mp).toBe(0);
    expect(damage(b, 's', 't3')).toEqual([980]);
    const others = [...damage(b, 's', 't0'), ...damage(b, 's', 't1')].sort((a, b) => b - a);
    expect(others).toEqual([901, 656]);
  });

  it('惊雷每回合挡一段，敌方法术击破后使用施放等级和持守时长', () => {
    const { b, input } = setup({ nodes: ['hold_guard', 'sheathe', 'return_blade'] });
    round(b, cast('waiting', 's'), { t0: attack(), t1: attack() });
    expect(barriersOf(b.unit('s'))[0]).toMatchObject({ current: 2740, remainingRounds: 3 });
    expect(damage(b, 't0', 's')).toEqual([]);
    expect(damage(b, 's', 't0')).toHaveLength(1);
    const restored = restoreBattle(input, structuredClone(b.snapshot()), [...b.log()]);
    const replies: Record<string, Command> = {
      t0: attack(), t1: { type: 'skill', skillId: magic.id, targets: ['s'] }, t2: attack(),
    };
    for (const session of [b, restored]) {
      round(session, defend, replies);
      expect(barriersOf(session.unit('s'))).toEqual([]);
      expect(effectiveAttrs(session.unit('s')).physicalAtk).toBe(1240);
      expect(status(session, 's', 'waiting_break')?.remainingRounds).toBe(2);
      expect(status(session, 's', 'waiting')).toBeUndefined();
      round(session);
      round(session);
      expect(effectiveAttrs(session.unit('s')).physicalAtk).toBe(1000);
    }
    expect(restored.snapshot()).toEqual(b.snapshot());
  });

  it('惊鸿按出手前速度取快照，惊雷优先格挡且当次慢速敌手用基础概率', () => {
    const double: SkillDef = { id: 'double', name: '连斩', tags: ['physical'],
      targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'physical', hits: 2 }] };
    const { b } = setup({ path: 'zhanchen', nodes: ['long_shadow', 'guide_blade'], extras: [double] });
    const t0 = b.unit('t0');
    t0.skills.push(double.id);
    round(b, cast('shadow_strike'));
    expect(effectiveAttrs(b.unit('s')).speed).toBe(110);
    expect(status(b, 's', 'shadow')?.remainingRounds).toBe(4);
    round(b, cast('shadow_strike'));
    expect(effectiveAttrs(b.unit('s')).speed).toBe(111);
    round(b, cast('waiting', 's'), { t0: { type: 'skill', skillId: double.id, targets: ['s'] } });
    expect(b.log()).toContainEqual(expect.objectContaining({ type: 'mechanicTriggered', mechanicId: T('waiting') }));
    const rolls = () => b.log().flatMap(e => e.type === 'chanceResolved' && e.branchId === T('shadow') ? [e.chance] : []);
    expect(rolls()).toEqual([expect.closeTo(.15)]);
    t0.attrs.speed = 150;
    round(b, defend, { t0: { type: 'skill', skillId: double.id, targets: ['s'] } });
    expect(rolls()).toEqual([expect.closeTo(.15), .25]);
  });

  it('惊雷到期及攻击封印的边界不产生破盾增伤', () => {
    const seal: StatusDef = { id: 'seal', name: '封攻', kind: 'seal', category: 'control', sealScope: 'attack' };
    const { b } = setup({ statusDefs: [seal] });
    round(b, cast('waiting', 's'));
    b.applyStatus('s', seal.id, 4, 't1');
    round(b, defend, { t0: attack() });
    expect(damage(b, 's', 't0')).toHaveLength(0);
    expect(damage(b, 't0', 's')).toHaveLength(0);
    round(b);
    round(b);
    expect(barriersOf(b.unit('s'))).toEqual([]);
    expect(status(b, 's', 'waiting_break')).toBeUndefined();
  });

  it('朔风整次断尘共享蓄力，保护者替死不给长驱资格', () => {
    const { b } = setup({ path: 'zhanchen', nodes: ['north_wind'] });
    round(b);
    round(b, cast('triple'));
    expect(damage(b, 's', 't0')).toEqual([1101, 1211, 1321]);
    const protectedBattle = setup().b;
    protectedBattle.unit('t1').attrs.hp = 10;
    round(protectedBattle, attack('t0'), { t1: { type: 'protect', target: 't0' } });
    expect(protectedBattle.unit('t1').flags.downed).toBe(true);
    expect(option(protectedBattle, 'long_drive').canExecuteNow).toBe(false);
  });

  it('蓄势只于低于半血消耗自己的惊雷盾且不触发破盾物攻', () => {
    const { b } = setup({ nodes: ['build_momentum'] });
    round(b, cast('waiting', 's'));
    b.unit('s').attrs.hp = 100;
    expect(option(b, 'triple').costs.hpRange).toEqual([99, 99]);
    expect(option(b, 'triple').canExecuteNow).toBe(true);
    round(b, cast('triple'));
    expect(b.unit('s').attrs.hp).toBe(1);
    expect(barriersOf(b.unit('s'))).toEqual([]);
    expect(status(b, 's', 'waiting_break')).toBeUndefined();
  });

  it('断尘、破极追击和惊雷反击均跳过普攻命中判定', () => {
    const { input } = setup();
    const b = createBattle({ ...input, ruleset: { ...ruleset, formulas: { ...ruleset.formulas,
      normalAttackHitChance: () => { throw new Error('技能不应判定闪避'); },
    } } });
    b.unit('t0').skills.push(S('triple'));
    round(b, cast('waiting', 's'), { t0: { type: 'skill', skillId: S('triple'), targets: ['s'] } });
    expect(damage(b, 's', 't0')).toHaveLength(1);
    round(b, cast('sword_aura', 's'));
    b.unit('t0').attrs.hp = 1;
    b.unit('t1').attrs.hp = 5000;
    round(b, cast('triple'));
    expect(damage(b, 's', 't1')).toHaveLength(3);
  });

  it('破极只为主动直接击倒主目标重放原招攻击段，衍生击倒不延后长驱', () => {
    const { b } = setup();
    round(b, cast('sword_aura', 's'));
    b.unit('t0').attrs.hp = 500;
    b.unit('t1').attrs.hp = 700;
    b.unit('t2').attrs.hp = 700;
    round(b, cast('triple'));
    expect(damage(b, 's', 't0')).toEqual([1140]);
    expect(damage(b, 's', 't1')).toEqual([570, 627]);
    expect(damage(b, 's', 't2')).toEqual([]);
    expect(b.unit('t1').flags.downed).toBe(true);
    expect(readMemory(b.unit('s'), 'lastDirectPhysicalKillRound')).toBe(2);
    for (let i = 0; i < 5; i++) round(b);
    expect(b.state.round).toBe(8);
    expect(option(b, 'long_drive').executionReasons).toContain('skill-condition');
  });

  it('长驱击倒窗口涵盖第 5 回合，命中时当轮流血，同类保留最强并延长', () => {
    const { b } = setup({ path: 'zhanchen', nodes: ['heavy_wound'] });
    b.unit('t0').attrs.hp = 800;
    round(b, attack('t0'));
    expect(option(b, 'long_drive').canExecuteNow).toBe(true);
    for (let i = 0; i < 4; i++) round(b);
    expect(b.state.round).toBe(6);
    round(b, cast('long_drive', 't1'));
    expect(damage(b, 's', 't1')).toEqual([1224, 420]);
    expect(healTakenFactor(b.unit('t1'))).toBe(.7);
    b.applyStatus('t1', T('wound_short'), 3, 't2');
    expect(status(b, 't1', 'wound_heavy')?.remainingRounds).toBe(3);
    expect(healTakenFactor(b.unit('t1'))).toBe(.7);
    expect(option(b, 'long_drive').canExecuteNow).toBe(false);
  });

  it('绝技血线分档、战意门槛和无视保护', () => {
    for (const [hp, hits] of [[8001, 5], [8000, 6], [6000, 7], [4000, 8], [2000, 9]]) {
      const { b } = setup();
      b.unit('s').attrs.hp = hp;
      const resource = b.unit('s').resources[0];
      resource.current = 129;
      expect(option(b, 'rage_finisher').canExecuteNow).toBe(false);
      resource.current = 130;
      expect(option(b, 'rage_finisher').costs.resources).toEqual([{ resourceId: rage, amount: 130 }]);
      round(b, cast('rage_finisher'), { t1: { type: 'protect', target: 't0' } });
      expect(damage(b, 's', 't0')).toEqual(Array.from({ length: hits }, () => 612));
      expect(damage(b, 's', 't1')).toEqual([]);
      expect(b.log().filter(e => e.type === 'protectTrigger')).toEqual([]);
      expect(resource.current).toBeLessThan(130);
    }
  });

  it('绝技三档击倒，与复活重创、回血和两项返战意分别结算', () => {
    for (const level of [60, 90, 120]) {
      const { b } = setup({ nodes: ['rage_refund', 'final_refund'], level });
      b.unit('s').attrs.hp = 5000;
      b.unit('s').resources[0].current = 130;
      b.unit('t0').attrs.hp = 300;
      round(b, cast('rage_finisher'), { t1: { type: 'skill', skillId: revive.id, targets: ['t0'] } });
      expect(b.unit('t0').flags.downed).toBe(false);
      expect(healTakenFactor(b.unit('t0'))).toBe(level >= 90 ? .7 : 1);
      expect(b.unit('s').attrs.hp).toBe(level >= 120 ? 7000 : 5000);
      const refunds = b.log().filter(event => event.type === 'resourceChanged' && event.unitId === 's' && event.after > event.before);
      expect(refunds).toEqual([expect.objectContaining({ before: 0, after: 25 })]);
    }
  });
});
