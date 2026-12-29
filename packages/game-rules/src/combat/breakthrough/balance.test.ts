import { BREAKTHROUGH_CHALLENGES } from '@daoyou/game-content/combat/breakthrough';
import { expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../daoyou/index.js';
import {
  balancePlayer,
  lineups,
  measureBattle,
  summarizeBattles,
  weeklyTeam,
} from '../testing/balance.js';
import { createBreakthroughHost } from './host.js';

const cases = [
  ['lingxiao', 17],
  ['jiujie', 73],
  ['daleiyin', 283],
  ['bailu', 157],
] as const;
const teams = [
  ...(Object.keys(lineups) as (keyof typeof lineups)[]),
  'weekly',
] as const;
const profiles = [
  'bare',
  'bareAuto',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;
const challenges = Object.keys(
  BREAKTHROUGH_CHALLENGES,
) as (keyof typeof BREAKTHROUGH_CHALLENGES)[];

for (const id of challenges) {
  const realm = BREAKTHROUGH_CHALLENGES[id].fromRealm;
  it(`${realm}圆满破境 · 培养与助战阵容交叉对照`, () => {
    const rows = profiles.map((investment) => {
      const players = cases.map(([school], i) =>
        balancePlayer(
          school,
          realm,
          investment === 'bareAuto' ? 'bare' : investment,
          i,
        ),
      );
      const results = teams.map((team) =>
        summarizeBattles(
          cases.map(([school, seed], i) =>
            measureBattle(
              createBreakthroughHost(
                players[i],
                id,
                false,
                seed,
                team === 'weekly' ? weeklyTeam(school) : lineups[team],
              ),
              investment === 'bare',
              // 卸装的独行治疗角色可能拖到正式回合上限，助战组仍要求 40 回合内结束。
              team === 'solo' ? daoyouRulesetV6.maxRounds : 40,
            ),
          ),
        ),
      );
      return { investment, results };
    });
    // 每格记录胜场 / 回合中位数 / 本人倒地场数。
    console.table(
      rows.map(({ investment, results }) => ({
        realm,
        investment,
        ...Object.fromEntries(
          results.map((r, i) => [
            teams[i],
            [r.wins, r.median, r.downed].join('/'),
          ]),
        ),
      })),
    );
    for (const { investment, results } of rows) {
      results.forEach((result, i) => {
        expect.soft(result.unfinished, investment + '/' + teams[i]).toBe(0);
      });
      const assisted = results.filter((_, i) => teams[i] !== 'solo');
      const wins = assisted.reduce((total, r) => total + r.wins, 0);
      if (investment === 'bare') {
        expect(wins).toBeLessThanOrEqual(9);
      } else if (investment === 'bareAuto') {
        expect(wins).toBeGreaterThanOrEqual(5);
      } else if (investment === 'developing') {
        expect(wins).toBeGreaterThanOrEqual(17);
      } else {
        expect(wins).toBeGreaterThanOrEqual(24);
        expect(assisted.every((r) => r.wins >= 2)).toBe(true);
      }
    }
  }, 30000);
}
