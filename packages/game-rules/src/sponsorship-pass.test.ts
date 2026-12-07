import { DEFAULT_AFDIAN_SPONSORSHIP_CONFIG } from '@daoyou/game-content/sponsorship/defaults';
import { AfdianSponsorshipConfigSchema } from '@daoyou/game-domain/sponsorship';
import { describe, expect, it } from 'vitest';
import {
  extendSubscriptionEnd,
  resolveSubscriptionTermEnd,
  selectActiveSubscriptionPlan,
  type SubscriptionPlanFact,
  type SubscriptionTermFact,
} from './sponsorship-pass.js';

const low: SubscriptionPlanFact = {
  id: 'low',
  name: '微光',
  enabled: true,
  dailyRewardCount: 1,
};
const high: SubscriptionPlanFact = {
  id: 'high',
  name: '长生',
  enabled: true,
  dailyRewardCount: 2,
};

function term(
  planId: string,
  level: number,
  startsAt: string,
  endsAt: string | null,
): SubscriptionTermFact {
  return {
    id: planId,
    planId,
    level,
    startsAt: new Date(startsAt),
    endsAt: endsAt ? new Date(endsAt) : null,
  };
}

describe('subscription pass rules', () => {
  it('does not extend a provisional subscription again for retries or older orders', () => {
    const anchor = new Date('2026-10-12T04:00:00Z');
    const endsAt = extendSubscriptionEnd(anchor, 1);
    const existing = { endsAt, latestOrderAt: anchor };
    for (const at of [anchor, new Date('2026-10-01T04:00:00Z')]) {
      expect(
        resolveSubscriptionTermEnd({
          sponsorPlan: null,
          month: 1,
          anchor: at,
          existing,
        }),
      ).toEqual({ endsAt, provisional: true });
    }
    expect(
      resolveSubscriptionTermEnd({
        sponsorPlan: null,
        month: 1,
        anchor: new Date('2026-10-15T04:00:00Z'),
        existing,
      })?.endsAt,
    ).toEqual(extendSubscriptionEnd(endsAt, 1));
    expect(
      resolveSubscriptionTermEnd({
        sponsorPlan: null,
        month: null,
        anchor,
        existing: null,
      }),
    ).toBeNull();
  });

  it('uses the provider expiry even when it shortens an existing term', () => {
    const anchor = new Date('2026-10-12T04:00:00Z');
    expect(
      resolveSubscriptionTermEnd({
        sponsorPlan: { permanent: false, expireTime: anchor },
        month: 1,
        anchor,
        existing: {
          endsAt: extendSubscriptionEnd(anchor, 1),
          latestOrderAt: anchor,
        },
      }),
    ).toEqual({ endsAt: anchor, provisional: false });
    expect(
      resolveSubscriptionTermEnd({
        sponsorPlan: { permanent: true, expireTime: null },
        month: 1,
        anchor,
        existing: null,
      }),
    ).toEqual({ endsAt: null, provisional: false });
  });

  it('rejects duplicate levels and afdian plan ids', () => {
    const config = structuredClone(DEFAULT_AFDIAN_SPONSORSHIP_CONFIG);
    config.subscriptionPlans = [
      {
        id: 'alpha',
        level: 1,
        name: '甲',
        afdianPlanId: 'same',
        enabled: true,
        dailyRewards: [],
      },
      {
        id: 'beta',
        level: 1,
        name: '乙',
        afdianPlanId: 'same',
        enabled: true,
        dailyRewards: [],
      },
    ];
    expect(AfdianSponsorshipConfigSchema.safeParse(config).success).toBe(false);
  });

  it('extends by Shanghai calendar months and clamps short months', () => {
    expect(
      extendSubscriptionEnd(
        new Date('2026-01-31T02:00:00.000Z'),
        1,
      ).toISOString(),
    ).toBe('2026-02-27T16:00:00.000Z');
    expect(
      extendSubscriptionEnd(
        new Date('2024-01-31T02:00:00.000Z'),
        1,
      ).toISOString(),
    ).toBe('2024-02-28T16:00:00.000Z');
    expect(
      extendSubscriptionEnd(
        new Date('2026-02-28T16:00:00.000Z'),
        1,
      ).toISOString(),
    ).toBe('2026-03-31T16:00:00.000Z');
  });

  it('pays the highest active level and returns to the lower one the next day', () => {
    const plans = [low, high];
    const terms = [
      term('low', 1, '2026-10-01T16:00:00.000Z', '2026-11-01T16:00:00.000Z'),
      term('high', 4, '2026-10-10T16:00:00.000Z', '2026-10-20T16:00:00.000Z'),
    ];
    expect(
      selectActiveSubscriptionPlan(
        terms,
        plans,
        new Date('2026-10-12T04:00:00.000Z'),
        { requireRewards: true },
      )?.planId,
    ).toBe('high');
    expect(
      selectActiveSubscriptionPlan(
        terms,
        plans,
        new Date('2026-10-20T16:00:00.000Z'),
        { requireRewards: true },
      )?.planId,
    ).toBe('low');
    expect(
      selectActiveSubscriptionPlan(
        terms,
        plans,
        new Date('2026-11-01T16:00:00.000Z'),
      ),
    ).toBeNull();
  });
});
