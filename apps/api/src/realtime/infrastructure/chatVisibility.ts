import type { RealtimeServerEvent } from '@daoyou/contracts/realtime';
import type { DbExecutor } from '@server/lib/drizzle/db.js';
import {
  chatMessages,
  chatRedPackets,
  socialBlacklist,
} from '@server/lib/drizzle/schema.js';
import { eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';

export type ChatEvent = Extract<
  RealtimeServerEvent,
  { type: 'world-chat.message' | 'world-chat.red-packet' }
>;

async function readAudience(q: DbExecutor, event: ChatEvent) {
  const excluded = new Set<string>();
  const hideReply = new Set<string>();
  if (event.type === 'world-chat.red-packet') {
    const rows = await q
      .select({ id: socialBlacklist.blockedUserId })
      .from(chatRedPackets)
      .innerJoin(
        socialBlacklist,
        eq(socialBlacklist.userId, chatRedPackets.senderUserId),
      )
      .where(eq(chatRedPackets.id, event.payload.packet.id));
    for (const row of rows) excluded.add(row.id);
  } else {
    const { senderUserId, reply } = event.payload;
    // System messages use non-UUID sender IDs.
    if (!z.uuid().safeParse(senderUserId).success)
      return { excluded, hideReply };
    const rows = await q
      .select({
        author: socialBlacklist.userId,
        viewer: socialBlacklist.blockedUserId,
      })
      .from(socialBlacklist)
      .where(
        or(
          eq(socialBlacklist.userId, senderUserId),
          reply
            ? inArray(
                sql`${socialBlacklist.userId}::text`,
                q
                  .select({ id: chatMessages.senderUserId })
                  .from(chatMessages)
                  .where(eq(chatMessages.id, reply.messageId)),
              )
            : undefined,
        ),
      );
    for (const row of rows)
      (row.author === senderUserId ? excluded : hideReply).add(row.viewer);
  }
  return { excluded, hideReply };
}

// All sockets on this instance share one lookup per broadcast. Never cache
// across sends: a block or unblock may have committed in the meantime.
const pending = new Map<string, ReturnType<typeof readAudience>>();
export async function visibleChatEvent(
  q: DbExecutor,
  viewerId: string,
  event: ChatEvent,
): Promise<ChatEvent | null> {
  const key =
    event.type === 'world-chat.message'
      ? `message:${event.payload.id}`
      : `packet:${event.payload.packet.id}:${event.payload.packet.revision}`;
  let lookup = pending.get(key);
  if (!lookup) {
    lookup = readAudience(q, event).finally(() => pending.delete(key));
    pending.set(key, lookup);
  }
  const { excluded, hideReply } = await lookup;
  if (excluded.has(viewerId)) return null;
  if (event.type === 'world-chat.message' && hideReply.has(viewerId))
    return { ...event, payload: { ...event.payload, reply: null } };
  return event;
}
