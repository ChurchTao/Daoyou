import {
  COMBAT_V6_REPLAY_STREAM,
  COMBAT_V6_REPLAY_SUBJECT,
  CombatV6ReplayArchiveMessageV1Schema,
  type CombatV6ReplayArchiveMessageV1,
} from '@daoyou/contracts/combat/runtime';
import { DOMAIN_EVENT_STREAM } from '@daoyou/contracts/events';
import {
  parseCombatV6Replay,
  type CombatV6ReplayV1,
} from '@daoyou/game-domain/combat/replay';
import {
  startArenaV6Coordinator,
  stopArenaV6Coordinator,
} from '@server/combat/application/CombatV6ArenaService.js';
import { retryCombatV6Settlements } from '@server/combat/application/CombatV6ConditionProjector.js';
import { CombatV6RuntimeStore } from '@server/combat/application/CombatV6RuntimeStore.js';
import type { CombatV6TrainingSessionService } from '@server/combat/application/CombatV6TrainingSessionService.js';
import { wildSessions } from '@server/combat/application/CombatV6WildSessionService.js';
import {
  startHuntWorld,
  stopHuntWorld,
} from '@server/hunts/application/HuntWorldService.js';
import { parseDomainEventEnvelope } from '@server/lib/mq/domainEventSchema.js';
import {
  COMBAT_V6_REPLAY_ARCHIVE_CONSUMER,
  consumerRetryDelayMs,
} from '@server/lib/mq/natsTopology.js';
import { getJetStreamClient } from '@server/lib/nats/index.js';
import {
  archiveCombatV6Replay,
  combatV6ReplayExists,
  CombatV6ReplayConflictError,
} from '@server/lib/repositories/combatV6ReplayRepository.js';
import {
  startWandererWorld,
  stopWandererWorld,
} from '@server/wanderer/application/WandererWorldService.js';
import {
  redisLockKeys,
  runIfLockAvailable,
  type RedisLeaseContext,
} from '@server/lib/redis/lock.js';
import { JSONCodec, type ConsumerMessages, type JsMsg } from 'nats';

const store = new CombatV6RuntimeStore();
const codec = JSONCodec<unknown>();
let timer: NodeJS.Timeout | undefined;
let messages: ConsumerMessages | undefined;
let consumerTask: Promise<void> | undefined;
let healthy = false;
let stopping = false;
let publication: Promise<void> | undefined;

function scheduleOutboxPublish(training: CombatV6TrainingSessionService): void {
  if (publication) return;
  publication = runIfLockAvailable(
    {
      key: redisLockKeys.cron('combat-v6-outboxes'),
      context: 'combat-v6-outboxes',
    },
    (lease) => publishOutboxes(training, lease),
  )
    .catch((error) => {
      console.warn('[combat-v6] outbox publish failed', { error });
    })
    .finally(() => {
      publication = undefined;
    });
}

async function publishOutboxes(
  training: CombatV6TrainingSessionService,
  lease: RedisLeaseContext,
): Promise<void> {
  await training.expireDue();
  lease.assertHeld();
  await wildSessions.expireDue();
  lease.assertHeld();
  await retryCombatV6Settlements();
  lease.assertHeld();
  const jetStream = await getJetStreamClient();
  for (const battleId of await store.pending('terminal')) {
    lease.assertHeld();
    const value = await store.outbox('terminal', battleId);
    if (!value) {
      await store.acknowledge('terminal', battleId);
      continue;
    }
    const event = parseDomainEventEnvelope(
      (value as { event?: unknown }).event,
    );
    await jetStream.publish(event.subject, codec.encode(event), {
      msgID: event.id,
      expect: { streamName: DOMAIN_EVENT_STREAM },
      timeout: 5_000,
    });
    await store.markTerminalPublished(battleId);
  }
  for (const battleId of await store.pending('replay')) {
    lease.assertHeld();
    const value = await store.outbox('replay', battleId);
    if (!value) {
      await store.acknowledge('replay', battleId);
      continue;
    }
    parseCombatV6Replay(value);
    const message: CombatV6ReplayArchiveMessageV1 = {
      version: 'combat_v6_replay_archive_message_v1',
      battleId,
    };
    await jetStream.publish(COMBAT_V6_REPLAY_SUBJECT, codec.encode(message), {
      msgID: `${battleId}:combat-v6-replay`,
      expect: { streamName: COMBAT_V6_REPLAY_STREAM },
      timeout: 5_000,
    });
    await store.markReplayPublished(battleId);
  }
}

async function processReplay(message: JsMsg): Promise<void> {
  try {
    const wire = CombatV6ReplayArchiveMessageV1Schema.parse(message.json());
    const value = await store.outbox('replay', wire.battleId);
    if (!value) {
      // A previous consumer may have committed and removed the payload
      // before its ACK reached JetStream. The archive is the durable receipt.
      if (await combatV6ReplayExists(wire.battleId)) {
        if (!(await message.ackAck({ timeout: 5_000 })))
          throw new Error('combat-v6 replay ACK was not confirmed');
        return;
      }
      console.error(
        '[combat-v6-replay] Redis replay payload expired before archival',
        { battleId: wire.battleId },
      );
      message.term();
      return;
    }
    const replay = parseCombatV6Replay(value) as CombatV6ReplayV1;
    if (replay.battleId !== wire.battleId)
      throw new Error('combat-v6 replay pointer mismatch');
    await archiveCombatV6Replay(replay);
    await store.acknowledge('replay', wire.battleId);
    if (!(await message.ackAck({ timeout: 5_000 })))
      throw new Error('combat-v6 replay ACK was not confirmed');
  } catch (error) {
    if (error instanceof CombatV6ReplayConflictError) {
      console.error('[combat-v6-replay] permanent idempotency conflict', {
        sourceType: error.sourceType,
        idempotencyKey: error.idempotencyKey,
      });
      message.term();
      return;
    }
    console.error('[combat-v6-replay] archive failed; retrying', {
      error,
      deliveryCount: message.info.deliveryCount,
    });
    message.nak(consumerRetryDelayMs(message.info.deliveryCount));
  }
}

export async function startCombatV6Messaging(
  training: CombatV6TrainingSessionService,
): Promise<void> {
  startArenaV6Coordinator();
  startHuntWorld();
  startWandererWorld();
  if (consumerTask) return;
  stopping = false;
  const jetStream = await getJetStreamClient();
  const consumer = await jetStream.consumers.get(
    COMBAT_V6_REPLAY_STREAM,
    COMBAT_V6_REPLAY_ARCHIVE_CONSUMER.name,
  );
  healthy = true;
  consumerTask = (async () => {
    while (!stopping) {
      try {
        messages = await consumer.consume({
          max_messages: COMBAT_V6_REPLAY_ARCHIVE_CONSUMER.concurrency,
        });
        for await (const message of messages) {
          if (stopping) break;
          await processReplay(message);
        }
      } catch (error) {
        if (!stopping) {
          healthy = false;
          console.error('[combat-v6-replay] consumer stopped; restarting', {
            error,
          });
          await new Promise((resolve) => setTimeout(resolve, 1_000));
          healthy = true;
        }
      }
    }
  })().finally(() => {
    healthy = false;
  });
  timer = setInterval(() => scheduleOutboxPublish(training), 10_000);
  timer.unref();
  scheduleOutboxPublish(training);
}

export async function stopCombatV6Messaging(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = undefined;
  await stopHuntWorld();
  await stopWandererWorld();
  await stopArenaV6Coordinator();
  await publication;
  stopping = true;
  messages?.stop();
  await consumerTask;
  consumerTask = undefined;
  messages = undefined;
  healthy = false;
}
export function isCombatV6MessagingHealthy(): boolean {
  return healthy && !stopping;
}
