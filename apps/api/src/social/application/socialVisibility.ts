import type { DbExecutor } from '@server/lib/drizzle/db.js';
import { socialBlacklist } from '@server/lib/drizzle/schema.js';
import { and, eq, inArray } from 'drizzle-orm';

/** Public posts are hidden from the accounts their author blacklisted. */
export async function hiddenAuthors(
  q: DbExecutor,
  viewerId: string,
  authorIds?: string[],
) {
  if (authorIds?.length === 0) return new Set<string>();
  const rows = await q
    .select({ id: socialBlacklist.userId })
    .from(socialBlacklist)
    .where(
      and(
        eq(socialBlacklist.blockedUserId, viewerId),
        authorIds && inArray(socialBlacklist.userId, authorIds),
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

export async function hasBlacklisted(
  q: DbExecutor,
  userId: string,
  targetId: string,
) {
  return (await hiddenAuthors(q, targetId, [userId])).size > 0;
}
