import { describe, expect, it } from 'vitest';
import {
  MINING_MAX_CASTS,
  miningAimAngleAt,
  simulateMiningTranscript,
} from './MiningGameRules.js';

describe('sect spirit mining rules', () => {
  it('uses nearer targets as blockers until they have been collected', () => {
    const casts = [380, 3_180].map((atMs) => ({
      atMs,
      angleMilliDegrees: Math.round(miningAimAngleAt(atMs)),
    }));
    const first = simulateMiningTranscript('occlusion', casts.slice(0, 1));
    const unblocked = simulateMiningTranscript('occlusion', casts);

    expect(first.catches[0]?.targetId).toBe('spirit_crystal:0');
    expect(unblocked.catches.map((entry) => entry.targetId)).toEqual([
      'spirit_crystal:0',
      'earth_essence:1',
    ]);
    expect(unblocked.catches[1]!.score).toBeGreaterThan(
      unblocked.catches[0]!.score,
    );
  });

  it('detonates a caught barrel and removes nearby ore without awarding score', () => {
    const atMs = 1_040;
    const result = simulateMiningTranscript('explosion', [
      {
        atMs,
        angleMilliDegrees: Math.round(miningAimAngleAt(atMs)),
      },
    ]);

    expect(result.catches[0]?.kind).toBe('explosive_barrel');
    expect(result.catches[0]?.destroyedOreIds).toContain('copper_ore:0');
    expect(result.destroyedOreIds).toContain('copper_ore:0');
    expect(result.collectedOreIds).toHaveLength(0);
    expect(result.score).toBe(0);
  });

  it('rejects impossible transcripts instead of trusting client score', () => {
    expect(
      simulateMiningTranscript(
        'too-many',
        Array.from({ length: MINING_MAX_CASTS + 1 }, (_, index) => ({
          atMs: index * 2_500,
          angleMilliDegrees: 0,
        })),
      ).reason,
    ).toBe('too_many_casts');
    expect(
      simulateMiningTranscript('angle', [
        { atMs: 0, angleMilliDegrees: 70_001 },
      ]).reason,
    ).toBe('invalid_angle');
    expect(
      simulateMiningTranscript('forged-angle', [
        { atMs: 0, angleMilliDegrees: 0 },
      ]).reason,
    ).toBe('invalid_angle');
    expect(
      simulateMiningTranscript('busy', [
        { atMs: 0, angleMilliDegrees: -70_000 },
        {
          atMs: 1,
          angleMilliDegrees: Math.round(miningAimAngleAt(1)),
        },
      ]).reason,
    ).toBe('hook_busy');
    expect(
      simulateMiningTranscript('late', [{ atMs: 60_000, angleMilliDegrees: 0 }])
        .reason,
    ).toBe('invalid_time');
  });
});
