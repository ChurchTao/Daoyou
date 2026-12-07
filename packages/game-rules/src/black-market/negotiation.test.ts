import { applyBlackMarketPriceDecision } from './negotiation.js';

describe('black market negotiation', () => {
  it('turns an accept below floor into a counter at the floor', () => {
    const result = applyBlackMarketPriceDecision({
      currentPrice: 10_000,
      floorPrice: 6_000,
      offeredPrice: 4_000,
      patience: 3,
      decision: 'accept',
      concession: 1,
      patienceDelta: -1,
    });

    expect(result.outcome).toBe('countered');
    expect(result.nextPrice).toBe(6_000);
    expect(result.nextPatience).toBe(2);
  });

  it('locks the price when patience reaches zero', () => {
    const result = applyBlackMarketPriceDecision({
      currentPrice: 10_000,
      floorPrice: 5_000,
      offeredPrice: 4_000,
      patience: 1,
      decision: 'counter',
      concession: 0.5,
      patienceDelta: -1,
    });

    expect(result.outcome).toBe('locked');
    expect(result.nextPrice).toBe(7_500);
    expect(result.nextPatience).toBe(0);
  });

  it('ends negotiation immediately when the npc closes the conversation', () => {
    const result = applyBlackMarketPriceDecision({
      currentPrice: 10_000,
      floorPrice: 6_000,
      offeredPrice: 7_000,
      patience: 3,
      decision: 'end',
      concession: 0,
      patienceDelta: -1,
    });
    expect(result).toEqual({
      outcome: 'locked',
      previousPrice: 10_000,
      nextPrice: 10_000,
      nextPatience: 0,
    });
  });
});
