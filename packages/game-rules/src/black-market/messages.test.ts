import {
  blackMarketInspectionPlayerBody,
  normalizeBlackMarketPlayerBody,
} from './messages.js';

describe('black market player messages', () => {
  it('normalizes inspection enums from existing Redis sessions', () => {
    const normalized = normalizeBlackMarketPlayerBody('查验：aura');
    expect(normalized).toBe(blackMarketInspectionPlayerBody('aura'));
    expect(normalized).not.toBe('查验：aura');
    expect(normalizeBlackMarketPlayerBody('查验：origin')).toBe(
      blackMarketInspectionPlayerBody('origin'),
    );
  });
});
