import {
  blackMarketEntryCost,
  blackMarketTurnsRemaining,
  classifyBlackMarketReveal,
} from './rules.js';

describe('black market rules', () => {
  it('grades both losses and windfalls from the server true value', () => {
    expect(classifyBlackMarketReveal(18_000, 10_000).rating).toBe('血亏');
    expect(classifyBlackMarketReveal(10_000, 10_000).rating).toBe('公允');
    expect(classifyBlackMarketReveal(5_000, 10_000).rating).toBe('天降横财');
  });

  it('makes only the first daily entry free', () => {
    expect(blackMarketEntryCost(0)).toBe(0);
    expect(blackMarketEntryCost(1)).toBe(5);
    expect(blackMarketEntryCost(99)).toBe(5);
  });

  it('caps a session at six LLM turns', () => {
    expect(blackMarketTurnsRemaining(0)).toBe(6);
    expect(blackMarketTurnsRemaining(5)).toBe(1);
    expect(blackMarketTurnsRemaining(6)).toBe(0);
    expect(blackMarketTurnsRemaining(7)).toBe(0);
  });
});
