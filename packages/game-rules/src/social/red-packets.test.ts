import { describe, expect, it } from 'vitest';
import {
  allocateRedPacketAmounts,
  validateRedPacketInput,
  type RedPacketInput,
} from './red-packets.js';

describe('red packet rules', () => {
  const input: RedPacketInput = { amount: 50_000, count: 10, mode: 'random' };

  it('accepts the amount and count boundaries', () => {
    for (const amount of [50_000, 10_000_000]) {
      for (const count of [1, 100]) {
        expect(validateRedPacketInput({ ...input, amount, count })).toBeNull();
      }
    }
  });

  it('rejects invalid packet amounts', () => {
    for (const amount of [
      49_999,
      10_000_001,
      50_000.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(validateRedPacketInput({ ...input, amount })).toBeTruthy();
      expect(() =>
        allocateRedPacketAmounts({ ...input, amount }, () => 1),
      ).toThrow();
    }
  });

  it('rejects invalid packet counts', () => {
    for (const count of [0, 101, 1.5, NaN, Infinity]) {
      expect(validateRedPacketInput({ ...input, count })).toBeTruthy();
      expect(() =>
        allocateRedPacketAmounts({ ...input, count }, () => 1),
      ).toThrow();
    }
  });

  it('conserves the amount for all allowed counts and random boundary draws', () => {
    for (const amount of [50_000, 50_001, 10_000_000]) {
      for (let count = 1; count <= 100; count += 1) {
        for (const choose of ['min', 'max', 'middle'] as const) {
          const amounts = allocateRedPacketAmounts(
            { ...input, amount, count },
            (min, max) => {
              expect(min).toBeGreaterThanOrEqual(1);
              expect(max).toBeGreaterThanOrEqual(min);
              return choose === 'min'
                ? min
                : choose === 'max'
                  ? max
                  : Math.floor((min + max) / 2);
            },
          );
          expect(amounts).toHaveLength(count);
          expect(
            amounts.every((value) => Number.isSafeInteger(value) && value >= 1),
          ).toBe(true);
          expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(amount);
        }
      }
    }
  });
});
