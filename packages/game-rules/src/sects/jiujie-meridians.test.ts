import { describe, expect, it } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, CreateBattleInput, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { statusesOf } from '@daoyou/combat-core/units';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import {
  compileJiujieCombat, compileJiujiePaths, loadJiujieCombat, loadJiujiePaths, loadSectSkillLearning,
  SECTS_JIUJIE_COMBAT_DATA, SECTS_JIUJIE_PATHS_DATA, SECTS_SKILL_LEARNING_DATA, SECTS_WUXIANG_COMBAT_DATA,
} from '@daoyou/game-content/authoring/sects';
import {
  JIUJIE_V6_DEFINITION as definition, JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status,
} from '@daoyou/game-content/sects/jiujie';
import { readMemory, clearMemory } from '@daoyou/combat-core/memory';
import { combatV6Units } from '../combat/presentation.js';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { automaticMeridianNodes, canSelectMeridianNode } from './meridian-selection.js';

const cast = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });
const defend = { type: 'defend' } as const;
const attrs = {
  hp: 15000, maxHp: 15000, mp: 2000, maxMp: 2000, speed: 100,
  physicalAtk: 1000, physicalDef: 500, magicAtk: 500, magicDef: 400,
  critRate: 0, spellCritRate: 0, physicalFuryRate: 0,
};

function setup(pathId: string, level = 120, nodes: Record<number, number> = {}, authored = definition, enemies = 3, seed = 19) {
  const path = authored.paths.find(path => path.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('jiujie', path.id,
    Object.fromEntries(authored.methods.map(method => [method.id, level])));
  const depth = Math.max(0, ...Object.keys(nodes).map(Number));
  progress.meridianDepth = depth;
  progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
    Array.from({ length: depth }, (_, index) => path.nodes.find(node =>
      node.layer === index + 1 && node.slot === (nodes[index + 1] ?? 2))!.id);
  const compiled = compileSectDefinitionV6({ definition: authored, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const p = compiled.projection;
  const input: CreateBattleInput = {
    seed, versions: { ...versions, autoPolicyVersion: AUTO_POLICY_VERSION },
    ruleset: { ...daoyouRulesetV6, formulas: {
      ...daoyouRulesetV6.formulas,
      fluctuationMin: 1, fluctuationMax: 1,
    }, decideCommand: () => defend },
    skills: p.skills,
    statusDefs: p.statusDefs,
    units: [
      { id: 's', name: '九劫', side: 0, kind: 'player', level: 180, attrs, tags: p.unitTags,
        skills: p.activeSkillIds, passives: p.passiveSkillIds, skillLevels: p.skillLevels,
        skillOverrides: p.skillOverrides, resources: p.resources },
      { id: 'a', name: '队友', side: 0, kind: 'player', attrs: { ...attrs, speed: 80 }, skills: [] },
      ...Array.from({ length: enemies }, (_, index) => ({
        id: 't' + index, name: '木人' + index, side: 1 as const, kind: 'npc' as const, level: 180,
        attrs: { ...attrs, speed: 60 - index }, skills: [],
      })),
    ],
  };
  return { input, battle: createBattle(input), p };
}

type Battle = ReturnType<typeof createBattle>;

function resolve(battle: Battle, command: Command) {
  for (const unit of battle.state.units)
    battle.submit(unit.id, unit.id === 's' ? command : defend);
  battle.lockAndResolve();
}

function forcedRolls() {
  const raw = structuredClone(SECTS_JIUJIE_PATHS_DATA);
  const clouds = raw.passives.find(passive => passive.name === '雷云覆野');
  if (!clouds?.hooks?.[0].effects[0]) throw new Error('缺少雷云覆野的概率门槛');
  Reflect.set(clouds.hooks[0].effects[0], 'chance', 1);
  const pursuit = raw.passives.find(passive => passive.name === '应敕');
  if (!pursuit?.hooks?.[0]) throw new Error('缺少应敕的概率门槛');
  Reflect.set(pursuit.hooks[0], 'chance', 1);
  const clarity = raw.passives.find(passive => passive.name === '清明');
  if (!clarity?.hooks?.[0]) throw new Error('缺少清明的概率门槛');
  Reflect.set(clarity.hooks[0], 'chance', 1);
  return { ...definition, paths: compileJiujiePaths(loadJiujiePaths(raw)) };
}

describe('九劫天宫雷法经脉', () => {
  it.each([Path.Law, Path.Thunder])('流派 %s 的第六层三列均汇入唯一终点，两翼随终点激活', pathId => {
    const path = definition.paths.find(entry => entry.id === pathId)!;
    const terminal = path.nodes.filter(node => node.layer === 7 && !node.automatic);
    expect(terminal.map(node => node.slot)).toEqual([2]);
    for (const parent of path.nodes.filter(node => node.layer === 6)) {
      expect(canSelectMeridianNode(path, [parent.id], terminal[0])).toBe(true);
    }
    expect(automaticMeridianNodes(path, 7, [])).toEqual([]);
    expect(automaticMeridianNodes(path, 7, [terminal[0].id]).map(node => node.slot)).toEqual([1, 3]);
    expect(setup(pathId, 120, { 7: 2 }).p.activeSkillIds.includes(Skill.ThunderEdict)).toBe(pathId === Path.Thunder);
  });

  it('雷云覆野在 1／11／21 回合分别扩 1／2／3 靶，重建同一快照后结算一致', () => {
    const authored = forcedRolls();
    for (const [number, count] of [[1, 8], [11, 9], [21, 10]]) {
      const { battle, input } = setup(Path.Law, 120, { 7: 2 }, authored, 10);
      battle.state.round = number;
      const restored = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
      for (const session of [battle, restored]) {
        resolve(session, cast(Skill.ThunderPrison, 't0'));
        expect(session.log()).toContainEqual(expect.objectContaining({
          type: 'mechanicTriggered', mechanicId: 'jiujie.clouds',
        }));
        const damaged = new Set(session.log().flatMap(event =>
          event.type === 'damage' && event.sourceId === 's' ? [event.targetId] : []));
        expect(damaged.size).toBe(count);
      }
      expect(restored.snapshot()).toEqual(battle.snapshot());
      expect(restored.log()).toEqual(battle.log());
    }
  });

  it.each([
    { slot: 2, name: '叠威', skill: Skill.ThunderPrison, key: 'jiujie_thunder_stacks' },
    { slot: 3, name: '余韵', skill: Skill.FivefoldJudgment, key: 'jiujie_judgment_stacks' },
  ])('$name 击倒后每轮最多一层，五层封顶，倒地清空展示和加成', ({ slot, name, skill, key }) => {
    const { battle, p } = setup(Path.Law, 120, { 3: slot }, definition, 8);
    const actor = battle.unit('s');
    const shown = () => combatV6Units(battle.snapshot(), p.statusDefs).find(u => u.id === 's')!
      .statuses.find(status => status.name === name);
    expect(shown()).toBeUndefined();
    const timeline = startReplayTimeline(battle.state, p.statusDefs, battle.log().length - 1);
    const resolveAndCheckReplay = () => {
      const trace = replayRound(timeline, battle.state, p.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), p.statusDefs));
    };
    if (slot === 2) battle.unit('t6').attrs.hp = 1;
    for (let i = 0; i < 6; i++) {
      battle.unit(`t${i}`).attrs.hp = 1;
      battle.submit('s', cast(skill, `t${i}`));
      resolveAndCheckReplay();
      if (slot === 2 && i === 0) expect(battle.unit('t6').flags.dead).toBe(true);
      const stacks = Math.min(i + 1, 5);
      expect(readMemory(actor, key)).toBe(stacks);
      expect(shown()).toMatchObject({ stacks, untilBattleEnd: true });
      expect(shown()?.description).toContain(slot === 2 ? `${3 * stacks}%` : `${54 * stacks}点`);
    }
    actor.attrs.hp = 1;
    battle.submit('t7', { type: 'attack', target: 's' });
    resolveAndCheckReplay();
    expect(actor.flags.downed).toBe(true);
    expect(readMemory(actor, key)).toBeUndefined();
    expect(shown()).toBeUndefined();
  });

  it('同一快照有叠威时触发法术连击，有余韵时提高首段伤害', () => {
    for (const [slot, skill, key] of [
      [2, Skill.ThunderPrison, 'jiujie_thunder_stacks'],
      [3, Skill.FivefoldJudgment, 'jiujie_judgment_stacks'],
    ] as const) {
      const { battle, input } = setup(Path.Law, 120, { 3: slot });
      battle.unit('t0').attrs.hp = 1;
      resolve(battle, cast(skill, 't0'));
      const damage = (withStacks: boolean) => {
        const state = battle.snapshot();
        // 固定抽签落在 0% 和一层叠威的 3% 之间，两次结算只改变层数。
        state.rngState = 7;
        const session = restoreBattle(input, state, [...battle.log()]);
        if (!withStacks) clearMemory(session.unit('s'), key);
        session.submit('s', cast(Skill.FivefoldJudgment, 't1'));
        session.lockAndResolve();
        return session.log().slice(battle.log().length).flatMap(e => e.type === 'damage' && e.sourceId === 's' ? [e.amount] : []);
      };
      const base = damage(false);
      const boosted = damage(true);
      expect(base).toHaveLength(1);
      if (slot === 2) expect(boosted).toHaveLength(2);
      else expect(boosted[0]).toBeGreaterThan(base[0]!);
    }
  });

  it('共鸣按成功施法次数显示伤害加成，五层封顶', () => {
    const { battle, p } = setup(Path.Thunder, 120, { 3: 2 });
    const shown = () => combatV6Units(battle.snapshot(), p.statusDefs)[0]!.statuses.find(s => s.name === '共鸣');
    expect(shown()).toBeUndefined();
    for (let i = 1; i <= 6; i++) {
      resolve(battle, cast(Skill.SkyRumble));
      const stacks = Math.min(i, 5);
      expect(shown()).toMatchObject({ stacks, untilBattleEnd: true, description: expect.stringContaining(`${18 * stacks}点`) });
    }
  });

  it('霆威不息只增加连击段的法术伤害', () => {
    const strikeAmounts = (depth: number) => {
      const { battle } = setup(Path.Law, 120, { [depth]: 2 });
      battle.applyStatus('s', Status.Clarity, 2, 's');
      resolve(battle, cast(Skill.FivefoldJudgment, 't0'));
      return battle.log().flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []);
    };
    const [first, repeat] = strikeAmounts(6);
    expect(strikeAmounts(7)).toEqual([first, repeat! + 2.5 * 180]);
  });

  it('赤殛识别实际生效的目标侧法术减伤，并独立结算低血加成', () => {
    const { input } = setup(Path.Law, 120, { 4: 2 }, definition, 1);
    const status: StatusDef = { id: 'test.spell_ward', kind: 'test.spell_ward', name: '减伤' };
    const resultWard = { phase: 'strike', holder: 'target', factor: 0.5 } as const;
    const damage = (ward: Partial<StatusDef>, hp = attrs.hp) => {
      const battle = createBattle({ ...input, statusDefs: [...input.statusDefs!, { ...status, ...ward }] });
      battle.unit('t0').attrs.hp = hp;
      battle.applyStatus('t0', status.id, 3, 't0');
      resolve(battle, cast(Skill.ThunderPrison, 't0'));
      return battle.log().find(event => event.type === 'damage' && event.targetId === 't0');
    };
    // 承伤属性在赤殛增伤前向下取整，结果修正则在增伤后取整，奇数基础伤害相差 1 点。
    expect(damage({ damageTakenSpell: 0.5 })).toMatchObject({ amount: 351 });
    expect(damage({ resultModifiers: [{ ...resultWard, order: 20, when: { requireKind: 'spell' } }] }))
      .toMatchObject({ amount: 352 });
    expect(damage({ resultModifiers: [{ ...resultWard, phase: 'strikeBase' }] }))
      .toMatchObject({ amount: 352 });
    expect(damage({ resultModifiers: [{ ...resultWard, when: { requireKind: 'physical' } }] }))
      .toMatchObject({ amount: 581 });
    expect(damage({ damageTakenSpell: 0.5 }, 4400)).toMatchObject({ amount: 379 });
  });

  it('断脉雷敕先施加断脉后追击，追击不重复扣费，当轮击倒追加扣蓝并缩短冷却', () => {
    const { battle } = setup(Path.Thunder, 120, { 7: 2 }, forcedRolls());
    const primary = battle.unit('t0');
    primary.attrs.hp = 1;
    const actor = battle.unit('s');
    const quote = battle.queryCommands(actor.id).skills.find(skill => skill.skillId === Skill.ThunderEdict)!;
    const initialMp = actor.attrs.mp;
    resolve(battle, cast(Skill.ThunderEdict, primary.id));
    const events = battle.log();
    const cursed = events.findIndex(event => event.type === 'statusApplied' && event.statusId === Status.SeveredMeridians);
    const chased = events.findIndex(event => event.type === 'actionStart' && event.command.type === 'skill' &&
      event.command.skillId === Skill.FivefoldJudgment);
    expect(cursed).toBeGreaterThanOrEqual(0);
    expect(chased).toBeGreaterThan(cursed);
    expect(primary.flags.dead).toBe(true);
    expect(primary.attrs.mp).toBeLessThan(1700);
    expect(actor.attrs.mp).toBe(initialMp - quote.costs.mp);
    expect(actor.cooldowns?.[Skill.ThunderEdict]).toBe(5);
  });

  it('惊霆用同一招连续追击，空蓝也能出手且每次伤害减半', () => {
    const { battle } = setup(Path.Law, 120, { 3: 1 }, definition, 4, 39);
    const actor = battle.unit('s');
    actor.attrs.mp = battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.FivefoldJudgment)!.costs.mp;
    for (const id of ['t0', 't1', 't2']) battle.unit(id).attrs.hp = 1;
    resolve(battle, cast(Skill.FivefoldJudgment, 't0'));
    const damage = battle.log().flatMap(event => event.type === 'damage' && event.sourceId === 's' ? [event.amount] : []);
    expect(damage).toEqual([890, 445, 222]);
    expect(battle.log().filter(event => event.type === 'mpCost' && event.unitId === 's')).toHaveLength(1);
    expect(actor.attrs.mp).toBe(0);
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.FivefoldJudgment)!.costs.mp).toBeGreaterThan(0);
  });

  it('清明优先净化同回合被封者，并给施术者澄心而不另收费', () => {
    const { input } = setup(Path.Thunder, 120, { 4: 2 }, forcedRolls());
    const seal = 'test.jiujie_seal';
    const sealSkill = 'test.jiujie_seal_skill';
    input.statusDefs!.push({
      id: seal, kind: seal, name: '封法', isSeal: true, category: 'control',
      sealScope: 'skills', dispellable: true,
    });
    input.skills!.push({
      id: sealSkill, name: '封法', tags: ['seal'], targeting: { side: 'enemy' },
      effects: [{ type: 'applyStatus', statusId: seal, duration: 3 }],
    });
    const enemy = input.units.find(unit => unit.id === 't1')!;
    enemy.skills = [sealSkill];
    enemy.attrs = { ...enemy.attrs, speed: 250 };
    const battle = createBattle(input);
    battle.unit('t0').attrs.hp = 1;
    const quote = battle.queryCommands('s').skills.find(skill => skill.skillId === Skill.FivefoldJudgment)!;
    battle.submit('t1', cast(sealSkill, 'a'));
    battle.submit('s', cast(Skill.FivefoldJudgment, 't0'));
    battle.lockAndResolve();
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'statusRemoved', statusId: seal, unitId: 'a' }));
    expect(statusesOf(battle.unit('s')).some(status => status.id === Status.Clarity)).toBe(true);
    expect(battle.unit('s').attrs.mp).toBe(attrs.mp - quote.costs.mp);
  });

  it('雷禁使两次五雷天罚可叠至四层劫痕', () => {
    const { battle } = setup(Path.Thunder, 120, { 5: 1 });
    for (let castNumber = 0; castNumber < 2; castNumber++) {
      resolve(battle, cast(Skill.FivefoldJudgment, 't0'));
    }
    expect(statusesOf(battle.unit('t0')).find(status => status.id === Status.TribulationMark)?.stacks).toBe(4);
  });

  it('以 JSON 将无相队列装入九劫，逐轮核对三色队列、溢出战报与续载回放', () => {
    const queueId = 'jiujie.queue.mind';
    const passiveId = 'jiujie.passive.queue_practice';
    const appendId = 'jiujie.skill.queue_practice';
    const spendId = 'jiujie.skill.queue_release';
    const skill = (id: string, targeting: SkillDef['targeting'], effects: unknown[]) =>
      ({ id, school: 'jiujie', name: id, description: '队列配置验收', tags: ['support'], costMp: 0, targeting, effects });
    const sourceQueue = SECTS_WUXIANG_COMBAT_DATA.skills.find(entry => entry.resourceQueues)?.resourceQueues?.[0];
    const inherited = JSON.parse(JSON.stringify(sourceQueue)
      .replaceAll('wuxiang.resource.', 'jiujie.resource.').replaceAll('wuxiang.overflow', 'jiujie.queue.overflow'));
    const colors = ['still', 'fierce', 'spark'].map(color => 'jiujie.resource.' + color);
    const resources = colors.map(id => ({ id, name: id, current: 0, max: 3 }));
    const passive = { ...skill(passiveId, { side: 'self' }, []), tags: ['passive'],
      resourceQueues: [{ ...inherited, id: queueId, capacity: 'if(round == 1, 3, 2)', resourceIds: colors }],
      hooks: [{ on: 'onRoundStart', aim: 'self', effects: [{ type: 'modifyResourceQueue', queueId, operation: 'resize' }] }],
    };
    const append = skill(appendId, { side: 'enemy' }, [colors[0], colors[1], colors[2], colors[1]].map(resourceId =>
      ({ type: 'modifyResourceQueue', queueId, operation: 'append', resourceId, overflow: 'ejectOldest' })));
    const spend = skill(spendId, { side: 'self' }, [
      { type: 'modifyResourceQueue', queueId, operation: 'consumeColor', resourceId: colors[1] },
      { type: 'modifyResourceQueue', queueId, operation: 'dropOldest', chance: { branchId: 'jiujie.queue.drop', rate: 1 } },
      { type: 'applyStatus', statusId: 'bailu.status.focus', duration: 2, delivery: 'attached' },
    ]);
    const learned = { sourceMethodId: definition.methods[0].id, unlockMethodLevel: 1 };
    const learning = loadSectSkillLearning({ ...SECTS_SKILL_LEARNING_DATA,
      skills: { ...SECTS_SKILL_LEARNING_DATA.skills, [passiveId]: learned, [appendId]: learned, [spendId]: learned } });
    const raw = { ...SECTS_JIUJIE_COMBAT_DATA, resources,
      skills: [...SECTS_JIUJIE_COMBAT_DATA.skills, passive, append, spend] };
    const combat = compileJiujieCombat(loadJiujieCombat(raw, learning), learning);
    const paths = compileJiujiePaths(loadJiujiePaths({ ...SECTS_JIUJIE_PATHS_DATA,
      paths: SECTS_JIUJIE_PATHS_DATA.paths.map(path => ({ ...path, resources: colors,
        nodes: path.nodes.map(node => node.layer === 1 && node.slot === 2
          ? { ...node, passives: [...node.passives ?? [], passiveId], grantSkills: [appendId, spendId] } : node) })),
    }, combat, learning), combat, learning);
    const authored = { ...definition, skills: combat.baseSkills, statuses: combat.statuses, paths };
    const base = setup(Path.Law, 120, {}, authored).p;
    expect(base.passiveSkillIds).not.toContain(passiveId);
    expect(base.activeSkillIds).not.toContain(appendId);
    expect(() => setup(Path.Law, 120, {}, { ...authored, skills: [...authored.skills, combat.skill(appendId)] }))
      .toThrow(/构筑未提供队列 jiujie\.queue\.mind.*skills\.jiujie\.skill\.queue_practice\.effects\.0\.queueId/);
    const { input, p } = setup(Path.Law, 120, { 1: 2 }, authored);
    expect(p.passiveSkillIds).toContain(passiveId);
    expect(p.resources.map(resource => resource.id)).toEqual(colors);
    expect(p.statusDefs.find(status => status.id === 'bailu.status.focus')?.school).toBe('bailu');
    const run = (resume: boolean) => {
      let battle = createBattle(input);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      for (const command of [cast(appendId, 't0'), cast(spendId, 's')]) {
        for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 's' ? command : { type: 'defend' });
        const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
        battle.lockAndResolve(trace.capture);
        trace.finish(battle.snapshot(), battle.log().length - 1);
        if (resume) battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
      }
      const combatEvents = battle.log().flatMap(event => {
        if (event.type === 'resourceChanged' && colors.includes(event.resourceId)) return [[event.resourceId, event.after]];
        if (event.type === 'mechanicTriggered' && event.mechanicId === 'jiujie.queue.overflow') return [[event.mechanicId, event.targetId]];
        if (event.type === 'damage' && event.sourceId === 's') return [[event.type, event.targetId]];
        if (event.type === 'chanceResolved' && event.branchId === 'jiujie.queue.drop') return [[event.branchId, event.success]];
        return [];
      });
      expect(combatEvents).toEqual([
        [colors[0], 1], [colors[1], 1], [colors[2], 1], [colors[0], 0], [colors[1], 2],
        ['jiujie.queue.overflow', 't1'], ['damage', 't1'], [colors[1], 1], [colors[1], 0],
        ['jiujie.queue.drop', true], [colors[2], 0],
      ]);
      expect(statusesOf(battle.unit('s')).some(status => status.id === 'bailu.status.focus')).toBe(true);
      return { state: battle.snapshot(), events: battle.log(), frames: timeline.frames, replay: replaySeeker(timeline)(timeline.frames.length) };
    };
    expect(run(true)).toEqual(run(false));
  });
});
