import {
  RED_PACKET_REALM_LIMITS,
  redPacketRealmLabel,
} from '@daoyou/constants/realms';
import { describe, expect, it } from 'vitest';
import {
  allocateRedPacketAmounts,
  validateRedPacketInput,
  withinRedPacketRealmLimit,
  type RedPacketInput,
} from './red-packets.js';

describe('red packet rules', () => {
  const input: RedPacketInput = { amount: 50_000, count: 10, mode: 'random' };

  it('offers only major realm cutoffs and excludes the named realm', () => {
    expect(RED_PACKET_REALM_LIMITS.map(redPacketRealmLabel)).toEqual([
      '低于筑基期',
      '低于金丹期',
      '低于元婴期',
      '低于化神期',
      '低于炼虚期',
    ]);
    const realms = ['炼气', '筑基', '金丹', '元婴', '化神', '炼虚'];
    RED_PACKET_REALM_LIMITS.forEach((limit, i) => {
      expect(withinRedPacketRealmLimit(realms[i]!, '圆满', limit)).toBe(true);
      expect(withinRedPacketRealmLimit(realms[i + 1]!, '初期', limit)).toBe(
        false,
      );
    });
    expect(redPacketRealmLabel('筑基中期')).toBe('筑基中期及以下');
  });

  it('includes the selected stage and all lower stages', () => {
    expect(withinRedPacketRealmLimit('炼气', '圆满', '筑基初期')).toBe(true);
    expect(withinRedPacketRealmLimit('筑基', '初期', '筑基初期')).toBe(true);
    expect(withinRedPacketRealmLimit('筑基', '中期', '筑基初期')).toBe(false);
    expect(withinRedPacketRealmLimit('化神', '圆满', '化神圆满')).toBe(true);
    expect(withinRedPacketRealmLimit('炼虚', '初期', '化神圆满')).toBe(false);
    expect(withinRedPacketRealmLimit('渡劫', '圆满', null)).toBe(true);
  });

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

  it('widens random draws with the remaining mean and preserves equal shares', () => {
    const amounts = allocateRedPacketAmounts(input, (_min, max) => max);
    expect(amounts.slice(0, 2)).toEqual([9_999, 8_888]);
    expect(allocateRedPacketAmounts(input, (min) => min)[0]).toBe(1);
    expect(
      allocateRedPacketAmounts({ ...input, mode: 'equal' }, () => 1),
    ).toEqual(Array(10).fill(5_000));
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
