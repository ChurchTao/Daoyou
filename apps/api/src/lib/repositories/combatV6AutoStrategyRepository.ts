import {
  AutoBookV2Schema,
  freezeAutoV2,
  type AutoBookV2,
} from '@daoyou/game-domain/combat/auto';
import type { DbExecutor, DbTransaction } from '@server/lib/drizzle/db.js';
import { cultivatorAutoStrategies as table } from '@server/lib/drizzle/schema.js';
import { and, eq } from 'drizzle-orm';

export async function readAutoStrategyBook(
  cultivatorId: string,
  pathId: string,
  q: DbExecutor,
): Promise<AutoBookV2> {
  const [row] = await q
    .select({ strategy: table.strategy })
    .from(table)
    .where(and(eq(table.cultivatorId, cultivatorId), eq(table.pathId, pathId)))
    .limit(1);
  if (row?.strategy?.version === 2) return AutoBookV2Schema.parse(row.strategy);
  return {
    version: 2,
    revision: 0,
    activeSlot: null,
    slots: [null, null, null],
  };
}

export async function readBattleAutoStrategy(
  cultivatorId: string,
  pathId: string,
  q: DbExecutor,
) {
  const book = await readAutoStrategyBook(cultivatorId, pathId, q);
  return freezeAutoV2(
    pathId,
    book.activeSlot === null ? null : book.slots[book.activeSlot],
  );
}

/** Caller holds the cultivator lock, including on first insert. Keep empty books for revision checks. */
export async function writeAutoStrategyBook(
  cultivatorId: string,
  pathId: string,
  strategy: AutoBookV2,
  tx: DbTransaction,
) {
  await tx
    .insert(table)
    .values({ cultivatorId, pathId, strategy })
    .onConflictDoUpdate({
      target: [table.cultivatorId, table.pathId],
      set: { strategy, updatedAt: new Date() },
    });
}
