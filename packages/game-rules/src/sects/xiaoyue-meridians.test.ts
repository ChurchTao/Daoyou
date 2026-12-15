import { statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { effectiveAttrs, isStanding, passiveIds, restoreBattle, SeededRng } from '@daoyou/combat-core';
import { storeMemory } from '@daoyou/combat-core/memory';
import type { Command } from '@daoyou/combat-core/types';
import { XIAOYUE_V6_DEFINITION as definition, XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS } from '@daoyou/game-content/sects/xiaoyue';
import { afterEach, expect, it, vi } from 'vitest';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { cast, playRound, xiaoyueBattle, xiaoyueProgress } from './xiaoyue-fixtures.js';

const transform = definition.skills.find(skill => skill.definition.id === SKILL.Transform)!.definition;
const inheritable = transform.passiveBorrowing!.candidates.map(candidate => candidate.skillId);

afterEach(() => vi.restoreAllMocks());

it('固定种子保留合息抽取、借用被动触发及到期移除的回放', () => {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const actual = [25, 34, 91].map(seed => {
    const { input, battle: initial } = xiaoyueBattle({
      seed, slots: [2, 2, 2, 2, 2, 2, 2], petPassives: [
        ...inheritable, 'beast.advanced-poison', 'beast.advanced-defense',
      ],
    });
    let battle = initial;
    Object.assign(battle.unit('s').attrs, { hp: 3800, mp: 550 });
    const start = battle.log().length;
    const timeline = startReplayTimeline(battle.state, input.statusDefs, start - 1);
    const play = (commands: Record<string, Command> = {}) => {
      for (const unit of battle.state.units) if (isStanding(unit))
        battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
      const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
      battle.lockAndResolve(trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    };
    play({ s: cast(SKILL.BeastUnion, 's'), pet: { type: 'attack', target: 't0' } });
    play({ s: cast(SKILL.LionStrike) });
    for (let round = 3; round <= 9; round++) play();
    const snapshot = battle.snapshot();
    expect(passiveIds(battle.unit('s')).some(passive => passive.startsWith('beast.'))).toBe(false);
    return {
      seed,
      state: hash({ ...snapshot, units: snapshot.units.map(unit => ({ ...unit, skillOverrides: {} })) }),
      events: hash(battle.log().slice(start)),
      replay: hash({ frames: timeline.frames, final: replaySeeker(timeline)(timeline.frames.length) }),
    };
  });
  expect(actual).toMatchInlineSnapshot(`
    [
      {
        "events": "fde574f9e126b99d5fff73247efe22fabb43649c4f9768eb77baa779503e1f92",
        "replay": "86eb8ae677f5cabfba4bc6447443ebb465390c623f1eae620a0beb95449480d1",
        "seed": 25,
        "state": "5330a6867f17877f325649f740d9e53f492c3b0bc7062f13777a8f5480d675f1",
      },
      {
        "events": "58829a94219a7c3758ef29b0a2314d315084e71f549a0523443f65985396ea4a",
        "replay": "47f7364643b78628173fb0d4fd06cb503b3b3907b10f362a1963e4a3f88bfac6",
        "seed": 34,
        "state": "ad2501ddbb2fb29e672024e985558d622cce391bc54fedec10122423bd3a5135",
      },
      {
        "events": "456afeb2b4cc06c904d70370a4da37aa6ababb5023162a8dfea15fb0e6c278e3",
        "replay": "9c7defffa5b3657bad2a6435165bb88ebbf8154556f7b1c03bfa90ac9bc48b2a",
        "seed": 91,
        "state": "289eefe230572788befc892c8ca0f1cd48cdb8ac644e67b6c8243dad6c57c84c",
      },
    ]
  `);
});

it('两派第六层的每一列都可进入中央终点，末层两侧自动取得', () => {
  for (const [branch, path] of definition.paths.entries()) {
    expect(path.nodes.filter(node => node.layer === 7 && !node.automatic).map(node => node.slot)).toEqual([2]);
    for (const column of [1, 2, 3]) {
      const progress = xiaoyueProgress(180, branch, [...Array(6).fill(column), 2]);
      const result = compileSectDefinitionV6({ progress, definition, characterLevel: 180 });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(branch === 0
        ? result.projection.activeSkillIds.includes(SKILL.BeastUnion)
        : result.projection.passiveSkillIds.includes('xiaoyue.passive.mobile.gather')).toBe(true);
    }
  }
});

it.each([
  { petPassives: ['beast.advanced-poison'], eligible: ['beast.poison'] },
  { petPassives: ['beast.poison', 'beast.advanced-poison', 'beast.meditation'], eligible: ['beast.poison', 'beast.meditation'] },
  { petPassives: ['beast.defense', 'beast.eternity'], eligible: [] },
])('合息逐项判定全失败时，仅从可借技能中保底借一项 $petPassives', ({ petPassives, eligible }) => {
  const { battle, input } = xiaoyueBattle({ slots: [2, 2, 2, 2, 2, 2, 2], petPassives });
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate >= 1);
  playRound(battle, cast(SKILL.BeastUnion, 's'));
  const borrowed = passiveIds(battle.unit('s')).filter(id => id.startsWith('beast.'));
  expect(borrowed).toHaveLength(eligible.length ? 1 : 0);
  if (eligible.length) expect(eligible).toContain(borrowed[0]);
  expect(effectiveAttrs(battle.unit('s')).physicalAtk).toBe(1020);
  const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
  expect(passiveIds(restored.unit('s'))).toEqual(passiveIds(battle.unit('s')));
  for (let i = 0; i < 8; i++) playRound(restored);
  expect(passiveIds(restored.unit('s')).filter(id => id.startsWith('beast.'))).toEqual([]);
});

it('合息只借同族普通版，超过五项抽样，快照续载后如期移除且灵兽独立行动', () => {
  const petPassives = [...inheritable,
    'beast.advanced-poison', 'beast.advanced-defense', 'beast.advanced-eternity'];
  const { battle, input } = xiaoyueBattle({ slots: [2, 2, 2, 2, 2, 2, 2], petPassives });
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.6 || rate >= 1);
  playRound(battle, cast(SKILL.BeastUnion, 's'), { pet: { type: 'attack', target: 't0' } });
  const inherited = () => passiveIds(battle.unit('s')).filter(id => id.startsWith('beast.'));
  expect(inherited()).toHaveLength(5);
  expect(inherited().every(id => inheritable.includes(id))).toBe(true);
  expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId.startsWith('xiaoyue.union.'))).toHaveLength(10);
  expect(battle.log().some(event => event.type === 'actionStart' && event.unitId === 'pet')).toBe(true);
  expect(effectiveAttrs(battle.unit('s')).physicalAtk).toBe(1020);
  const legacy = battle.snapshot();
  const legacyOwner = legacy.units.find(unit => unit.id === 's')!;
  for (const grant of legacyOwner.passiveGrants!) {
    expect(grant.donorId).toBe('pet');
    legacyOwner.passives.push(grant.skillId);
    storeMemory(legacyOwner, grant.poolKey, true, legacy.round, 'battle', grant.skillId);
  }
  delete legacyOwner.passiveGrants;
  const restoredLegacy = restoreBattle(input, legacy, [...battle.log()]);
  const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
  expect(passiveIds(restoredLegacy.unit('s'))).toEqual(passiveIds(restored.unit('s')));
  for (let i = 0; i < 8; i++) {
    playRound(battle);
    playRound(restored);
    playRound(restoredLegacy);
  }
  expect(restored.snapshot()).toEqual(battle.snapshot());
  expect(restored.log()).toEqual(battle.log());
  expect(restoredLegacy.log()).toEqual(battle.log());
  expect(restoredLegacy.unit('s').passiveGrants).toBeUndefined();
  expect(inherited()).toEqual([]);
  expect(effectiveAttrs(battle.unit('s')).physicalAtk).toBe(1000);
});

it('合息无宠不可用，蓄羽清宠借用同一白名单并实际触发普通版毒性', () => {
  const noPet = xiaoyueBattle({ slots: [2, 2, 2, 2, 2, 2, 2], includePet: false }).battle;
  expect(noPet.queryCommands('s').skills.find(skill => skill.skillId === SKILL.BeastUnion)?.canExecuteNow).toBe(false);

  const { battle } = xiaoyueBattle({ branch: 1, slots: [2, 2, 2, 2, 2, 2, 2],
    extraUnits: [{ id: 'foe-pet', name: '敌宠', side: 1, kind: 'pet', slot: 2,
      attrs: { hp: 1 }, passives: ['beast.advanced-poison', 'beast.defense', 'beast.eternity'] }] });
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.8 || rate === 0.15 || rate >= 1);
  playRound(battle, cast(SKILL.LionStrike, 'foe-pet'));
  expect(passiveIds(battle.unit('s')).filter(id => id.startsWith('beast.'))).toEqual(['beast.poison']);
  expect(statusesOf(battle.unit('s')).find(status => status.id === STATUS.Gather)?.stacks).toBe(1);
  playRound(battle, { type: 'attack', target: 't0' });
  expect(statusesOf(battle.unit('t0')).some(status => status.id === 'beast.poison.status')).toBe(true);
  playRound(battle, cast(SKILL.RageEagle));
  expect(statusesOf(battle.unit('s')).some(status => status.id === STATUS.Gather)).toBe(true);
  playRound(battle);
  playRound(battle, cast(SKILL.EagleStrike));
  expect(statusesOf(battle.unit('s')).some(status => status.id === STATUS.Gather)).toBe(false);
});

it('合息沿用普通回灵与自愈，末轮结算一次，续载没有重复挂钩', () => {
  const { battle, input } = xiaoyueBattle({ level: 120, slots: [2, 2, 2, 2, 2, 2, 2],
    petPassives: ['beast.advanced-meditation', 'beast.advanced-regeneration'] });
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.6 || rate >= 1);
  const owner = battle.unit('s');
  owner.attrs.hp = 1000;
  owner.attrs.mp = 300;
  playRound(battle, cast(SKILL.BeastUnion, 's'));
  expect(owner.attrs).toMatchObject({ mp: 270, hp: 1060 });
  const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
  for (let i = 0; i < 9; i++) playRound(restored);
  expect(restored.unit('s').attrs).toMatchObject({ mp: 510, hp: 1540 });
  expect(passiveIds(restored.unit('s'))).not.toContain('beast.meditation');
});
