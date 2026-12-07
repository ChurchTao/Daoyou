import {
  ALCHEMY_ALLOWED_MATERIAL_TYPES,
  type AlchemyMaterialType,
} from '@daoyou/game-content/alchemy';
import {
  BASE_PRICES,
  TYPE_MULTIPLIERS,
} from '@daoyou/game-content/materials';
import { QUALITY_VALUES, type Quality } from '@daoyou/constants/qualities';
import { describe, expect, it } from 'vitest';
import {
  rollAlchemyYieldProfile,
  type AlchemyYieldFactors,
} from './alchemyYield.js';
import {
  calculatePillRecycleEconomicAnchor,
  calculatePillRecycleUnitPrice,
} from './pillRecyclePrice.js';
import { PILL_QUALITY_BASE_SCORE } from './pillScore.js';

describe('calculatePillRecycleUnitPrice', () => {
  it('丹药回收价在不同品相与评分下保持经济安全区间', () => {
    for (const quality of QUALITY_VALUES) {
      const economicAnchor = calculatePillRecycleEconomicAnchor(quality);
      for (const score of [0, PILL_QUALITY_BASE_SCORE[quality], 999999]) {
        for (const appearance of [
          'low',
          'middle',
          'high',
          'perfect',
        ] as const) {
          const price = calculatePillRecycleUnitPrice(
            quality,
            score,
            appearance,
          );
          expect(price).toBeGreaterThanOrEqual(
            Math.floor(economicAnchor * 0.4),
          );
          expect(price).toBeLessThanOrEqual(Math.floor(economicAnchor * 0.6));
        }
      }
    }
  });
});

describe('pill recycle anti-arbitrage invariant', () => {
  const factorScenarios: AlchemyYieldFactors[] = [
    {
      conflictScore: 1,
      fitMultiplier: 0.85,
      stability: 15,
      purity: 0.1,
      focusMode: 'focused',
    },
    { stability: 60, purity: 0.5 },
    {
      synergyScore: 1,
      conflictScore: 0,
      fitMultiplier: 1.15,
      stability: 100,
      purity: 0.98,
      masteryLevel: 20,
      focusMode: 'risky',
    },
  ];

  function materialAnchorCost(
    quality: Quality,
    type: AlchemyMaterialType,
    dose: number,
  ): number {
    return BASE_PRICES[quality] * TYPE_MULTIPLIERS[type] * dose;
  }

  function recycleTotal(
    profile: ReturnType<typeof rollAlchemyYieldProfile>,
  ): number {
    return profile.lots.reduce(
      (sum, lot) =>
        sum +
        lot.quantity *
          calculatePillRecycleUnitPrice(lot.quality, 999999, lot.appearance),
      0,
    );
  }

  it('keeps mixed-quality and one-step degraded output below 60% of material cost', () => {
    const batches = [
      [
        { rank: '真品' as const, type: 'herb' as const, dose: 6 },
        { rank: '玄品' as const, type: 'monster' as const, dose: 17 },
      ],
      [
        { rank: '神品' as const, type: 'tcdb' as const, dose: 2 },
        { rank: '天品' as const, type: 'aux' as const, dose: 31 },
        { rank: '凡品' as const, type: 'ore' as const, dose: 999 },
      ],
      QUALITY_VALUES.map((rank, index) => ({
        rank,
        type: ALCHEMY_ALLOWED_MATERIAL_TYPES[
          index % ALCHEMY_ALLOWED_MATERIAL_TYPES.length
        ],
        dose: 7 + index * 13,
      })),
    ];

    for (const materials of batches) {
      for (const factors of factorScenarios) {
        const profile = rollAlchemyYieldProfile({
          materials,
          factors,
          rng: () => 0.999999,
        });
        const inputCost = materials.reduce(
          (sum, material) =>
            sum +
            materialAnchorCost(material.rank, material.type, material.dose),
          0,
        );
        expect(recycleTotal(profile)).toBeLessThanOrEqual(
          Math.floor(inputCost * 0.6),
        );
      }
    }
  });
});
