import type { WorldChatMessageDTO } from '@daoyou/contracts/world-chat';
import { db } from '@server/lib/drizzle/db.js';
import {
  getJetStreamClient,
  getNatsConnection,
} from '@server/lib/nats/index.js';
import { advanceWorldClearSequence } from '@server/lib/redis/worldChatClear.js';
import {
  finishPublishAttempt,
  lockPendingTransactionalMessage,
} from '@server/lib/repositories/transactionalMessageRepository.js';
import { deadline, headers, JSONCodec } from 'nats';

const codec = JSONCodec();

export async function publishTransactionalMessage(
  messageId: string,
  source: 'immediate' | 'relay' = 'immediate',
): Promise<void> {
  // Immediate callers (including world clear) wait for the previous owner.
  // Relays skip busy rows so they can continue with the rest of the batch.
  const failure = await db.transaction(async (tx) => {
    const row = await lockPendingTransactionalMessage(
      messageId,
      tx,
      source === 'relay',
    );
    if (!row) return null;
    let failed = null;
    try {
      await deliver(row);
    } catch (error) {
      failed = { error };
    }
    await finishPublishAttempt(tx, row.id, failed);
    return failed;
  });
  // Commit the attempt and failure before reporting it to the caller.
  if (failure) throw failure.error;
}

async function deliver(
  row: NonNullable<Awaited<ReturnType<typeof lockPendingTransactionalMessage>>>,
) {
  if (
    row.messageKey === 'world-chat.clear' ||
    row.messageKey === 'chat.notification' ||
    row.messageKey === 'social.notification'
  ) {
    if (row.messageKey === 'world-chat.clear') {
      const message = row.payload as WorldChatMessageDTO;
      if (
        !(await advanceWorldClearSequence(message.sequence, message.createdAt))
      )
        return;
    }
    const connection = await getNatsConnection();
    const metadata = headers();
    metadata.set('Daoyou-Outbox-Id', row.id);
    connection.publish(row.destination, codec.encode(row.payload), {
      headers: metadata,
    });
    await deadline(connection.flush(), 5_000);
    return;
  }
  const jetStream = await getJetStreamClient();
  await jetStream.publish(row.destination, codec.encode(row.payload), {
    msgID: row.id,
    timeout: 5_000,
  });
}

export function publishTransactionalMessageBestEffort(
  messageId: string | undefined,
  context: Record<string, unknown>,
): void {
  if (!messageId) return;
  void publishTransactionalMessage(messageId).catch((error) => {
    console.error('[transactional-message] immediate publish failed', {
      messageId,
      ...context,
      error,
    });
  });
}
