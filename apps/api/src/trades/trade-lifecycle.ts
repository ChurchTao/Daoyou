import type { DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivators,
  friendTradeSeats as seats,
  friendTrades as trades,
} from '@server/lib/drizzle/schema.js';
import { enqueueSocialNotification } from '@server/social/social-notifications.js';
import { and, eq, inArray, lte, or, sql, type SQL } from 'drizzle-orm';

async function closeTrades(
  tx: DbTransaction,
  condition: SQL,
  status: 'cancelled' | 'expired',
) {
  const rows = await tx
    .update(trades)
    .set({ status, revision: sql`${trades.revision} + 1` })
    .where(and(inArray(trades.status, ['open', 'invited']), condition))
    .returning({
      id: trades.id,
      sender: trades.senderId,
      recipient: trades.recipientId,
      revision: trades.revision,
    });
  if (!rows.length) return 0;
  await tx.delete(seats).where(
    inArray(
      seats.tradeId,
      rows.map((row) => row.id),
    ),
  );
  const actors = await tx
    .select({ id: cultivators.id, userId: cultivators.userId })
    .from(cultivators)
    .where(
      inArray(
        cultivators.id,
        rows.flatMap((r) => [r.sender, r.recipient]),
      ),
    );
  for (const row of rows) {
    for (const actor of actors.filter(
      (p) => p.id === row.sender || p.id === row.recipient,
    ))
      await enqueueSocialNotification(tx, actor.userId, {
        kind: 'trade',
        cultivatorId: actor.id,
        tradeId: row.id,
        sequence: row.revision,
      });
  }
  return rows.length;
}
export async function expireFriendTrades(
  tx: DbTransaction,
  members?: string[],
) {
  const deadline = new Date();
  const due = tx
    .select({ id: trades.id })
    .from(trades)
    .where(
      and(
        members
          ? eq(trades.status, 'open')
          : inArray(trades.status, ['invited', 'open']),
        lte(trades.expiresAt, deadline),
        members
          ? or(
              inArray(trades.senderId, members),
              inArray(trades.recipientId, members),
            )
          : undefined,
      ),
    )
    .orderBy(trades.expiresAt, trades.id);
  return closeTrades(
    tx,
    and(
      inArray(trades.id, members ? due : due.limit(100)),
      lte(trades.expiresAt, deadline),
    )!,
    'expired',
  );
}
export async function cancelCharacterTrades(
  tx: DbTransaction,
  owners: string | string[],
  peers?: string | string[],
) {
  const ownerIds = typeof owners === 'string' ? [owners] : owners;
  const peerIds = typeof peers === 'string' ? [peers] : peers;
  return closeTrades(
    tx,
    (peerIds
      ? or(
          and(
            inArray(trades.senderId, ownerIds),
            inArray(trades.recipientId, peerIds),
          ),
          and(
            inArray(trades.recipientId, ownerIds),
            inArray(trades.senderId, peerIds),
          ),
        )
      : or(
          inArray(trades.senderId, ownerIds),
          inArray(trades.recipientId, ownerIds),
        ))!,
    'cancelled',
  );
}
