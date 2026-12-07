import { ACHIEVEMENT_DEFINITIONS } from '@daoyou/game-content/achievements';
import type { AchievementFacts } from '@daoyou/game-domain/achievements';
import { describe, expect, it } from 'vitest';
import {
  achievementCatalogue,
  achievementProgress,
  eligibleAchievementIds,
} from './achievements.js';

const facts = (graduates: number, bound = false): AchievementFacts => ({
  metrics: {
    'mentorship.bound': Number(bound),
    'mentorship.graduated_disciples': graduates,
  },
  labels: { mentorName: '青岚' },
});

describe('achievement rules', () => {
  it('grants all reached fusion milestones from the recorded result', () => {
    for (const skillCount of [12, 16]) {
      expect(
        eligibleAchievementIds({
          metrics: { 'beasts.max_level': 180, 'beasts.fusions': 300 },
        }),
      ).not.toContain('beasts.fusion_skills.8');
      const ids = eligibleAchievementIds({
        metrics: { 'beasts.max_fusion_skills': skillCount },
      });
      expect(ids).toEqual(
        [8, 9, 10, 11, 12, 13, 14, 15, 16]
          .filter((skills) => skills <= skillCount)
          .map((skills) => 'beasts.fusion_skills.' + skills),
      );
    }
  });

  it('keeps legacy unlocks claimable and preserves the amount actually paid', () => {
    const unlockedAt = '2026-11-17T00:00:00.000Z';
    const legacy = { achievementId: 'mentorship.apprentice', unlockedAt };
    expect(achievementCatalogue(facts(0), [legacy])[0]).toMatchObject({
      unlocked: true,
      reputationReward: 5,
      rewardClaimedAt: null,
      claimedReputation: null,
    });
    expect(
      achievementCatalogue(facts(0), [
        {
          achievementId: 'forging.high_triple_blue',
          unlockedAt,
          rewardClaimedAt: unlockedAt,
          claimedReputation: 80,
        },
      ]).find((item) => item.id === 'forging.high_triple_blue'),
    ).toMatchObject({
      reputationReward: 50,
      rewardClaimedAt: unlockedAt,
      claimedReputation: 80,
    });
  });

  it('unlocks registered metric achievements at their threshold', () => {
    for (const definition of ACHIEVEMENT_DEFINITIONS) {
      const { metric, target } = definition.requirement;
      expect(
        eligibleAchievementIds({ metrics: { [metric]: target - 1 } }),
      ).not.toContain(definition.id);
      expect(
        eligibleAchievementIds({ metrics: { [metric]: target } }),
      ).toContain(definition.id);
      expect(
        achievementProgress(definition, { metrics: { [metric]: target + 1 } }),
      ).toEqual({ current: target, target });
    }
  });

  it('keeps a permanent unlock even if its historical counter later disappears', () => {
    const item = achievementCatalogue(facts(0), [
      {
        achievementId: 'mentorship.graduates.2',
        unlockedAt: '2026-11-13T00:00:00.000Z',
      },
    ]).find((entry) => entry.id === 'mentorship.graduates.2');
    expect(item?.unlocked).toBe(true);
    expect(item?.progress).toEqual({ current: 2, target: 2 });
  });
});
