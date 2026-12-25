import {
  parseBackgroundCommandEnvelope,
  type BackgroundCommandEnvelope,
  type BackgroundCommandType,
} from '@daoyou/contracts/background-commands';
import {
  BACKGROUND_COMMAND_CONSUMER,
  COMMAND_DEAD_LETTER_STREAM,
  COMMAND_DEAD_LETTER_SUBJECT_PREFIX,
  consumerRetryDelayMs,
} from '@server/lib/mq/natsTopology.js';
import { getJetStreamClient } from '@server/lib/nats/index.js';
import { JSONCodec, type ConsumerMessages, type JsMsg } from 'nats';
import type { InternalCronService } from '../internal-cron.service.js';

const MAX_PROCESSING_ATTEMPTS = 10;
// These scans pick up the remaining rows on the next tick. Other commands
// may represent a specific settlement date or a daily processing window.
const COALESCIBLE_SCANS = new Set<BackgroundCommandType>([
  'auction.expire',
  'sponsorship.reconcile',
]);
const WORKING_INTERVAL_MS = 30_000;
const CONSUMER_RESTART_DELAYS_MS = [
  1_000, 2_000, 5_000, 10_000, 30_000,
] as const;
const codec = JSONCodec();
let runningMessages: ConsumerMessages | undefined;
let consumerTask: Promise<void> | undefined;
let stopping = false;
let healthy = false;
let cancelRestartWait: (() => void) | undefined;
const activeHandlers = new Set<Promise<void>>();

export type BackgroundCommandHandlers = Record<
  BackgroundCommandType,
  (command: BackgroundCommandEnvelope) => Promise<unknown>
>;

export function createBackgroundCommandHandlers(
  jobs: InternalCronService,
): BackgroundCommandHandlers {
  return {
    'alchemy-contest.prepare': () => jobs.alchemyContestPrepare(),
    'alchemy-contest.settle': () => jobs.alchemyContestSettle(),
    'baixiao-meet.period': () => jobs.baixiaoMeet(),
    'chat.maintenance': () => jobs.chatMaintenance(),
    'auction.expire': () => jobs.auctionExpire(),
    'ranking.rewards.distribute': (command) =>
      jobs.rankRewards(new Date(command.requestedAt)),
    'market.refresh': () => jobs.marketRefresh(),
    'resource-replay.cleanup': () => jobs.resourceReplayCleanup(),
    'shop.analytics': () => jobs.shopAnalytics(),
    'expired-data.cleanup': () => jobs.expiredDataCleanup(),
    'material-library.generate': (command) =>
      jobs.materialLibraryGeneration(new Date(command.requestedAt)),
    'dungeon-scenario.generate': () => jobs.dungeonScenarioGeneration(),
    'sponsorship.reconcile': () => jobs.sponsorshipReconcile(),
    'sponsorship.deep-reconcile': () => jobs.sponsorshipDeepReconcile(),
    'sponsorship.cleanup': () => jobs.sponsorshipCleanup(),
    'sponsorship.admin-digest': () => jobs.sponsorshipAdminDigest(),
  };
}

async function publishDeadLetter(
  message: JsMsg,
  command: BackgroundCommandEnvelope | null,
  error: unknown,
): Promise<void> {
  const jetStream = await getJetStreamClient();
  await jetStream.publish(
    `${COMMAND_DEAD_LETTER_SUBJECT_PREFIX}.${BACKGROUND_COMMAND_CONSUMER.name}`,
    codec.encode({
      consumerName: BACKGROUND_COMMAND_CONSUMER.name,
      command,
      originalSubject: message.subject,
      streamSequence: message.info.streamSequence,
      deliveryCount: message.info.deliveryCount,
      failedAt: new Date().toISOString(),
      error: (error instanceof Error ? error.message : String(error)).slice(
        0,
        2_000,
      ),
      payload: message.string(),
    }),
    {
      msgID: `${BACKGROUND_COMMAND_CONSUMER.name}:${message.info.streamSequence}`,
      expect: { streamName: COMMAND_DEAD_LETTER_STREAM },
      timeout: 5_000,
    },
  );
}

async function processMessage(
  message: JsMsg,
  commandHandlers: BackgroundCommandHandlers,
): Promise<void> {
  let command: BackgroundCommandEnvelope | null = null;
  let validated = false;
  const workingTimer = setInterval(() => {
    try {
      message.working();
    } catch (error) {
      console.warn('[background-command-consumer] working heartbeat failed', {
        streamSequence: message.info.streamSequence,
        error,
      });
    }
  }, WORKING_INTERVAL_MS);
  workingTimer.unref();
  try {
    command = parseBackgroundCommandEnvelope(message.json());
    if (command.subject !== message.subject) {
      throw new Error(
        `后台命令 subject 不一致: ${command.subject} != ${message.subject}`,
      );
    }
    validated = true;
    const result = await commandHandlers[command.type](command);
    if (
      result && typeof result === 'object' &&
      'reason' in result && result.reason === 'job_in_progress' &&
      !COALESCIBLE_SCANS.has(command.type)
    ) {
      // Keep the original requestedAt and time bucket on redelivery.
      throw new Error(`后台任务仍在执行，需重投: ${command.type}`);
    }
    const acknowledged = await message.ackAck({ timeout: 5_000 });
    if (!acknowledged) throw new Error('后台命令 JetStream 双向 ACK 未确认');
  } catch (error) {
    console.error('[background-command-consumer] processing failed', {
      commandType: command?.type,
      subject: message.subject,
      deliveryCount: message.info.deliveryCount,
      streamSequence: message.info.streamSequence,
      error,
    });
    if (!validated || message.info.deliveryCount >= MAX_PROCESSING_ATTEMPTS) {
      try {
        await publishDeadLetter(message, command, error);
        message.term();
      } catch (deadLetterError) {
        console.error('[background-command-consumer] dead-letter failed', {
          streamSequence: message.info.streamSequence,
          deadLetterError,
        });
        message.nak(60_000);
      }
    } else {
      message.nak(consumerRetryDelayMs(message.info.deliveryCount));
    }
  } finally {
    clearInterval(workingTimer);
  }
}

export async function startBackgroundCommandConsumer(
  commandHandlers: BackgroundCommandHandlers,
): Promise<void> {
  if (consumerTask) return;
  stopping = false;

  let resolveInitialStart!: () => void;
  let rejectInitialStart!: (error: unknown) => void;
  const initialStart = new Promise<void>((resolve, reject) => {
    resolveInitialStart = resolve;
    rejectInitialStart = reject;
  });
  consumerTask = superviseBackgroundCommandConsumer(
    commandHandlers,
    resolveInitialStart,
    rejectInitialStart,
  );
  await initialStart;

  console.info('[background-command-consumer] started', {
    consumerName: BACKGROUND_COMMAND_CONSUMER.name,
    concurrency: BACKGROUND_COMMAND_CONSUMER.concurrency,
  });
}

async function superviseBackgroundCommandConsumer(
  commandHandlers: BackgroundCommandHandlers,
  resolveInitialStart: () => void,
  rejectInitialStart: (error: unknown) => void,
): Promise<void> {
  let started = false;
  let restartAttempt = 0;

  while (!stopping) {
    const handlers = new Set<Promise<void>>();
    try {
      const jetStream = await getJetStreamClient();
      const consumer = await jetStream.consumers.get(
        BACKGROUND_COMMAND_CONSUMER.stream,
        BACKGROUND_COMMAND_CONSUMER.name,
      );
      const messages = await consumer.consume({
        max_messages: BACKGROUND_COMMAND_CONSUMER.concurrency,
      });
      runningMessages = messages;
      healthy = true;
      restartAttempt = 0;
      if (!started) {
        started = true;
        resolveInitialStart();
      } else {
        console.info('[background-command-consumer] restarted', {
          consumerName: BACKGROUND_COMMAND_CONSUMER.name,
        });
      }

      for await (const message of messages) {
        const handler = processMessage(message, commandHandlers).finally(() => {
          handlers.delete(handler);
          activeHandlers.delete(handler);
        });
        handlers.add(handler);
        activeHandlers.add(handler);
        if (handlers.size >= BACKGROUND_COMMAND_CONSUMER.concurrency) {
          await Promise.race(handlers);
        }
      }
      if (!stopping) {
        throw new Error('后台 Command consumer loop 意外结束');
      }
    } catch (error) {
      healthy = false;
      if (!started) {
        consumerTask = undefined;
        rejectInitialStart(error);
        return;
      }
      if (!stopping) {
        const delayMs =
          CONSUMER_RESTART_DELAYS_MS[
            Math.min(restartAttempt, CONSUMER_RESTART_DELAYS_MS.length - 1)
          ]!;
        restartAttempt += 1;
        console.error('[background-command-consumer] loop stopped', {
          restartDelayMs: delayMs,
          error,
        });
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            cancelRestartWait = undefined;
            resolve();
          };
          const timer = setTimeout(finish, delayMs);
          timer.unref();
          cancelRestartWait = finish;
        });
      }
    } finally {
      healthy = false;
      runningMessages = undefined;
      await Promise.allSettled([...handlers]);
    }
  }
}

export function isBackgroundCommandConsumerHealthy(): boolean {
  return Boolean(consumerTask && !stopping && healthy);
}

export async function stopBackgroundCommandConsumer(): Promise<void> {
  stopping = true;
  healthy = false;
  cancelRestartWait?.();
  const messages = runningMessages;
  runningMessages = undefined;
  await messages?.close();
  await consumerTask;
  consumerTask = undefined;
  await Promise.allSettled([...activeHandlers]);
  activeHandlers.clear();
}
