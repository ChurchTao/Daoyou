import {
  growthReport,
  shiftDate,
  type GrowthQuery,
  type GrowthSnapshot,
} from '@daoyou/contracts/admin/growth';
import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { DbClient } from '@server/lib/drizzle/db.js';
import {
  playerMilestones as marks,
  growthDailyStats as stats,
} from '@server/lib/drizzle/schema.js';
import { PresenceService } from '@server/presence/presence.service.js';
import { and, between, eq, gte, lt, min, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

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
          return { rows, firstDay, timings };
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      ),
      this.presence
        .getSnapshot()
        .then((s) => s.currentOnline)
        .catch(() => null),
    ]);
    return {
      ...growthReport(snapshot.rows, today, days, snapshot.firstDay),
      timings: snapshot.timings,
      online,
      generatedAt: now.toISOString(),
    };
  }
}
