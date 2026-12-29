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

for (const stage of ['中期', '圆满'] as const) {
  it(`巡视矿场 ${stage} · 九境四宗`, () => {
    const totals = profiles.map(() => ({
      wins: 0,
      downed: 0,
      crush: 0,
      turns: 0,
      solo: 0,
      hp: 0,
    }));
    for (const [i, realm] of REALM_VALUES.entries()) {
      // 与接单一致，巡视不套用周常委托难度系数。
      const opponent = freezeSectNpcOpponent(
        'mine_patrol',
        getRealmStageLevel(realm, stage),
      );
      for (const [j, school] of schools.entries()) {
        const teams = { ...lineups, weekly: weeklyTeam(school) };
        for (const [k, profile] of profiles.entries()) {
          const player = balancePlayer(
            school,
            realm,
            profile,
            i * 4 + j,
            stage,
          );
          const results = Object.values(teams).map((slots) => {
            const host = createSectBattleHost(
              player,
              opponent,
              'persistent',
              17 + i * 73 + j * 283,
              slots,
            );
            const r = measureBattle(host, profile === 'bare', 100);
            if (r.unfinished) throw new Error('巡视超过100回合');
            return [
              r.won ? r.rounds : -r.rounds,
              Number(r.downed),
              Math.round(r.hp * 100),
              Number(r.coreSkills.has('duel.crush')),
              Math.round(r.assistantShare * 100),
            ];
          });
          console.log(
            'patrol',
            realm,
            school,
            profile,
            stage,
            results.map((r) => r.join(',')).join(';'),
          );
          const group = totals[k];
          group.solo += Math.abs(results[0][0]);
          for (const [turns, downed, hp, crush] of results.slice(1)) {
            group.wins += Number(turns > 0);
            group.downed += downed;
            group.hp += hp;
            group.crush += crush;
            group.turns += Math.abs(turns);
          }
        }
      }
    }
    const [idle, developing, normal, , maxGear] = totals;

    // 日常战斗保留独行的效率，给首回合蓄劲留出兑现机会。
    const samples = REALM_VALUES.length * schools.length;
    const assisted = samples * Object.keys(lineups).length; // 去掉独行，加入周免
    expect(normal.wins).toBe(assisted);
    expect(developing.wins / assisted).toBeGreaterThanOrEqual(0.98);
    expect(normal.turns / assisted).toBeLessThanOrEqual(normal.solo / samples);
    expect(normal.crush / assisted).toBeGreaterThanOrEqual(0.28);
    expect(normal.hp / assisted).toBeGreaterThanOrEqual(90);
    expect(idle.turns).toBeGreaterThan(normal.turns * 1.7);
    expect(normal.downed).toBeLessThanOrEqual(5);
    expect(maxGear.hp).toBeGreaterThanOrEqual(developing.hp);
  }, 180000);
}
