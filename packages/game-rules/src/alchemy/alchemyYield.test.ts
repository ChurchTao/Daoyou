import { describe, expect, it } from 'vitest';
import {
  calculateAlchemyQiCost,
  buildAlchemyYieldPreview,
  rollAlchemyYieldProfile,
} from './alchemyYield.js';
import { PILL_UNIT_ESSENCE_BY_QUALITY } from '@daoyou/game-content/alchemy';
import { QUALITY_ORDER } from '@daoyou/constants/qualities';

describe('alchemy yield engine', () => {
  it('includes type-weighted essence and rounds only after adding both costs', () => {
    expect(
      calculateAlchemyQiCost([
        ...Array.from({ length: 3 }, () => ({
          rank: '玄品' as const,
          type: 'herb',
          dose: 10,
        })),
        ...Array.from({ length: 2 }, () => ({
          rank: '真品' as const,
          type: 'aux',
          dose: 5,
        })),
        { rank: '地品', type: 'monster', dose: 5 },
      ]),
    ).toBe(10);
  });

  it('creates bounded multi-lot output with deterministic rng', () => {
    const options = {
      materials: [
        { rank: '天品' as const, type: 'herb', dose: 20 },
        { rank: '仙品' as const, type: 'aux', dose: 2 },
      ],
      factors: { synergyScore: 0.8, stability: 85, purity: 0.9 },
      rng: () => 0.5,
    };
    const result = rollAlchemyYieldProfile(options);
    expect(result.lots.length).toBeLessThanOrEqual(8);
    expect(result.totalQuantity).toBeGreaterThan(0);
    expect(result.lots.every((lot) => lot.quantity > 0)).toBe(true);
    expect(result.wastedEssence).toBeGreaterThanOrEqual(0);
    expect(result).toEqual(rollAlchemyYieldProfile(options));
  });

  it('allocates mixed-quality essence into distinct quality budgets', () => {
    const result = rollAlchemyYieldProfile({
      materials: [
        { rank: '玄品', type: 'herb', dose: 20 },
        { rank: '神品', type: 'tcdb', dose: 1 },
      ],
      factors: { stability: 70, purity: 0.8 },
      rng: () => 0.5,
    });
    expect(result.primaryQuality).toBe('神品');
    expect(result.lots.some((lot) => lot.quality === '神品')).toBe(true);
    expect(result.lots.some((lot) => lot.quality === '玄品')).toBe(true);
  });

  it('never uses a lower-quality fallback when no native pool can form a pill', () => {
    const result = rollAlchemyYieldProfile({
      materials: [
        { rank: '真品', type: 'herb', dose: 1 },
        { rank: '玄品', type: 'herb', dose: 1 },
      ],
      factors: { stability: 60, purity: 0.75 },
      rng: () => 0.5,
    });
    expect(result.totalQuantity).toBe(0);
    expect(result.lots).toHaveLength(0);
  });

  it('caps lots without merging different effects and exposes the remainder as loss', () => {
    const result = rollAlchemyYieldProfile({
      materials: [{ rank: '神品', type: 'herb', dose: 999 }],
      factors: { stability: 100, purity: 0.98 },
      rng: () => 0.5,
    });
    expect(result.lots.length).toBeLessThanOrEqual(8);
    expect(result.totalQuantity).toBeGreaterThan(0);
    const spent = result.lots.reduce((sum, lot) => sum + lot.essenceSpent, 0);
    expect(spent).toBeLessThanOrEqual(result.essence.effectiveEssence);
    expect(result.wastedEssence).toBe(result.essence.effectiveEssence - spent);
  });

  it('never creates quantity beyond the allocated essence budget', () => {
    const result = rollAlchemyYieldProfile({
      materials: [{ rank: '神品', type: 'herb', dose: 999 }],
      factors: { stability: 100, purity: 0.98 },
      // 最大随机值曾经会把数量放大到超过单位药蕴预算。
      rng: () => 0.999999,
    });
    for (const lot of result.lots) {
      expect(lot.essenceSpent).toBe(
        lot.quantity * PILL_UNIT_ESSENCE_BY_QUALITY[lot.quality],
      );
      expect(lot.essenceSpent).toBeGreaterThanOrEqual(0);
      expect(lot.quantity).toBeGreaterThan(0);
    }
    expect(
      result.lots.reduce((sum, lot) => sum + lot.essenceSpent, 0),
    ).toBeLessThanOrEqual(result.essence.effectiveEssence);
  });

  it('keeps a formula roll inside the preview generated from identical factors', () => {
    const materials = [
      { rank: '玄品' as const, type: 'herb', dose: 18 },
      { rank: '灵品' as const, type: 'aux', dose: 6 },
    ];
    const factors = {
      synergyScore: 0.72,
      conflictScore: 0.08,
      fitMultiplier: 1.09,
      stability: 82,
      purity: 0.78,
      masteryLevel: 4,
      minQuality: '灵品' as const,
    };
    const preview = buildAlchemyYieldPreview({ materials, factors });
    let state = Math.floor(0.43 * 0x7fffffff) || 1;
    const result = rollAlchemyYieldProfile({
      materials,
      factors,
      rng: () => {
        state = (state * 48271) % 0x7fffffff;
        return state / 0x7fffffff;
      },
    });

    expect(result.totalQuantity).toBeGreaterThanOrEqual(
      preview.totalQuantityRange.min,
    );
    expect(result.totalQuantity).toBeLessThanOrEqual(
      preview.totalQuantityRange.max,
    );
    expect(QUALITY_ORDER[result.primaryQuality]).toBeGreaterThanOrEqual(
      QUALITY_ORDER[preview.primaryQualityRange.min],
    );
    expect(QUALITY_ORDER[result.primaryQuality]).toBeLessThanOrEqual(
      QUALITY_ORDER[preview.primaryQualityRange.max],
    );
  });
});
