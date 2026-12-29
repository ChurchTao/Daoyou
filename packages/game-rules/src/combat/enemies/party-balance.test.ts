import { BREAKTHROUGH_CHALLENGES } from '@daoyou/game-content/combat/breakthrough';
import { EXORCISM_BOSSES } from '@daoyou/game-content/dungeon/exorcism';
import { describe, expect, it } from 'vitest';
import { createExorcismHost } from '../../dungeon/exorcism/host.js';
import { exorcismGrade } from '../../dungeon/exorcism/state.js';
import { createTowerHost } from '../../tower/host.js';
import { getTowerSeasonMeta } from '../../tower/season.js';
import { createTowerWeek } from '../../tower/weekly.js';
import { createBreakthroughHost } from '../breakthrough/host.js';
import { createDungeonHost } from '../dungeon/host.js';
import {
  balancePlayer,
  lineups,
  measureBattle,
  summarizeBattles,
  weeklyTeam,
} from '../testing/balance.js';

const seeds = [17, 73, 283];
const schools = ['lingxiao', 'jiujie', 'daleiyin'] as const;
const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
const encounter = {
  realm: '化神',
  stage: '圆满',
  template: 'boss',
  tier: 'boss',
} as const;
const profiles = ['developing', 'normal', 'advanced', 'maxGear'] as const;

describe('助战难度基线', () => {
  it('同一首领对比培养投入与阵容，保留独行和本人出手机会', () => {
    const reports = profiles.map((investment) =>
      summarizeBattles(
        schools.flatMap((school) =>
          seeds.map((seed, i) =>
            measureBattle(
              createDungeonHost(
                balancePlayer(school, '化神', investment, i),
                encounter,
                seed,
                lineups.mixed,
              ),
            ),
          ),
        ),
      ),
    );
    const parties = [...Object.values(lineups), weeklyTeam('lingxiao')].map(
      (slots) =>
        summarizeBattles(
          seeds.map((seed, i) =>
            measureBattle(
              createDungeonHost(
                balancePlayer('lingxiao', '化神', 'normal', i),
                encounter,
                seed,
                slots,
              ),
            ),
          ),
        ),
    );
    console.table(
      reports.map((result, i) => ({ investment: profiles[i], ...result })),
    );
    console.table(
      parties.map((result, i) => ({
        team: Object.keys(lineups)[i] ?? 'weekly',
        ...result,
      })),
    );
    expect(parties[0].assistantShare).toBe(0);
    expect(parties[1].assistantShare).toBeGreaterThan(0);
    expect(reports[0].rounds).toBeGreaterThan(reports[3].rounds);
    expect(reports[1].wins).toBeGreaterThanOrEqual(7);
    expect(reports[1].median).toBeGreaterThanOrEqual(3);
    expect(reports[1].median).toBeLessThanOrEqual(10);
    expect(reports[1].assistantShare).toBeLessThan(0.8);
    expect(reports[1].casts).toBeGreaterThanOrEqual(6);
    for (const report of [...reports, ...parties]) {
      expect(report.unfinished).toBe(0);
      expect(report.assistantShare).toBeLessThan(1);
    }
  }, 30000);

  it('八场破境、蜃楼普通层和关键层对照正常出战与卸装防御', () => {
    for (const investment of ['normal', 'bare'] as const) {
      const defend = investment === 'bare';
      let scripted = 0;
      const trials = Object.entries(BREAKTHROUGH_CHALLENGES).flatMap(
        ([id, spec]) =>
          seeds.map((seed, i) => {
            const result = measureBattle(
              createBreakthroughHost(
                balancePlayer('lingxiao', spec.fromRealm, investment, i),
                id as keyof typeof BREAKTHROUGH_CHALLENGES,
                false,
                seed,
                lineups.mixed,
              ),
              defend,
            );
            if (spec.turns.some((id) => result.coreSkills.has(id))) scripted++;
            return result;
          }),
      );
      const floors = [1, 5, 20].map((floor) =>
        summarizeBattles(
          schools.flatMap((school) =>
            seeds.map((seed, i) =>
              measureBattle(
                createTowerHost(
                  balancePlayer(school, '金丹', investment, i),
                  '金丹',
                  floor,
                  {},
                  week,
                  seed,
                  undefined,
                  lineups.mixed,
                ),
                defend,
              ),
            ),
          ),
        ),
      );
      const trial = summarizeBattles(trials);
      console.table(
        [trial, ...floors].map((result, i) => ({
          investment,
          scene: ['breakthrough', 'tower1', 'tower5', 'tower20'][i],
          ...result,
        })),
      );
      for (const floor of floors) expect(floor.unfinished).toBe(0);
      expect(scripted).toBeGreaterThanOrEqual(18);
      expect(trial.unfinished).toBe(0);
      if (!defend) {
        expect(trial.wins).toBeGreaterThanOrEqual(20);
        expect(floors[2].wins).toBeGreaterThanOrEqual(6);
        expect(floors[2].median).toBeGreaterThan(floors[0].median);
        expect(floors[2].assistantHealing).toBeGreaterThan(0);
      } else {
        expect(trial.assistantShare).toBeGreaterThan(0.95);
        expect(trial.wins).toBeLessThanOrEqual(5);
        expect(floors[2].wins).toBeLessThanOrEqual(3);
        expect(floors[2].downed).toBeGreaterThanOrEqual(6);
        expect(floors[1].downed).toBeGreaterThanOrEqual(4);
      }
    }
  }, 30000);

  it('绝境十四位祟主分别检查核心施法、代打和末战评级条件', () => {
    for (const investment of ['normal', 'bare'] as const) {
      let scripted = 0;
      const results = Object.values(EXORCISM_BOSSES).flatMap((boss) =>
        seeds.map((seed, i) => {
          const player = balancePlayer(schools[i], '化神', investment, i);
          const host = createExorcismHost(
            player,
            encounter,
            { lineageId: boss.lineageId ?? 'grass', bossId: boss.id, wins: 3 },
            seed,
            lineups.mixed,
          );
          const result = measureBattle(host, investment === 'bare');
          if (
            boss.boss.enemies[0].cycle.some((id) => result.coreSkills.has(id))
          )
            scripted++;
          return result;
        }),
      );
      const report = summarizeBattles(results);
      const top = results.filter(
        (r) => r.won && exorcismGrade(4, r.hp) === 'S',
      ).length;
      console.table([{ investment, ...report, top }]);
      expect(report.unfinished).toBe(0);
      expect(scripted).toBeGreaterThanOrEqual(35);
      if (investment === 'normal') {
        expect(report.wins).toBeGreaterThanOrEqual(25);
        expect(report.median).toBeGreaterThanOrEqual(8);
        expect(report.median).toBeLessThanOrEqual(20);
        expect(top).toBeGreaterThanOrEqual(10);
        expect(top).toBeLessThanOrEqual(34);
        expect(report.hp).toBeLessThan(0.8);
        expect(report.mp).toBeLessThan(0.95);
      } else {
        expect(report.wins).toBeLessThanOrEqual(18);
        expect(top).toBeLessThanOrEqual(5);
        expect(report.downed).toBeGreaterThanOrEqual(32);
      }
    }
  }, 45000);
});
