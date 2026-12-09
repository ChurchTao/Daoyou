import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle, effectiveAttrs, SeededRng } from '@daoyou/combat-core';
import type { Command, CreateBattleInput, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BAILU_SKILL_ID as skill, BAILU_STATUS_ID as status, BAILU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/bailu';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { createEmptySectCombatProgressV6 } from '../sects/build-state.js';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { automaticCommands } from './auto.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { withCombatV6SkillPreviews } from './skill-previews.js';

const stats = {
  hp: 10000, maxHp: 10000, mp: 1000, maxMp: 1000, speed: 1000, magicAtk: 580,
  physicalAtk: 1000, physicalDef: 400, magicDef: 380, critRate: 0, spellCritRate: 0,
};

function fixture(pathIndex = 0, slots: number[] = [], enemyCount = 2, level = 120): CreateBattleInput {
  const path = definition.paths[pathIndex]!;
  const progress = createEmptySectCombatProgressV6('bailu', path.id,
    Object.fromEntries(definition.methods.map(method => [method.id, level])));
  progress.meridianDepth = slots.length;
  progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds = slots.map((slot, index) =>
    path.nodes.find(node => node.layer === index + 1 && node.slot === slot)!.id);
  const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: level });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const plan = compiled.projection;
  const enemy = (i: number): LineupUnit => ({
    id: 't' + i, name: '对手 ' + i, kind: 'player', side: 1, slot: i, level, attrs: { ...stats, speed: 100 - i },
  });
  return {
    versions, seed: 21,
    ruleset: { ...daoyouRulesetV6, hpRecoveryMultiplier: () => 1, formulas: {
      ...daoyouRulesetV6.formulas, physicalHitChance: () => 1,
      fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
      spellFluctuationMin: 1, spellFluctuationMax: 1,
    } },
    units: [{
      id: 's', name: '白鹿', side: 0, kind: 'player', level, attrs: { ...stats },
      tags: plan.unitTags, skills: plan.activeSkillIds, passives: plan.passiveSkillIds, skillLevels: plan.skillLevels,
      skillOverrides: plan.skillOverrides, resources: [{ id: RAGE, name: '战意', current: 150, max: 150 }],
    }, { id: 'a', name: '同伴', side: 0, kind: 'player', level, attrs: { ...stats, speed: 500 } },
    ...Array.from({ length: enemyCount }, (_, i) => enemy(i))],
    skills: plan.skills, statusDefs: plan.statusDefs,
  };
}

type Battle = ReturnType<typeof createBattle>;
const cast = (id: string, ...targets: string[]): Command => ({ type: 'skill', skillId: id, targets });
const active = (battle: Battle, unit: string, id: string) => battle.unit(unit).statuses.find(effect => effect.id === id);

function round(battle: Battle, commands: Record<string, Command> = {}): void {
  for (const unit of battle.state.units) {
    if (!unit.flags.dead && !unit.flags.downed && !unit.flags.benched)
      battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  }
  battle.lockAndResolve();
}

const succeed = () => vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate > 0);
afterEach(() => vi.restoreAllMocks());

describe('白鹿手游神通', () => {
  it('失魂快照只降物防，失念共存并扰乱获准的器诀目标', () => {
    succeed();
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.99);
    const input = fixture();
    const art: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
      targeting: { side: 'enemy', mode: 'explicit' }, effects: [{ type: 'fixedHit', power: 42 }] };
    input.skills!.push(art);
    input.units[2]!.skills = [art.id];
    const battle = createBattle(input);
    round(battle, { s: cast(skill.Shihun, 't0') });
    expect(active(battle, 't0', status.Soul)?.remainingRounds).toBe(4);
    expect(effectiveAttrs(battle.unit('t0'))).toMatchObject({ physicalDef: 180, magicDef: 380 });
    round(battle, { s: cast(skill.Shihun, 't0') });
    expect(effectiveAttrs(battle.unit('t0')).physicalDef).toBe(180);
    round(battle, { s: cast(skill.Shiyi, 't0'), t0: cast(art.id, 's') });
    expect(active(battle, 't0', status.Soul)).toBeDefined();
    expect(active(battle, 't0', status.Memory)?.remainingRounds).toBe(3);
    expect(active(battle, 's', status.Focus)?.remainingRounds).toBe(5);
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'retarget', unitId: 't0', from: 's', to: 'a' }));
    expect(battle.unit('a').attrs.hp).toBeLessThan(stats.hp);
  });

  it('定身下一轮降低封印命中，乱神按施术者与目标记录命中次数', () => {
    const rolls = succeed();
    const battle = createBattle(fixture());
    const expectedHit = (target: string, base: number) =>
      daoyouRulesetV6.formulas.sealHitChance(battle.unit('s'), battle.unit(target), 120, base);
    round(battle, { s: cast(skill.Dingshen, 't0') });
    expect(active(battle, 't0', status.Still)?.remainingRounds).toBe(3);
    rolls.mockClear();
    round(battle, { s: cast(skill.Luanshen, 't0') });
    expect(rolls.mock.calls[0]?.[0]).toBeCloseTo(expectedHit('t0', 15));
    expect(battle.unit('s').combatFacts?.['bailu.confusion:t0']).toBe(1);
    rolls.mockClear();
    round(battle, { s: cast(skill.Luanshen, 't0') });
    expect(rolls.mock.calls[0]?.[0]).toBeCloseTo(expectedHit('t0', 27));
    rolls.mockClear();
    round(battle, { s: cast(skill.Luanshen, 't1') });
    expect(rolls.mock.calls[0]?.[0]).toBeCloseTo(expectedHit('t1', 35));
  });

  it('失魂将顽石临时物防计入快照，刷新时剔除旧失魂减值', () => {
    succeed();
    const input = fixture(0, [3]);
    input.units[2]!.passives = input.units[0]!.passives;
    const battle = createBattle(input);
    round(battle, { s: cast(skill.Dingshen, 't0') });
    expect(active(battle, 't0', status.Still)).toBeDefined();
    for (let i = 0; i < 2; i++) {
      round(battle, { s: cast(skill.Shihun, 't0') });
      expect(active(battle, 't0', status.Soul)?.attrMods).toEqual({ physicalDef: -238 });
      expect(effectiveAttrs(battle.unit('t0')).magicDef).toBe(380);
    }
  });

  it('护身忽略固定伤害，只拦第一段物法伤害和被拦对象的随击封印', () => {
    succeed();
    const input = fixture();
    const mixed: SkillDef = { id: 'test.mixed', name: '混合群攻', tags: ['spell'],
      targeting: { side: 'enemy', mode: 'fill', count: 2, maxSelected: 1 }, costMp: '45*targets',
      effects: [
        { type: 'fixedHit', power: 30 },
        { type: 'physicalHit', hits: 3 },
        { type: 'applyStatus', statusId: status.Still, duration: 2, hit: 'seal' },
      ] };
    input.skills!.push(mixed);
    input.units[2]!.skills = [mixed.id];
    const battle = createBattle(input);
    round(battle, { s: cast(skill.Hushen, 's'), t0: cast(mixed.id, 's') });
    const damage = battle.log().filter(event => event.type === 'damage' && event.sourceId === 't0');
    expect(damage.filter(event => event.targetId === 's').map(event => event.kind)).toEqual(['fixed', 'physical', 'physical']);
    expect(damage.filter(event => event.targetId === 'a')).toHaveLength(4);
    expect(active(battle, 's', status.Still)).toBeUndefined();
    expect(active(battle, 'a', status.Still)).toBeDefined();
    expect(battle.unit('s').attrs.mp).toBe(940);
    expect(battle.unit('t0').attrs.mp).toBe(910);
  });

  it('噤声主目标必中，副目标按原命中概率乘档位，且休息占下一轮', () => {
    const rolls = vi.spyOn(SeededRng.prototype, 'chance').mockReturnValue(false);
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.01);
    const battle = createBattle(fixture(0, [], 6));
    round(battle, { s: cast(skill.Jinsheng, 't0') });
    expect(active(battle, 't0', status.Soul)).toBeDefined();
    expect(rolls.mock.calls).toHaveLength(4);
    for (const [rate] of rolls.mock.calls) expect(rate).toBeCloseTo(0.22);
    expect(battle.unit('s').resources.find(resource => resource.id === RAGE)?.current).toBe(20);
    round(battle, { s: cast(skill.Shihun, 't1') });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionSkip', unitId: 's', reason: 'rest' }));
    expect(battle.unit('s').attrs.mp).toBe(stats.mp);
  });

  it('诛邪和噤声按有效速度补足副目标，保持手选首目标', () => {
    succeed();
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.01);
    for (const [id, expected] of [
      [skill.Zhuxie, ['t0', 't6', 't4', 't5', 't3', 't2']],
      [skill.Jinsheng, ['t0', 't6', 't4', 't5', 't3']],
    ] as const) {
      const input = fixture(0, [], 7);
      for (const [index, speed] of [100, 101, 102, 103, 105, 105, 106].entries())
        input.units[index + 2]!.attrs.speed = speed;
      const battle = createBattle(input);
      round(battle, { s: cast(id, 't0') });
      const targets = battle.log().flatMap(event => {
        if (id === skill.Zhuxie && event.type === 'hit' && event.sourceId === 's') return [event.targetId];
        if (id === skill.Jinsheng && event.type === 'statusApplied' && event.statusId === status.Soul) return [event.unitId];
        return [];
      });
      expect(targets).toEqual(expected);
    }
  });

  it('清心可在乱神下主动和自动执行，按独立时钟结算盾量与冷却', () => {
    succeed();
    const input = fixture(0, [2, 2, 2, 2, 2, 2, 2]);
    const confusion: SkillDef = { id: 'test.preseal', name: '预置乱神', tags: ['spell'],
      targeting: { side: 'enemy' }, effects: [{ type: 'applyStatus', statusId: status.Confusion, duration: 4 }] };
    input.skills!.push(confusion);
    input.units[2]!.skills = [confusion.id];
    const battle = createBattle(input);
    round(battle, { t0: cast(confusion.id, 's') });
    expect(active(battle, 's', status.Confusion)).toBeDefined();
    battle.unit('s').attrs.hp = 3000;
    const planned = automaticCommands(battle.snapshot(), 's', input.skills!, id => battle.queryCommands(id), {
      statusDefs: input.statusDefs, strategies: { s: defaultAutoStrategy('bailu.path.edict') },
    });
    expect(planned[0]?.command).toEqual(cast(skill.Qingxin, 's'));
    round(battle, { s: planned[0]!.command });
    expect(active(battle, 's', status.Confusion)).toBeUndefined();
    expect(active(battle, 's', status.Clarity)?.remainingRounds).toBe(4);
    expect(battle.unit('s').barriers[0]).toMatchObject({ current: 1800, remainingRounds: 5 });
    expect(battle.unit('s').cooldowns?.[skill.Qingxin]).toBe(10);
  });

  it('乱神替换原器诀为普攻，目标池包含同侧队友', () => {
    succeed();
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.99);
    const input = fixture();
    const art: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
      targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 42 }] };
    input.skills!.push(art);
    input.units[2]!.skills = [art.id];
    const battle = createBattle(input);
    round(battle, { s: cast(skill.Luanshen, 't0'), t0: cast(art.id, 's') });
    expect(battle.log()).toContainEqual(expect.objectContaining({
      type: 'actionStart', unitId: 't0', command: { type: 'attack', target: 't1' },
    }));
    expect(battle.unit('t1').attrs.hp).toBeLessThan(stats.hp);
  });
});

describe('白鹿手游经脉联动', () => {
  it('虚幻只对直接受击扣血超过三成时判定，不响应保护分摊', () => {
    succeed();
    const input = fixture(0, [1, 1, 1, 2]);
    const heavy: SkillDef = { id: 'test.heavy', name: '重击', tags: ['physical'],
      targeting: { side: 'enemy' }, effects: [{ type: 'physicalHit', power: 10000 }] };
    input.skills!.push(heavy);
    input.units[2]!.skills = [heavy.id];
    const battle = createBattle(input);
    const phantomRolls = () => battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'bailu.phantom');
    round(battle, { s: { type: 'protect', target: 'a' }, t0: cast(heavy.id, 'a') });
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'protectTrigger', protectorId: 's' }));
    expect(stats.hp - battle.unit('s').attrs.hp).toBeGreaterThan(stats.maxHp * 0.3);
    expect(phantomRolls()).toHaveLength(0);
    expect(active(battle, 's', status.Guard)).toBeUndefined();
    round(battle, { t0: cast(heavy.id, 's') });
    expect(phantomRolls()).toHaveLength(1);
    expect(active(battle, 's', status.Guard)?.remainingRounds).toBe(5);
  });

  it('诛邪按心法分档锁定目标与法力', () => {
    const rates = [3, 4, 4, 5, 5, 6];
    for (const [index, level] of [59, 60, 69, 70, 89, 90].entries()) {
      const battle = createBattle(fixture(0, [], 6, level));
      const entry = battle.queryCommands('s').skills.find(option => option.skillId === skill.Zhuxie);
      expect(entry).toMatchObject({ targetCount: rates[index], costs: { mp: 30 * rates[index]! } });
      round(battle, { s: cast(skill.Zhuxie, 't0') });
      expect(battle.unit('s').attrs.mp).toBe(stats.mp - 30 * rates[index]!);
    }
  });

  it('运转乾坤按首目标伤前血线结算，只有首目标增伤或提高封印概率', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockReturnValue(false);
    const results = [5001, 5000, 4999].map(hp => {
      const input = fixture(1, [2, 3, 2, 3, 3, 3, 2]);
      input.units[2]!.attrs.hp = hp;
      const battle = createBattle(input);
      const preview = withCombatV6SkillPreviews(battle.snapshot(), input.skills!, input.statusDefs!,
        battle.queryCommands('s'));
      expect(preview.skillPreviews?.[skill.Zhuxie]?.effects[1]).toContain('失魂概率为 13%');
      round(battle, { s: cast(skill.Zhuxie, 't0') });
      const [primary, secondary] = battle.log().filter(event => event.type === 'damage' && event.sourceId === 's');
      const proc = battle.log().find(event => event.type === 'chanceResolved' && event.branchId === 'bailu.group_seal');
      expect(battle.unit('t0').attrs.hp).toBeLessThan(5000);
      return { primary: primary?.type === 'damage' ? primary.amount : 0,
        secondary: secondary?.type === 'damage' ? secondary.amount : 0, rate: proc?.type === 'chanceResolved' ? proc.chance : 0 };
    });
    expect(results.map(result => result.rate)).toEqual([0.1, 0.1, 0.13]);
    expect(results[0]!.primary).toBe(Math.floor(1.3 * results[1]!.primary));
    expect(results[1]!.primary).toBe(results[2]!.primary);
    expect(new Set(results.map(result => result.secondary)).size).toBe(1);
  });

  it('运转乾坤将引电和震雷加算后的失魂触发率乘以 1.3', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockReturnValue(false);
    const input = fixture(1, [2, 2, 2, 2, 2, 2, 2]);
    input.units[0]!.attrs.magicAtk = 2200;
    input.units[2]!.attrs.hp = 4999;
    const battle = createBattle(input);
    const preview = withCombatV6SkillPreviews(battle.snapshot(), input.skills!, input.statusDefs!,
      battle.queryCommands('s'));
    expect(preview.skillPreviews?.[skill.Zhuxie]?.effects).toEqual([
      expect.stringContaining('15%'),
      expect.stringContaining('19.5%'),
      expect.stringContaining('32.5%'),
    ]);

    round(battle, { s: cast(skill.Zhuxie, 't0') });
    expect(4999 - battle.unit('t0').attrs.hp).toBeGreaterThan(2000);
    expect(battle.log()).toContainEqual(expect.objectContaining({
      type: 'chanceResolved', branchId: 'bailu.group_seal', targetId: 't0', chance: expect.closeTo(0.325),
    }));
  });

  it('雷厉只追施一次，换新首目标且法力只扣一次', () => {
    succeed();
    const battle = createBattle(fixture(1, [2, 2, 2, 1, 1, 2, 2]));
    round(battle, { s: cast(skill.Zhuxie, 't0') });
    expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'bailu.repeat')).toHaveLength(1);
    expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'bailu.group_seal'))
      .toMatchObject([{ targetId: 't0', chance: expect.closeTo(0.15) }, { targetId: 't1', chance: expect.closeTo(0.075) }]);
    expect(battle.unit('s').attrs.mp).toBe(940);
  });

  it('回生使用当轮一速快照，只对新倒地且战斗未结算的角色判定', () => {
    succeed();
    const input = fixture(0, [2, 2, 2, 1]);
    const kill: SkillDef = { id: 'test.kill', name: '重击', tags: ['spell'],
      targeting: { side: 'enemy' }, effects: [{ type: 'fixedHit', power: 50000 }] };
    input.skills!.push(kill);
    input.units[2]!.skills = [kill.id];
    const battle = createBattle(input);
    round(battle, { t0: cast(kill.id, 's') });
    expect(battle.unit('s').attrs.hp).toBe(3500);
    expect(battle.unit('s').combatFacts?.bailu_revives).toBe(1);
    expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'bailu.revive')).toHaveLength(1);
  });
});
