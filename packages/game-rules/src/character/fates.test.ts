import { describe, expect, it } from 'vitest';
import type {
  FateEffectType,
  PreHeavenFate,
} from '@daoyou/game-domain/character';
import {
  evaluateFateContext,
  getAlchemySpiritStoneMultiplier,
} from './fates.js';

function fate(
  effectType: FateEffectType,
  value: number,
  effectId = effectType,
): PreHeavenFate {
  return {
    name: '测试命格',
    quality: '真品',
    effects: [
      {
        id: `${effectId}:${value}`,
        effectId,
        scope: 'daily',
        polarity: value <= 1 ? 'boon' : 'burden',
        effectType,
        value,
        label: '测试效果',
        description: '测试。',
        rollMeta: {
          qualityAnchor: '真品',
          minValue: value,
          maxValue: value,
          rolledPercentile: 0,
          roundingStep: 0.01,
        },
      },
    ],
  };
}

describe('fate context', () => {
  it('aggregates cost reductions additively instead of multiplying discount multipliers', () => {
    const context = evaluateFateContext([
      fate('alchemy_spirit_stone_multiplier', 0.75, 'alchemy-a'),
      fate('alchemy_spirit_stone_multiplier', 0.75, 'alchemy-b'),
      fate('alchemy_spirit_stone_multiplier', 0.91, 'alchemy-c'),
    ]);

    expect(context.alchemySpiritStoneReduction).toBeCloseTo(0.59);
    expect(getAlchemySpiritStoneMultiplier(context)).toBeCloseTo(0.41);
  });

  it('supports negative reductions for surcharges without producing a negative multiplier', () => {
    const context = evaluateFateContext([
      fate('alchemy_spirit_stone_multiplier', 0.8),
      fate('system_spirit_stone_multiplier', 1.1),
    ]);

    expect(getAlchemySpiritStoneMultiplier(context)).toBeCloseTo(0.9);
  });
});
