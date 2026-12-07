import { applyBlackMarketBeliefPressure } from './pricing.js';

describe('black market pricing', () => {
  it('applies bounded belief pressure and requires evidence to lower the floor', () => {
    const input = {
      initialPrice: 10_000,
      currentPrice: 9_000,
      floorMinPrice: 6_000,
      floorMaxPrice: 9_500,
      currentFloorPrice: 7_500,
    };
    expect(
      applyBlackMarketBeliefPressure({
        ...input,
        pressure: -2,
        hasCredibleEvidence: false,
      }),
    ).toBe(7_500);
    expect(
      applyBlackMarketBeliefPressure({
        ...input,
        pressure: -2,
        hasCredibleEvidence: true,
      }),
    ).toBe(6_900);
    expect(
      applyBlackMarketBeliefPressure({
        ...input,
        currentFloorPrice: 8_900,
        pressure: 1,
        hasCredibleEvidence: false,
      }),
    ).toBe(9_000);
  });
});
