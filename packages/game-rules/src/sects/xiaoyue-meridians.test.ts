import { effectiveAttrs, restoreBattle, SeededRng } from '@daoyou/combat-core';
import { XIAOYUE_V6_DEFINITION as definition, XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS } from '@daoyou/game-content/sects/xiaoyue';
import { afterEach, expect, it, vi } from 'vitest';
import { XIAOYUE_INHERITABLE_PASSIVES } from '../combat/daoyou/xiaoyue.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { cast, playRound, xiaoyueBattle, xiaoyueProgress } from './xiaoyue-fixtures.js';

afterEach(() => vi.restoreAllMocks());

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

it('合息只借同族普通版，超过五项抽样，快照续载后如期移除且灵兽独立行动', () => {
  const petPassives = [...XIAOYUE_INHERITABLE_PASSIVES,
    'beast.advanced-poison', 'beast.advanced-defense', 'beast.advanced-eternity'];
  const { battle, input } = xiaoyueBattle({ slots: [2, 2, 2, 2, 2, 2, 2], petPassives });
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.6 || rate >= 1);
  playRound(battle, cast(SKILL.BeastUnion, 's'), { pet: { type: 'attack', target: 't0' } });
  const inherited = () => battle.unit('s').passives.filter(id => id.startsWith('beast.'));
  expect(inherited()).toHaveLength(5);
  expect(inherited().every(id => XIAOYUE_INHERITABLE_PASSIVES.some(allowed => id === allowed))).toBe(true);
  expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId.startsWith('xiaoyue.union.'))).toHaveLength(10);
  expect(battle.log().some(event => event.type === 'actionStart' && event.unitId === 'pet')).toBe(true);
  expect(effectiveAttrs(battle.unit('s')).physicalAtk).toBe(1020);
  const restored = restoreBattle(input, battle.snapshot(), [...battle.log()]);
  for (let i = 0; i < 8; i++) {
    playRound(battle);
    playRound(restored);
  }
  expect(restored.snapshot()).toEqual(battle.snapshot());
  expect(restored.log()).toEqual(battle.log());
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
  expect(battle.unit('s').passives.filter(id => id.startsWith('beast.'))).toEqual(['beast.poison']);
  expect(battle.unit('s').statuses.find(status => status.id === STATUS.Gather)?.stacks).toBe(1);
  playRound(battle, { type: 'attack', target: 't0' });
  expect(battle.unit('t0').statuses.some(status => status.id === 'beast.poison.status')).toBe(true);
  playRound(battle, cast(SKILL.RageEagle));
  expect(battle.unit('s').statuses.some(status => status.id === STATUS.Gather)).toBe(true);
  playRound(battle);
  playRound(battle, cast(SKILL.EagleStrike));
  expect(battle.unit('s').statuses.some(status => status.id === STATUS.Gather)).toBe(false);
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
  expect(restored.unit('s').passives).not.toContain('beast.meditation');
});
