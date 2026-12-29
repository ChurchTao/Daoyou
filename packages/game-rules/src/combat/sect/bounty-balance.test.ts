import { REALM_VALUES } from '@daoyou/constants/realms';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { expect, it } from 'vitest';
import {
  balancePlayer,
  lineups,
  measureBattle,
  weeklyTeam,
} from '../testing/balance.js';
import { createSectBattleHost, freezeSectNpcOpponent } from './host.js';

const schools = ['lingxiao', 'jiujie', 'daleiyin', 'bailu'] as const;
const profiles = [
  'bare',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;

for (const difficulty of ['hard', 'elite', 'normal', 'easy'] as const) {
  it(`悬赏讨伐 ${difficulty} · 九境四宗`, () => {
    const totals = profiles.map(() => ({
      wins: 0,
      downed: 0,
      crush: 0,
      rounds: 0,
      hp: 0,
    }));
    for (const [i, realm] of REALM_VALUES.entries()) {
      const opponent = freezeSectNpcOpponent(
        'weekly_bounty_battle',
        getRealmStageLevel(realm, '中期'),
        { difficulty },
      );
      for (const [j, school] of schools.entries()) {
        const teams = { ...lineups, weekly: weeklyTeam(school) };
        const seed = 17 + i * 73 + j * 283;
        for (const profile of profiles) {
          const player = balancePlayer(
            school,
            realm,
            profile,
            i * 4 + j,
            '中期',
          );
          const results = Object.values(teams).map((slots) => {
            const host = createSectBattleHost(
              player,
              opponent,
              'persistent',
              seed,
              slots,
            );
            const r = measureBattle(host, profile === 'bare', 100);
            if (r.unfinished) throw new Error('悬赏战斗未结束');
            return [
              r.won ? r.rounds : -r.rounds,
              Number(r.downed),
              Math.round(r.hp * 100),
              Number(r.coreSkills.has('duel.crush')),
              Math.round(r.assistantShare * 100),
            ];
          });
          console.log(
            'bty',
            realm,
            school,
            profile,
            difficulty,
            results.map((r) => r.join(',')).join(';'),
          );
          // 独行作对照，不计入各档 252 场助战样本。
          expect(results[0][4]).toBe(0);
          const stats = totals[profiles.indexOf(profile)];
          for (const [turns, downed, hp, crush] of results.slice(1)) {
            stats.wins += Number(turns > 0);
            stats.downed += downed;
            stats.hp += hp;
            stats.crush += crush;
            stats.rounds += Math.abs(turns);
          }
        }
      }
    }
    const [idle, developing, normal, , maxGear] = totals;
    expect(normal.wins).toBeGreaterThanOrEqual(
      { easy: 245, normal: 240, hard: 225, elite: 195 }[difficulty],
    );
    expect(maxGear.hp).toBeGreaterThan(developing.hp);
    if (difficulty === 'hard') {
      expect(idle.wins).toBeLessThanOrEqual(190);
      expect(normal.downed).toBeLessThanOrEqual(45);
      expect(normal.crush).toBeGreaterThanOrEqual(125);
      expect(normal.rounds / 252).toBeGreaterThanOrEqual(5);
      expect(normal.rounds / 252).toBeLessThanOrEqual(9);
    }
  }, 240000);
}
