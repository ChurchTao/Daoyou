import { describe, expect, it } from 'vitest';
import { AfdianSponsorshipConfigSchema } from '@daoyou/game-domain/sponsorship';
import { DEFAULT_AFDIAN_SPONSORSHIP_CONFIG } from '@daoyou/game-content/sponsorship/defaults';
import { isSponsorshipOrderAccepted, parseCnyAmountToFen, resolveSponsorshipTier } from './sponsorship.js';

describe('sponsorship rules', () => {
  it('amount parsing preserves exact fen conversion', () => {
    for (const [input, expected] of [
      ['0.01', 1],
      ['38', 3_800],
      ['188.5', 18_850],
      ['188.50', 18_850],
      ['1.234', null],
      ['-1', null],
    ] as const) {
      expect(parseCnyAmountToFen(input)).toBe(expected);
    }
  });

  it('uses an allowlisted plan before the discounted paid amount', () => {
    const config = structuredClone(DEFAULT_AFDIAN_SPONSORSHIP_CONFIG);
    config.acceptingCheckout = true;
    config.tiers.night_guardian.planId = 'night-plan';
    expect(
      resolveSponsorshipTier(
        { planId: 'night-plan', totalAmountFen: 1 },
        config,
      ),
    ).toBe('night_guardian');
  });

  it('does not treat an unmapped fixed plan as a custom-amount order', () => {
    expect(
      resolveSponsorshipTier(
        { planId: 'unknown-plan', totalAmountFen: 18_800 },
        DEFAULT_AFDIAN_SPONSORSHIP_CONFIG,
      ),
    ).toBeNull();
  });

  it('accepts only orders at or after the server-managed activation time', () => {
    const config = structuredClone(DEFAULT_AFDIAN_SPONSORSHIP_CONFIG);
    config.acceptingCheckout = true;
    config.ordersAcceptedAfter = '2026-08-17T00:00:00.000Z';

    expect(
      isSponsorshipOrderAccepted(new Date('2026-08-16T23:59:59.999Z'), config),
    ).toBe(false);
    expect(
      isSponsorshipOrderAccepted(new Date('2026-08-17T00:00:00.000Z'), config),
    ).toBe(true);
    expect(isSponsorshipOrderAccepted(null, config)).toBe(false);
  });

  it('keeps persisted pre-cutoff configs backward compatible', () => {
    const legacy = structuredClone(DEFAULT_AFDIAN_SPONSORSHIP_CONFIG) as Omit<
      typeof DEFAULT_AFDIAN_SPONSORSHIP_CONFIG,
      'ordersAcceptedAfter'
    > & { ordersAcceptedAfter?: string | null };
    delete legacy.ordersAcceptedAfter;

    expect(
      AfdianSponsorshipConfigSchema.parse(legacy).ordersAcceptedAfter,
    ).toBeNull();
  });
});
