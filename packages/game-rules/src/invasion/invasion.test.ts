import {
  INVASION_WAVE_SKILLS,
  INVASION_WAVE_STATUSES,
} from '@daoyou/game-content/invasion';
import { describe, expect, it } from 'vitest';
import { planBaixiaoClearRewards } from '../baixiao/meet.js';
import { arenaBattle } from '../combat/arena.js';
import { exorcismGradeExperience } from '../dungeon/exorcism/rewards.js';
import { invasionAttackMultiplier, invasionHpMultiplier } from './encounter.js';
import {
  invasionBossRewardGrade,
  invasionBossWave,
  invasionCardDrop,
  invasionDifficulty,
  invasionEnemies,
  invasionFirstClear,
  invasionFormation,
  invasionNextWave,
  invasionRewardThrough,
  invasionWaveName,
  invasionWeek,
  planInvasionReward,
} from './index.js';

describe('古魔入侵', () => {
  it('以北京时间周一 00:00 开启新一期', () => {
    const boundary = Date.parse('2026-11-30T00:00:00+08:00');
    expect(invasionWeek(boundary - 1)).toMatchObject({
      week: '2026-11-23',
      closesAt: boundary,
    });
    expect(invasionWeek(boundary)).toMatchObject({
      week: '2026-11-30',
      opensAt: boundary,
      closesAt: Date.parse('2026-12-07T00:00:00+08:00'),
    });
    expect(invasionWeek(boundary, -1).week).toBe('2026-11-23');
  });

  it('同组三波共用主题并依次使用先锋、头目和大王', () => {
    for (const week of ['2026-11-23', '2026-11-30', '2026-12-07']) {
      for (const first of [1, 4, 7, 13, 19, 28, 31]) {
        const waves = [first, first + 1, first + 2];
        const formation = invasionFormation(week, first);
        expect(waves.map((wave) => invasionFormation(week, wave))).toEqual([
          formation,
          formation,
          formation,
        ]);
        expect(waves.map((wave) => invasionWaveName(wave))).toEqual([
          '先锋',
          '头目',
          '大王',
        ]);
        expect(waves.map((wave) => invasionBossWave(wave))).toEqual([
          false,
          false,
          true,
        ]);
        for (const wave of waves)
          expect(invasionEnemies('金丹', 4, wave, formation)).toHaveLength(8);
      }
    }
  });

  it('气血按单怪增长，增减其他怪的气血不会摊给喽啰', () => {
    const roster = invasionEnemies('金丹', 4, 1, 0);
    const mixed = invasionEnemies('金丹', 4, 1, 2);
    expect(mixed[4].attrs.hp).toBeGreaterThan(roster[4].attrs.hp);
    expect(mixed[7].attrs.hp).toBe(roster[7].attrs.hp);
    expect(mixed.reduce((sum, unit) => sum + unit.attrs.hp, 0)).toBeGreaterThan(
      roster.reduce((sum, unit) => sum + unit.attrs.hp, 0),
    );
    for (const size of [2, 3, 4]) {
      const unscaled = invasionEnemies('金丹', size, 1, 0)[7].attrs.hp;
      const scaled = invasionEnemies('金丹', size, 4, 0)[7].attrs.hp;
      expect(Math.abs(scaled - unscaled * 1.18)).toBeLessThanOrEqual(2);
    }
    expect(invasionHpMultiplier(30)).toBe(2.4);
    expect(invasionAttackMultiplier(30)).toBeCloseTo(1.1 ** 29);
  });

  it('古魔第七回合预警、第十二回合终局，其他战局继续收令', () => {
    const mob = invasionEnemies('金丹', 2, 1, 0)[0];
    const units = [
      { ...mob, id: 'ally', side: 0 as const, skills: [], passives: [] },
      mob,
    ];
    const input = {
      seed: 1,
      units,
      skills: INVASION_WAVE_SKILLS,
      statusDefs: INVASION_WAVE_STATUSES,
    };
    const ordinary = arenaBattle(input);
    const current = arenaBattle({
      ...input,
      invasion: { teamId: 'team', wave: 1, endsAt: 0 },
    });
    for (let round = 1; round <= 12; round++) {
      for (const battle of [current, ordinary]) {
        for (const unit of units) battle.submit(unit.id!, { type: 'defend' });
        battle.lockAndResolve();
      }
    }
    expect(
      current
        .log()
        .some(
          (event) =>
            event.type === 'statusApplied' &&
            event.statusId === 'invasion.v2.pressure-warning',
        ),
    ).toBe(true);
    expect(current.state.result?.reason).toBe('round-limit');
    expect(ordinary.state.round).toBe(13);
    expect(ordinary.finished).toBe(false);
  });

  it('普通波保持掉卡概率，首领必掉卡', () => {
    expect(invasionCardDrop(0.5, 0.02, 4)).toBeUndefined();
    expect(invasionCardDrop(0.9, 0.02, 3)).toBe('assault');
    expect(invasionCardDrop(0.4, 0.85, 4)).toBe('shield');
  });

  it('大王波一次结算同境界普通 S 级除祟资源', () => {
    const realm = '筑基';
    const seed = 19;
    const planned = planInvasionReward(realm, seed, 'S');
    const { spiritStones, insight, plans } = planBaixiaoClearRewards(
      realm,
      20,
      seed,
    );
    expect(planned).toMatchObject({ spiritStones, insight, plans });
    expect(planned.cultivationExp).toBe(
      exorcismGradeExperience('S', {
        mapRealm: realm,
        playerRealm: realm,
        difficultyTier: 'normal',
      }),
    );

    expect([0, 1, 2, 3, 4, 6, 29, 30].map(invasionRewardThrough)).toEqual([
      0, 0, 0, 3, 3, 6, 27, 30,
    ]);
  });

  it('首领道具按 B、A、A、S 分档，之后的首领沿用 S', () => {
    const realm = '筑基';
    const seed = 19;
    const groups = [
      [3, 'B', 18],
      [6, 'A', 19],
      [9, 'A', 19],
      [12, 'S', 20],
      [15, 'S', 20],
      [30, 'S', 20],
    ] as const;
    for (const [wave, grade, correct] of groups) {
      expect(invasionBossRewardGrade(wave)).toBe(grade);
      expect(planInvasionReward(realm, seed, grade).plans).toEqual(
        planBaixiaoClearRewards(realm, correct, seed).plans,
      );
    }
    for (const wave of [0, 1, 4, 5, 19, 20]) {
      expect(invasionBossRewardGrade(wave)).toBeNull();
    }
  });

  it('从队长的下一波开打，按最高参战境界定难度，仅连续首通计入个人进度', () => {
    const party = [
      { realm: '筑基', completedWave: 8 },
      { realm: '元婴', completedWave: 5 },
      { realm: '金丹', completedWave: 10 },
      { realm: '筑基', completedWave: 8 },
    ] as const;
    const wave = invasionNextWave(party[0].completedWave);
    expect(wave).toBe(9);
    expect(invasionDifficulty(party)).toBe('元婴');
    expect(
      party.map(({ completedWave }) => invasionFirstClear(completedWave, wave)),
    ).toEqual([true, false, false, true]);
    expect(invasionFirstClear(9, wave)).toBe(false);
  });
});
