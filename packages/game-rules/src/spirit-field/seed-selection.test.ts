import { SPIRIT_GARDEN_MARKET_SEED_QUALITY_WEIGHTS } from '@daoyou/game-content/spirit-field/config';
import { describe, expect, it } from 'vitest';
import { pickSpiritGardenSeedQuality } from './seed-selection.js';

describe('garden catalog seed quality selection', () => {
  it('gives divine seeds exactly 2% of heaven-shelf draws after restricting the quality range', () => {
    let sample = 0;
    const skeletons = Array.from({ length: 10_000 }, () =>
      pickSpiritGardenSeedQuality(
        {
          rankRange: { min: '地品', max: '神品' },
          qualityChanceMap: SPIRIT_GARDEN_MARKET_SEED_QUALITY_WEIGHTS,
        },
        () => (sample++ + 0.5) / 10_000,
      ),
    );
    expect(skeletons.filter((entry) => entry === '神品')).toHaveLength(200);
    expect(
      skeletons.every((entry) =>
        ['地品', '天品', '仙品', '神品'].includes(entry),
      ),
    ).toBe(true);
    const draw = (roll: number) =>
      pickSpiritGardenSeedQuality(
        {
          rankRange: { min: '地品', max: '神品' },
          qualityChanceMap: SPIRIT_GARDEN_MARKET_SEED_QUALITY_WEIGHTS,
        },
        () => roll,
      );
    expect(draw(0.98 - Number.EPSILON)).toBe('仙品');
    expect(draw(0.98 + Number.EPSILON)).toBe('神品');
  });
});
