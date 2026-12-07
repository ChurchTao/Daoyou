import { describe, expect, it } from 'vitest';
import {
  packTowerLeaderboardScore,
  unpackTowerLeaderboardScore,
} from './helpers.js';

describe('tower helpers', () => {
  it('packs and unpacks leaderboard scores while preserving rank tie ordering', () => {
    const seasonEndAtMs = Date.parse('2026-06-07T16:00:00.000Z');
    const earlier = packTowerLeaderboardScore(
      17,
      Date.parse('2026-06-02T12:00:00.000Z'),
      seasonEndAtMs,
    );
    const later = packTowerLeaderboardScore(
      17,
      Date.parse('2026-06-03T12:00:00.000Z'),
      seasonEndAtMs,
    );

    expect(earlier).toBeGreaterThan(later);
    expect(unpackTowerLeaderboardScore(earlier, seasonEndAtMs)).toEqual({
      highestFloor: 17,
      firstReachedAtMs: Date.parse('2026-06-02T12:00:00.000Z'),
    });
  });
});
