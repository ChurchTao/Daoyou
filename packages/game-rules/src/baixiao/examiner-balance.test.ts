import { REALM_VALUES } from '@daoyou/constants/realms';
import { expect, it } from 'vitest';
import {
  balancePlayer,
  lineups,
  measureBattle,
  weeklyTeam,
} from '../combat/testing/balance.js';
import { createBaixiaoExaminerHost } from '../dungeon/exorcism/host.js';

const schools = ['lingxiao', 'jiujie', 'daleiyin', 'bailu'] as const;
const profiles = [
  'bare',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;

for (const stage of ['中期', '圆满'] as const) {
  it(`百晓考官 ${stage} · 九境四宗`, () => {
    const totals = profiles.map(() => ({
      wins: 0,
      downed: 0,
      bolt: 0,
      turns: 0,
      solo: 0,
      hp: 0,
    }));
    for (const [i, realm] of REALM_VALUES.entries()) {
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
            const host = createBaixiaoExaminerHost(
              player,
              17 + i * 73 + j * 283,
              slots,
            );
            const r = measureBattle(host, profile === 'bare', 100);
            if (r.unfinished) throw new Error('考官超过100回合');
            return [
              r.won ? r.rounds : -r.rounds,
              Number(r.downed),
              Math.round(r.hp * 100),
              Number(r.coreSkills.has('duel.bolt')),
              Math.round(r.assistantShare * 100),
            ];
          });
          console.log(
            'exam',
            realm,
            school,
            profile,
            stage,
            results.map((r) => r.join(',')).join(';'),
          );
          const group = totals[k];
          group.solo += Math.abs(results[0][0]);
          for (const [turns, downed, hp, bolt] of results.slice(1)) {
            group.wins += Number(turns > 0);
            group.downed += downed;
            group.hp += hp;
            group.bolt += bolt;
            group.turns += Math.abs(turns);
          }
        }
      }
    }
    // 挑战卡仍占用整场作答时间。正常队要快于独行，同时给偶数回合点灵留出机会。
    const [idle, developing, normal, , maxGear] = totals;
    const solo = REALM_VALUES.length * schools.length;
    const assisted = solo * Object.keys(lineups).length; // 去掉独行，加入周免
    expect(normal.wins).toBe(assisted);
    expect(developing.wins / assisted).toBeGreaterThanOrEqual(0.98);
    expect(normal.downed).toBe(0);
    expect(normal.turns / assisted).toBeLessThan(normal.solo / solo);
    expect(normal.turns / assisted).toBeLessThanOrEqual(3.2);
    expect(normal.bolt / assisted).toBeGreaterThanOrEqual(0.45);
    expect(normal.hp / assisted).toBeGreaterThanOrEqual(90);
    expect(maxGear.hp).toBeGreaterThanOrEqual(developing.hp);
    expect(idle.turns).toBeGreaterThan(normal.turns * 1.6);
  }, 180000);
}
