import type {
  WorldChatMessageDTO,
  WorldChatMessageType,
  WorldChatPagination,
  WorldChatPayload,
  WorldChatReply,
} from '@daoyou/contracts/world-chat';
import {
  db,
  type DbExecutor,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  chatMessages,
  chatRedPackets,
  chatSequence,
  cultivators,
} from '@server/lib/drizzle/schema.js';
import { encodeNatsSubjectToken } from '@server/realtime/infrastructure/natsCorePubSub.js';
import { hiddenAuthors } from '@server/social/application/socialVisibility.js';
import { ChatError } from '@server/social/application/chatError.js';
import { publicCultivatorPortrait } from '@server/cultivator/facts.js';
import { and, asc, desc, eq, gt, gte, inArray, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createTransactionalMessage } from './transactionalMessageRepository.js';
import { assertWorldChatCanSend } from '@server/lib/redis/worldChatModeration.js';
import {
  CHAT_RETENTION_DAYS,
  readWorldClearSequence,
} from '@server/lib/redis/worldChatClear.js';

export type ChatScope = {
  channel: 'world' | 'system' | 'sect' | 'all';
  sectId?: string | null;
};
type MessageRow = typeof chatMessages.$inferSelect;
type ChatSender = Pick<
  typeof cultivators.$inferSelect,
  'title' | 'gender' | 'avatarId' | 'status'
>;

export function chatScopePredicate(scope: ChatScope) {
  return scope.channel === 'all'
    ? inArray(chatMessages.channel, ['world', 'system'])
    : and(
        eq(chatMessages.channel, scope.channel),
        scope.channel === 'sect'
          ? eq(chatMessages.sectId, scope.sectId!)
          : undefined,
      );
}

function isModerationMessage(type: WorldChatMessageType) {
  return type === 'world_clear' || type === 'system_notice';
}

function cutoff() {
  return new Date(Date.now() - CHAT_RETENTION_DAYS * 86_400_000);
}

async function readChatSenders(ids: (string | null)[], q: DbExecutor) {
  const senderIds = [...new Set(ids.filter((id) => id !== null))];
  const senders = senderIds.length
    ? await q
        .select({
          id: cultivators.id,
          title: cultivators.title,
          gender: cultivators.gender,
          avatarId: cultivators.avatarId,
          status: cultivators.status,
        })
        .from(cultivators)
        .where(inArray(cultivators.id, senderIds))
    : [];
  return new Map(senders.map((sender) => [sender.id, sender]));
}

function messageFromRow(
  row: MessageRow,
  sender?: ChatSender,
): WorldChatMessageDTO {
  return {
    id: row.id,
    sequence: row.sequence,
    channel: row.channel,
    sectId: row.sectId,
    senderUserId: isModerationMessage(row.messageType)
      ? 'system'
      : row.senderUserId,
    senderCultivatorId: row.senderCultivatorId,
    senderName: row.senderName,
    senderTitle: sender?.title ?? null,
    senderPortrait: publicCultivatorPortrait(sender),
    senderRealm: row.senderRealm,
    senderRealmStage: row.senderRealmStage,
    messageType: row.messageType,
    textContent: row.textContent,
    payload: row.payload,
    reply: row.reply,
    clientMessageId: row.clientMessageId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

async function toChatMessage(row: MessageRow, q: DbExecutor) {
  const senders = await readChatSenders([row.senderCultivatorId], q);
  return messageFromRow(row, senders.get(row.senderCultivatorId ?? ''));
}

export async function findChatMessage(id: string, q: DbExecutor = db) {
  const [row] = await q
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.id, id))
    .limit(1);
  return row;
}

export async function findChatMessageRequest(
  userId: string,
  clientMessageId: string | undefined,
  fingerprint: string,
  q: DbExecutor = db,
) {
  if (!clientMessageId) return undefined;
  const [row] = await q
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.senderUserId, userId),
        eq(chatMessages.clientMessageId, clientMessageId),
      ),
    )
    .limit(1);
  if (row && row.requestFingerprint !== fingerprint)
    throw new ChatError('同一发送标识不能用于不同消息', 409);
  if (!row) return undefined;
  if (row.reply) {
    const [message] = await hydrateMessages(
      [row],
      q,
      row.channel === 'world' ? await readWorldClearSequence() : 0,
      await hiddenAuthors(q, userId),
    );
    return message;
  }
  return toChatMessage(row, q);
}

function replySummary(message: MessageRow): string {
  if (message.messageType === 'red_packet') return '灵石红包';
  if (message.textContent)
    return Array.from(message.textContent).slice(0, 80).join('');
  if (message.messageType === 'item_showcase') return '物品展示';
  if (message.messageType === 'beast_showcase') return '灵兽展示';
  if (message.messageType === 'combat_v6_replay') return '战绩回放';
  if (message.messageType === 'hunt_recruit' || message.messageType === 'party_recruit')
    return '组队招募';
  return '传音';
}

async function createReply(
  id: string | undefined,
  scope: ChatScope,
  viewerId: string,
  tx: DbTransaction,
): Promise<WorldChatReply | null> {
  if (!id) return null;
  const worldClearSequence =
    scope.channel === 'world' ? await readWorldClearSequence() : 0;
  const [target] = await tx
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.id, id),
        chatScopePredicate(scope),
        gte(chatMessages.sequence, worldClearSequence),
        eq(chatMessages.status, 'active'),
        gt(chatMessages.createdAt, cutoff()),
      ),
    )
    .limit(1);
  if (
    !target ||
    target.channel === 'system' ||
    isModerationMessage(target.messageType) ||
    (await hiddenAuthors(tx, viewerId)).has(target.senderUserId)
  )
    throw new ChatError('原消息已过期或无权回复', 404);
  return {
    messageId: target.id,
    sequence: target.sequence,
    senderName: target.senderName,
    messageType: target.messageType,
    summary: replySummary(target),
    availability: 'available',
  };
}

export function chatSubject(
  channel: 'world' | 'system' | 'sect',
  sectId: string | null,
) {
  return channel === 'sect'
    ? `daoyou.realtime.sect-chat.${encodeNatsSubjectToken(sectId!)}`
    : 'daoyou.realtime.world-chat';
}

export async function queueChatNotification(
  tx: DbTransaction,
  input: { destination: string; payload: unknown; deduplicationKey: string },
) {
  return createTransactionalMessage(
    { messageKey: 'chat.notification', ...input },
    tx,
  );
}

export type CreateChatMessageInput = {
  id?: string;
  createdAt?: string;
  senderUserId: string;
  senderCultivatorId: string | null;
  senderName: string;
  senderRealm: string;
  senderRealmStage: string;
  channel: 'world' | 'system' | 'sect';
  sectId: string | null;
  messageType: WorldChatMessageType;
  textContent?: string;
  payload: WorldChatPayload;
  clientMessageId?: string;
  requestFingerprint?: string;
  replyToMessageId?: string;
};

export async function insertChatMessage(
  input: CreateChatMessageInput,
  tx: DbTransaction,
  notify = true,
) {
  await tx
    .insert(chatSequence)
    .values({ key: 'global', value: 0 })
    .onConflictDoNothing();
  const [counter] = await tx
    .update(chatSequence)
    .set({ value: sql`${chatSequence.value} + 1` })
    .where(eq(chatSequence.key, 'global'))
    .returning({ value: chatSequence.value });
  const existing =
    input.clientMessageId && input.requestFingerprint
      ? await findChatMessageRequest(
          input.senderUserId,
          input.clientMessageId,
          input.requestFingerprint,
          tx,
        )
      : undefined;
  if (existing) return { message: existing, outboxId: undefined };
  if (input.id) {
    const duplicate = await findChatMessage(input.id, tx);
    if (duplicate)
      return { message: await toChatMessage(duplicate, tx), outboxId: undefined };
  }
  const reply = await createReply(
    input.replyToMessageId,
    { channel: input.channel, sectId: input.sectId },
    input.senderUserId,
    tx,
  );
  if (input.channel === 'world' && !isModerationMessage(input.messageType))
    await assertWorldChatCanSend(input.senderUserId);
  const [row] = await tx
    .insert(chatMessages)
    .values({
      id: input.id ?? randomUUID(),
      sequence: counter!.value,
      channel: input.channel,
      sectId: input.sectId,
      senderUserId: input.senderUserId,
      senderCultivatorId: input.senderCultivatorId,
      senderName: input.senderName,
      senderRealm: input.senderRealm,
      senderRealmStage: input.senderRealmStage,
      messageType: input.messageType,
      textContent: input.textContent ?? null,
      payload: input.payload,
      reply,
      clientMessageId: input.clientMessageId ?? null,
      requestFingerprint: input.requestFingerprint ?? null,
      createdAt: input.createdAt ? new Date(input.createdAt) : new Date(),
    })
    .returning();
  const message = await toChatMessage(row!, tx);
  if (!notify) return { message, outboxId: undefined };
  const notification = {
    destination: chatSubject(input.channel, input.sectId),
    payload: message,
    deduplicationKey: `message:${message.id}`,
  };
  const outbox =
    message.messageType === 'world_clear'
      ? await createTransactionalMessage(
          { ...notification, id: message.id, messageKey: 'world-chat.clear' },
          tx,
        )
      : await queueChatNotification(tx, notification);
  return { message, outboxId: outbox.id };
}

async function hydrateMessages(
  rows: MessageRow[],
  q: DbExecutor,
  worldClearSequence: number,
  hidden: Set<string>,
) {
  const senders = await readChatSenders(
    rows.map((row) => row.senderCultivatorId),
    q,
  );
  const replyIds = rows.flatMap((row) =>
    row.reply ? [row.reply.messageId] : [],
  );
  const targets = replyIds.length
    ? await q
        .select({
          id: chatMessages.id,
          sequence: chatMessages.sequence,
          senderUserId: chatMessages.senderUserId,
          status: chatMessages.status,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .where(inArray(chatMessages.id, replyIds))
    : [];
  const targetById = new Map(targets.map((target) => [target.id, target]));
  const packetIds = rows.flatMap((row) =>
    row.messageType === 'red_packet'
      ? [(row.payload as { packet: { id: string } }).packet.id]
      : [],
  );
  const packets = packetIds.length
    ? await q
        .select()
        .from(chatRedPackets)
        .where(inArray(chatRedPackets.id, packetIds))
    : [];
  const packetById = new Map(packets.map((packet) => [packet.id, packet]));
  return rows.map((row) => {
    const message = messageFromRow(
      row, senders.get(row.senderCultivatorId ?? ''),
    );
    if (message.reply) {
      const target = targetById.get(message.reply.messageId);
      if (!target || hidden.has(target.senderUserId)) message.reply = null;
      else if (
        target.status !== 'active' ||
        (row.channel === 'world' && target.sequence < worldClearSequence)
      )
        message.reply = {
          ...message.reply,
          summary: '原消息不可见',
          availability: 'hidden',
        };
      else if (target.createdAt < cutoff())
        message.reply = { ...message.reply, availability: 'expired' };
    }
    if (message.messageType === 'red_packet') {
      const payload = message.payload as { version: 1; packet: { id: string } };
      const packet = packetById.get(payload.packet.id);
      if (packet)
        message.payload = { version: 1, packet: redPacketSummary(packet) };
    }
    return message;
  });
}

export function redPacketSummary(row: typeof chatRedPackets.$inferSelect) {
  return {
    id: row.id,
    amount: row.amount,
    count: row.count,
    remainingCount: row.remainingCount,
    mode: row.mode,
    greeting: row.greeting,
    maxRealm: row.maxRealm ?? undefined,
    expiresAt: row.expiresAt.toISOString(),
    status: row.status,
    revision: row.revision,
    refundStatus: row.refundStatus,
    refundAmount: row.refundAmount,
  };
}

export async function listChatMessages(
  options: ChatScope & {
    viewerId?: string;
    includeCleared?: boolean;
    pageSize: number;
    beforeCursor?: string;
    afterCursor?: string;
    aroundMessageId?: string;
    page?: number;
  },
  q: DbExecutor = db,
): Promise<{
  messages: WorldChatMessageDTO[];
  pagination: WorldChatPagination;
}> {
  const publicWorld = !options.includeCleared &&
    (options.channel === 'world' || options.channel === 'all');
  const worldClearSequence = publicWorld ? await readWorldClearSequence() : 0;
  const sinceClear = gte(chatMessages.sequence, worldClearSequence);
  const hidden = options.viewerId
    ? await hiddenAuthors(q, options.viewerId)
    : new Set<string>();
  const base = and(
    chatScopePredicate(options),
    hidden.size
      ? or(
          inArray(chatMessages.messageType, ['system_notice', 'world_clear']),
          notInArray(chatMessages.senderUserId, [...hidden]),
        )
      : undefined,
    worldClearSequence
      ? options.channel === 'all'
        ? or(ne(chatMessages.channel, 'world'), sinceClear)
        : sinceClear
      : undefined,
    eq(chatMessages.status, 'active'),
    gt(chatMessages.createdAt, cutoff()),
  );
  let rows: MessageRow[];
  let hasMore: boolean;
  let hasMoreAfter = false;
  if (options.aroundMessageId) {
    const [target] = await q
      .select()
      .from(chatMessages)
      .where(and(base, eq(chatMessages.id, options.aroundMessageId)))
      .limit(1);
    if (!target) throw new ChatError('原消息已过期或无权查看', 404);
    const half = Math.max(1, Math.floor(options.pageSize / 2));
    const older = await q
      .select()
      .from(chatMessages)
      .where(and(base, sql`${chatMessages.sequence} <= ${target.sequence}`))
      .orderBy(desc(chatMessages.sequence))
      .limit(half + 1);
    const newer = await q
      .select()
      .from(chatMessages)
      .where(and(base, gt(chatMessages.sequence, target.sequence)))
      .orderBy(asc(chatMessages.sequence))
      .limit(half + 1);
    hasMore = older.length > half;
    hasMoreAfter = newer.length > half;
    rows = [...newer.slice(0, half).reverse(), ...older.slice(0, half)];
  } else {
    const forward = Boolean(options.afterCursor);
    const selected = await q
      .select()
      .from(chatMessages)
      .where(
        and(
          base,
          options.beforeCursor
            ? lt(chatMessages.sequence, Number(options.beforeCursor))
            : undefined,
          options.afterCursor
            ? gt(chatMessages.sequence, Number(options.afterCursor))
            : undefined,
        ),
      )
      .orderBy(
        forward ? asc(chatMessages.sequence) : desc(chatMessages.sequence),
      )
      .limit(options.pageSize + 1)
      .offset(
        options.beforeCursor || options.afterCursor
          ? 0
          : Math.max(0, (options.page ?? 1) - 1) * options.pageSize,
      );
    hasMore = selected.length > options.pageSize;
    rows = selected.slice(0, options.pageSize);
    if (forward) rows.reverse();
  }
  return {
    messages: await hydrateMessages(rows, q, worldClearSequence, hidden),
    pagination: {
      ...(publicWorld ? { worldClearSequence } : {}),
      beforeCursor: rows.at(-1)?.sequence.toString() ?? null,
      afterCursor: rows[0]?.sequence.toString() ?? options.afterCursor ?? null,
      hasMore,
      hasMoreBefore: options.afterCursor ? false : hasMore,
      hasMoreAfter: options.afterCursor ? hasMore : hasMoreAfter,
    },
  };
}

export async function pruneChatHistory() {
  const removed = await db
    .delete(chatMessages)
    .where(lt(chatMessages.createdAt, cutoff()))
    .returning({ id: chatMessages.id });
  return removed.length;
}
