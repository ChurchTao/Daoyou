import type { AiService } from '@nestjs/ai';
import { REALM_VALUES } from '@daoyou/constants/realms';
import {
  MAX_WEEKLY_REPUTATION_RANK,
  weeklyReputationForRank,
} from '@daoyou/game-rules/rankings/ranking';
import {
  generateDailyMarketMaterialLibraryEntries,
  ITEM_LIBRARY_SYSTEM_USER_ID,
} from '@server/admin/application/MaterialLibraryService.js';
import type { AuctionBuyOrderOperations } from '@server/auction/application/AuctionBuyOrderService.js';
import type { AuctionOperations } from '@server/auction/application/AuctionService.js';
import { pruneCapEvents } from '@server/lib/captcha/cap-stats.js';
import { isBackgroundLlmEnabled } from '@server/lib/config/environment.js';
import { db, getExecutor } from '@server/lib/drizzle/db.js';
import { cultivators } from '@server/lib/drizzle/schema.js';
import { redis } from '@server/lib/redis/index.js';
import {
  isRedisLockContention,
  redisLockKeys,
  withRedisLock,
  type RedisLeaseContext,
} from '@server/lib/redis/lock.js';
import { getTopRankingCultivatorIds } from '@server/lib/redis/rankings.js';
import { COMBAT_V6_REPLAY_RETENTION_MS } from '@server/lib/repositories/combatV6ReplayRepository.js';
import { getItemLibraryDailyMaterialGenerationSettings } from '@server/lib/repositories/appSettingsRepository.js';
import { pruneMessageConsumptions } from '@server/lib/repositories/messageConsumptionRepository.js';
import {
  prunePlayerMutationRequestsOlderThan,
  pruneResourceEventsOlderThan,
} from '@server/lib/repositories/playerStateRepository.js';
import {
  pruneExpiredData,
  pruneShopSales,
  type ExpiredDataCleanupResult,
} from '@server/lib/repositories/retentionRepository.js';
import { prunePublishedTransactionalMessages } from '@server/lib/repositories/transactionalMessageRepository.js';
import { getSponsorshipProvider } from '@server/lib/sponsorship/providerRegistry.js';
import type { MailAttachment } from '@server/mail/application/MailService.js';
import { runMarketRefreshJob } from '@server/market/application/MarketScheduler.js';
import { sendWeeklyRankingRewardCommand } from '@server/rankings/application/RankingApplicationService.js';
import {
  cleanupSponsorshipSensitiveData,
  reconcileAfdianOrders,
  retryPendingSponsorshipWork,
  sendSponsorshipAdminDigest,
} from '@server/sponsorship/application/SponsorshipApplicationService.js';
import { reconcileSubscriptionTerms } from '@server/sponsorship/application/SubscriptionPassService.js';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { refreshShopAnalytics } from './shopAnalytics.js';

const RANK_REWARD_SETTLED_PREFIX = 'golden_rank:weekly_rewards:settled:';
const RANK_REWARD_SNAPSHOT_PREFIX = 'golden_rank:weekly_rewards:snapshot:';
const LOCK_TTL_SECONDS = 15 * 60;
const MATERIAL_LIBRARY_DAILY_GENERATION_LOCK_TTL_SECONDS = 2 * 60 * 60;
const SETTLED_TTL_SECONDS = 7 * 24 * 60 * 60;
const rankRewardSnapshotSchema = z
  .array(z.array(z.uuid()).max(MAX_WEEKLY_REPUTATION_RANK))
  .length(REALM_VALUES.length);
const RESOURCE_REPLAY_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
const MAIL_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const QI_LOG_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const DUNGEON_HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DUNGEON_RUN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const SHOP_PURCHASE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const SECT_STIPEND_CLAIM_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
const AUCTION_LISTING_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const TRANSACTIONAL_MESSAGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MESSAGE_CONSUMPTION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SECT_TASK_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export type CronJobResult = {
  success: true;
  processed: number;
  skipped: boolean;
  reason?: string;
};

export async function runSponsorshipReconcileJob(
  deep = false,
): Promise<CronJobResult> {
  return withJobLock(
    deep ? 'sponsorship-deep-reconcile' : 'sponsorship-reconcile',
    async () => {
      const provider = getSponsorshipProvider();
      if (!provider?.isConfigured()) {
        return {
          success: true,
          processed: 0,
          skipped: true,
          reason: 'sponsorship_provider_disabled',
        };
      }
      const result = await reconcileAfdianOrders({ pages: deep ? 50 : 2 });
      const retried = await retryPendingSponsorshipWork();
      const terms = await reconcileSubscriptionTerms();
      return {
        success: true,
        processed: result.scanned + retried + terms.scanned,
        skipped: false,
      };
    },
  );
}

export async function runSponsorshipCleanupJob(): Promise<CronJobResult> {
  return withJobLock('sponsorship-cleanup', async () => {
    const result = await cleanupSponsorshipSensitiveData();
    return {
      success: true,
      processed:
        result.snapshots +
        result.orders +
        result.claims +
        result.checkoutIntents,
      skipped: false,
    };
  });
}

export async function runSponsorshipAdminDigestJob(): Promise<CronJobResult> {
  return withJobLock('sponsorship-admin-digest', async () => ({
    success: true,
    processed: await sendSponsorshipAdminDigest(),
    skipped: false,
  }));
}

export type RankRewardsJobResult = CronJobResult & {
  settlementDate?: string;
  logs?: string[];
};

export type ExpiredDataCleanupJobResult = CronJobResult & {
  deleted: ExpiredDataCleanupResult &
    Awaited<ReturnType<typeof pruneShopSales>> & {
      transactionalMessages: number;
      messageConsumptions: number;
      captchaEvents: number;
    };
};

function buildRankingRewardAttachment(reward: number): MailAttachment[] {
  return [
    {
      type: 'reputation',
      name: '声望',
      quantity: reward,
    },
  ];
}

function buildRankingRewardMailContent(args: {
  realm: string;
  rank: number;
  reward: number;
  settlementDate: string;
}): string {
  return [
    `本周天骄榜已于 ${args.settlementDate} 结算。`,
    `道友在${args.realm}天骄榜位列第 ${args.rank} 名，可领取声望 ${args.reward}。`,
    '请查收附件，领取后声望将计入道途声名。',
  ].join('\n');
}

function getSettlementDateCN(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function isSettlementMondayCN(now = new Date()): boolean {
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai',
      weekday: 'short',
    }).format(now) === 'Mon'
  );
}

async function withJobLock<T extends CronJobResult>(
  jobName: string,
  run: (lease: RedisLeaseContext) => Promise<T>,
  ttlSeconds: number = LOCK_TTL_SECONDS,
): Promise<T | CronJobResult> {
  const startedAt = Date.now();
  let jobLockAcquired = false;

  console.info(`[cron] ${jobName} started`);

  try {
    return await withRedisLock(
      {
        key: redisLockKeys.cron(jobName),
        context: `cron:${jobName}`,
        timeoutMs: ttlSeconds * 1000,
        retries: 0,
      },
      async (lease) => {
        jobLockAcquired = true;
        try {
          const result = await run(lease);
          lease.assertHeld();
          console.info(`[cron] ${jobName} finished`, {
            processed: result.processed,
            skipped: result.skipped,
            reason: result.reason,
            durationMs: Date.now() - startedAt,
          });
          return result;
        } catch (error) {
          console.error(
            `[cron] ${jobName} failed after ${Date.now() - startedAt}ms`,
            error,
          );
          throw error;
        }
      },
    );
  } catch (error) {
    // Contention inside the job must reach the worker so it can retry.
    if (jobLockAcquired || !isRedisLockContention(error)) {
      throw error;
    }
    const result: CronJobResult = {
      success: true,
      processed: 0,
      skipped: true,
      reason: 'job_in_progress',
    };
    console.info(`[cron] ${jobName} skipped`, {
      reason: result.reason,
      durationMs: Date.now() - startedAt,
    });
    return result;
  }
}

export async function runAuctionExpireJob(
  auction: AuctionOperations,
  buyOrders: AuctionBuyOrderOperations,
): Promise<CronJobResult> {
  return withJobLock('auction-expire', async () => {
    const [listings, orders] = await Promise.allSettled([
      auction.expireListings(),
      buyOrders.expireBuyOrders(),
    ]);
    if (listings.status === 'rejected' && orders.status === 'rejected') {
      throw new AggregateError([listings.reason, orders.reason], '拍卖行寄售和收购过期结算失败');
    }
    if (listings.status === 'rejected') throw listings.reason;
    if (orders.status === 'rejected') throw orders.reason;
    return {
      success: true,
      processed: listings.value + orders.value,
      skipped: false,
    };
  });
}

export async function runRankRewardsJob(
  scheduledAt = new Date(),
): Promise<RankRewardsJobResult> {
  return withJobLock('rank-rewards', async (lease) => {
    const settlementDate = getSettlementDateCN(scheduledAt);
    if (!isSettlementMondayCN(scheduledAt)) {
      return {
        success: true,
        processed: 0,
        skipped: true,
        reason: 'not_settlement_day',
        settlementDate,
      };
    }

    const settledKey = `${RANK_REWARD_SETTLED_PREFIX}${settlementDate}`;
    const alreadySettled = await redis.exists(settledKey);
    if (alreadySettled > 0) {
      return {
        success: true,
        processed: 0,
        skipped: true,
        reason: 'already_settled_today',
        settlementDate,
      };
    }

    const snapshotKey = `${RANK_REWARD_SNAPSHOT_PREFIX}${settlementDate}`;
    const savedSnapshot = await redis.get(snapshotKey);
    const rankingSnapshot = savedSnapshot
      ? rankRewardSnapshotSchema.parse(JSON.parse(savedSnapshot))
      : [];
    if (!savedSnapshot) {
      for (const realm of REALM_VALUES) {
        rankingSnapshot.push(
          await getTopRankingCultivatorIds(realm, MAX_WEEKLY_REPUTATION_RANK),
        );
      }
      lease.assertHeld();
      await redis.set(
        snapshotKey,
        JSON.stringify(rankingSnapshot),
        'EX',
        SETTLED_TTL_SECONDS,
      );
    }

    const logs: string[] = [];
    let processed = 0;

    for (const [realmIndex, realm] of REALM_VALUES.entries()) {
      const topCultivatorIds = rankingSnapshot[realmIndex]!;
      processed += topCultivatorIds.length;

      for (let index = 0; index < topCultivatorIds.length; index += 1) {
        lease.assertHeld();
        const cultivatorId = topCultivatorIds[index]!;
        const rank = index + 1;
        const reward = weeklyReputationForRank(rank);
        const [cultivator] = await getExecutor()
          .select({ userId: cultivators.userId })
          .from(cultivators)
          .where(eq(cultivators.id, cultivatorId))
          .limit(1);

        if (!cultivator) {
          logs.push(`${realm} Rank ${rank}: skipped missing cultivator`);
          continue;
        }

        const committed = await sendWeeklyRankingRewardCommand({
          userId: cultivator.userId,
          cultivatorId,
          requestKey: `rank-reward:${settlementDate}:${realm}`,
          requestFingerprint: `${settlementDate}:${realm}:${cultivatorId}`,
          title: '天骄榜每周声望奖励',
          content: buildRankingRewardMailContent({
            realm,
            rank,
            reward,
            settlementDate,
          }),
          attachments: buildRankingRewardAttachment(reward),
        });

        logs.push(
          committed.state.replayed
            ? `${realm} Rank ${rank}: already mailed +${reward} reputation`
            : `${realm} Rank ${rank}: mailed +${reward} reputation`,
        );
      }
    }

    lease.assertHeld();
    await redis.set(
      settledKey,
      Date.now().toString(),
      'EX',
      SETTLED_TTL_SECONDS,
    );

    return {
      success: true,
      settlementDate,
      processed,
      skipped: false,
      logs,
    };
  });
}

export async function runMarketRefreshCronJob(ai: AiService): Promise<CronJobResult> {
  return withJobLock('market-refresh', async () => {
    const result = await runMarketRefreshJob(ai);
    return {
      success: true,
      processed: result.processed,
      skipped: result.skipped,
    };
  });
}

export async function runMaterialLibraryDailyGenerationJob(
  ai: AiService,
  scheduledAt = new Date(),
): Promise<CronJobResult> {
  if (!isBackgroundLlmEnabled())
    return {
      success: true,
      processed: 0,
      skipped: true,
      reason: 'background-llm-off',
    };
  return withJobLock(
    'material-library-daily-generation',
    async () => {
      const settings = await getItemLibraryDailyMaterialGenerationSettings();
      if (!settings.enabled) {
        return {
          success: true,
          processed: 0,
          skipped: true,
          reason: 'disabled',
        };
      }

      const items = await generateDailyMarketMaterialLibraryEntries(ai, {
        count: settings.count,
        userId: ITEM_LIBRARY_SYSTEM_USER_ID,
        source: 'daily_cron',
        seed: `daily_cron:${getSettlementDateCN(scheduledAt)}`,
      });

      return {
        success: true,
        processed: items.length,
        skipped: false,
      };
    },
    MATERIAL_LIBRARY_DAILY_GENERATION_LOCK_TTL_SECONDS,
  );
}

export async function runResourceReplayCleanupJob(): Promise<CronJobResult> {
  return withJobLock('resource-replay-cleanup', async () => {
    const cutoff = new Date(Date.now() - RESOURCE_REPLAY_RETENTION_MS);
    const [requests, events] = await db.transaction(async (tx) => [
      await prunePlayerMutationRequestsOlderThan(cutoff, tx),
      await pruneResourceEventsOlderThan(cutoff, tx),
    ]);
    return {
      success: true,
      processed: events + requests,
      skipped: false,
    };
  });
}

export function runShopAnalyticsJob() {
  return withJobLock(
    'shop-analytics',
    async (lease) => ({
      success: true,
      processed: await refreshShopAnalytics(() => lease.assertHeld()),
      skipped: false,
    }),
    300,
  );
}

export async function runExpiredDataCleanupJob(): Promise<
  ExpiredDataCleanupJobResult | CronJobResult
> {
  return withJobLock('expired-data-cleanup', async () => {
    const now = Date.now();
    const deleted = await db.transaction(async (tx) => ({
      ...(await pruneExpiredData(
        {
          mails: new Date(now - MAIL_RETENTION_MS),
          qiLogs: new Date(now - QI_LOG_RETENTION_MS),
          dungeonHistories: new Date(now - DUNGEON_HISTORY_RETENTION_MS),
          dungeonRuns: new Date(now - DUNGEON_RUN_RETENTION_MS),
          sectStipendClaims: new Date(now - SECT_STIPEND_CLAIM_RETENTION_MS),
          auctionListings: new Date(now - AUCTION_LISTING_RETENTION_MS),
          auctionBuyOrders: new Date(now - AUCTION_LISTING_RETENTION_MS),
          sectTaskHistory: new Date(now - SECT_TASK_HISTORY_RETENTION_MS),
          combatReplayBodies: new Date(now - COMBAT_V6_REPLAY_RETENTION_MS),
        },
        tx,
      )),
      transactionalMessages: await prunePublishedTransactionalMessages(
        new Date(now - TRANSACTIONAL_MESSAGE_RETENTION_MS),
        tx,
      ),
      messageConsumptions: await pruneMessageConsumptions(
        new Date(now - MESSAGE_CONSUMPTION_RETENTION_MS),
        tx,
      ),
    }));
    const allDeleted = {
      ...deleted,
      ...(await pruneShopSales(new Date(now - SHOP_PURCHASE_RETENTION_MS))),
      captchaEvents: await pruneCapEvents(now),
    };
    const processed = Object.values(allDeleted).reduce(
      (sum, count) => sum + count,
      0,
    );

    return {
      success: true,
      processed,
      skipped: false,
      deleted: allDeleted,
    };
  });
}
