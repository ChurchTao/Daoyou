import { db, type DbExecutor } from '@server/lib/drizzle/db.js';
import { dungeonRuns } from '@server/lib/drizzle/schema.js';
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';

const unfinished = sql`${dungeonRuns.status} <> 'FINISHED'`;

export async function hasActiveDungeon(owner: string, q: DbExecutor) {
  const rows = await q
    .select({ id: dungeonRuns.id })
    .from(dungeonRuns)
    .where(and(eq(dungeonRuns.cultivatorId, owner), unfinished))
    .limit(1);
  return rows.length > 0;
}

/** 已开战或正在结算。探索、休整和待迎战只保留进度，不构成战斗占用。 */
export async function readDungeonBattleOccupancy(
  owner: string,
  q: DbExecutor = db,
) {
  const [run] = await q
    .select({ status: dungeonRuns.status })
    .from(dungeonRuns)
    .where(
      and(
        eq(dungeonRuns.cultivatorId, owner),
        unfinished,
        or(
          isNotNull(dungeonRuns.activeBattleId),
          inArray(dungeonRuns.status, ['IN_BATTLE', 'SETTLING']),
        ),
      ),
    )
    .limit(1);
  return run ?? null;
}

export async function hasDungeonBattle(owner: string, q: DbExecutor = db) {
  return (await readDungeonBattleOccupancy(owner, q)) !== null;
}
