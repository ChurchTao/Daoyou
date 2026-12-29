import { DEFAULT_AFDIAN_SPONSORSHIP_CONFIG } from '@daoyou/game-content/sponsorship/defaults';
import { AfdianSponsorshipConfigSchema } from '@daoyou/game-domain/sponsorship';
import { describe, expect, it } from 'vitest';
import {
  applySubscriptionDays,
  replaySubscriptionGrants,
  applySubscriptionMonths,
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
  it.each([1, 4, 12])(
    'grants 31 Shanghai days per month including upgrades (%i)',
    (months) => {
      const at = new Date('2028-01-31T15:59:59Z');
      const period = applySubscriptionMonths(null, at, months);
      expect(period.startsAt).toEqual(at);
      expect(period.endsAt).toEqual(
        new Date(Date.parse('2028-01-30T16:00:00Z') + months * 31 * 86400000),
      );
    },
  );

  it('preserves existing boundaries and restarts at expiry', () => {
    const at = new Date('2026-12-20T13:00Z');
    const original = { startsAt: at, endsAt: new Date('2027-01-20T01:30Z') };
    expect(applySubscriptionMonths(original, at, 1).endsAt).toEqual(
      new Date('2027-02-20T01:30Z'),
    );
    expect(applySubscriptionMonths(original, original.endsAt, 1)).toEqual({
      startsAt: original.endsAt,
      endsAt: new Date('2027-02-19T16:00Z'),
    });
    const permanent = { startsAt: at, endsAt: null };
    expect(applySubscriptionMonths(permanent, at, 1)).toEqual(permanent);
    for (const n of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER, 4000000]) {
      expect(() => applySubscriptionMonths(null, at, n)).toThrow();
    }
  });

  it('stacks independent full periods, with a fresh start after a gap', () => {
    const first = applySubscriptionMonths(
      null,
      new Date('2026-12-20T13:00Z'),
      1,
    );
    const renewed = applySubscriptionMonths(
      first,
      new Date('2027-01-10T04:00Z'),
      4,
    );
    expect(renewed.startsAt).toEqual(first.startsAt);
    expect(renewed.endsAt).toEqual(new Date('2027-05-23T16:00Z'));
    const atMidnight = new Date('2027-06-01T16:00Z');
    expect(applySubscriptionMonths(renewed, atMidnight, 1)).toEqual({
      startsAt: atMidnight,
      endsAt: new Date('2027-07-02T16:00Z'),
    });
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

it('counts gift days from Shanghai midnight and extends a paid term in either order', () => {
  const at = new Date('2028-01-31T15:59:59Z');
  const gift = applySubscriptionDays(null, at, 1);
  expect(gift.endsAt).toEqual(new Date('2028-01-31T16:00:00Z'));
  const paid = applySubscriptionMonths(null, at, 1);
  expect(applySubscriptionDays(paid, at, 1)).toEqual(
    applySubscriptionMonths(gift, at, 1),
  );
  for (const n of [0, -1, 1.5, Infinity])
    expect(() => applySubscriptionDays(null, at, n)).toThrow();
});

it('replays paid and gifted days independently when revocation opens a gap', () => {
  const gift = { effectiveAt: new Date('2028-01-01T00:00Z'), days: 7 };
  const paid = { effectiveAt: new Date('2028-01-05T00:00Z'), days: 31 };
  const extra = { effectiveAt: new Date('2028-01-06T00:00Z'), days: 2 };
  expect(replaySubscriptionGrants(null, [gift, paid, extra])?.endsAt).toEqual(
    new Date('2028-02-09T16:00Z'),
  );
  expect(replaySubscriptionGrants(null, [paid, extra])).toEqual({
    startsAt: paid.effectiveAt,
    endsAt: new Date('2028-02-06T16:00Z'),
  });
  expect(replaySubscriptionGrants(null, [gift, extra])?.endsAt).toEqual(
    new Date('2028-01-09T16:00Z'),
  );
  const baseline = applySubscriptionMonths(null, paid.effectiveAt, 1);
  expect(replaySubscriptionGrants(baseline, [])).toEqual(baseline);
});
