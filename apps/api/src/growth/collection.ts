import { authUsers } from '@server/lib/auth/schema.js';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivators,
  growthDailyStats,
  playerAcquisitions,
  playerActivityDaily,
  playerMilestones,
} from '@server/lib/drizzle/schema.js';
import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';

export type Milestone =
  | 'registered'
  | 'character_created'
  | 'first_story_passage'
  | 'first_battle_started'
  | 'activated'
  | 'first_beast'
  | 'first_sect_joined'
  | 'first_residence'
  | 'first_sect_method'
  | 'first_dungeon_completed'
  | 'foundation_reached'
  | 'golden_core_reached';

// Never retain arbitrary client-supplied campaign strings in anonymous totals.
const channels = new Set([
  'direct',
  'github',
  'google',
  'baidu',
  'bing',
  'forum',
  'bilibili',
  'v2ex',
  'linuxdo',
  'qq',
  'share',
  'xiaohongshu',
]);
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
});
const daysBetween = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;
const origins: Partial<Record<Milestone, Milestone[]>> = {
  character_created: ['registered'],
  activated: ['registered', 'character_created'],
  first_sect_joined: ['activated'],
  first_residence: ['activated'],
};

type Count = { day: string; metric: string };

async function increment(tx: DbTransaction, channel: string, counts: Count[]) {
  if (!counts.length) return;
  await tx
    .insert(growthDailyStats)
    .values(counts.map((row) => ({ ...row, channel, total: 1 })))
    .onConflictDoUpdate({
      target: [
        growthDailyStats.day,
        growthDailyStats.metric,
        growthDailyStats.channel,
      ],
      set: { total: sql`${growthDailyStats.total} + 1` },
    });
}

export async function eraseGrowth(
  tx: DbTransaction,
  userId: string,
  completedAt: Date,
) {
  await tx
    .delete(playerActivityDaily)
    .where(eq(playerActivityDaily.userId, userId));
  await tx.delete(playerMilestones).where(eq(playerMilestones.userId, userId));
  try {
    await tx.transaction((inner) =>
      increment(inner, 'unknown', [
        { day: calendar.format(completedAt), metric: 'deleted' },
      ]),
    );
  } catch {
    console.warn('[growth] deletion count failed');
  }
}

type Owner = { userId: string } | { cultivatorId: string };
type Fact = { milestone?: Milestone; activity?: string; at?: Date };

/** Savepoint keeps facts atomic with the command, without poisoning its transaction on analytics errors. */
export async function collectGrowth(
  parent: DbTransaction,
  owner: Owner,
  fact: Fact,
) {
  try {
    await parent.transaction(async (tx) => {
      const at = fact.at ?? new Date();
      const day = calendar.format(at);
      const userId =
        'userId' in owner
          ? owner.userId
          : (
              await tx
                .select({ id: cultivators.userId })
                .from(cultivators)
                .where(eq(cultivators.id, owner.cultivatorId))
            )[0]?.id;
      if (!userId) return;
      const daily = playerActivityDaily;
      const milestones = playerMilestones;
      if (!fact.milestone) {
        const [alreadyActive] = await tx
          .select({ id: daily.userId })
          .from(daily)
          .where(and(eq(daily.userId, userId), eq(daily.activityDate, day)));
        if (alreadyActive) return;
      }
      // Serialize firsts across characters and prevent delayed events recreating deleted data.
      const [account] = await tx
        .select({
          source: sql<
            string | null
          >`(select ${playerAcquisitions.source} from ${playerAcquisitions}
          where ${playerAcquisitions.userId} = ${userId})`,
        })
        .from(authUsers)
        .where(eq(authUsers.id, userId))
        .for('no key update');
      if (!account) return;
      const channel = !account.source
        ? 'unknown'
        : channels.has(account.source)
          ? account.source
          : 'other';
      const rows = await tx
        .select()
        .from(milestones)
        .where(eq(milestones.userId, userId));
      const first = new Map(rows.map((row) => [row.milestone, row.achievedAt]));
      const counts: Count[] = [];
      const mark = fact.milestone;
      // Only the actual auth create hook opens a new-player cohort. Old accounts still count in DAU.
      if (
        mark &&
        (mark === 'registered' || first.has('registered')) &&
        !first.has(mark)
      ) {
        await tx
          .insert(milestones)
          .values({ userId, milestone: mark, achievedAt: at });
        counts.push({ day, metric: mark });
        first.set(mark, at);
        if (mark === 'activated')
          counts.push({ day, metric: 'week1_at_least_1' });
        for (const origin of origins[mark] ?? []) {
          const start = first.get(origin);
          const hours = mark === 'first_residence' ? 168 : 24;
          if (start && at >= start && +at - +start < hours * 3600000) {
            counts.push({
              day: calendar.format(start),
              metric: `${origin}_${mark}_${hours}h`,
            });
          }
        }
      }
      if (fact.activity) {
        const [inserted] = await tx
          .insert(daily)
          .values({
            userId,
            activityDate: day,
            firstActiveAt: at,
            firstActivityType: fact.activity,
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) {
          counts.push({ day, metric: 'active' });
          const [previous] = await tx
            .select({ day: daily.activityDate })
            .from(daily)
            .where(and(eq(daily.userId, userId), lt(daily.activityDate, day)))
            .orderBy(desc(daily.activityDate))
            .limit(1);
          // One contribution per account per rolling window, starting after the previous visit's coverage.
          const gap = previous ? daysBetween(previous.day, day) : Infinity;
          counts.push({ day, metric: `active_gap_${Math.min(30, gap)}` });
          if (previous && gap >= 8)
            counts.push({
              day,
              metric: gap >= 31 ? 'returned_30' : 'returned_7',
            });
          for (const cohort of ['registered', 'activated']) {
            const start = first.get(cohort);
            if (!start) continue;
            const origin = calendar.format(start);
            const offset = daysBetween(origin, day);
            if (cohort === 'activated' && offset > 0 && offset < 7) {
              const [week] = await tx
                .select({ days: count() })
                .from(daily)
                .where(
                  and(
                    eq(daily.userId, userId),
                    gte(daily.activityDate, origin),
                    lt(daily.activityDate, day),
                  ),
                );
              counts.push({
                day: origin,
                metric: `week1_at_least_${week.days + 1}`,
              });
            }
            if ([1, 3, 7, 14, 30].includes(offset))
              counts.push({ day: origin, metric: `${cohort}_d${offset}` });
          }
        }
      }
      await increment(tx, channel, counts);
    });
  } catch (error) {
    console.warn(
      '[growth] collection failed',
      fact.milestone ?? fact.activity,
      (error as { cause?: { code?: string } }).cause?.code ?? 'unknown',
    );
  }
}
