import { REALM_VALUES } from '@daoyou/constants/realms';
import { TOWER_ENCOUNTER_PACK } from '@daoyou/game-content/tower';
import type { TowerBlessings } from '@daoyou/game-domain/tower';
import { expect, it } from 'vitest';
import {
  balancePlayer,
  lineups,
  measureBattle,
  weeklyTeam,
} from '../combat/testing/balance.js';
import { buildTowerBlessingChoices, hashTowerSeed } from './helpers.js';
import { createTowerHost } from './host.js';
import { publishTowerWeek } from './published.js';
import { getTowerSeasonMeta } from './season.js';

const week = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
const realms = REALM_VALUES.filter((r) =>
  Object.hasOwn(TOWER_ENCOUNTER_PACK.baselines, r),
);
const profiles = [
  'bare',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;
const schools = ['lingxiao', 'jiujie', 'daleiyin', 'bailu'] as const;

// 逐层独立进场，保留本轮到达该层时应有的祝福，不因下层失败截断高层样本。
function* floors(runId: string, hasBeasts: boolean, key: boolean) {
  const blessings: TowerBlessings = {};
  for (let floor = 1; floor <= 20; floor++) {
    const [choice] = buildTowerBlessingChoices({
      runId,
      clearedFloor: floor - 1,
      blessings,
      hasBeasts,
    });
    if (choice) blessings[choice.id] = choice.nextStacks;
    if ((floor % 5 === 0) === key)
      yield {
        floor,
        blessings: { ...blessings },
        seed: hashTowerSeed(`${runId}:${floor}:battle`),
      };
  }
}

for (const [index, realm] of realms.entries()) {
  const school = schools[index % schools.length];
  const teams = { ...lineups, weekly: weeklyTeam(school) };
  for (const profile of profiles) {
    for (const key of [true, false]) {
      it(`${realm}中期 ${profile} · ${key ? '关键层' : '普通层'}已发布周阵逐层对照`, () => {
        const player = balancePlayer(school, realm, profile, index, '中期');
        const rows = [];
        let wins = 0;
        for (const { floor, blessings, seed } of floors(
          'balance-' + realm,
          !!player.beasts,
          key,
        )) {
          const row: Record<string, number> = { floor };
          for (const [name, slots] of Object.entries(teams)) {
            const result = measureBattle(
              createTowerHost(
                player,
                realm,
                floor,
                blessings,
                undefined,
                seed,
                week,
                slots,
              ),
              profile === 'bare',
            );
            row[name] = result.unfinished
              ? 0
              : result.won
                ? result.rounds
                : -result.rounds;
            if (!slots.length) continue;
            expect.soft(result.unfinished, floor + '/' + name).toBe(false);
            if (result.won) wins++;
          }
          rows.push(row);
        }
        console.log(
          realm,
          school,
          profile,
          '正数为胜，负数为败，绝对值为回合数，零为超时',
        );
        console.table(rows);
        if (key) {
          if (profile === 'bare') expect(wins).toBeLessThanOrEqual(15);
          else
            expect(wins).toBeGreaterThanOrEqual(
              profile === 'developing' ? 17 : 22,
            );
        } else if (profile !== 'bare') expect(wins).toBeGreaterThanOrEqual(105);
      }, 60000);
    }
  }
}

// 另取连续两周轮换，所有境界同时覆盖输出、治疗和封印，避免固定宗门与固定周阵偶合。
const next = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-30')), [
  week,
]);
const later = publishTowerWeek(getTowerSeasonMeta(new Date('2026-10-07')), [
  next,
  week,
]);
for (const published of [next, later]) {
  it(`${published.season.seasonKey} 混合队四宗轮换验证`, () => {
    for (const profile of ['normal', 'bare'] as const) {
      const wins = [0, 0, 0, 0];
      for (const realm of realms)
        for (const [roll, school] of schools.entries()) {
          const player = balancePlayer(school, realm, profile, roll, '中期');
          const runId = [published.season.seasonKey, school, realm].join('-');
          for (const { floor, blessings, seed } of floors(
            runId,
            !!player.beasts,
            true,
          )) {
            const result = measureBattle(
              createTowerHost(
                player,
                realm,
                floor,
                blessings,
                undefined,
                seed,
                published,
                lineups.mixed,
              ),
              profile === 'bare',
            );
            if (result.won) wins[floor / 5 - 1]++;
            expect(result.unfinished).toBe(false);
          }
        }
      console.log('weekly', published.season.seasonKey, profile, wins);
      if (profile === 'normal')
        expect.soft(Math.min(...wins)).toBeGreaterThanOrEqual(18);
      else expect(wins[3]).toBeLessThanOrEqual(9);
    }
  }, 60000);
}
