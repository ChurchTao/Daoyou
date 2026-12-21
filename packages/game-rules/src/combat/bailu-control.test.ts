import { readMemory } from '@daoyou/combat-core/memory';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle, effectiveAttrs, isStanding, restoreBattle, SeededRng } from '@daoyou/combat-core';
import type { Command, CreateBattleInput, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BAILU_SKILL_ID as skill, BAILU_STATUS_ID as status, BAILU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/bailu';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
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
          "events": "56acda9263af9f6c3d8a419915603dc18d8d9afbc668dc1cf94b40212f7ddd8c",
          "name": "失魂的护甲快照、幻月、推拒与追击",
          "replay": "ae6acab5b1068bd619f1fc8c843979620cb3a5fc54fbd213b0fe69acdd67a195",
          "state": "0fd618eab9621cf53ca5857513f5f51ef90e933d36708d77b9b235180fa756f6",
        },
        {
          "events": "d50ec911186fb3fd8155c77beded73ddc4422d6e8237d46c16a94ccceb64f45a",
          "name": "定身下回合惩罚与乱神逐目标累计",
          "replay": "0d623ad4c58de8b4be96507441a7675ff6a698cd09726f4c920c1a82ba254c0e",
          "state": "0a20dce062ecf5251f38945d6ea748e5fc8c7a3f1d62339fac19e110b297b42e",
        },
        {
          "events": "2ef5334366df828de515f910af6a43f8cb2a0a7f4cdf18515417a3acd90329ef",
          "name": "未命中后的补封与失念快照",
          "replay": "d03b1a5829abf8c94608072afa0d1c20704dedb4a61ae49e85200e4b6aae23db",
          "state": "cb894b7ebb103caaba0ded509ad67aea932f5f157d05be28f2a6e2eb27d9f2a7",
        },
        {
          "events": "eeeca7ba646fdefddc7db1a6e21d79881e3e5e3f56e20baf179c05255e23c3a6",
          "name": "噤声八十九级分档与目标免疫",
          "replay": "de84589c63a5870bd0da8ea93f4a29c67a3e02ab6c881992757049dab1806504",
          "state": "903d7527e8513ee08d02b3d25e280dd0426df95e0bcab0cbb7c10a251d5a9b5e",
        },
        {
          "events": "49bd7a438a0403aa5eca46e2b35fe77cc6eeb8f07a098856251106e12f0ad37f",
          "name": "噤声九十级分档与目标免疫",
          "replay": "ecaf30a6a231213eac8db3d419f180fb56a64887888407ee0c18dc495ffa820e",
          "state": "4cb96253415a6d72d8522ec36fb8f47397aa60804bd395b924c4197279127cf2",
        },
        {
          "events": "4a48a97a774efe32f3c42f0e28f36b3813d04d7e5be052149c906ded3e251905",
          "name": "噤声一百二十级分档与目标免疫",
          "replay": "38ad0e9087724819daef3a919491a2865518f39e263a773a7764568c8869d368",
          "state": "8b4db25a568d9397aa0f3fd1a6753ea5a6dc36c234c23e3ed886df259036c31a",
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

  it.each([20, 15])('定身施术者仅在下一轮显示 %i 点封印惩罚', penalty => {
    const input = fixture(0, penalty === 15 ? [2, 2, 2, 2, 2, 3] : []);
    const battle = createBattle(input);
    const shown = () => combatV6Units(battle.snapshot(), input.statusDefs!)[0]!.statuses.find(s => s.name === '定身反噬');
    expect(shown()).toBeUndefined();
    round(battle, { s: cast(skill.Dingshen, 't0') });
    expect(shown()).toMatchObject({ remainingRounds: 1, importance: 'harmful', description: expect.stringContaining(`${penalty}`) });
    round(battle);
    expect(shown()).toBeUndefined();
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
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionFailed', unitId: 's', reason: 'rest' }));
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
      statusDefs: input.statusDefs, strategies: { s: freezeAutoV2('bailu.path.edict') },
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
        "76f2a6cd35ba4937d0d0486b71624ed4a215370e5160a825b00641d23a722eba",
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
          "events": "5d3d0e169f05a81d67979bfc85d81aedf19c446ec6a4309cedcc45d6e140e784",
          "mode": "sole",
          "replay": "52105118b5c277cf431f477b31a7a536daf5ab28d88418799cffa40e171351b6",
          "state": "ddce348c37e038f22334c86b5efe8ef27404b9edf8c5bb4e320f306c68fe3412",
        },
        {
          "events": "e98fc52ee5c9af3e6378e5dcfa91c365e79f15f9809179917165a16912a1cbb8",
          "mode": "shade",
          "replay": "9b60e15d982fc27cb6cdbc92850078ab1d808c2630bcb3abb677966cadcd7dc6",
          "state": "ff9d16b305721cc22b70c0696f4acfa71eaaab1dfb0a2c1a2fce87bcfd6bece6",
        },
        {
          "events": "1fbdd5c3b0afe4a6a40a0bbb8d23ea3a77253b6067f9aa751e82dbbd2caaf3f3",
          "mode": "phantom",
          "replay": "5deb0b6a399bd9e0df53cab91192e40aa58bac618f765ca5a261712a42a8ed53",
          "state": "f3a9ad55e318bdba82006ae0c810326116a51d2bad8b963f042268fbc98fc734",
        },
        {
          "events": "f80d55ce6a7b124787f22d0a090b75e7fa586f81c8bb45ca184d70d703ba2963",
          "mode": "recollect",
          "replay": "84d606da622960f4238762f68989470f0365cee79eac071c06a3a09a26b75fb2",
          "state": "f7b3af808f7ff6f91d606c18249618eb54eccac861d31237866a63d4263b2c9b",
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
          "events": "0c4426624595e809676ea0e1d31ffe6280e0ecf5f398be94941e25079812c11b",
          "repeated": true,
          "replay": "75d2e589b279c02417ae0637ea667216485432e4f4c31b5dd0ccc1eeda88d688",
          "seed": 7,
          "state": "7777b712812e85762bf08ef5b59095fe2c82783245ba2782a72c3a88c8bb4d89",
        },
        {
          "events": "ba1db7034f7515c5da04161d5a7c12e49efd0850f16a70842be7bf1f8a92ef46",
          "repeated": true,
          "replay": "9a6ecd382a957cdd82a862f49e16a87d79e7af4802dcf786359db52fd6986543",
          "seed": 23,
          "state": "21cc26938cf85a7d63c5a3a0f8589dbc251cd0ad328498d4c40b56092bf23d4a",
        },
        {
          "events": "574fc91f165b700664ea7e2e5907a2a91f05d66d92f20b70438795222e9bacc1",
          "repeated": false,
          "replay": "0a84fe7592873a4d44730ea6d00823e2e8c905500a70593edc5917d7dda98937",
          "seed": 29,
          "state": "487772fd9464adc96fee7044e622b5ddaca25b009ba16f6cdb247bfa6c21ff7f",
        },
        {
          "events": "53ad356656bcb14bedaf03a3987200778bb019f743446549f88486efc7028368",
          "repeated": false,
          "replay": "f24049f4043351d1d376e733527f08514802f07e6886aca3669b519405a354d1",
          "seed": 95,
          "state": "6f8ad53c53482bf4ea91adb0ee9314cafac25df104099305c0ac7a9d6d5dbe00",
        },
        {
          "events": "574fc91f165b700664ea7e2e5907a2a91f05d66d92f20b70438795222e9bacc1",
          "repeated": false,
          "replay": "0a84fe7592873a4d44730ea6d00823e2e8c905500a70593edc5917d7dda98937",
          "seed": 123,
          "state": "b9d63163d9d3f9c85a2d464455b39ef76a5fc20b04ef57adda928668c1916202",
        },
        {
          "events": "d1792ca9e836b7729d88e53bf417abc2a49b972e143555cc687c471f8d644c3c",
          "repeated": false,
          "replay": "6dd34e18ebbdb33690de7faf7d5329bfa2c40a9a8e52789bd61dc930d7e5990e",
          "seed": 144,
          "state": "39bf4daf6502ab5dcb2e576e47a8b688b90bd9f697585e42032c1987583853a7",
        },
        {
          "events": "574fc91f165b700664ea7e2e5907a2a91f05d66d92f20b70438795222e9bacc1",
          "repeated": false,
          "replay": "0a84fe7592873a4d44730ea6d00823e2e8c905500a70593edc5917d7dda98937",
          "seed": 211,
          "state": "0807b9be230a942f90ac968254190097858df66434c04eb499bb2c8b082ed2ab",
        },
        {
          "events": "5547f12779653c0ea396596aa84d582d4705340cb6d8e252ef5e4463c727b9d6",
          "repeated": false,
          "replay": "2ba340372e711309392639e6ebfb2dadf61dcac4b1f3a3c473101befab9f69c3",
          "seed": 377,
          "state": "2d0a10c7f248c3c385d95d38f4604f7aa36085001cfe1f33e411e50a7787f19a",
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
      expect(preview.skillPreviews?.[skill.Zhuxie]?.effects[1]).toContain('[[失魂]]概率为13%');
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
          "12d21120a77ad089ca76f77e5df31d3456bc5887b69d18b37ec9ca864515d748",
          "eaac09b7f33c423137db1963b4c72c1284ddb1d7ea8c7fb89da92cacb43cc188",
          1831565820,
          3500,
          1,
        ],
        [
          "9bf83555d3bcf78188d05fde6d150f44c405c76ce3f38acb860e6bc941f17ef9",
          "641627b2a59d2a23ca71c182687d003bcf91bdb92f088401faa03eec80d0bb98",
          1831565820,
          2000,
          1,
        ],
        [
          "f9929840acddbf07cbfb88cb62148093a7793e23f3a5157f26f3bfb09a868141",
          "d79ed41a532b8b204e8ef918b2ff8a7a0509f3be06ecb49671f041452d7ac211",
          7,
          0,
          0,
        ],
        [
          "20833c093ba5f173bcffd6c76fd3ccaeafda90f5c0cc09e69359c99f1c36c5e1",
          "76e592bb09e8ba630fbc8ba68b2ab3e93b76a8242e8419405213dd2db7e8c2c9",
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
