import type { WorldChatChannel } from '@daoyou/contracts/world-chat';
import { db } from '@server/lib/drizzle/db.js';
import {
  publishTransactionalMessage,
  publishTransactionalMessageBestEffort,
} from '@server/lib/mq/transactionalMessagePublisher.js';
import {
  insertChatMessage,
  listChatMessages,
  type CreateChatMessageInput,
} from './chatRepository.js';

type WorldChatListChannel = 'all' | Exclude<WorldChatChannel, 'sect'>;

export async function createMessage(
  data: Omit<CreateChatMessageInput, 'channel' | 'sectId'> & {
    channel?: 'world' | 'system';
  },
) {
  const committed = await db.transaction((tx) =>
    insertChatMessage(
      { ...data, channel: data.channel ?? 'world', sectId: null },
      tx,
    ),
  );
  if (committed.message.messageType === 'world_clear') {
    // Clear notifications use the chat ID as their outbox ID, including on retry.
    await publishTransactionalMessage(committed.message.id);
    return committed.message;
  }
  publishTransactionalMessageBestEffort(committed.outboxId, {
    context: 'world-chat',
    messageId: committed.message.id,
  });
  return committed.message;
}

export async function listMessages(options: {
  viewerId?: string;
  channel: WorldChatListChannel;
  page?: number;
  pageSize: number;
  beforeCursor?: string;
  afterCursor?: string;
  aroundMessageId?: string;
}) {
  if (options.aroundMessageId && options.channel !== 'system') {
    return db.transaction((tx) => listChatMessages(options, tx), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }
  return listChatMessages(options);
}

export async function listLatestMessages(
  limit: number,
  channel: WorldChatListChannel = 'world',
) {
  return (await listMessages({ channel, pageSize: limit })).messages;
}
