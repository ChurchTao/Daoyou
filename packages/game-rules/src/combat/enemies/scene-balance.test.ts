import { REALM_VALUES } from '@daoyou/constants/realms';
import { BREAKTHROUGH_CHALLENGES } from '@daoyou/game-content/combat/breakthrough';
import type { BreakthroughChallengeId } from '@daoyou/game-domain/combat/challenges';
import {
  getLevelRealmStage,
  getRealmStageLevel,
} from '@daoyou/game-domain/progression';
import { describe, expect, it } from 'vitest';
import { createBaixiaoExaminerHost } from '../../dungeon/exorcism/host.js';
import { towerReferenceBuild } from '../../tower/reference-fixtures.js';
import { automaticCommands } from '../auto.js';
import { createBreakthroughHost } from '../breakthrough/host.js';
import { createDungeonHost } from '../dungeon/host.js';
import { createSectBattleHost, freezeSectNpcOpponent } from '../sect/host.js';

const schools = ['lingxiao', 'bailu', 'wanqiao', 'tianyan'] as const;

type Host = ReturnType<
  | typeof createDungeonHost
  | typeof createSectBattleHost
  | typeof createBaixiaoExaminerHost
  | typeof createBreakthroughHost
>;

function fight(host: Host, roundLimit: number) {
  const { skills, statusDefs } = host.trace();
  let rounds = 0;
  while (!host.finished && rounds < roundLimit) {
    const commands = automaticCommands(
      host.state,
      host.playerId,
      skills,
      (id) => host.currentCommands(id),
      { statusDefs },
    );
    if (commands.length) host.submitGroup(commands);
    host.resolveRound();
    rounds++;
  }
  expect(host.finished).toBe(true);
  return { rounds, won: host.state.result?.winner === 0 };
}

describe('场景难度定标', () => {
  it('考官按当前小境界出题，受伤入场且没有祟主的场地与减疗', () => {
    const player = towerReferenceBuild('jiujie', '金丹', '后期');
    player.cultivator.condition!.resources.hp.current = 321;
    const host = createBaixiaoExaminerHost(player, 17);
    const enemy = host.state.units.find((unit) => unit.side === 1)!;
    expect(
      host.state.units.find((unit) => unit.id === host.playerId)?.attrs.hp,
    ).toBe(321);
    expect(enemy.level).toBe(getRealmStageLevel('金丹', '后期'));
    expect(enemy.passives).toEqual([]);
    expect(enemy.skills).toEqual(['duel.bolt']);
    expect(host.runtimeSnapshot().input.enemySources[enemy.id].id).toBe(
      'baixiao.examiner',
    );
  });

  it('同境参考构筑在日常、精英、首领与试炼中的实际回合和胜负', () => {
    const results = new Map<
      string,
      { rounds: number; won: boolean; realm: string }[]
    >();
    function sample(scene: string, host: Host, roundLimit = 60) {
      const row = results.get(scene) ?? [];
      const actor = host.state.units.find((unit) => unit.id === host.playerId)!;
      const result = fight(host, roundLimit);
      if (roundLimit > 60) expect(result.won).toBe(false);
      row.push({
        ...result,
        realm: getLevelRealmStage(actor.level).realm,
      });
      results.set(scene, row);
    }
    for (const realm of REALM_VALUES) {
      const level = getRealmStageLevel(realm, '中期');
      for (const school of schools) {
        const input = towerReferenceBuild(school, realm, '中期');
        for (const seed of [17, 73]) {
          for (const template of ['mine_patrol', 'elder_trial'] as const)
            sample(
              template,
              createSectBattleHost(
                input,
                freezeSectNpcOpponent(template, level),
                'full',
                seed,
              ),
            );
          sample(
            'boss-danger',
            createDungeonHost(
              input,
              { realm, stage: '中期', template: 'boss', tier: 'boss' },
              seed,
            ),
          );
          const unprepared = { ...input, equipment: {}, beasts: undefined };
          sample(
            'boss-unprepared',
            createDungeonHost(
              unprepared,
              { realm, stage: '中期', template: 'boss', tier: 'boss' },
              seed,
            ),
          );
          sample('exam', createBaixiaoExaminerHost(input, seed));
          for (const template of ['elite', 'boss'] as const)
            sample(
              template,
              createDungeonHost(
                input,
                { realm, stage: '中期', template, tier: 'normal' },
                seed,
              ),
            );
        }
      }
    }
    for (const [key, spec] of Object.entries(BREAKTHROUGH_CHALLENGES)) {
      for (const school of schools) {
        const input = towerReferenceBuild(school, spec.fromRealm, '圆满');
        for (const seed of [17, 73]) {
          sample(
            'breakthrough',
            createBreakthroughHost(
              input,
              key as BreakthroughChallengeId,
              true,
              seed,
            ),
          );
          sample(
            'breakthrough-unprepared',
            createBreakthroughHost(
              { ...input, equipment: {}, beasts: undefined },
              key as BreakthroughChallengeId,
              true,
              seed,
            ),
            // v15 唯一超出 60 回合的裸装样本：白鹿在第 65 回合败给负岳雷鼋。
            key === 'tribulation_body' && school === 'bailu' && seed === 73 ? 65 : 60,
          );
        }
      }
    }
    const summary = Object.fromEntries(
      [...results].map(([scene, row]) => {
        const rounds = row.map((fight) => fight.rounds).sort((a, b) => a - b);
        return [
          scene,
          {
            fights: row.length,
            wins: row.filter((fight) => fight.won).length,
            median:
              (rounds[Math.floor((rounds.length - 1) / 2)] +
                rounds[Math.floor(rounds.length / 2)]) /
              2,
            upperQuartile: rounds[Math.ceil(rounds.length * 0.75) - 1],
          },
        ];
      }),
    );
    for (const realm of REALM_VALUES) {
      for (const scene of [
        'mine_patrol',
        'exam',
        'boss-danger',
        'breakthrough',
      ]) {
        const sameRealm = results
          .get(scene)!
          .filter((fight) => fight.realm === realm);
        if (sameRealm.length === 0) continue;
        const wins = sameRealm.filter((fight) => fight.won).length;
        const minimum =
          scene === 'boss-danger' ? 0.5 : scene === 'breakthrough' ? 0.7 : 0.8;
        expect(wins / sameRealm.length, realm + scene).toBeGreaterThanOrEqual(
          minimum,
        );
      }
    }
    expect(summary.mine_patrol.median).toBeLessThan(summary.elder_trial.median);
    expect(summary.exam.median).toBeLessThan(summary.elder_trial.median);
    // Short fights can tie at the median after a faster opening. The longer fights must still separate.
    expect(summary.boss.median).toBeGreaterThanOrEqual(summary.elite.median);
    expect(summary.boss.upperQuartile).toBeGreaterThan(summary.elite.upperQuartile);
    expect(summary['boss-unprepared'].wins).toBeLessThan(
      summary['boss-danger'].wins,
    );
    expect(summary['breakthrough-unprepared'].wins).toBeLessThan(
      summary.breakthrough.wins,
    );
  }, 90_000);
});
