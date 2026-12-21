import {
  growthReport,
  shareCampaigns,
  shiftDate,
  type GrowthQuery,
  type GrowthRow,
  type GrowthSnapshot,
  type ShareTemplate,
} from '@daoyou/contracts/admin/growth';
import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { DbClient, DbTransaction } from '@server/lib/drizzle/db.js';
import {
  playerAcquisitions as acquisition,
  playerActivityDaily as daily,
  playerMilestones as marks,
  shareSnapshots as posts,
  growthDailyStats as stats,
} from '@server/lib/drizzle/schema.js';
import { PresenceService } from '@server/presence/presence.service.js';
import { and, between, eq, gte, inArray, lt, min, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

async function sharingRows(
  tx: DbTransaction,
  from: string,
  today: string,
): Promise<GrowthRow[]> {
  const start = new Date(`${from}T00:00:00+08:00`);
  const end = new Date(`${shiftDate(today, 1)}T00:00:00+08:00`);
  const activated = alias(marks, 'activation');
  const day = sql<string>`(${marks.achievedAt} at time zone 'Asia/Shanghai')::date`;
  const cases = shareCampaigns.map(
    (c) =>
      sql`when ${acquisition.campaign}=${c.campaign} and ${acquisition.content}=${c.content} then ${c.template}::text`,
  );
  const template = sql<ShareTemplate>`case when ${acquisition.medium}='qr' then case ${sql.join(cases, sql` `)} else 'other' end else 'other' end`;
  // One mark per account and milestone, one active row per account and Beijing day.
  const cohorts = await tx
    .select({
      day: sql<string>`${day}::text`,
      channel: template,
      metric: marks.milestone,
      total: sql<number>`count(*)::int`,
      hits: sql<number>`count(*) filter (where
      (${marks.milestone}='registered' and ${activated.achievedAt}>=${marks.achievedAt} and ${activated.achievedAt}<${marks.achievedAt}+interval '24 hours')
      or (${marks.milestone}='activated' and ${daily.userId} is not null))::int`,
    })
    .from(marks)
    .innerJoin(
      acquisition,
      and(
        eq(acquisition.userId, marks.userId),
        eq(acquisition.source, 'share'),
      ),
    )
    .leftJoin(
      activated,
      and(
        eq(activated.userId, marks.userId),
        eq(activated.milestone, 'activated'),
      ),
    )
    .leftJoin(
      daily,
      and(
        eq(daily.userId, marks.userId),
        eq(marks.milestone, 'activated'),
        sql`${daily.activityDate}=${day}+7`,
      ),
    )
    .where(
      and(
        inArray(marks.milestone, ['registered', 'activated']),
        gte(marks.achievedAt, start),
        lt(marks.achievedAt, end),
      ),
    )
    .groupBy(sql`1,2,3`);
  const published = await tx
    .select({
      channel: posts.template,
      total: sql<number>`count(*)::int`,
      day: sql<string>`(${posts.publishedAt} at time zone 'Asia/Shanghai')::date::text`,
    })
    .from(posts)
    .where(and(gte(posts.publishedAt, start), lt(posts.publishedAt, end)))
    .groupBy(sql`1,3`);
  return [
    ...published.map((r) => ({ ...r, metric: 'published' })),
    ...cohorts.flatMap(({ hits, ...row }) => [
      row,
      {
        ...row,
        metric:
          row.metric === 'registered'
            ? 'registered_activated_24h'
            : 'activated_d7',
        total: hits,
      },
    ]),
  ];
}

@Injectable()
export class GrowthService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: DbClient,
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  async read(query: GrowthQuery): Promise<GrowthSnapshot> {
    const days = Number(query.days);
    const now = new Date();
    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai',
    }).format(now);
    const from = shiftDate(today, 1 - days);
    const [snapshot, online] = await Promise.all([
      this.db.transaction(
        async (tx) => {
          const [{ firstDay }] = await tx
            .select({ firstDay: min(stats.day) })
            .from(stats);
          const rows = await tx
            .select()
            .from(stats)
            .where(
              between(
                stats.day,
                shiftDate(today, 1 - Math.max(30, days)),
                today,
              ),
            );
          // Personal timestamps never leave PostgreSQL. Only completed journeys with both marks contribute.
          const registration = alias(marks, 'registration');
          const elapsed = sql`extract(epoch from (${marks.achievedAt} - ${registration.achievedAt}))`;
          const timings = await tx
            .select({
              milestone: marks.milestone,
              samples: sql<number>`count(*)::int`,
              median: sql<number>`percentile_cont(0.5) within group (order by ${elapsed})`,
              p90: sql<number>`percentile_cont(0.9) within group (order by ${elapsed})`,
            })
            .from(marks)
            .innerJoin(
              registration,
              and(
                eq(marks.userId, registration.userId),
                eq(registration.milestone, 'registered'),
              ),
            )
            .where(
              and(
                gte(marks.achievedAt, new Date(`${from}T00:00:00+08:00`)),
                lt(
                  marks.achievedAt,
                  new Date(`${shiftDate(today, 1)}T00:00:00+08:00`),
                ),
                gte(marks.achievedAt, registration.achievedAt),
              ),
            )
            .groupBy(marks.milestone);
          return {
            rows,
            firstDay,
            timings,
            shares: await sharingRows(tx, from, today),
          };
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      ),
      this.presence
        .getSnapshot()
        .then((s) => s.currentOnline)
        .catch(() => null),
    ]);
    return {
      ...growthReport(
        snapshot.rows,
        today,
        days,
        snapshot.firstDay,
        snapshot.shares,
      ),
      timings: snapshot.timings,
      online,
      generatedAt: now.toISOString(),
    };
  }
}
