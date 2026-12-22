import { AssistantsModule } from './assistants/assistants.module.js';
import { PartiesModule } from '@server/parties/parties.module.js';
import { InvasionModule } from '@server/invasion/invasion.module.js';
import { allowsLocalDevTools } from '@daoyou/contracts/dev-tools-access';
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { getRuntimeEnvironment } from '@server/lib/config/environment.js';
import { AccountModule } from './account/account.module.js';
import { AchievementsModule } from './achievements/achievements.module.js';
import { AdminModule } from './admin/admin.module.js';
import { BaixiaoModule } from './baixiao/baixiao.module.js';
import { AlchemyContestModule } from './alchemy-contest/alchemy-contest.module.js';
import { AlchemyModule } from './alchemy/alchemy.module.js';
import { ArenaModule } from './arena/arena.module.js';
import { AuctionModule } from './auction/auction.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BeastsModule } from './beasts/beasts.module.js';
import { BlackMarketModule } from './black-market/black-market.module.js';
import { CombatModule } from './combat/combat.module.js';
import { CommunityModule } from './community/community.module.js';
import { ConfigurationModule } from './config/configuration.module.js';
import { SharingModule } from './sharing/sharing.module.js';
import { CultivatorModule } from './cultivator/cultivator.module.js';
import { DevToolsModule } from './dev-tools/dev-tools.module.js';
import { DivinationModule } from './divination/divination.module.js';
import { DungeonModule } from './dungeon/dungeon.module.js';
import { EnemiesModule } from './enemies/enemies.module.js';
import { EnlightenmentModule } from './enlightenment/enlightenment.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { ForgingModule } from './forging/forging.module.js';
import { GenesisModule } from './genesis/genesis.module.js';
import { HealthModule } from './health/health.module.js';
import { ApiExceptionFilter } from './http/api-exception.filter.js';
import { HttpContextModule } from './http/http-context.module.js';
import { NotFoundModule } from './http/not-found.module.js';
import { RateLimitModule } from './http/rate-limit.module.js';
import { HuntsModule } from './hunts/hunts.module.js';
import { InscriptionsModule } from './inscriptions/inscriptions.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { LegacyItemsModule } from './legacy-items/legacy-items.module.js';
import { MailModule } from './mail/mail.module.js';
import { ManualsModule } from './manuals/manuals.module.js';
import { MarketModule } from './market/market.module.js';
import { MentorshipModule } from './mentorship/mentorship.module.js';
import { PlayVerificationModule } from './play-verification/play.module.js';
import { PlayerModule } from './player/player.module.js';
import { RankingsModule } from './rankings/rankings.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { ReputationShopModule } from './reputation-shop/reputation-shop.module.js';
import { ReshapeModule } from './reshape/reshape.module.js';
import { RuntimeModule } from './runtime/runtime.module.js';
import { SectsModule } from './sects/sects.module.js';
import { TradesModule } from "./trades/trades.module.js";
import { SocialModule } from './social/social.module.js';
import { SpiritFieldModule } from './spirit-field/spirit-field.module.js';
import { SponsorshipModule } from './sponsorship/sponsorship.module.js';
import { StoryModule } from './story/story.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { TowerModule } from './tower/tower.module.js';
import { TransferModule } from './transfer/transfer.module.js';
import { WandererModule } from './wanderer/wanderer.module.js';

@Module({
  imports: [
    ConfigurationModule,
    HttpContextModule,
    RateLimitModule,
    ...(allowsLocalDevTools(
      getRuntimeEnvironment().APP_ENV,
      getRuntimeEnvironment().NODE_ENV,
    )
      ? [DevToolsModule]
      : []),
    AuthModule,
    SponsorshipModule,
    GenesisModule,
    ReshapeModule,
    CommunityModule,
    EnemiesModule,
    RankingsModule,
    AccountModule,
    AchievementsModule,
    AdminModule,
    AuctionModule,
    BlackMarketModule,
    MarketModule,
    ReputationShopModule,
    AssistantsModule,
    SpiritFieldModule,
    AlchemyModule,
    AlchemyContestModule,
    BaixiaoModule,
    InvasionModule,
    PartiesModule,
    EnlightenmentModule,
    ForgingModule,
    InscriptionsModule,
    ArenaModule,
    HealthModule,
    RuntimeModule,
    DivinationModule,
    PlayVerificationModule,
    RealtimeModule,
    PlayerModule,
    SocialModule,
    TradesModule,
    MentorshipModule,
    StoryModule,
    TasksModule,
    MailModule,
    CultivatorModule,
    SharingModule,
    FeedbackModule,
    CombatModule,
    SectsModule,
    BeastsModule,
    InventoryModule,
    LegacyItemsModule,
    ManualsModule,
    HuntsModule,
    WandererModule,
    DungeonModule,
    TowerModule,
    TransferModule,
    // Namespace authorization fallbacks must follow every concrete route.
    NotFoundModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: ApiExceptionFilter }],
})
export class AppModule {}
