import { statusesOf } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { type HuntBossId } from '@daoyou/game-domain/hunts';
import {
  HUNT_BOSSES,
  HUNT_SKILLS,
  HUNT_STATUSES,
} from '@daoyou/game-content/hunts';
import { huntEventsAt } from './config.js';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { type Command, type LineupUnit, type SkillDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset, daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS } from '@daoyou/game-domain/combat';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import type { EnemyPlan } from '@daoyou/game-domain/combat/enemies';
import { compileHuntEncounter } from './content.js';
const ruleset = createDaoyouRuleset({
  formulas: {
    normalAttackHitChance: () => 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
  },
});
function fixture(bossId: HuntBossId) {
  const event = { ...huntEventsAt(100000)[0], bossId };
  const players: LineupUnit[] = ['p0', 'p1'].map((id, slot) => ({
    id,
    name: id,
    side: 0,
    slot,
    kind: 'player',
    level: event.level,
    attrs: {
      hp: 100000,
      maxHp: 100000,
      mp: 1000,
      speed: 9999,
      physicalAtk: 400,
      physicalDef: 100,
    },
  }));
  const encounter = compileHuntEncounter(event, 2);
  const input = {
    seed: 9,
    ruleset,
    versions: COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
    units: [...players, ...encounter.units],
    skills: HUNT_SKILLS,
    statusDefs: HUNT_STATUSES,
  };
  return { input, battle: createBattle(input), plans: encounter.plans };
}
function round(
  battle: ReturnType<typeof createBattle>,
  plans: Record<string, EnemyPlan>,
  playerCommands: Record<string, Command> = {},
) {
  const state = battle.snapshot();
  for (const unit of state.units)
    if (battle.queryCommands(unit.id).canSubmit)
      battle.submit(
        unit.id,
        unit.side === 1
          ? chooseEnemyCommand(
              state,
              unit,
              plans[unit.id],
              battle.queryCommands(unit.id, 'preselect'),
            )!
          : (playerCommands[unit.id] ?? { type: 'defend' }),
      );
  battle.lockAndResolve();
}
describe('讨伐遭遇机制', () => {
  it('古魔先标记，下一回合重击可由队友保护；恢复快照保留目标与结果', () => {
    const { battle, input, plans } = fixture('demon');
    round(battle, plans);
    expect(
      statusesOf(battle.unit('p0')).some((s) => s.id === 'hunt.demon.mark'),
    ).toBe(true);
    const restored = restoreBattle(input, battle.snapshot(), battle.log());
    const commands: Record<string, Command> = {
      p0: { type: 'defend' },
      p1: { type: 'protect', target: 'p0' },
    };
    round(battle, plans, commands);
    round(restored, plans, commands);
    expect(battle.log().some((e) => e.type === 'protectTrigger')).toBe(true);
    expect(battle.unit('p1').attrs.hp).toBeLessThan(100000);
    expect(battle.snapshot()).toEqual(restored.snapshot());
    expect(battle.log()).toEqual(restored.log());
  });
  it('驱散蓄势能打断妖蟒的两段伤害', () => {
    for (const interrupt of [false, true]) {
      const { input, plans } = fixture('bloodPython');
      const dispel: SkillDef = {
        id: 'test.dispel',
        name: '驱散',
        tags: ['support'],
        targeting: { side: 'enemy' },
        effects: [{ type: 'changeStatuses', selection: { match: { categories: ['buff'], dispellable: true }, order: 'category', maxCount: 1 },
          change: { operation: 'remove', matchReplacement: true }, guard: 'group', fallbackSelf: true }],
      };
      input.units[0].skills = [dispel.id];
      const battle = createBattle({
        ...input,
        skills: [...input.skills, dispel],
      });
      round(battle, plans);
      expect(
        statusesOf(battle
          .unit('hunt.enemy.0')
          ).some((s) => s.id === 'hunt.python.coiled'),
      ).toBe(true);
      round(
        battle,
        plans,
        interrupt
          ? {
              p0: {
                type: 'skill',
                skillId: dispel.id,
                targets: ['hunt.enemy.0'],
              },
            }
          : {},
      );
      const targets = battle
        .log()
        .flatMap((e) =>
          e.type === 'damage' && e.sourceId === 'hunt.enemy.0'
            ? [e.targetId]
            : [],
        );
      expect(targets.sort()).toEqual(interrupt ? [] : ['p0', 'p1']);
    }
  });
});

const bosses = Object.keys(HUNT_BOSSES) as HuntBossId[];
describe('八人讨伐敌阵', () => {
  it('各类讨伐使用可执行的完整阵容', () => {
    for (const bossId of bosses) {
      for (const event of huntEventsAt(100000)) {
        for (const players of [2, 3, 4]) {
          const { units: enemies, plans } = compileHuntEncounter(
            { ...event, bossId },
            players,
          );
          expect(enemies).toHaveLength(8);
          expect(enemies.map((u) => u.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
          expect(new Set(enemies.map((u) => u.id)).size).toBe(8);
          for (const [role, count] of [
            ['boss', 1],
            ['elite', 1],
            ['normal', 6],
          ] as const)
            expect(
              enemies.filter((u) => u.tags?.includes(`hunt.${role}`)),
            ).toHaveLength(count);
          const { input } = fixture(bossId);
          const battle = createBattle({
            ...input,
            ruleset: daoyouRulesetV6,
            units: [
              ...Array.from({ length: players }, (_, slot) => ({
                ...input.units[0],
                id: `p${slot}`,
                slot,
                level: event.level,
              })),
              ...enemies,
            ],
          });
          for (const enemy of enemies) {
            expect(enemy.attrs!.hp).toBeGreaterThan(0);
            expect(enemy.attrs!.hp).toBe(enemy.attrs!.maxHp);
            expect(enemy.attrs!.physicalAtk).toBeGreaterThan(0);
            expect(enemy.attrs!.magicAtk).toBeGreaterThan(0);
            const command = chooseEnemyCommand(
              battle.snapshot(),
              battle.unit(enemy.id),
              plans[enemy.id],
              battle.queryCommands(enemy.id),
            )!;
            expect(() => battle.submit(enemy.id!, command)).not.toThrow();
          }
          battle.lockAndResolve();
          expect(battle.snapshot().round).toBe(2);
        }
      }
    }
  });
});
