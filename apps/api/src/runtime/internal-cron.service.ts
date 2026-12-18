import { BaixiaoStandings } from '@server/baixiao/application/BaixiaoStandings.js';
import { AlchemyContestPreparation } from '@server/alchemy-contest/application/AlchemyContestPreparation.js';
import { AlchemyContestSettlement } from '@server/alchemy-contest/application/AlchemyContestSettlement.js';
import { AiService } from '@nestjs/ai';
import { Inject, Injectable } from '@nestjs/common';
import { AuctionBuyOrderOperations } from '@server/auction/application/AuctionBuyOrderService.js';
import { AuctionOperations } from '@server/auction/application/AuctionService.js';
import { runScenarioGeneration } from '@server/dungeon/application/mystery/ScenarioLibrary.js';
import { pruneChatHistory } from '@server/lib/repositories/chatRepository.js';
import {
  runAuctionExpireJob,
  runShopAnalyticsJob,
  runExpiredDataCleanupJob,
  runMarketRefreshCronJob,
  runMaterialLibraryDailyGenerationJob,
  runRankRewardsJob,
  runResourceReplayCleanupJob,
  runSponsorshipAdminDigestJob,
  runSponsorshipCleanupJob,
  runSponsorshipReconcileJob,
} from '@server/runtime/jobs/internalCron.js';
import { redPacketService } from '@server/social/application/RedPacketService.js';
import { runSocialMaintenance } from '@server/social/social-lifecycle.js';
@Injectable()
export class InternalCronService {
  constructor(
    @Inject(AlchemyContestPreparation) private readonly alchemyPreparation: AlchemyContestPreparation,
    @Inject(AlchemyContestSettlement) private readonly alchemySettlement: AlchemyContestSettlement,
    @Inject(BaixiaoStandings) private readonly baixiao: BaixiaoStandings,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(AuctionOperations) private readonly auction: AuctionOperations,
    @Inject(AuctionBuyOrderOperations)
    private readonly buyOrders: AuctionBuyOrderOperations,
  ) {}

  alchemyContestPrepare() {
    return this.alchemyPreparation.prepare();
  }
  alchemyContestSettle() {
    return this.alchemySettlement.run();
  }

  baixiaoMeet() {
    return this.baixiao.run();
  }

  auctionExpire() {
    return runAuctionExpireJob(this.auction, this.buyOrders);
  }
  async chatMaintenance() {
    const packets = await redPacketService.expireDue();
    const messages = await pruneChatHistory();
    return { success: true, processed: packets + messages, skipped: false };
  }
  rankRewards(scheduledAt?: Date) {
    return runRankRewardsJob(scheduledAt);
  }
  marketRefresh() {
    return runMarketRefreshCronJob(this.ai);
  }
  resourceReplayCleanup() {
    return runResourceReplayCleanupJob();
  }
  shopAnalytics() {
    return runShopAnalyticsJob();
  }
  async expiredDataCleanup() {
    const result = await runExpiredDataCleanupJob();
    const social = await runSocialMaintenance();
    return { ...result, processed: result.processed + social };
  }
  materialLibraryGeneration(scheduledAt?: Date) {
    return runMaterialLibraryDailyGenerationJob(this.ai, scheduledAt);
  }
  dungeonScenarioGeneration() {
    return runScenarioGeneration(this.ai);
  }
  sponsorshipReconcile() {
    return runSponsorshipReconcileJob(false);
  }
  sponsorshipDeepReconcile() {
    return runSponsorshipReconcileJob(true);
  }
  sponsorshipCleanup() {
    return runSponsorshipCleanupJob();
  }
  sponsorshipAdminDigest() {
    return runSponsorshipAdminDigestJob();
  }
}
