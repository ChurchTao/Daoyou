import { describe, expect, it } from 'vitest';
import { TOWER_ELIGIBLE_REALMS } from './helpers.js';
import { getTowerSeasonMeta } from './season.js';
import { createTowerWeek, TOWER_ENCOUNTERS } from './weekly.js';
import { TOWER_STRATEGY_VERSION, type TowerFloorStrategy } from '@daoyou/game-domain/tower';
import { hasTowerTrait, validateTowerFloorStrategy } from './strategy.js';
import { compileTowerStrategy } from './strategy-compiler.js';
import { expandTowerWeek } from './strategy-templates.js';
const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-19')));
const sample = (): TowerFloorStrategy => ({
  floor: 10,
  kind: 'boss',
  budget: { hpScale: 0.9 },
  enemies: [
    {
      id: 'main',
      archetype: 'warrior',
      behaviorId: 'strike',
      role: 'leader',
      traits: [{ id: 'magic_ward' }, { id: 'swift' }],
      budgetShare: { hp: 0.7, output: 0.85 },
    },
    {
      id: 'support',
      archetype: 'attendant',
      behaviorId: 'healing',
      role: 'support',
      traits: [{ id: 'limited_healing' }],
      budgetShare: { hp: 0.3, output: 0.15 },
    },
  ],
});
describe('独立策略编译', () => {
  it('全部生成候选和普通层可在所有境界编译，输入不受污染', () => {
    for (const floor of [5, 10, 15, 20]) {
      for (const candidate of TOWER_ENCOUNTERS.filter((e) =>
        e.kinds.some((k) => k === (floor % 10 === 0 ? 'boss' : 'elite')),
      )) {
        const custom = {
          ...week,
          floors: week.floors.map((r) =>
            r.floor === floor ? { ...r, ...candidate, floor } : r,
          ),
        };
        for (const f of expandTowerWeek(custom)) {
          for (const realm of TOWER_ELIGIBLE_REALMS) {
            const before = structuredClone(f);
            const result = compileTowerStrategy(
              realm,
              f,
              TOWER_STRATEGY_VERSION,
            );
            expect(f).toEqual(before);
            expect(result.units).toHaveLength(f.enemies.length);
            expect(result.units.every((u) => u.attrs.maxHp! > 0)).toBe(true);
            expect(
              Object.values(result.plans).every((p) => p.actions.length > 0),
            ).toBe(true);
          }
        }
      }
    }
  });
});
it('非法策略在编译前拒绝', () => {
  const invalid: Array<(f: TowerFloorStrategy) => void> = [
    (f) => {
      f.enemies[1].id = f.enemies[0].id;
    },
    (f) => {
      f.enemies[0].budgetShare.hp = 0.9;
    },
    (f) => {
      f.enemies[0].traits.push({ id: 'swift' });
    },
    (f) => {
      f.enemies[0].traits = [{ id: 'charge' }, { id: 'limited_healing' }];
    },
    (f) => {
      f.enemies[1].traits = [{ id: 'guard', targetEnemyId: 'missing' }];
    },
    (f) => {
      f.enemies[1].traits = [{ id: 'guard', targetEnemyId: 'support' }];
    },
    (f) => {
      f.enemies[1].traits = [{ id: 'guard', targetEnemyId: 'main' }];
      f.enemies[1].behaviorId = 'support';
      f.enemies[0].traits = [{ id: 'guard', targetEnemyId: 'support' }];
    },
    (f) => {
      f.enemies[0].archetype = 'binder';
    },
    (f) => {
      f.floor = 5;
    },
  ];
  for (const mutate of invalid) {
    const f = sample();
    mutate(f);
    expect(() => validateTowerFloorStrategy(f)).toThrow();
  }
  expect(hasTowerTrait(sample().enemies[1], 'limited_healing')).toBe(true);
});
