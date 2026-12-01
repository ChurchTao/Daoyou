import { evalExpr } from '@daoyou/combat-core/expr';
import {
  INVASION_WAVE_SKILLS,
  INVASION_WAVE_STATUSES,
} from '@daoyou/game-content/invasion';
import { describe, expect, it } from 'vitest';
import { planBaixiaoClearRewards } from '../baixiao/meet.js';
import { arenaBattle } from '../combat/arena.js';
import { compileExorcismEncounter } from '../dungeon/exorcism/encounter.js';
import { exorcismGradeExperience } from '../dungeon/exorcism/rewards.js';
import { huntEnemyAttrs } from '../hunts/balance.js';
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
          expect(invasionEnemies('金丹', wave, formation)).toHaveLength(8);
      }
    }
  });

  it('气血按单怪增长，增减其他怪的气血不会摊给喽啰', () => {
    const roster = invasionEnemies('筑基', 1, 0);
    const mixed = invasionEnemies('筑基', 1, 2);
    expect(mixed[4].attrs.hp).toBeGreaterThan(roster[4].attrs.hp);
    expect(mixed[7].attrs.hp).toBe(roster[7].attrs.hp);
    expect(mixed.reduce((sum, unit) => sum + unit.attrs.hp, 0)).toBeGreaterThan(
      roster.reduce((sum, unit) => sum + unit.attrs.hp, 0),
    );
    const [source] = compileExorcismEncounter({
      realm: '筑基',
      tier: 'normal',
      stage: 1,
      bossId: 'withered_vine',
      lineageId: 'demonic',
    }).units;
    expect(roster[7].attrs.hp).toBe(source.attrs.hp);
    expect(roster[0].attrs.hp).toBe(Math.round((source.attrs.hp * 4) / 3));
    // 法系精英的进攻系数为 1，首波完整使用底板攻击。
    expect(roster[4].attrs).toMatchObject({
      physicalAtk: source.attrs.physicalAtk,
      magicAtk: source.attrs.magicAtk,
      hp: Math.round(source.attrs.hp * 1.2),
    });
    expect(invasionEnemies('筑基', 4, 0)[7].attrs.hp).toBe(
      Math.round(source.attrs.hp * 1.18),
    );
    expect(invasionHpMultiplier(6)).toBe(1.3);
    expect(invasionHpMultiplier(30)).toBeCloseTo(2.74);
    expect(invasionAttackMultiplier(30)).toBeCloseTo(1.1 ** 29);
  });

  it('金丹以上用固定讨伐精英面板定标第六波的单怪成长', () => {
    const elite = huntEnemyAttrs(50, 'elite', 3);
    const sixth = invasionEnemies('金丹', 6, 2);
    const first = invasionEnemies('金丹', 1, 2);
    const later = invasionEnemies('金丹', 33, 2);
    expect(sixth[4].attrs).toMatchObject({
      physicalAtk: Math.round(430 + (elite.physicalAtk - 430) * 1.15),
      magicAtk: Math.round(510 + (elite.magicAtk! - 510) * 1.15),
      physicalDef: elite.physicalDef,
      magicDef: elite.magicDef,
      sealResist: elite.sealResist,
    });
    expect(sixth[7].attrs.hp).toBe(Math.round(elite.hp * 0.6));
    expect(sixth[7].attrs.hp / first[7].attrs.hp).toBeCloseTo(1.3, 3);
    expect(later[7].attrs.hp / first[7].attrs.hp).toBeCloseTo(2.92, 3);
  });

  it('古魔第 24 回合预警、第 25 回合起逐回合增伤、第 30 回合终局，其他战局继续收令', () => {
    const mob = invasionEnemies('金丹', 1, 0)[0];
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
    const pressure = INVASION_WAVE_SKILLS.find(
      ({ id }) => id === 'invasion.v2.pressure',
    );
    const damageFactor = pressure?.modifiers?.[0].damageResultFactor;
    for (let round = 1; round <= 30; round++) {
      const state = current.state;
      expect(state.round).toBe(round);
      const warned = current
        .log()
        .some(
          (event) =>
            event.type === 'statusApplied' &&
            event.statusId === 'invasion.v2.pressure-warning',
        );
      expect(warned).toBe(round >= 24);
      const factor = evalExpr(damageFactor, {
        state,
        source: state.units[1],
        skillLevel: 1,
        targets: 1,
      });
      expect(factor).toBeCloseTo(round < 25 ? 1 : 1.15 + (round - 25) * 0.15);
      for (const battle of [current, ordinary]) {
        for (const unit of units) battle.submit(unit.id!, { type: 'defend' });
        battle.lockAndResolve();
      }
    }
    expect(current.state.result?.reason).toBe('round-limit');
    expect(ordinary.state.round).toBe(31);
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
