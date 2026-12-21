import { endAccountMentorships } from '@server/mentorship/application/endAccountMentorships.js';
import { lockSocialAccounts } from '@server/social/application/SocialTransaction.js';
import { eraseGrowth } from '@server/growth/collection.js';
import { db } from '@server/lib/drizzle/db.js';
import {
  accountDeletionRecords,
  playerAcquisitions,
  cultivators,
} from '@server/lib/drizzle/schema.js';
import { and, eq } from 'drizzle-orm';

export async function recordPendingAccountDeletion(
  userId: string,
): Promise<void> {
  const requestedAt = new Date();

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: cultivators.id })
      .from(cultivators)
      .where(eq(cultivators.userId, userId));
    const cultivatorIds = rows.map((row) => row.id);

    await tx
      .insert(accountDeletionRecords)
      .values({
        userId,
        cultivatorIds,
        status: 'pending',
        requestedAt,
        completedAt: null,
      })
      .onConflictDoUpdate({
        target: accountDeletionRecords.userId,
        set: {
          cultivatorIds,
          status: 'pending',
          requestedAt,
          completedAt: null,
          socialCleanupStatus: 'pending',
          socialCleanupAttempts: 0,
          socialCleanupError: null,
          socialCleanupCompletedAt: null,
        },
      });
  });
}

export async function markAccountDeletionCompleted(
  userId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockSocialAccounts(tx, [userId]);
    await endAccountMentorships(tx, userId);
    const completedAt = new Date();
    const [completed] = await tx.update(accountDeletionRecords)
      .set({ status: 'completed', completedAt })
      .where(and(eq(accountDeletionRecords.userId, userId), eq(accountDeletionRecords.status, 'pending')))
      .returning({ id: accountDeletionRecords.id });
    await tx.delete(playerAcquisitions).where(eq(playerAcquisitions.userId, userId));
    if (completed) await eraseGrowth(tx, userId, completedAt);
  });
}
