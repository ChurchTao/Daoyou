import { YIELD_MATERIAL_QUALITY_CHANCE_BY_REALM } from '@daoyou/game-content/rewards/yield';
import { YieldCalculator } from './YieldCalculator.js';
import { calculateOfflineExp } from '../cultivation/exp-gain-strategies/index.js';

describe('YieldCalculator', () => {
  it('calculates cultivator yield from the narrow realm input', () => {
    const values = [0.5, 0.25, 0];
    const result = YieldCalculator.calculateCultivatorYield(
      {
        realm: '筑基',
        realmStage: '中期',
        hoursElapsed: 2,
      },
      () => values.shift() ?? 0,
    );

    expect(result).toEqual([
      { type: 'spirit_stones', value: 560 },
      {
        type: 'cultivation_exp',
        value: calculateOfflineExp('筑基', '中期', 2, () => 0.25),
      },
      { type: 'comprehension_insight', value: 2 },
    ]);
  });

  it('ensures every realm quality map sums to 1', () => {
    for (const realm of Object.keys(
      YIELD_MATERIAL_QUALITY_CHANCE_BY_REALM,
    ) as Array<keyof typeof YIELD_MATERIAL_QUALITY_CHANCE_BY_REALM>) {
      const total = Object.values(
        YieldCalculator.getMaterialQualityChanceMap(realm),
      ).reduce((sum, chance) => sum + chance, 0);

      expect(total).toBeCloseTo(1, 10);
    }
  });

  it('keeps heaven immortal and divine chances non-decreasing across realms', () => {
    const realms = Object.keys(YIELD_MATERIAL_QUALITY_CHANCE_BY_REALM) as Array<
      keyof typeof YIELD_MATERIAL_QUALITY_CHANCE_BY_REALM
    >;
    const trackedQualities = ['天品', '仙品', '神品'] as const;

    for (const quality of trackedQualities) {
      let previous = -1;
      for (const realm of realms) {
        const current =
          YieldCalculator.getMaterialQualityChanceMap(realm)[quality];
        expect(current).toBeGreaterThanOrEqual(previous);
        previous = current;
      }
    }
  });
});
