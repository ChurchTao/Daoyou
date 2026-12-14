import { describe, expect, it } from 'vitest';
import {
  remainingActiveTrades,
  tradeDay,
  tradeItemBlockReason,
} from './trade.js';

describe('active trade allowance', () => {
  it('counts only settlements since the latest reset, including after cache loss', () => {
    expect(remainingActiveTrades(0, 0, 5)).toBe(5);
    expect(remainingActiveTrades(5, 0, 5)).toBe(0);
    expect(remainingActiveTrades(5, 5, 5)).toBe(5);
    expect(remainingActiveTrades(12, 10, 5)).toBe(3);
    expect(remainingActiveTrades(12, 0, 5)).toBe(0);
    expect(remainingActiveTrades(12, 12, 5)).toBe(5);
  });
  it('expires the reset at Beijing midnight', () => {
    const before = tradeDay(new Date('2026-12-31T15:59:59.999Z'));
    expect(before.day).toBe('2026-12-31');
    expect(before.end.toISOString()).toBe('2026-12-31T16:00:00.000Z');
    expect(tradeDay(before.end).day).toBe('2027-01-01');
  });
});

describe('friend trade items', () => {
  it('rejects storage, equipped items and unknown definitions', () => {
    const item = {
      definitionId: 'equipment.v6',
      location: 'bag',
      instanceData: null,
    };
    expect(tradeItemBlockReason({ ...item, equipped: true })).toBeTruthy();
    expect(tradeItemBlockReason({ ...item, location: 'storage' })).toBeTruthy();
    expect(
      tradeItemBlockReason({ ...item, definitionId: 'legacy.artifact' }),
    ).toBeTruthy();
  });
  it('allows pills and fruit but keeps scenario talismans out of offers', () => {
    const item = { definitionId: 'consumable.v1', location: 'bag' };
    for (const kind of ['pill', 'spirit_fruit'])
      expect(
        tradeItemBlockReason({ ...item, instanceData: { spec: { kind } } }),
      ).toBeNull();
    expect(
      tradeItemBlockReason({
        ...item,
        instanceData: { spec: { kind: 'talisman' } },
      }),
    ).toBeTruthy();
  });
});
