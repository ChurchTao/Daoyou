import type { DbExecutor, DbTransaction } from '@server/lib/drizzle/db.js';
import { getExecutor } from '@server/lib/drizzle/db.js';
import {
  auctionBuyOrders,
  auctionListings,
  combatReplayArchives,
  dungeonHistories,
  dungeonRuns,
  mails,
  qiLogs,
  reputationShopPurchases,
  sectShopPurchases,
  sectStipendClaims,
  sectTaskRecords,
} from '@server/lib/drizzle/schema.js';
import { getSectDateKey } from '@server/sects/organization/SectOrganizationClock.js';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  sql,
} from 'drizzle-orm';

const HISTORY_CLEANUP_BATCH_SIZE = 1000;

export type ExpiredDataCleanupCutoffs = {
  mails: Date;
  qiLogs: Date;
  dungeonHistories: Date;
  dungeonRuns: Date;
  sectStipendClaims: Date;
  auctionListings: Date;
  auctionBuyOrders: Date;
  sectTaskHistory: Date;
  combatReplayBodies: Date;
};

export type ExpiredDataCleanupResult = {
  mails: number;
  qiLogs: number;
  dungeonHistories: number;
  dungeonRuns: number;
  sectStipendClaims: number;
  auctionListings: number;
  auctionBuyOrders: number;
  sectTaskHistoryRows: number;
  sectTaskHistoryDetails: number;
  combatReplayBodies: number;
};

async function deleteExpiredRows(
  q: DbExecutor | DbTransaction,
  buildDelete: (
    q: DbExecutor | DbTransaction,
  ) => Promise<Array<{ id: unknown }>>,
): Promise<number> {
  const rows = await buildDelete(q);
  return rows.length;
}

async function pruneSectTaskHistory(q: DbExecutor, cutoff: Date) {
  const t = sectTaskRecords;
  const eligible = and(
    sql`NOT ${t.detailsExpired} AND ${t.kind} IN ('daily', 'weekly')
      AND (${t.status} = 'abandoned' OR (${t.status} = 'completed' AND ${t.claimedAt} IS NOT NULL))`,
    lt(t.updatedAt, cutoff),
    lt(t.periodKey, getSectDateKey(cutoff)),
    sql`(${t.payload}->'executorData'->>'battleSettled') IS DISTINCT FROM 'false'
      AND ((${t.payload}->'executorData'->>'activeBattleId') IS NULL
        OR (${t.payload}->'executorData'->>'battleSettled') = 'true')`,
  );
  const candidates = (status: 'abandoned' | 'completed') =>
    q
      .select({ id: t.id })
      .from(t)
      .where(
        and(
          eligible,
          eq(t.status, status),
          status === 'completed' ? lt(t.claimedAt, cutoff) : undefined,
        ),
      )
      .orderBy(asc(t.updatedAt), asc(t.id))
      .limit(HISTORY_CLEANUP_BATCH_SIZE)
      .for('update', { skipLocked: true });
  const removed = await q
    .delete(t)
    .where(inArray(t.id, candidates('abandoned')))
    .returning({ id: t.id });
  // Completed rows remain the source for lifetime counts and completion requirements.
  const compacted = await q
    .update(t)
    .set({ payload: {}, detailsExpired: true, updatedAt: t.updatedAt })
    .where(inArray(t.id, candidates('completed')))
    .returning({ id: t.id });
  return {
    sectTaskHistoryRows: removed.length,
    sectTaskHistoryDetails: compacted.length,
  };
}

async function pruneCombatReplayBodies(q: DbExecutor, cutoff: Date) {
  const a = combatReplayArchives;
  const candidates = q
    .select({ id: a.battleId })
    .from(a)
    .where(
      and(lt(a.finishedAt, cutoff), isNull(a.shareCode), isNotNull(a.replay)),
    )
    .orderBy(asc(a.finishedAt), asc(a.battleId))
    .limit(HISTORY_CLEANUP_BATCH_SIZE)
    .for('update', { skipLocked: true });
  const rows = await q
    .update(a)
    .set({ replay: null })
    .where(and(isNull(a.shareCode), inArray(a.battleId, candidates)))
    .returning({ id: a.battleId });
  return rows.length;
}

// Run outside the other retention transaction so each batch commits independently.
export async function pruneShopSales(cutoff: Date) {
  const q = getExecutor();
  async function prune(
    table: typeof reputationShopPurchases | typeof sectShopPurchases,
  ) {
    let total = 0;
    for (;;) {
      const deleted = await q
        .delete(table)
        .where(
          inArray(
            table.id,
            q
              .select({ id: table.id })
              .from(table)
              .where(lt(table.createdAt, cutoff))
              .orderBy(table.createdAt)
              .limit(2000),
          ),
        );
      const count = deleted.rowCount ?? 0;
      total += count;
      if (count < 2000) return total;
    }
  }
  let shopBuyerDays = 0;
  for (;;) {
    const batch =
      await q.execute(sql`delete from wanjiedaoyou_shop_buyer_daily_stats where ctid in
      (select ctid from wanjiedaoyou_shop_buyer_daily_stats where day <= (${cutoff.toISOString()}::timestamptz at time zone 'Asia/Shanghai')::date order by day limit 2000)`);
    shopBuyerDays += batch.rowCount ?? 0;
    if ((batch.rowCount ?? 0) < 2000) break;
  }
  return {
    shopBuyerDays,
    reputationShopPurchases: await prune(reputationShopPurchases),
    sectShopPurchases: await prune(sectShopPurchases),
  };
}

export async function pruneExpiredData(
  cutoffs: ExpiredDataCleanupCutoffs,
  q: DbExecutor | DbTransaction = getExecutor(),
): Promise<ExpiredDataCleanupResult> {
  const mailsDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(mails)
      .where(
        and(
          // Campaign mails are also delivery receipts; keep them across replays.
          isNull(mails.systemMailCampaignId),
          lt(mails.createdAt, cutoffs.mails),
          sql`(${mails.isClaimed} = true OR ${mails.attachments} IS NULL OR jsonb_typeof(${mails.attachments}) <> 'array' OR jsonb_array_length(${mails.attachments}) = 0)`,
        ),
      )
      .returning({ id: mails.id }),
  );

  const qiLogsDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(qiLogs)
      .where(lt(qiLogs.createdAt, cutoffs.qiLogs))
      .returning({ id: qiLogs.id }),
  );

  const dungeonHistoriesDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(dungeonHistories)
      .where(lt(dungeonHistories.createdAt, cutoffs.dungeonHistories))
      .returning({ id: dungeonHistories.id }),
  );

  const dungeonRunsDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(dungeonRuns)
      .where(lt(dungeonRuns.updatedAt, cutoffs.dungeonRuns))
      .returning({ id: dungeonRuns.id }),
  );

  const sectStipendClaimsDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(sectStipendClaims)
      .where(lt(sectStipendClaims.claimedAt, cutoffs.sectStipendClaims))
      .returning({ id: sectStipendClaims.id }),
  );

  const auctionListingsDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(auctionListings)
      .where(
        and(
          ne(auctionListings.status, 'active'),
          inArray(auctionListings.status, ['sold', 'expired', 'cancelled']),
          lt(auctionListings.createdAt, cutoffs.auctionListings),
        ),
      )
      .returning({ id: auctionListings.id }),
  );

  const auctionBuyOrdersDeleted = await deleteExpiredRows(q, (executor) =>
    executor
      .delete(auctionBuyOrders)
      .where(
        and(
          inArray(auctionBuyOrders.status, ['filled', 'expired', 'cancelled']),
          lt(auctionBuyOrders.createdAt, cutoffs.auctionBuyOrders),
        ),
      )
      .returning({ id: auctionBuyOrders.id }),
  );

  return {
    mails: mailsDeleted,
    qiLogs: qiLogsDeleted,
    dungeonHistories: dungeonHistoriesDeleted,
    dungeonRuns: dungeonRunsDeleted,
    sectStipendClaims: sectStipendClaimsDeleted,
    auctionListings: auctionListingsDeleted,
    auctionBuyOrders: auctionBuyOrdersDeleted,
    ...(await pruneSectTaskHistory(q, cutoffs.sectTaskHistory)),
    combatReplayBodies: await pruneCombatReplayBodies(
      q,
      cutoffs.combatReplayBodies,
    ),
  };
}
