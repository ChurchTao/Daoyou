import { statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createBattle, effectiveAttrs } from '@daoyou/combat-core';
import { SeededRng } from '@daoyou/combat-core/rng';
import type { Command, LineupUnit, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { YOUDU_PATH_ID as Path, YOUDU_SKILL_ID as Skill, YOUDU_STATUS_ID as Status, YOUDU_V6_DEFINITION as definition } from '@daoyou/game-content/sects/youdu';
import { AUTO_POLICY_VERSION, automaticCommands } from '../combat/auto.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

function project(pathId: string, slots: number[]) {
  const path = definition.paths.find(path => path.id === pathId)!;
  const progress = createEmptySectCombatProgressV6('youdu', pathId,
    Object.fromEntries(definition.methods.map(method => [method.id, 180])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(loadout => loadout.pathId === pathId)!.nodeIds =
    slots.map((slot, index) => path.nodes.find(node => node.slot === slot && node.layer === index + 1)!.id);
  const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.projection;
}

const lethal: SkillDef = { id: 'test.lethal', name: '致命一击', tags: ['spell'],
  targeting: { side: 'enemy' }, effects: [{ type: 'strike', kind: 'fixed', power: 20_000 }] };
const buff = (id: string, cls?: string): StatusDef => ({ id, kind: id, name: id, category: 'buff', dispelClass: cls });
const buffs = [buff('test.buff1'), buff('test.buff2', 'art')];
function fixture(pathId: string, slots: number[] = [], enemies: LineupUnit[] = []) {
  const p = project(pathId, slots);
  const input = {
    seed: 31, versions: { ...COMBAT_V6_CHARACTER_BUILD_VERSIONS, autoPolicyVersion: AUTO_POLICY_VERSION },
    ruleset: daoyouRulesetV6, skills: [...p.skills, lethal],
    statusDefs: [...p.statusDefs, ...buffs,
      { ...buff('test.keptBuff'), persistWhenDowned: true },
      { ...buff('test.keptDebuff'), category: 'debuff' as const, persistWhenDowned: true },
      { ...buff('test.permanent'), dispellable: false, persistWhenDowned: true }],
    units: [
      { id: 's', name: '幽都', kind: 'player', side: 0, level: 180, tags: p.unitTags,
        skills: p.activeSkillIds, passives: p.passiveSkillIds, skillLevels: p.skillLevels, skillOverrides: p.skillOverrides,
        attrs: { hp: 5000, maxHp: 5000, mp: 1000, maxMp: 1000, speed: 1000 } },
      { id: 'a', name: '队友', kind: 'player', side: 0, level: 90,
        attrs: { hp: 10_000, maxHp: 10_000, physicalAtk: 400, speed: 100 } },
      { id: 't', name: '敌人', kind: 'player', side: 1, skills: [lethal.id],
        attrs: { hp: 10_000, maxHp: 10_000, speed: 10 } },
      ...enemies,
    ] satisfies LineupUnit[],
  };
  return { battle: createBattle(input), input };
}
type Battle = ReturnType<typeof createBattle>;
const cast = (skillId: string, target: string): Command => ({ type: 'skill', skillId, targets: [target] });
function round(battle: Battle, commands: Record<string, Command>) {
  for (const unit of battle.state.units)
    if (!unit.flags.dead && !unit.flags.downed) battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  battle.lockAndResolve();
}

describe('幽都手游经脉和托管', () => {
  it('两派各从第六层三列连接中央终点，另一路的神通不加入构筑', () => {
    for (const [path, terminal, other] of [[Path.SoulJudge, Skill.SoulChase, Skill.Sacrifice], [Path.PoisonMaster, Skill.Sacrifice, Skill.SoulChase]]) {
      for (const col of [1, 2, 3]) {
        const branch = Array.from({ length: 6 }, () => col);
        const unfinished = project(path, branch);
        expect(unfinished.activeSkillIds).not.toContain(terminal);
        const projection = project(path, [...branch, 2]);
        expect(projection.activeSkillIds).toContain(terminal);
        expect(projection.activeSkillIds).not.toContain(other);
        expect(projection.panel.slice(0, unfinished.panel.length)).toEqual(unfinished.panel);
        expect(projection.panel).toHaveLength(unfinished.panel.length + 2);
      }
    }
    const physical = project(Path.PoisonMaster, [3, 3, 3, 3]);
    expect(physical.skillOverrides.find(skill => skill.id === Skill.Edict)).toMatchObject({ targeting: { count: 3 }, tags: ['physical'] });
  });

  it('魂契共鸣只复活可救的倒地人物，先清可驱散增减益再加还魄', () => {
    const traces: unknown[] = [];
    for (const blocked of [false, true]) {
      const { battle, input } = fixture(Path.SoulJudge, [2, 2, 2, 2, 2, 2, 2]);
      const targets = () => battle.queryCommands('s').skills.find(option => option.skillId === Skill.SoulChase)!.selectableTargetIds;
      expect(targets()).toEqual([]);
      if (blocked) battle.applyStatus('a', Status.SoulSeal, 3, 't');
      battle.applyStatus('a', 'test.keptBuff', 5, 's');
      battle.applyStatus('a', 'test.keptDebuff', 5, 't');
      battle.applyStatus('a', 'test.permanent', 5, 's');
      round(battle, { t: cast(lethal.id, 'a') });
      expect(targets()).toEqual(blocked ? [] : ['a']);
      const remaining = () => statusesOf(battle.unit('a')).map(status => status.id);
      expect(remaining()).toEqual(expect.arrayContaining(['test.keptBuff', 'test.keptDebuff']));
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      battle.submit('s', blocked ? { type: 'defend' } : cast(Skill.SoulChase, 'a'));
      battle.submit('t', { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
      traces.push([hash(battle.log()), hash(timeline), battle.snapshot().rngState]);
      expect(replaySeeker(timeline)(timeline.frames.length).units.find(unit => unit.id === 'a')?.hp).toBe(blocked ? 0 : 3600);
      expect(battle.unit('a').flags.downed).toBe(blocked);
      expect(battle.unit('a').attrs.hp).toBe(blocked ? 0 : 3600);
      expect(effectiveAttrs(battle.unit('a')).physicalAtk).toBe(blocked ? 400 : 670);
      expect(remaining()).toContain('test.permanent');
      expect(remaining().includes('test.keptBuff')).toBe(blocked);
      expect(remaining().includes('test.keptDebuff')).toBe(blocked);
      if (!blocked) {
        round(battle, { t: cast(lethal.id, 'a') });
        expect(battle.unit('a').flags.downed).toBe(true);
      }
    }
    expect(traces).toMatchInlineSnapshot(`
      [
        [
          "694ccde3ceec6f872d8165b0ef64dde1762d3ac7f83bf563b524daaca95d6c45",
          "f46bce13ce7e7504f62e4ba74e5a1d37660a3896a5d9926fe863a2826df248dc",
          3663131657,
        ],
        [
          "2081af01cb271f2b7283e3d2a44999ef061c4fa6c78e4818074d8d54e3f2a6db",
          "35e1c2136fd8a440ac832d3f67b2e81019ebe9af6d790a38e419732a04d92c3f",
          31,
        ],
      ]
    `);
  });

  it('渡厄保留强化复活上限', () => {
    const { battle } = fixture(Path.SoulJudge, [3, 3, 3, 3, 3, 3, 2]);
    round(battle, { t: cast(lethal.id, 'a') });
    round(battle, { s: cast(Skill.SoulChase, 'a') });
    expect(battle.unit('a').attrs.hp).toBe(4050);
  });

  it('舍命渡魂可选友方灵兽，不能选自己或敌方', () => {
    const { battle } = fixture(Path.PoisonMaster, [2, 2, 2, 2, 2, 2, 2], [
      { id: 'pet', name: '灵兽', kind: 'pet', side: 0, ownerId: 's', attrs: { hp: 1000, maxHp: 1000 } },
    ]);
    expect(battle.queryCommands('s').skills.find(option => option.skillId === Skill.Sacrifice)!.selectableTargetIds.sort())
      .toEqual(['a', 'pet']);
    round(battle, { s: cast(Skill.Sacrifice, 'pet') });
    expect(battle.unit('s').attrs.hp).toBe(3000);
    expect(statusesOf(battle.unit('s')).some(status => status.id === Status.SacrificeLock)).toBe(true);
    expect(statusesOf(battle.unit('pet')).find(status => status.id === Status.Sacrifice)?.remainingRounds).toBe(3);
  });

  it('舍命渡魂要求余额严格大于费用，消耗气血、自锁和队友增益各结一次', () => {
    const { battle } = fixture(Path.PoisonMaster, [2, 2, 2, 2, 2, 2, 2]);
    battle.unit('s').attrs.hp = 2000;
    const option = () => battle.queryCommands('s').skills.find(option => option.skillId === Skill.Sacrifice)!;
    expect(option()).toMatchObject({ canExecuteNow: false, costs: { hp: 2000 } });
    battle.unit('s').attrs.hp++;
    expect(option().canExecuteNow).toBe(true);
    round(battle, { s: cast(Skill.Sacrifice, 'a') });
    expect(battle.unit('s').attrs.hp).toBe(1);
    expect(statusesOf(battle.unit('s')).find(status => status.id === Status.SacrificeLock)?.remainingRounds).toBe(3);
    expect(statusesOf(battle.unit('a')).find(status => status.id === Status.Sacrifice)?.remainingRounds).toBe(3);
    expect(option().cooldownRemaining).toBe(7);
  });

  it('虚无按施放前的皆空层数判定，器诀和普通增益各用自己的概率', () => {
    const roll = vi.spyOn(SeededRng.prototype, 'chance').mockReturnValue(true);
    try {
      const { battle } = fixture(Path.SoulJudge, [1, 1, 1, 1, 1, 1, 2]);
      for (const item of buffs) battle.applyStatus('t', item.id, 3);
      round(battle, { s: cast(Skill.Dispel, 't') });
      const own = statusesOf(battle.unit('s')).find(status => status.id === Status.Emptiness);
      expect(own?.stacks).toBe(1);
      expect(statusesOf(battle.unit('t')).some(status => status.id === Status.SoulSeal)).toBe(false);
      expect(roll.mock.calls.flat()).toEqual(expect.arrayContaining([0.73, 0.20]));
      round(battle, { s: cast(Skill.Dispel, 't') });
      expect(statusesOf(battle.unit('t')).find(status => status.id === Status.SoulSeal)?.remainingRounds).toBe(2);
      expect(roll.mock.calls.flat()).toContain(0.03);
    } finally {
      roll.mockRestore();
    }
  });

  it('同种子保留涤魂诀逐目标驱散、层数、追加伤害和禁锢的事件与回放', () => {
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const cases = [
      { mode: 'zero', seed: 1, layers: 0 },
      { mode: 'saturated', seed: 13, layers: 5 },
      { mode: 'intercepted', seed: 12, layers: 4 },
      { mode: 'void', seed: 19, layers: 4 },
      { mode: 'longerLock', seed: 19, layers: 4 },
    ];
    const summaries = cases.map(({ mode, seed, layers }) => {
      const { input } = fixture(Path.SoulJudge, [], [{ id: 'e', name: '敌援', kind: 'npc', side: 1,
        attrs: { hp: 20_000, maxHp: 20_000, speed: 30 } }]);
      input.seed = seed;
      input.units[0].passives!.push(...['clarity', 'emptiness', 'void', 'dispel_damage'].map(id => 'youdu.passive.soul_judge.' + id));
      input.statusDefs.push(buff('test.buff3'), buff('test.buff4'),
        { ...buff('test.locking_buff'), blocksRevive: true },
        { ...buff('test.guard'), dispellable: false, interceptHostileAction: true });
      const battle = createBattle(input);
      for (let i = 0; i < layers; i++) battle.applyStatus('s', Status.Emptiness, 1, 's');
      if (mode === 'longerLock') battle.applyStatus('t', Status.SoulSeal, 8, 'e');
      if (mode === 'zero' || mode === 'saturated' || mode === 'intercepted') {
        for (const id of ['t', 'e']) {
          for (const effect of [...buffs].reverse()) battle.applyStatus(id, effect.id, 4);
          battle.applyStatus(id, 'test.locking_buff', 4);
          battle.applyStatus(id, 'test.buff3', 4);
          battle.applyStatus(id, 'test.buff4', 4);
        }
      }
      if (mode === 'intercepted') battle.applyStatus('e', 'test.guard', 3);
      const timeline = startReplayTimeline(battle.state, input.statusDefs, battle.log().length - 1);
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.submit('s', cast(Skill.Dispel, 't'));
      for (const id of ['a', 't', 'e']) battle.submit(id, { type: 'defend' });
      battle.lockAndResolve(trace.capture);
      const snapshot = battle.snapshot();
      trace.finish(snapshot, battle.log().length - 1);
      const locks = statusesOf(battle.unit('t')).find(status => status.id === Status.SoulSeal);
      if (mode === 'void') expect(locks).toMatchObject({ sourceId: 's', remainingRounds: 2 });
      if (mode === 'longerLock') expect(locks).toMatchObject({ sourceId: 'e', remainingRounds: 7 });
      if (mode === 'intercepted') expect(battle.unit('e').attrs.hp).toBe(20_000);
      for (const id of ['t', 'e']) {
        if (mode === 'zero' || mode === 'saturated' || mode === 'intercepted')
          expect(statusesOf(battle.unit(id)).some(status => status.id === 'test.locking_buff')).toBe(true);
      }
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, input.statusDefs));
      return [mode, hash(snapshot), hash(battle.log()), hash(timeline)];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          "zero",
          "71854bac76bc10c337558aa84796b624c9fe7aa6789778067c05ebaafb07a066",
          "6bd22d0116605382f1d4b3475ba3a7cf46f678fcf459892a8781aed9b90c8e5d",
          "f6a80cfcb5fac0dfc0841c348f92f8f652ad2759e1c9c7bffe539cc1932c685f",
        ],
        [
          "saturated",
          "b2fd9cc4fc65094e10847dcd42479479d83b45b295a02ee742d53ca66d6214b2",
          "338ccc982923ba4e3eb54c014650ae318ea6f4d08d046b6301f019cf561b60f6",
          "a239ffcde3eacc0a883b417405ad90ad3d911154d7ad390e8da6750e9f944d07",
        ],
        [
          "intercepted",
          "62f784806839aa1fac744894dfdf3eb3c01ecb22a9b4e4982ab27317e60119ef",
          "a25145c2f0b23c39ff3e8c3639bc79cc5d47eb67a787dc265f5de9771aa6692b",
          "9bd88653bf1a08f113fc454e3cc1a7ef918a66f7a33d2769662d3daf509c3c96",
        ],
        [
          "void",
          "f4c23b4bb44140d2e6f95f5bd4a2005d14a4be91a010acbc27e13e74cc7e1c00",
          "df09246afee132516260fa5824189e64ec69c5b856d35861dce37abb28271abf",
          "0e2ea102aef1feb13b85f11a470e4d30c870808d86cfe0a122e5ebe5f7bb6f79",
        ],
        [
          "longerLock",
          "9e5140019e050b586e760ecbfe4d34a37bccdbd43ad5c90861085467bff174bf",
          "f0872f7fc9a2bc28ef374cb667528dd1e1919e7c4391fd871937909b481291ed",
          "7975ca97e2f9172f39a7d289efb03e8f4b4a8c39a0ccdf0479b86b21e9021d04",
        ],
      ]
    `);
  });

  it('托管先保人物血线，资源不足退到普攻，自定义可复活倒地队友', () => {
    const { battle, input } = fixture(Path.SoulJudge, [1, 1, 1, 1, 1, 1, 2]);
    battle.unit('a').attrs.hp = 3800;
    const defaults = freezeAutoV2(Path.SoulJudge);
    const decide = (strategy?: import('@daoyou/game-domain/combat/auto').AutoStrategy) => automaticCommands(battle.state, 's', input.skills,
      id => battle.queryCommands(id), { ...(strategy ? { templates: { s: strategy } } : { strategies: { s: defaults } }), statusDefs: input.statusDefs })[0].command;
    expect(decide()).toMatchObject({ type: 'skill', skillId: Skill.Wither, reselectPolicy: Path.SoulJudge });
    round(battle, { t: cast(lethal.id, 'a') });
    expect(decide({ version: 1, rules: [{ conditions: [], action: { type: 'skill', skillId: Skill.SoulChase },
      target: 'lowestHpAlly' }] })).toEqual(cast(Skill.SoulChase, 'a'));
    battle.unit('s').attrs.mp = 10;
    expect(decide()).toMatchObject({ type: 'attack', target: 't' });
  });

  it('蚀魂摧形有物理队友时选摄魂，补位优先覆盖尚未降防的目标', () => {
    const enemies: LineupUnit[] = Array.from({ length: 5 }, (_, index) => ({
      id: 'e' + index, name: '敌援', kind: 'npc', side: 1, attrs: { hp: 30_000, maxHp: 30_000 },
    }));
    const { battle, input } = fixture(Path.PoisonMaster, [], enemies);
    // Force a four-target cast, leaving two covered enemies outside the group.
    battle.unit('s').skillLevels[Skill.Siphon] = 60;
    for (const id of ['t', 'e0', 'e1', 'e2']) battle.applyStatus(id, Status.Siphon, 4, 's');
    const command = automaticCommands(battle.state, 's', input.skills, id => battle.queryCommands(id), {
      strategies: { s: freezeAutoV2(Path.PoisonMaster) }, statusDefs: input.statusDefs,
    })[0].command;
    expect(command).toMatchObject({ type: 'skill', skillId: Skill.Siphon, targets: ['e3'] });
    round(battle, { s: command, a: { type: 'attack', target: 'e4' } });
    expect(statusesOf(battle.unit('e4')).some(status => status.id === Status.Siphon)).toBe(true);
  });
});
