import { z } from 'zod';

export const GrowthQuerySchema = z.strictObject({
  days: z.enum(['7', '30', '90']).default('30'),
});
export type GrowthQuery = z.infer<typeof GrowthQuerySchema>;
export const offsets = [1, 3, 7, 14, 30] as const;
export type GrowthRow = {
  day: string;
  metric: string;
  channel: string;
  total: number;
};
export const shareCampaigns = [
  {
    template: 'cultivator_portrait_v1',
    campaign: 'cultivator',
    content: 'portrait_v1',
  },
  { template: 'beast_aptitude_v1', campaign: 'beast', content: 'aptitude_v1' },
  { template: 'generic', campaign: 'generic', content: 'local_v1' },
] as const;
export type ShareTemplate =
  (typeof shareCampaigns)[number]['template'] | 'other';
export type GrowthTiming = {
  milestone: string;
  samples: number;
  median: number;
  p90: number;
};
export type GrowthRatio = { hits: number; base: number };
export type GrowthSnapshot = ReturnType<typeof growthReport> & {
  timings: GrowthTiming[];
  online: number | null;
  generatedAt: string;
};
export function shiftDate(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

// Reduce anonymous counters only. A missing day has no heartbeat in V1.0, so cannot certify a zero.
export function growthReport(
  rows: GrowthRow[],
  today: string,
  days: number,
  firstDay: string | null,
  shareRows: GrowthRow[] = [],
) {
  const from = shiftDate(today, 1 - days);
  const dates = Array.from({ length: days }, (_, i) => shiftDate(from, i));
  const byDate = new Map<string, GrowthRow[]>();
  for (const row of rows) {
    const bucket = byDate.get(row.day) ?? [];
    bucket.push(row);
    byDate.set(row.day, bucket);
  }
  const sum = (list: GrowthRow[], key: string) =>
    list.reduce((n, r) => n + (r.metric === key ? r.total : 0), 0);
  const covered = (day: string) =>
    !!firstDay && day > firstDay && byDate.has(day);
  function complete(day: string, offset: number) {
    if (shiftDate(day, offset) >= today) return false;
    for (let i = 0; i <= offset; i++)
      if (!covered(shiftDate(day, i))) return false;
    return true;
  }
  function rolling(size: number) {
    let n = 0;
    for (let i = 0; i < size; i++) {
      const day = shiftDate(today, 1 - size + i);
      if (!covered(day)) return null;
      for (const r of byDate.get(day) ?? []) {
        if (
          r.metric.startsWith('active_gap_') &&
          Number(r.metric.slice(11)) > i
        )
          n += r.total;
      }
    }
    return n;
  }
  const counts = (list: GrowthRow[]) => ({
    registered: sum(list, 'registered'),
    created: sum(list, 'character_created'),
    activated: sum(list, 'activated'),
    active: sum(list, 'active'),
    returned: sum(list, 'returned_7') + sum(list, 'returned_30'),
    deleted: sum(list, 'deleted'),
  });
  const daily = dates.map((day) => ({
    day,
    values: byDate.has(day) ? counts(byDate.get(day)!) : null,
  }));
  const period = rows.filter((r) => r.day >= from && r.day <= today);
  function ratio(
    list: GrowthRow[],
    origin: string,
    metric: string,
    offset: number,
  ): GrowthRatio | null {
    const eligible = list.filter(
      (r) =>
        (r.metric === origin || r.metric === metric) && complete(r.day, offset),
    );
    const base = sum(eligible, origin);
    return base ? { base, hits: sum(eligible, metric) } : null;
  }
  const activation = (list: GrowthRow[]) =>
    ratio(list, 'registered', 'registered_activated_24h', 1);
  const retention = (list: GrowthRow[], origin: string) =>
    offsets.map((n) => ratio(list, origin, `${origin}_d${n}`, n));
  function cohort(start: string, end: string) {
    const list = rows.filter((r) => r.day >= start && r.day <= end);
    const calendarComplete = complete(
      start,
      (Date.parse(end) - Date.parse(start)) / 86400000,
    );
    function read(origin: string) {
      const base = sum(list, origin);
      const values = offsets.map((n) =>
        calendarComplete && complete(end, n) && base
          ? sum(list, `${origin}_d${n}`)
          : null,
      );
      return { base, values };
    }
    return {
      start,
      end,
      registered: read('registered'),
      activated: read('activated'),
    };
  }
  const monday = (day: string) =>
    shiftDate(day, -((new Date(day).getUTCDay() + 6) % 7));
  // Even a seven-day chart needs two previous, fully observed activation weeks.
  const latestMonday = shiftDate(monday(today), -14);
  const featuredWeeks = [latestMonday, shiftDate(latestMonday, -7)].map(
    (start) => cohort(start, shiftDate(start, 6)),
  );
  const weekly = dates
    .filter((d) => monday(d) === d && shiftDate(d, 6) < today)
    .map((d) => cohort(d, shiftDate(d, 6)))
    .reverse();
  const channels = Array.from(new Set(period.map((r) => r.channel)))
    .map((channel) => {
      const list = period.filter((r) => r.channel === channel);
      return {
        channel,
        ...counts(list),
        activation: activation(list),
        retention: retention(list, 'activated'),
      };
    })
    .filter((c) => c.registered || c.activated || c.created)
    .sort(
      (a, b) =>
        b.activated - a.activated ||
        b.registered - a.registered ||
        a.channel.localeCompare(b.channel),
    );
  // Keep reconstructed template counts separate from historical anonymous totals.
  const shares = [
    ...shareCampaigns.map((c) => c.template),
    'other' as const,
  ].map((template) => {
    const list = shareRows.filter(
      (r) => r.day >= from && r.day <= today && r.channel === template,
    );
    return {
      template,
      published: sum(list, 'published'),
      registered: sum(list, 'registered'),
      activated: sum(list, 'activated'),
      activation: activation(list),
      d7: ratio(list, 'activated', 'activated_d7', 7),
    };
  });
  const firstWeek = period.filter(
    (r) => r.metric.startsWith('week1_at_least_') && complete(r.day, 6),
  );
  const distribution = Array.from(
    { length: 7 },
    (_, i) =>
      sum(firstWeek, `week1_at_least_${i + 1}`) -
      sum(firstWeek, `week1_at_least_${i + 2}`),
  );
  const milestones = [
    'registered',
    'character_created',
    'first_story_passage',
    'first_battle_started',
    'activated',
    'first_beast',
    'first_sect_joined',
    'first_residence',
    'first_sect_method',
    'first_dungeon_completed',
    'foundation_reached',
    'golden_core_reached',
  ].map((metric) => ({ metric, total: sum(period, metric) }));
  const conversions = [
    ratio(period, 'registered', 'registered_character_created_24h', 1),
    activation(period),
    ratio(period, 'character_created', 'character_created_activated_24h', 1),
    ratio(period, 'activated', 'activated_first_sect_joined_24h', 1),
    ratio(period, 'activated', 'activated_first_residence_168h', 7),
  ];
  return {
    firstDay,
    from,
    today,
    daily,
    featuredWeeks,
    weekly,
    byDay: dates
      .filter((d) => byDate.has(d))
      .map((d) => cohort(d, d))
      .reverse(),
    channels,
    shares,
    distribution,
    milestones,
    conversions,
    wau: rolling(7),
    mau: rolling(30),
    retention: {
      registered: retention(period, 'registered'),
      activated: retention(period, 'activated'),
    },
  };
}
