import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { expect, it } from 'vitest';
import { applyUnitDelta } from '../playback.js';
import { combatV6Units } from '../presentation.js';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';
import { compileRankingBattle, simulateRankingBattle } from './battle.js';

function player(id: string): CombatV6TrainingPlayerInput {
  const def = COMBAT_V6_SECT_DEFINITIONS.youdu;
  return {
    cultivator: {
      id,
      name: id,
      realm: '金丹',
      realm_stage: '初期',
      attributes: {
        vitality: 50,
        strength: 50,
        spirit: 50,
        endurance: 50,
        speed: 50,
        willpower: 50,
      },
    },
    sect: {
      version: 1,
      sectId: 'youdu',
      methods: Object.fromEntries(def.methods.map((m) => [m.id, 1])),
      activePathId: def.paths[0].id,
      meridianDepth: 0,
      meridianLoadouts: [
        { pathId: def.paths[0].id, nodeIds: [], revision: 0 },
        { pathId: def.paths[1].id, nodeIds: [], revision: 0 },
      ],
    },
    equipment: {},
    manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
  };
}
it('同一本高阶功法的不同层数可共同入战，数值状态不会发生全局定义冲突', () => {
  const a = player('a');
  const b = player('b');
  for (const [index, entry] of [a, b].entries()) {
    const level = index === 0 ? 1 : 9;
    entry.cultivator.realm = '合体';
    entry.manuals = {
      version: 1, revision: 0,
      learned: ['character_manual.lianshen', 'character_manual.jingang_xian'].map((manualId, index) => ({ manualId, level, unlockedLevel: level === 1 ? 3 : 9, slot: index === 0 ? 5 : 6 })),
      build: { slots: [{ slot: 5, manualId: 'character_manual.lianshen' }, { slot: 6, manualId: 'character_manual.jingang_xian' }] },
    };
  }
  const battle = compileRankingBattle([a, b], 42);
  for (const kind of ['character_manual.lianshen.respite', 'character_manual.jingang_xian.weaken']) {
    const definitions = battle.statusDefs!.filter(status => status.kind === kind);
    expect(definitions).toHaveLength(2);
    expect(new Set(definitions.map(status => status.id)).size).toBe(2);
  }
});
it('相同冻结输入与种子恢复结果一致，差量可重建终局', () => {
  const input = compileRankingBattle([player('a'), player('b')], 24);
  const trace = simulateRankingBattle(input);
  expect(simulateRankingBattle(structuredClone(input))).toEqual(trace);
  const units = trace.timeline.frames.reduce(
    (units, frame) => applyUnitDelta(units, frame),
    trace.timeline.initialUnits,
  );
  expect(units).toEqual(combatV6Units(trace.finalState, trace.statusDefs));
});

it('旧策略挑战回退到临场应变', () => {
  for (const version of ['combat_auto_rules_v3', undefined]) {
    const input = compileRankingBattle([player('a'), player('b')], 5);
    input.versions.autoPolicyVersion = version;
    input.autoStrategies = {
      a: {
        // @ts-expect-error 历史冻结输入仍可能包含旧版规则
        version: 1,
        rules: [{ conditions: [], action: { type: 'defend' }, target: 'best' }],
      },
    };
    const withoutStrategies = structuredClone(input);
    withoutStrategies.autoStrategies = undefined;
    expect(simulateRankingBattle(input)).toEqual(
      simulateRankingBattle(withoutStrategies),
    );
  }
});

it('排行守方按冻结的战术防御，战报不含私有策略', () => {
  const defender = player('b');
  defender.autoStrategy = freezeAutoV2(defender.sect!.activePathId!, {
    name: '私有守方方案',
    character: {
      mode: 'custom', permissions: {}, fallback: { type: 'attack' },
      rules: [{ id: 'private-defense', enabled: true, when: { always: true }, action: { type: 'defend' } }],
    },
    beasts: { common: { mode: 'smart', rules: [], permissions: {}, fallback: { type: 'smart' } }, byInstance: {} },
  });
  const input = compileRankingBattle([player('a'), defender], 24);
  const trace = simulateRankingBattle(structuredClone(input));
  expect(trace.rounds[0].commands.find(c => c.unitId === 'b')?.command.type).toBe('defend');
  expect(JSON.stringify(trace)).not.toMatch(/私有守方方案|private-defense|autoStrategies|byInstance|permissions/);
});
