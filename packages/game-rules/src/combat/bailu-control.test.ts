import { readMemory } from '@daoyou/combat-core/memory';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle, effectiveAttrs, isStanding, restoreBattle, SeededRng } from '@daoyou/combat-core';
import type { Command, CreateBattleInput, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BAILU_SKILL_ID as skill, BAILU_STATUS_ID as status, BAILU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/bailu';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { CHARACTER_MANUALS_V1 } from '@daoyou/game-content/manuals';
import { WANQIAO_GATHER_PASSIVE_ID, WANQIAO_RESOURCE_ID, WANQIAO_V6_DEFINITION } from '@daoyou/game-content/sects/wanqiao';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { createEmptySectCombatProgressV6 } from '../sects/build-state.js';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { compileManualCombat } from '@daoyou/game-content/manuals/combat';
import { automaticCommands } from './auto.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { combatV6Units } from './presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from './replay-timeline.js';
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
      ...daoyouRulesetV6.formulas, normalAttackHitChance: () => 1,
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
const active = (battle: Battle, unit: string, id: string) => statusesOf(battle.unit(unit)).find(effect => effect.id === id);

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
  it('固定种子保留单体符咒和噤声的判定、附效、战报及回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const scenes = [
      { name: '失魂的护甲快照、幻月、推拒与追击', seed: 98, level: 120, moves: [skill.Shihun, skill.Shihun] },
      { name: '定身下回合惩罚与乱神逐目标累计', seed: 5, level: 120, moves: [skill.Dingshen, skill.Luanshen, skill.Luanshen, skill.Luanshen] },
      { name: '未命中后的补封与失念快照', seed: 8461, level: 120, moves: [skill.Shihun, skill.Shiyi, skill.Shihun] },
      { name: '噤声八十九级分档与目标免疫', seed: 400, level: 89, moves: [skill.Jinsheng] },
      { name: '噤声九十级分档与目标免疫', seed: 401, level: 90, moves: [skill.Jinsheng] },
      { name: '噤声一百二十级分档与目标免疫', seed: 402, level: 120, moves: [skill.Jinsheng] },
    ];
    const result = scenes.map(({ name, seed, level, moves }, index) => {
      const input = fixture(0, [3], 6, level);
      input.seed = seed;
      const nodes = definition.paths.flatMap(path => path.nodes.flatMap(node => node.passives ?? []));
      const choosePassives = (names: string[]) => nodes.filter(({ definition: entry }) => names.includes(entry.id.split('.').at(-1)!));
      const extras = choosePassives(index === 0 ? ['dawn', 'solitary', 'moon', 'repel', 'thunder', 'wing'] :
        index === 2 ? ['review', 'focus', 'cicada', 'thunder'] : []);
      input.units[0].passives!.push(...extras.map(entry => entry.definition.id));
      input.skills!.push(...extras.map(entry => entry.definition));
      if (index === 0) input.units[2].passives = [...input.units[0].passives!.filter(id => id.endsWith('.stone'))];
      if (index === 2) {
        input.units[2].attrs = { ...input.units[2].attrs, sealResist: 900 };
        input.units[0].attrs = { ...input.units[0].attrs, sealHit: 30 };
      }
      input.statusDefs!.push({ id: 'test.seal_immune', kind: 'test.seal_immune', name: '免封', immuneToSeal: true });
      let battle = createBattle(input);
      if (index >= 3) battle.applyStatus('t2', 'test.seal_immune', 4);
      const start = battle.log().length;
      const timeline = startReplayTimeline(battle.state, input.statusDefs, start - 1);
      for (const [turn, id] of moves.entries()) {
        for (const unit of battle.state.units) if (isStanding(unit))
          battle.submit(unit.id, unit.id === 's' ? cast(id, turn === 3 ? 't1' : 't0') : { type: 'defend' });
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        battle.lockAndResolve(trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
        battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
      }
      const snapshot = battle.snapshot();
      const repeatedCasts: [string, string, number][] = [];
      const units = snapshot.units.map(({ skillOverrides: _overrides, memory, ...unit }) => {
        for (const [source, slots] of Object.entries(memory?.fromSource ?? {}))
          if (slots.bailu_confusion) repeatedCasts.push([source, unit.id, Number(slots.bailu_confusion.value)]);
        return { ...unit, memory };
      });
      return {
        name, state: hash({ ...snapshot, units, repeatedCasts: repeatedCasts.sort() }),
        events: hash(battle.log().slice(start)),
        replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
      };
    });
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "events": "6996edc13f272420e0ec6dc8693399b665b0a3ddca9d29bcdfdbb0fa93c7f6fa",
          "name": "失魂的护甲快照、幻月、推拒与追击",
          "replay": "61ad0a09299abf222071a1debb2e77d8cd10d77160a3778473c0e7c3f0c4aa73",
          "state": "cad63e3f3f329974ab9ca52542b7b8972b46f8b97b73d39269729e23d58e20e2",
        },
        {
          "events": "b4e650a4ece087fd501f4a94e95c71071066116c50f817a0ee03f23b91ef8fc7",
          "name": "定身下回合惩罚与乱神逐目标累计",
          "replay": "4d44bd2b8f1eb04d24f00acbca4b44d6998cd3c71347c64d8150d56655f13512",
          "state": "e7897d13eac8c74c81865d44fcdabbb071965aa622622defd78285723920d15f",
        },
        {
          "events": "2ef5334366df828de515f910af6a43f8cb2a0a7f4cdf18515417a3acd90329ef",
          "name": "未命中后的补封与失念快照",
          "replay": "e1bda94c5af4818b39a3ed944d429650776ce4217a5537a92c1f3e748d64c1c9",
          "state": "f2cdd48e7dc7d10226590522342efb9ad4f3e06243d483bef727cca4b473a4ea",
        },
        {
          "events": "e7cb4af14b9423c1c8103c26a115acaabcbd8a6757271f9dd525a986a7095eac",
          "name": "噤声八十九级分档与目标免疫",
          "replay": "42e6427c29492fd51ccbcf34f4cb4fefd6df78bdc3f5368f63b32baf060bbcdd",
          "state": "a7fd24e371e8303a231ed1460cad2964f17d27c9645a51d2d422247842ed0584",
        },
        {
          "events": "fd020cec04cf901f26b84da83b98b4b730981e70c6ae65b59d6695462ef71a37",
          "name": "噤声九十级分档与目标免疫",
          "replay": "f27c79b8d6c3595b54de15053e3f3e04abf4f74fd2e581de54f38883522a845c",
          "state": "3b8d9da5c6d37ca2b83d09221abdaf414a3e932b88f7c64332038de1a0858299",
        },
        {
          "events": "12c5cd9709610191ada5b79ef449ae930d13b572e78f4197d3f2a287b70e00c6",
          "name": "噤声一百二十级分档与目标免疫",
          "replay": "08c3d58b00e82b3f33e5357e19b5204eb247a8e6a9815f5a415d777c9270ea1b",
          "state": "5d331ae9a50501b302a03d450fe41da2f858d1e0bb1f91586bf768979b8df9b2",
        },
      ]
    `);
  });

  it('失魂快照只降物防，失念共存并扰乱获准的器诀目标', () => {
    succeed();
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.99);
    const input = fixture();
    const art: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
      targeting: { side: 'enemy', mode: 'explicit' }, effects: [{ type: 'strike', kind: 'fixed', power: 42 }] };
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
    expect(readMemory(battle.unit('t0'), 'bailu_confusion', 's')).toBe(1);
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
        { type: 'strike', kind: 'fixed', power: 30 },
        { type: 'strike', kind: 'physical', hits: 3 },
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
    expect(barriersOf(battle.unit('s'))[0]).toMatchObject({ current: 1800, remainingRounds: 5 });
    expect(battle.unit('s').cooldowns?.[skill.Qingxin]).toBe(10);
  });

  it('固定种子保留清心自净顺序和盾层回放', () => {
    const input = fixture(0, [2, 2, 2, 2, 2, 2, 2]);
    const manual = CHARACTER_MANUALS_V1.find(entry => entry.name === '炼神术')!;
    const { skills: [recovery], statuses } = compileManualCombat(manual, 0.25);
    input.skills!.push(recovery);
    input.units[0].passives!.push(recovery.id);
    input.statusDefs!.push(...statuses,
      { id: 'test.dot', kind: 'test.dot', category: 'dot', name: '持续伤害' },
      { id: 'test.debuff', kind: 'test.debuff', category: 'debuff', name: '可净化减益' },
      { id: 'test.locked', kind: 'test.locked', category: 'debuff', name: '保留减益', dispellable: false });
    const battle = createBattle(input);
    for (const id of ['test.dot', status.Confusion, 'test.debuff', 'test.locked']) battle.applyStatus('s', id, 4, 't0');
    const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
    for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 's' ? cast(skill.Qingxin, 's') : { type: 'defend' });
    const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
    battle.lockAndResolve(trace.capture);
    const snapshot = battle.snapshot();
    trace.finish(snapshot, battle.log().length - 1);
    expect(battle.log().flatMap(event => event.type === 'statusRemoved' && event.reason === 'dispel' ? [event.statusId] : []))
      .toEqual(['test.dot', status.Confusion, 'test.debuff']);
    expect(statusesOf(battle.unit('s')).map(instance => instance.kind)).not.toContain('character_manual.lianshen.respite');
    expect(statusesOf(battle.unit('s')).map(instance => instance.id)).toContain('test.locked');
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect([hash(battle.log()), hash(timeline), snapshot.rngState]).toMatchInlineSnapshot(`
      [
        "be6facb01cfaa5a9551097050e3476b17141d34b3267106d6597ed9665af96f7",
        "97421f7fb248ebb08d068af81ee0a7f7a05719a99aeac1ea11aa4270148d6d28",
        21,
      ]
    `);
  });

  it('乱神替换原器诀为普攻，目标池包含同侧队友', () => {
    succeed();
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.99);
    const input = fixture();
    const art: SkillDef = { id: 'test.art', name: '器诀', tags: ['art'],
      targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 42 }] };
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
  it('固定种子保留初始独秀、受封轻影、虚幻判定和器诀追思', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const actual = ['sole', 'shade', 'phantom', 'recollect'].map((mode, index) => {
      const input = fixture();
      input.seed = [421, 422, 7, 424][index];
      const id = mode === 'sole' ? 'solitary' : mode;
      const passive = definition.paths[0].nodes.flatMap(node => node.passives ?? [])
        .find(entry => entry.definition.id === 'bailu.passive.edict.' + id)!;
      input.units[0].passives!.push(passive.definition.id);
      input.skills!.push(passive.definition);
      const commandId = 'test.bailu.reaction';
      const art = mode === 'recollect';
      const effects: SkillDef['effects'] = mode === 'shade' ? [{ type: 'applyStatus', statusId: status.Soul, duration: 2 }] :
        mode === 'phantom' ? [{ type: 'strike', kind: 'physical', power: 6000 }] : [];
      input.skills!.push({ id: commandId, name: '触发测试', tags: art ? ['art'] : [mode === 'shade' ? 'spell' : 'physical'],
        targeting: { side: 'enemy' }, effects,
        ...(art ? { resourceCosts: [{ resourceId: RAGE, amount: 5 }],
          originalResourceCosts: [{ resourceId: RAGE, amount: 135 }, { resourceId: 'test.other', amount: 7 }] } : {}),
      });
      if (mode !== 'sole') {
        const caster = input.units[art ? 0 : 2];
        caster.skills = [...caster.skills ?? [], commandId];
      }
      const battle = createBattle(input);
      if (art) battle.unit('s').resources[0].current = 100;
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units) battle.submit(unit.id,
        unit.id === 's' && art ? cast(commandId, 't0') :
        unit.id === 't0' && !art && mode !== 'sole' ? cast(commandId, 's') : { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      if (art) expect(battle.unit('s').resources[0].current).toBe(105);
      if (mode === 'sole') expect(readMemory(battle.unit('s'), 'bailu_solitary')).toBe(1);
      if (mode === 'shade') expect(active(battle, 's', status.Shade)).toBeDefined();
      if (mode === 'phantom') expect(battle.log()).toContainEqual(expect.objectContaining({ branchId: 'bailu.phantom' }));
      return {
        mode,
        state: hash({ ...snapshot, units: snapshot.units.map(unit => ({ ...unit, skillOverrides: {} })) }),
        events: hash(battle.log()),
        replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
      };
    });
    expect(actual).toMatchInlineSnapshot(`
      [
        {
          "events": "16848c2df95ac87cb03e9fdaaf69f9ba5564b3afe5db8f70a5dcbba1ef0b9cd7",
          "mode": "sole",
          "replay": "52105118b5c277cf431f477b31a7a536daf5ab28d88418799cffa40e171351b6",
          "state": "318e23ce0693b1f2a7f92018a8a570c1d575bdbf6a184453d5562e4c553ae474",
        },
        {
          "events": "82dc7b85c2668f4ffabb66a279fba655383841ae47c5736bd347445b6424166f",
          "mode": "shade",
          "replay": "9b60e15d982fc27cb6cdbc92850078ab1d808c2630bcb3abb677966cadcd7dc6",
          "state": "2fa7a502fd83992f25fb3df3eb9a7497fe5b003ce4ff0788b0357102ca90d981",
        },
        {
          "events": "bdc316d5a1b6c061c67a674b805a1a5865d1aa390d8382d5104c47695a632329",
          "mode": "phantom",
          "replay": "4358168f41e659233baff226f08910bdf3b75016ab2100850403578fbeda8d88",
          "state": "e6353d8df137e5c86da30394cf69c2432f524e8e33ca8e3ae90aff33b0a4ea24",
        },
        {
          "events": "1dbc3332c5b40eb3da7b40b39ead2182ea14aa28481543f3e359368565603a68",
          "mode": "recollect",
          "replay": "84d606da622960f4238762f68989470f0365cee79eac071c06a3a09a26b75fb2",
          "state": "11057f4e84067c6b59570451c2180351da7a6324f74bf8490fa595c4eee65402",
        },
      ]
    `);
  });

  it('固定种子保留诛邪锁定血线、雷厉换首与法力结算的完整回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const actual = [7, 23, 29, 95, 123, 144, 211, 377].map((seed, index) => {
      const input = fixture(1, [2, 2, 2, 1, 1, 2, 2], 7);
      input.seed = seed;
      input.units[0].attrs = { ...stats, magicAtk: 2600 };
      input.units[2].attrs = { ...stats, hp: index % 2 === 0 ? 4999 : 5001, speed: 100 };
      const battle = createBattle(input);
      if (index === 3) battle.applyStatus('t0', status.Guard, 1);
      const start = battle.log().length;
      const timeline = startReplayTimeline(battle.state, input.statusDefs, start - 1);
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 's' ? cast(skill.Zhuxie, 't0') : { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      return {
        seed,
        repeated: battle.log().some(event => event.type === 'mechanicTriggered' && event.mechanicId === 'bailu.repeat'),
        state: hash({ ...snapshot, units: snapshot.units.map(unit => ({ ...unit, skillOverrides: {} })) }),
        events: hash(battle.log().slice(start)),
        replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
      };
    });
    expect(actual.some(scene => scene.repeated)).toBe(true);
    expect(actual).toMatchInlineSnapshot(`
      [
        {
          "events": "37f898b8f0f17711a505b5ece9113d68d43f4e96ead4f7902c28ee2d8216fdaa",
          "repeated": true,
          "replay": "204340c3b83a06ec81b468da678d202fee74d01ccf2e78450e637f9e207fba5a",
          "seed": 7,
          "state": "405bdd07ee2ec229658cee05435164ee585d556003ec2027fb37b403694698a7",
        },
        {
          "events": "21f26bdce9155f86d117e3f8476167ba8f8d515e3a77ff65cc182447f5fc23f2",
          "repeated": true,
          "replay": "648282fbad71b5c7b2c73bce912dfb0eeb042f140992607f85116e2159b69376",
          "seed": 23,
          "state": "dfd0604b5995baa490e8bb5b6da8a4dcd7103e1de900d616084057978efbcefb",
        },
        {
          "events": "50dde5070c1a751516099510b4dcabf0ada9e5e1d17f65f0b6befdb7e4838b45",
          "repeated": false,
          "replay": "f65514189645cb98901cd715b3b30f577249f419e03bbba86acae11e9de8a351",
          "seed": 29,
          "state": "8770c49b5190fec9d4ef551eacfab97477d6fbf2dce8eb2c04be178ceedc7c20",
        },
        {
          "events": "d14e8e989a617dec200796c9f719b5b275322cb89813cd21382b883c3f361d14",
          "repeated": false,
          "replay": "47c2b37507b2c8ba13e71b3d1533b193d10193eeb88b831bfe358ab8339f7c14",
          "seed": 95,
          "state": "a9f68ed2990bca5ac65481a31fbae2a235620cf4b106fc3ca6524e33fbae9124",
        },
        {
          "events": "50dde5070c1a751516099510b4dcabf0ada9e5e1d17f65f0b6befdb7e4838b45",
          "repeated": false,
          "replay": "f65514189645cb98901cd715b3b30f577249f419e03bbba86acae11e9de8a351",
          "seed": 123,
          "state": "537e3696cf363cc202edf4ab87ab9130a44ea6807acd775b8f2f99464e4e0ca7",
        },
        {
          "events": "c858c7bce2ecdd584e46832d18687b7eb7a52825a309e413640244b1e204d3bf",
          "repeated": false,
          "replay": "bd5a0ec9b7facbbea2bee9911711597df765af82db294b58285eecabb3b3becf",
          "seed": 144,
          "state": "904880b2d8a095e4f3dbc57e5747b5c96011459e57b442b61c228bc1a60f2130",
        },
        {
          "events": "50dde5070c1a751516099510b4dcabf0ada9e5e1d17f65f0b6befdb7e4838b45",
          "repeated": false,
          "replay": "f65514189645cb98901cd715b3b30f577249f419e03bbba86acae11e9de8a351",
          "seed": 211,
          "state": "f3f2045cecbc4bcd8ded43d08e308649e97ee37620027bbf13b3809315eaed8d",
        },
        {
          "events": "e2fe9296d58122f65421068f0deaa29758d7866c3ac2cb52e1c743d5571f30b5",
          "repeated": false,
          "replay": "df61e3969bd27c313e775072534ea1b0d8fab95a96fb4e38e9408a01e5969e8f",
          "seed": 377,
          "state": "58ef1f3be74e2bee4a05768ebe76c38b5bad74e3daff71a703aa7fd6a577a267",
        },
      ]
    `);
  });

  it('虚幻只对直接受击扣血超过三成时判定，不响应保护分摊', () => {
    succeed();
    const input = fixture(0, [1, 1, 1, 2]);
    const heavy: SkillDef = { id: 'test.heavy', name: '重击', tags: ['physical'],
      targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'physical', power: 10000 }] };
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
      expect(preview.skillPreviews?.[skill.Zhuxie]?.effects[1]).toContain('失魂概率为13%');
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
      targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 50000 }] };
    input.skills!.push(kill);
    input.units[2]!.skills = [kill.id];
    const battle = createBattle(input);
    round(battle, { t0: cast(kill.id, 's') });
    expect(battle.unit('s').attrs.hp).toBe(3500);
    expect(readMemory(battle.unit('s'), 'bailu_revives')).toBe(1);
    expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'bailu.revive')).toHaveLength(1);
  });

  it('固定种子保留回生、飞鸟和灭队的轮末战报与回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const results = (['first', 'other', 'wipe', 'bird'] as const).map(scenario => {
      const input = fixture(0, scenario === 'bird' ? [2, 1, 1, 1] : [2, 2, 2, 1]);
      input.seed = 7;
      const kill: SkillDef = { id: 'test.kill', name: '重击', tags: ['spell'],
        targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 50000 }] };
      input.skills!.push(kill);
      input.units[2].skills = [kill.id];
      if (scenario === 'other') input.units[1].attrs.speed = 1500;
      if (scenario === 'wipe') input.units = input.units.filter(unit => unit.id !== 'a');
      if (scenario === 'bird') {
        input.units[1].tags = ['sect.bailu'];
        input.units[1].passives = ['bailu.passive.edict.bird'];
      }
      const battle = createBattle(input);
      if (scenario === 'bird') {
        battle.applyStatus('a', status.Soul, 4, 't0');
        battle.applyStatus('a', status.Memory, 4, 't0');
      }
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const unit of battle.state.units)
        battle.submit(unit.id, unit.id === 't0' ? cast(kill.id, 's') : { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      expect(battle.log().flatMap(event => event.type === 'chanceResolved' && event.branchId === 'bailu.revive' ? [event.chance] : []))
        .toEqual(scenario === 'wipe' ? [] : [scenario === 'other' ? 0.20 : 0.35]);
      expect(battle.unit('s').attrs.hp).toBe(scenario === 'wipe' ? 0 : scenario === 'other' ? 2000 : 3500);
      if (scenario === 'bird') {
        const branches = battle.log().flatMap(event => event.type === 'chanceResolved' ? [event.branchId] : []);
        expect(branches).toEqual(['bailu.revive', 'bailu.bird']);
        expect(active(battle, 'a', status.Memory)).toBeDefined();
        expect(active(battle, 'a', status.Soul)).toBeUndefined();
      }
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [hash(battle.log()), hash(timeline), snapshot.rngState, battle.unit('s').attrs.hp, readMemory(battle.unit('s'), 'bailu_revives') ?? 0];
    });
    expect(results).toMatchInlineSnapshot(`
      [
        [
          "bb0018e4bbb2704da1e8b493bde1ae13f3db2763f95cea20d86d05b24832cb9d",
          "eaac09b7f33c423137db1963b4c72c1284ddb1d7ea8c7fb89da92cacb43cc188",
          1831565820,
          3500,
          1,
        ],
        [
          "07ee7687b23805a559514c1e689ef6005906f8d238b02afb245954ce6276e1a2",
          "641627b2a59d2a23ca71c182687d003bcf91bdb92f088401faa03eec80d0bb98",
          1831565820,
          2000,
          1,
        ],
        [
          "33947ab54f7a9502aa0f06e825016fa61887872adb555631c130f26ff32b9bb4",
          "d79ed41a532b8b204e8ef918b2ff8a7a0509f3be06ecb49671f041452d7ac211",
          7,
          0,
          0,
        ],
        [
          "155a114f1aff38e866acf1ad9009e0db53ffac070bdaeb61e92288b7c2883839",
          "43b7268ac8ae465aa5dfd16bca04d0d5ac992cef64671d14e7f9e8b1f644e949",
          3663131633,
          3500,
          1,
        ],
      ]
    `);
  });

  it('万窍轮末回战意先于同侧白鹿回生，顺序不随站位调整', () => {
    for (const reverse of [false, true]) {
      const input = fixture(0, [2, 2, 2, 1]);
      input.seed = 7;
      const gather = WANQIAO_V6_DEFINITION.skills.find(entry => entry.definition.id === WANQIAO_GATHER_PASSIVE_ID)!.definition;
      const tide = WANQIAO_V6_DEFINITION.paths[0].nodes.flatMap(node => node.passives ?? [])
        .find(entry => entry.definition.id === 'wanqiao.passive.resonance.tide')!.definition;
      const kill: SkillDef = { id: 'test.kill', name: '重击', tags: ['spell'],
        targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 50000 }] };
      input.skills!.push(gather, tide, kill);
      input.units[2].skills = [kill.id];
      input.units[1].passives = [gather.id, tide.id];
      input.units[1].resources = [{ id: RAGE, name: '战意', current: 0, max: 150 },
        { id: WANQIAO_RESOURCE_ID.Chime, name: '窍息', current: 0, max: 7 }];
      if (reverse) {
        input.units[0].slot = 1;
        input.units[1].slot = 0;
        [input.units[0], input.units[1]] = [input.units[1], input.units[0]];
      }
      const battle = createBattle(input);
      round(battle, { t0: cast(kill.id, 's') });
      const sequence = battle.log().flatMap(event => {
        if (event.type === 'resourceChanged' && event.unitId === 'a' && event.resourceId === RAGE) return [event.type];
        if (event.type === 'unitRevived' && event.unitId === 's') return [event.type];
        return [];
      });
      expect(sequence).toEqual(['resourceChanged', 'unitRevived']);
    }
  });
});
