import { createBattle, effectiveAttrs, restoreBattle } from '@daoyou/combat-core';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import type { Command, CreateBattleInput, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { GUANGHAN_V6_DEFINITION as definition } from '@daoyou/game-content/sects/guanghan';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { AUTO_POLICY_VERSION, automaticCommands } from '../combat/auto.js';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { combatV6Units } from '../combat/presentation.js';
import { sectRegistry } from '../sect-organization/production/productionRuntime.js';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileCurrentSectCombatV6 } from './index.js';
import { canSelectMeridianNode } from './meridian-selection.js';

const [attack, control] = definition.paths;
const skill = (name: string) => 'guanghan.skill.' + name;
const status = (name: string) => 'guanghan.status.' + name;
const cast = (name: string, target = 'e0'): Command => ({
  type: 'skill', skillId: skill(name), targets: target ? [target] : [],
});
function project(path = attack, picks: number[] = [], level = 120) {
  const progress = createEmptySectCombatProgressV6(definition.id, path.id,
    Object.fromEntries(definition.methods.map(method => [method.id, level])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(l => l.pathId === path.id)!.nodeIds = picks.map((slot, i) =>
    path.nodes.find(n => n.layer === i + 1 && n.slot === slot)!.id);
  const result = compileCurrentSectCombatV6({ progress, characterLevel: 180 });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.projection;
}

function fixture(path = attack, picks: number[] = [], damage = 500, seed = 31) {
  const p = project(path, picks);
  const strike: SkillDef = { id: 'test.hit', name: '试伤', tags: ['spell'], targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'fixed', power: damage }] };
  const heal: SkillDef = { id: 'test.heal', name: '试疗', tags: ['support'], targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 300, fixedBase: true }] };
  const wait: SkillDef = { id: 'test.wait', name: '静候', tags: ['support'], targeting: { side: 'self' }, effects: [] };
  const skills = [...p.skills, strike, heal, wait];
  const actor: LineupUnit = {
    id: 's', name: '广寒宫', side: 0, slot: 0, kind: 'player', level: 120,
    tags: p.unitTags, skills: p.activeSkillIds, passives: p.passiveSkillIds,
    skillLevels: p.skillLevels, skillOverrides: p.skillOverrides,
    attrs: { hp: 9000, maxHp: 9000, mp: 2000, maxMp: 2000, speed: 500, physicalAtk: 1000, physicalDef: 200, critRate: 0 },
    resources: [{ id: 'combat.resource.rage', current: 130, max: 150 }],
  };
  const enemies: LineupUnit[] = Array.from({ length: 7 }, (_, slot) => ({
    id: 'e' + slot, name: '对手' + slot, side: 1, slot, kind: 'player', level: 120, skills: [heal.id, wait.id],
    attrs: { hp: 4000, maxHp: 4000, speed: 20, physicalDef: 500 },
    resources: [{ id: 'combat.resource.rage', current: 50, max: 150 }],
  }));
  const bases: number[] = [];
  const input: CreateBattleInput = {
    ruleset: { ...daoyouRulesetV6, formulas: { ...daoyouRulesetV6.formulas,
      fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
      sealHitChance: (_source, _target, _level, base) => { bases.push(base ?? 0); return 1; },
      physicalHitChance: () => 1 } },
    seed, skills, statusDefs: p.statusDefs,
    versions: { ...COMBAT_V6_CHARACTER_BUILD_VERSIONS, autoPolicyVersion: AUTO_POLICY_VERSION },
    units: [actor, { ...actor, id: 'a', slot: 1, skills: [strike.id], passives: [], tags: [], attrs: { speed: 200, hp: 2000, maxHp: 2000 } }, ...enemies],
  };
  let battle = createBattle(input);
  const restore = () => { battle = restoreBattle(input, battle.snapshot(), battle.log()); };
  const unit = (id = 's') => battle.unit(id);
  const find = (name: string, id = 's') => statusesOf(unit(id)).find(s => s.id === status(name));
  const ice = () => [unit('e0').attrs.hp, barriersOf(unit('e0'))[0]?.current ?? 0];
  const auto = (strategy = defaultAutoStrategy(path.id)) => automaticCommands(
    battle.state, 's', skills, id => battle.queryCommands(id, 'current'), { statusDefs: p.statusDefs, strategies: { s: strategy } },
  )[0].command;
  const round = (command: Command, others: Record<string, Command> = {}) => {
    for (const u of battle.state.units) {
      if (u.flags.dead || u.flags.downed) continue;
      battle.submit(u.id, u.id === 's' ? command : others[u.id] ?? (u.id === 'a' ? defend : { type: 'skill', skillId: wait.id, targets: [] }));
    }
    battle.lockAndResolve();
  };
  const preview = () => withCombatV6SkillPreviews(battle.state, skills, p.statusDefs, battle.queryCommands('s', 'current'));
  return { unit, find, ice, round, auto, preview, battle, bases, restore };
}
const hit: Command = { type: 'skill', skillId: 'test.hit', targets: ['e0'] };
const defend: Command = { type: 'defend' };

describe('广寒宫', () => {
  it('云梦山脉接引与转宗共用筑基门槛', () => {
    const palace = sectRegistry.require(definition.id);
    expect(palace.checkAdmission({ playerRace: 'human', realm: '炼气', stage: '圆满' }).allowed).toBe(false);
    expect(palace.checkAdmission({ playerRace: 'human', realm: '筑基', stage: '初期' }).allowed).toBe(true);
  });

  it('六卷分担七招与常驻。第六层各列只通本派中央，左右随之生效', () => {
    expect(project().panel.map(item => item.value)).toEqual([240, 48, 36, 30, 78]);
    expect(project().activeSkillIds).toHaveLength(7);
    for (const path of definition.paths) {
      for (const slot of [1, 2, 3]) {
        const six = path.nodes.filter(n => n.layer < 7 && n.slot === slot);
        expect(path.nodes.slice(-3).map(n => canSelectMeridianNode(path, six.map(s => s.id), n))).toEqual([false, true, false]);
        const build = project(path, [...six.map(s => s.slot), 2]);
        expect(build.passiveSkillIds).toContain('guanghan.passive.' + (path === attack ? 'sea' : 'clear'));
        expect(build.panel.slice(-2).map(p => p.value)).toEqual([72, 72]);
      }
    }
  });
  it('两击只转一次，标记在第三回合末消失，满月群攻补选末位标记者且只收三人法力', () => {
    const { find, unit, round, auto, preview } = fixture();
    expect(find('new')).toBeDefined();
    expect(auto()).toMatchObject(cast('blade'));
    round(cast('blade', 'e6'));
    expect(find('waxing')).toBeDefined();
    expect(find('mark', 'e6')?.remainingRounds).toBe(2);
    expect(auto()).toMatchObject(cast('osmanthus', ''));
    round(cast('osmanthus', ''));
    expect(find('full')).toBeDefined();
    expect(auto()).toMatchObject({ skillId: skill('glory') });
    expect(JSON.stringify(preview().skillPreviews)).toContain('满月 → 下弦月');
    const hp = unit('e6').attrs.hp;
    round(cast('radiance'));
    expect(unit('e6').attrs.hp).toBeLessThan(hp);
    expect(unit().attrs.mp).toBe(1740);
    expect(find('waning')).toBeDefined();
    expect(find('mark', 'e6')).toBeUndefined();
  });
  it('完整轮转后下一招加费，新月步仅重置相位，重复换防不叠加', () => {
    const { unit, find, round } = fixture(attack, [2, 2, 2, 2, 2, 2, 2]);
    for (let i = 0; i < 4; i++) round(cast('blade', 'e' + i));
    expect(find('waves')?.stacks).toBe(1);
    expect(unit().attrs.mp).toBe(1680);
    round(cast('step', ''));
    expect(unit().attrs.mp).toBe(1614);
    round(cast('step', ''));
    expect(effectiveAttrs(unit())).toMatchObject({ speed: 400, physicalDef: 400 });
    expect(find('new')).toBeDefined();
    expect(find('waves')?.stacks).toBe(1);
  });
  it.each([[799, 3200, 1], [800, 3200, 0], [801, 3199, 0]])('扣冰 %i，只有击破才给下次月凝加成', (amount, hp, left) => {
    const { round, ice, find } = fixture(control, [2, 2, 2, 2, 1, 2, 2], amount);
    round(cast('freeze'), { a: hit });
    expect(ice()).toEqual([hp, left]);
    expect(!!find('next')).toBe(left === 0);
    expect(find('focus')?.stacks).toBe(1);
  });
  it('治疗化冰不重复恢复，过期返还余冰', () => {
    const { round, ice, find, restore } = fixture(control);
    round(cast('freeze'), { a: hit });
    restore();
    expect(ice()).toEqual([3200, 300]);
    round(defend, { a: defend, e1: { type: 'skill', skillId: 'test.heal', targets: ['e0'] } });
    expect(ice()).toEqual([3500, 0]);
    expect(find('ice', 'e0')).toBeUndefined();
    round(cast('freeze'), { a: defend });
    expect(ice()).toEqual([2700, 800]);
    round(defend, { a: defend });
    round(defend, { a: defend });
    expect(ice()).toEqual([3500, 0]);
  });
  it('碎玉击实破后重封同一目标，消费终点加成，只扣一次法力并推进一相', () => {
    const { battle, round, unit, ice, find, auto, bases } = fixture(control, [2, 2, 2, 2, 1, 2, 2]);
    expect(auto()).toMatchObject(cast('freeze'));
    round(cast('freeze'), { a: defend });
    expect(ice()).toEqual([3200, 800]);
    const initial = barriersOf(unit('e0'))[0]?.instance;
    round(cast('shatter'), { a: defend });
    expect(barriersOf(unit('e0'))[0]?.instance).not.toBe(initial);
    expect(ice()[1]).toBe(800);
    expect(find('next')).toBeUndefined();
    expect(find('full')).toBeDefined();
    expect(unit().attrs.mp).toBe(1840);
    // 破冰后已无冰，月铭、玄晖、团队与本次破冰加成同时计入。
    expect(bases).toEqual([73, 47 + 3 + 1 + 4 + 6]);
    const displayed = combatV6Units(battle.snapshot(), definition.statuses);
    expect(displayed.find(u => u.id === 's')?.statuses[0].name).toBe('满月');
  });

  it('同一月相结算月刃两段，原有标记从下次攻击起增伤', () => {
    const { round, unit } = fixture();
    round(cast('blade'));
    expect(unit('e0').attrs.hp).toBe(4000 - 2 * 496);
    round(cast('blade'));
    expect(unit('e0').attrs.hp).toBe(4000 - 2 * (496 + 607));
    round(cast('radiance', 'e1'));
    expect(unit('e1').attrs.hp).toBe(4000 - 836);
  });

  it('桂花醉和满月终点独立掷骰，加人不加费，法力不足不掷骰', () => {
    const { battle, round, unit, find } = fixture(attack, [2, 2, 2, 2, 2, 2, 2]);
    round(cast('blade'));
    round(cast('osmanthus', ''));
    unit().attrs.mp = 119;
    round(cast('radiance'));
    expect(find('full')).toBeDefined();
    expect(battle.log().filter(e => e.type === 'chanceResolved' && e.branchId.includes('.extra.'))).toHaveLength(0);
    unit().attrs.mp = 120;
    const count = () => battle.log().filter(e => e.type === 'hit' && e.sourceId === 's').length;
    const before = count();
    round(cast('radiance'));
    const rolls = battle.log().flatMap(e => e.type === 'chanceResolved' && e.branchId.includes('.extra.') ? [e] : []);
    expect(rolls.map(e => e.chance)).toEqual([0.5, 0.9]);
    expect(count() - before).toBe(3 + rolls.filter(r => r.success).length);
    expect(unit().attrs.mp).toBe(0);
  });

  it('满月广寒清辉命中七人，整招推进一相，下一回合调息', () => {
    const { battle, round, unit, find } = fixture();
    round(cast('blade'));
    round(cast('osmanthus', ''));
    const before = battle.log().length;
    round(cast('glory'));
    expect(battle.log().slice(before).filter(e => e.type === 'hit' && e.sourceId === 's')).toHaveLength(7);
    expect(unit().flags.skipNextAction).toBeTruthy();
    expect(find('waning')).toBeDefined();
    round(cast('blade'));
    expect(find('waning')).toBeDefined();
    expect(unit().attrs.mp).toBe(1860);
  });

  it('自定义战术按真实冰量筛选，不满足时留冰', () => {
    const { round, auto } = fixture(control);
    round(cast('freeze'));
    const decision = (amount: number) => auto({ version: 1, rules: [{
      action: { type: 'skill', skillId: skill('shatter') }, target: 'best', onlyWhenMatched: true,
      conditions: [{ type: 'targetStatus', kind: status('ice'), present: true, ownedBySelf: false,
        iceAmount: { comparison: 'lte', amount } }],
    }], fallback: 'defend' });
    expect(decision(799)).toMatchObject(defend);
    expect(decision(800)).toMatchObject(cast('shatter'));
  });

  it('同源叠印最多三层，击倒灵兽时保留原印的来源和期限', () => {
    const { round, find, unit } = fixture(attack, [2, 3]);
    const pet = unit('e1');
    pet.kind = 'pet';
    pet.ownerId = 'e0';
    pet.attrs.hp = pet.attrs.maxHp = 15000;
    for (let i = 0; i < 4; i++) round(cast('blade', 'e1'));
    expect(find('mark', 'e1')?.stacks).toBe(3);
    pet.attrs.hp = 1;
    round(cast('blade', 'e1'));
    expect(find('mark', 'e0')).toMatchObject({ sourceId: 's', stacks: 3, remainingRounds: 1 });
    expect(find('mark', 'e1')).toBeUndefined();
  });

  it('血量只剩一点时不造冰。封存量受霜华与当前速度影响，玉衡换防取刷新前速度', () => {
    const { round, unit, ice, find } = fixture(control, [2, 2, 1, 2, 2]);
    unit('e0').attrs.hp = 1;
    round(cast('freeze'));
    expect(find('ice', 'e0')).toBeUndefined();
    unit('e0').attrs.hp = 4000;
    round(cast('step', ''));
    expect(effectiveAttrs(unit())).toMatchObject({ speed: 400, physicalDef: 450 });
    round(cast('freeze'));
    expect(ice()).toEqual([3140, 860]);
    expect(unit('e0').resources[0].current).toBe(42);
  });
});
