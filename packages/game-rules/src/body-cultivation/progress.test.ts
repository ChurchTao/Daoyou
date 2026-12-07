import { describe, expect, it } from 'vitest';
import { advanceBodyCultivationTrack } from './progress.js';

describe('body cultivation realm caps', () => {
  it('continues across former title caps and carries normal overflow', () => {
    expect(
      advanceBodyCultivationTrack({ level: 5, progress: 449 }, 2, '炼气'),
    ).toMatchObject({
      state: { level: 6, progress: 1 },
      levelUps: [6],
      unusedProgress: 0,
    });
  });
});
