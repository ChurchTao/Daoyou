import type { DbTransaction } from '@server/lib/drizzle/db.js';
import { mentorshipRelations } from '@server/lib/drizzle/schema.js';
import { enqueueSocialNotification } from '@server/social/social-notifications.js';
import { and, eq, or, sql } from 'drizzle-orm';

// Hold the departing account's social lock. The character snapshot can be stale.
export async function endAccountMentorships(tx: DbTransaction, userId: string) {
  const ended = await tx
    .update(mentorshipRelations)
    .set({
      status: 'dissolved',
      endReason: 'account-deleted',
      endedAt: new Date(),
      revision: sql`${mentorshipRelations.revision} + 1`,
    })
    .where(
      and(
        eq(mentorshipRelations.status, 'active'),
        or(
          eq(mentorshipRelations.mentorUserId, userId),
          eq(mentorshipRelations.discipleUserId, userId),
        ),
      ),
    )
    .returning();
  for (const relation of ended) {
    const mentorLeft = relation.mentorUserId === userId;
    await enqueueSocialNotification(
      tx,
      mentorLeft ? relation.discipleUserId : relation.mentorUserId,
      {
        kind: 'mentorship',
        cultivatorId: mentorLeft
          ? relation.discipleCultivatorId
          : relation.mentorCultivatorId,
      },
    );
  }
}
