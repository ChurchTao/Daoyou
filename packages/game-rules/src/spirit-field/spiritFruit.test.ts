import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import { ALCHEMY_EFFECT_BASE_BY_QUALITY } from '@daoyou/game-content/alchemy';
import type { SpiritGardenFruitEffect } from '@daoyou/game-domain/spirit-field';
import { describe, expect, it } from 'vitest';
import { buildSpiritFruitSpec } from './spiritFruit.js';

describe('spirit fruit effect protocol', () => {
  it('splits one existing fruit budget between effects instead of stacking full-strength effects', () => {
    for (const quality of QUALITY_VALUES) {
      const fullHealing = buildSpiritFruitSpec({ quality, family: 'healing' })
        .operations[0]!;
      const fullMana = buildSpiritFruitSpec({ quality, family: 'mana' })
        .operations[0]!;
      const combined = buildSpiritFruitSpec({
        quality,
        effects: [
          { family: 'healing', share: 0.6 },
          { family: 'mana', share: 0.4 },
        ],
      });
      expect(combined.family).toBe('hybrid');
      expect(combined.operations).toHaveLength(2);
      const [healing, mana] = combined.operations;
      if (
        fullHealing.type !== 'restore_resource' ||
        fullMana.type !== 'restore_resource' ||
        healing?.type !== 'restore_resource' ||
        mana?.type !== 'restore_resource'
      )
        throw new Error('Expected restoration operations');
      expect(healing.value).toBeLessThanOrEqual(fullHealing.value * 0.6 + 1e-8);
      expect(mana.value).toBeLessThanOrEqual(fullMana.value * 0.4 + 1e-8);
      expect(
        healing.value / fullHealing.value + mana.value / fullMana.value,
      ).toBeLessThanOrEqual(1 + 1e-8);
      expect(healing.value + mana.value).toBeLessThan(
        ALCHEMY_EFFECT_BASE_BY_QUALITY[quality].restorePercent,
      );
    }
  });

  it('rejects over-budget, repeated, nested and mixed-target effects', () => {
    const invalid = [
      [],
      [
        { family: 'healing', share: 1 },
        { family: 'mana', share: 1 },
      ],
      [{ family: 'healing', share: 0.4 }],
      [
        { family: 'healing', share: 0.5 },
        { family: 'healing', share: 0.5 },
      ],
      [
        { family: 'healing', share: -0.1 },
        { family: 'mana', share: 1.1 },
      ],
      [{ family: 'hybrid', share: 1 }],
      [
        { family: 'beast_cultivation', share: 0.5 },
        { family: 'healing', share: 0.5 },
      ],
      [{ family: 'made-up-effect', share: 1 }],
      [
        { family: 'insight', share: 0.01 },
        { family: 'healing', share: 0.99 },
      ],
    ];
    for (const effects of invalid)
      expect(() =>
        buildSpiritFruitSpec({
          quality: '玄品',
          effects: effects as SpiritGardenFruitEffect[],
        }),
      ).toThrow();
    expect(() =>
      buildSpiritFruitSpec({
        quality: '玄品',
        family: 'healing',
        effects: [{ family: 'mana', share: 1 }],
      }),
    ).toThrow();
    expect(() => buildSpiritFruitSpec({ quality: '玄品' })).toThrow();
  });
});
