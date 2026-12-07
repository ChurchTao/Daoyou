import { describe, expect, it } from 'vitest';
import { getTowerSeasonMeta } from './season.js';

describe('tower season helpers', () => {
  it('switches season at Monday 00:00 Asia/Shanghai', () => {
    const beforeReset = getTowerSeasonMeta(
      new Date('2026-05-31T15:59:59.000Z'),
    );
    const afterReset = getTowerSeasonMeta(new Date('2026-05-31T16:00:00.000Z'));

    expect(beforeReset.seasonKey).toBe('2026-W22@Asia/Shanghai');
    expect(afterReset.seasonKey).toBe('2026-W23@Asia/Shanghai');
    expect(afterReset.seasonStartedAt).toBe('2026-05-31T16:00:00.000Z');
    expect(afterReset.nextResetAt).toBe('2026-06-07T16:00:00.000Z');
  });
});
