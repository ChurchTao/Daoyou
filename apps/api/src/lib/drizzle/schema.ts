import type { ShopOverview, ShopSalesRow, ShopSalesDetail } from '@daoyou/contracts/admin/shop-analytics';
import type { DirectMessageExt } from '@daoyou/contracts/direct-messages';
import type { TradeSide, TradeStatus } from '@daoyou/contracts/trades';
import type { FormationId, FormationSelection, FormationSnapshot } from '@daoyou/game-domain/formations';
import type { InvasionCard, InvasionCards, InvasionMember, InvasionPhase, InvasionRewardSummary } from '@daoyou/game-domain/invasion';
import type { RealmStage, RealmType } from '@daoyou/constants/realms';
import type {
  BaixiaoAnswer, BaixiaoFinish, BaixiaoPaperSlot, BaixiaoQuestionData, BaixiaoResources, BaixiaoReward, BaixiaoScore,
} from '@daoyou/game-domain/baixiao/meet';
import type { BaixiaoQuestionStatus } from '@daoyou/contracts/baixiao/meet';
import type { ContestAttempt, ContestCompletionReward, ContestPaper, ContestStandingDetail } from '@daoyou/game-domain/alchemy/contest';
import type { PlayerJournalEvent } from '@daoyou/contracts/player/journal';
import type { AvatarFailure, AvatarJobStatus } from '@daoyou/contracts/player/avatar';
import type { AiUsageCredentialSource, AiUsagePricingSnapshot } from '@daoyou/contracts/admin/ai-usage';
import type { AdminCaptchaOutcome, AdminCaptchaRejectionReason, AdminCaptchaSignals, AdminCaptchaStage } from '@daoyou/contracts/admin/captcha';
import type { CultivatorManualStateV1 } from '@daoyou/game-domain/manuals';
import type { StoryStatus, StoryTrack } from '@daoyou/game-domain/story';
import type {
  SystemMailConditions,
  MailAttachment,
} from '@daoyou/game-domain/mail';
import type { RewardSelection } from '@daoyou/game-domain/rewards';
import type { ItemGrant } from '@daoyou/game-domain/inventory';
import type { StoredTowerWeek } from '@daoyou/game-domain/tower';
import type { TowerClaims } from '@daoyou/game-rules/tower';
import type { DivinationDice, DivinationDirection } from '@daoyou/game-domain/divination';
import type { WildEncounter } from '@daoyou/game-domain/wild';
import type { WildRuntime } from '@daoyou/contracts/combat/wild';
import type {
  AutoBookV2,
  AutoStrategy,
  AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CombatV6ReplayV1 } from '@daoyou/game-domain/combat/replay';
import type { MysteryCaseFile } from '@daoyou/game-domain/dungeon/mystery';
import type {
  ResourceChangeOperation,
  ResourceScopeKind,
  ResourceTopic,
} from '@daoyou/contracts/resources';
import type { BeastLineup, SummonedBeast } from '@daoyou/game-domain/beasts';
import type { LegacySpiritFieldPlotState } from '@daoyou/game-domain/legacy/spirit-field';
import type { SpiritGardenState } from '@daoyou/game-domain/spirit-field';
import type {
  ItemLibraryEditorConfig,
  ItemLibraryPayload,
} from '@daoyou/game-domain/items/catalog';
import type { SponsorshipTierId } from '@daoyou/game-domain/sponsorship';
import type { WorldChatMessageChannel, WorldChatMessageType, WorldChatPayload, WorldChatReply, WorldChatMessageDTO } from '@daoyou/contracts/world-chat';
import type {
  AlchemyFormulaBlueprint,
  AlchemyFormulaMastery,
  AlchemyFormulaPattern,
  PillFamily,
} from '@daoyou/game-domain/consumables';
import { sql, type SQLWrapper } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  cidr,
  date,
  doublePrecision,
  foreignKey,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// ===== 新一代修仙游戏数据库 Schema =====
// 基于 basic.md 中的新 Cultivator 模型设计

// Keep ownership for moderation even after an account or beast disappears.
export const shareSnapshots = pgTable('wanjiedaoyou_share_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  token: varchar('token', { length: 22 }).notNull().unique(),
  userId: uuid('user_id').notNull(),
  cultivatorId: uuid('cultivator_id').notNull(),
  template: varchar('template', { length: 48 }).$type<'cultivator_portrait_v1' | 'beast_aptitude_v1'>().notNull(),
  subjectId: uuid('subject_id').notNull(),
  contentHash: varchar('content_hash', { length: 64 }).notNull(),
  status: varchar('status', { length: 16 }).$type<'pending' | 'published' | 'failed' | 'removed'>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  leaseUntil: timestamp('lease_until', { withTimezone: true, precision: 3 }),
}, (t) => [
  uniqueIndex('share_snapshot_content_idx').on(t.cultivatorId, t.template, t.subjectId, t.contentHash),
  index('share_snapshot_account_idx').on(t.userId, t.createdAt),
  check('share_snapshot_status', sql`${t.status} in ('pending', 'published', 'failed', 'removed')`),
  check('share_snapshot_template', sql`${t.template} in ('cultivator_portrait_v1', 'beast_aptitude_v1')`),
  check('share_snapshot_token', sql`${t.token} ~ '^[A-Za-z0-9_-]{22}$'`),
]);

export const playerAcquisitions = pgTable('wanjiedaoyou_player_acquisitions', {
  userId: uuid('user_id').primaryKey(),
  source: varchar('source', { length: 64 }).notNull(),
  medium: varchar('medium', { length: 64 }),
  campaign: varchar('campaign', { length: 64 }),
  content: varchar('content', { length: 64 }),
  landing: varchar('landing', { length: 64 }).notNull(),
  touchedAt: timestamp('touched_at', { withTimezone: true }).notNull(),
  registeredAt: timestamp('registered_at', { withTimezone: true }).notNull(),
});

export const playerActivityDaily = pgTable('wanjiedaoyou_player_activity_daily', {
  userId: uuid('user_id').notNull(),
  activityDate: date('activity_date').notNull(),
  firstActiveAt: timestamp('first_active_at', { withTimezone: true }).notNull(),
  firstActivityType: varchar('first_activity_type', { length: 64 }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.activityDate] }),
  index('player_activity_date_idx').on(t.activityDate, t.userId),
]);

export const playerMilestones = pgTable('wanjiedaoyou_player_milestones', {
  userId: uuid('user_id').notNull(),
  milestone: varchar('milestone', { length: 64 }).notNull(),
  achievedAt: timestamp('achieved_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.milestone] }),
  index('player_milestone_time_idx').on(t.milestone, t.achievedAt),
]);

// Retention counts belong to the cohort's start date, not the return date.
export const growthDailyStats = pgTable('wanjiedaoyou_growth_daily_stats', {
  day: date('day').notNull(),
  metric: varchar('metric', { length: 64 }).notNull(),
  channel: varchar('channel', { length: 64 }).notNull(),
  total: integer('total').notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.metric, t.channel] })]);

export const captchaEvents = pgTable('wanjiedaoyou_captcha_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  occurredAt: timestamp('occurred_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  sceneId: varchar('scene_id', { length: 64 }).notNull(),
  stage: varchar('stage', { length: 12 }).$type<AdminCaptchaStage>().notNull(),
  outcome: varchar('outcome', { length: 12 }).$type<AdminCaptchaOutcome>().notNull(),
  reason: varchar('reason', { length: 32 }).$type<AdminCaptchaRejectionReason>(),
  reasonCode: varchar('reason_code', { length: 64 }),
  policyVersion: varchar('policy_version', { length: 16 }).notNull(),
  challengeRef: varchar('challenge_ref', { length: 32 }),
  serverMs: integer('server_ms'),
  challengeAgeMs: integer('challenge_age_ms'),
  browser: varchar('browser', { length: 64 }),
  os: varchar('os', { length: 64 }),
  device: varchar('device', { length: 32 }),
  ipNetwork: cidr('ip_network'),
  ipSource: varchar('ip_source', { length: 12 }).$type<'proxy' | 'local'>(),
  signals: jsonb('signals').$type<AdminCaptchaSignals>(),
  accountId: uuid('account_id'),
  matchWeek: date('match_week'),
  questionPosition: integer('question_position'),
}, (table) => [
  index('captcha_events_time_idx').on(table.occurredAt, table.id),
  index('captcha_events_scene_time_idx').on(table.sceneId, table.occurredAt, table.id),
  index('captcha_events_outcome_time_idx').on(table.outcome, table.occurredAt, table.id),
  check('captcha_events_stage_outcome_check', sql`(${table.stage} = 'challenge' and ${table.outcome} in ('issued', 'unavailable')) or (${table.stage} = 'redeem' and ${table.outcome} in ('passed', 'rejected', 'unavailable'))`),
]);

export const captchaEventDetails = pgTable('wanjiedaoyou_captcha_event_details', {
  eventId: uuid('event_id').primaryKey().references(() => captchaEvents.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true, precision: 3 }).notNull(),
  userAgent: varchar('user_agent', { length: 512 }),
  ip: inet('ip'),
}, (table) => [
  index('captcha_event_details_expiry_idx').on(table.expiresAt),
]);

export const aiUsageEvents = pgTable(
  'wanjiedaoyou_ai_usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    sceneId: varchar('scene_id', { length: 120 }).notNull(),
    credentialSource: varchar('credential_source', { length: 12 })
      .$type<AiUsageCredentialSource>()
      .notNull(),
    provider: varchar('provider', { length: 120 }).notNull(),
    modelId: varchar('model_id', { length: 240 }).notNull(),
    modelAlias: varchar('model_alias', { length: 120 }),
    step: integer('step').notNull(),
    attempt: integer('attempt').notNull(),
    fallback: boolean('fallback').notNull(),
    stream: boolean('stream').notNull(),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull(),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull(),
    totalTokens: bigint('total_tokens', { mode: 'number' }).notNull(),
    cachedInputTokens: bigint('cached_input_tokens', { mode: 'number' }).notNull(),
    reasoningTokens: bigint('reasoning_tokens', { mode: 'number' }).notNull(),
    durationMs: bigint('duration_ms', { mode: 'number' }).notNull(),
    finishReason: varchar('finish_reason', { length: 100 }).notNull(),
    estimatedCost: numeric('estimated_cost'),
    currency: varchar('currency', { length: 12 }),
    pricingSnapshot: jsonb('pricing_snapshot').$type<AiUsagePricingSnapshot>(),
  },
  (table) => [
    index('ai_usage_events_source_recorded_idx').on(table.credentialSource, table.recordedAt),
    index('ai_usage_events_scene_recorded_idx').on(table.sceneId, table.recordedAt),
    index('ai_usage_events_provider_model_recorded_idx').on(table.provider, table.modelId, table.recordedAt),
    index('ai_usage_events_recorded_idx').on(table.recordedAt),
    check('ai_usage_events_source_check', sql`${table.credentialSource} in ('server', 'byok')`),
    check('ai_usage_events_counts_check', sql`${table.step} >= 0 and ${table.attempt} >= 1 and ${table.inputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.totalTokens} >= 0 and ${table.cachedInputTokens} >= 0 and ${table.reasoningTokens} >= 0 and ${table.durationMs} >= 0`),
    check('ai_usage_events_cost_check', sql`(${table.estimatedCost} is null and ${table.currency} is null and ${table.pricingSnapshot} is null) or (${table.estimatedCost} is not null and ${table.estimatedCost} >= 0 and ${table.currency} is not null and ${table.pricingSnapshot} is not null)`),
  ],
);

export const cultivatorAvatars = pgTable(
  'wanjiedaoyou_cultivator_avatars',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    cultivatorId: uuid('cultivator_id').notNull(),
    requestId: uuid('request_id').notNull(),
    description: varchar('description', { length: 120 }).notNull(),
    reservedItem: jsonb('reserved_item').$type<ItemGrant>(),
    status: varchar('status', { length: 12 }).$type<AvatarJobStatus>().notNull().default('queued'),
    likeCount: integer('like_count').notNull().default(0),
    failure: varchar('failure', { length: 12 }).$type<AvatarFailure>(),
    refundLocation: varchar('refund_location', { length: 8 }).$type<'bag' | 'storage'>(),
    sourceUrl: text('source_url'),
    processingAttempts: integer('processing_attempts').notNull().default(0),
    cleanupPending: boolean('cleanup_pending').notNull().default(false),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('cultivator_avatars_request_idx').on(table.userId, table.requestId),
    uniqueIndex('cultivator_avatars_pending_user_idx').on(table.userId)
      .where(sql`${table.status} in ('queued', 'generating', 'processing')`),
    index('cultivator_avatars_user_created_idx').on(table.userId, table.createdAt, table.id),
    index('cultivator_avatars_work_idx').on(table.status, table.leaseUntil, table.createdAt),
    index('cultivator_avatars_rank_idx')
      .on(table.likeCount.desc(), table.createdAt, table.id)
      .where(sql`${table.status} = 'ready' and ${table.deletedAt} is null and ${table.likeCount} > 0`),
    check('cultivator_avatars_like_count_valid', sql`${table.likeCount} >= 0`),
  ],
);

export const cultivatorAvatarLikes = pgTable(
  'wanjiedaoyou_cultivator_avatar_likes',
  {
    avatarId: uuid('avatar_id').notNull().references(() => cultivatorAvatars.id, { onDelete: 'cascade' }),
    voterUserId: uuid('voter_user_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.avatarId, table.voterUserId] }),
    index('cultivator_avatar_likes_voter_idx').on(table.voterUserId, table.avatarId),
  ],
);

// 角色主表
export const cultivators = pgTable(
  'wanjiedaoyou_cultivators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    avatarId: uuid('avatar_id').references(() => cultivatorAvatars.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 100 }).notNull(),
    title: varchar('title', { length: 50 }),
    gender: varchar('gender', { length: 10 }), // 男 | 女 | 无
    origin: varchar('origin', { length: 100 }),
    personality: text('personality'),
    background: text('background'),
    prompt: text('prompt').notNull(), // 用户原始输入
    playerRace: varchar('player_race', { length: 32 })
      .notNull()
      .default('human'),
    raceNarrative: text('race_narrative'),

    // 境界相关
    realm: varchar('realm', { length: 20 }).notNull(), // 炼气 | 筑基 | 金丹 | ...
    realm_stage: varchar('realm_stage', { length: 10 }).notNull(), // 初期 | 中期 | 后期 | 圆满
    age: integer('age').notNull().default(18),
    lifespan: integer('lifespan').notNull().default(100),
    closedDoorYearsTotal: integer('closed_door_years_total').default(0),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    diedAt: timestamp('died_at'),

    // 基础属性
    vitality: integer('vitality').notNull(),
    strength: integer('strength').notNull().default(10),
    spirit: integer('spirit').notNull(),
    endurance: integer('endurance').notNull().default(10),
    speed: integer('speed').notNull(),
    willpower: integer('willpower').notNull(),
    unallocatedAttributePoints: integer('unallocated_attribute_points')
      .notNull()
      .default(0),

    activeAttributePlanSlot: integer('active_attribute_plan_slot').notNull().default(1),

    spirit_stones: integer('spirit_stones').notNull().default(0), // 灵石
    reputation: integer('reputation').notNull().default(0), // 声望
    qi: integer('qi').notNull().default(200), // 天地灵气
    qiLastRefreshedAt: timestamp('qi_last_refreshed_at').notNull().defaultNow(),
    last_yield_at: timestamp('last_yield_at').defaultNow(),
    lastActiveAt: timestamp('last_active_at'),
    balance_notes: text('balance_notes'),

    // 角色当前状态（用于存储战斗/副本中产生的持久状态）
    condition: jsonb('condition').notNull().default({}),
    gameSettings: jsonb('game_settings').notNull().default({}),

    // 修为进度系统
    cultivation_progress: jsonb('cultivation_progress').default({}),

    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check('cultivators_active_attribute_plan_slot_positive', sql`${table.activeAttributePlanSlot} > 0`),
    index('cultivators_user_status_updated_idx').on(
      table.userId,
      table.status,
      table.updatedAt,
    ),
    index('cultivators_status_created_idx').on(table.status, table.createdAt),
    index('cultivators_name_idx').on(table.name),
    index('cultivators_status_spirit_stones_idx').on(
      table.status,
      table.spirit_stones,
    ),
  ],
);

export const assistantWeeks = pgTable('wanjiedaoyou_assistant_weeks', {
  week: date('week').primaryKey(),
  revision: text('revision').notNull(),
  ids: jsonb('ids').$type<string[]>().notNull(),
});

export const assistantUnlocks = pgTable('wanjiedaoyou_assistant_unlocks', {
  cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
  assistantId: text('assistant_id').notNull(),
  source: text('source').notNull(),
  price: integer('price').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.cultivatorId, table.assistantId] }),
  check('assistant_price_nonnegative', sql`${table.price} >= 0`),
]);

export const assistantBooks = pgTable('wanjiedaoyou_assistant_books', {
  cultivatorId: uuid('cultivator_id').primaryKey().references(() => cultivators.id, { onDelete: 'cascade' }),
  book: jsonb('book').$type<import('@daoyou/game-domain/assistants').AssistantBook>().notNull(),
});

export const cultivatorAttributePlans = pgTable(
  'wanjiedaoyou_cultivator_attribute_plans',
  {
    cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
    slot: integer('slot').notNull(),
    vitality: integer('vitality').notNull(),
    strength: integer('strength').notNull(),
    spirit: integer('spirit').notNull(),
    endurance: integer('endurance').notNull(),
    speed: integer('speed').notNull(),
    willpower: integer('willpower').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cultivatorId, table.slot] }),
    check('cultivator_attribute_plans_slot_positive', sql`${table.slot} > 0`),
    check(
      'cultivator_attribute_plans_points_nonnegative',
      sql`least(${table.vitality}, ${table.strength}, ${table.spirit}, ${table.endurance}, ${table.speed}, ${table.willpower}) >= 0`,
    ),
  ],
);

export const transferTrustedServers = pgTable('wanjiedaoyou_transfer_trusted_servers', {
  id: uuid('id').primaryKey().defaultRandom(),
  serverId: varchar('server_id', { length: 160 }).notNull().unique(),
  signingPublicKey: text('signing_public_key').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  createdBy: uuid('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const transferImportRequests = pgTable('wanjiedaoyou_transfer_import_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  status: varchar('status', { length: 20 }).$type<'issued' | 'pending' | 'imported' | 'rejected'>().notNull().default('issued'),
  challenge: text('challenge').notNull(),
  package: text('package'),
  packageHash: varchar('package_hash', { length: 64 }),
  sourceServerId: varchar('source_server_id', { length: 160 }),
  sourceCultivatorId: uuid('source_cultivator_id'),
  preview: jsonb('preview'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  reviewedBy: uuid('reviewed_by'),
  reviewNote: text('review_note'),
  importedCultivatorId: uuid('imported_cultivator_id').references(() => cultivators.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('transfer_import_status_created_idx').on(table.status, table.createdAt),
  uniqueIndex('transfer_import_source_character_unique').on(table.sourceServerId, table.sourceCultivatorId).where(sql`${table.status} = 'imported'`),
]);

export const transferExports = pgTable('wanjiedaoyou_transfer_exports', {
  id: uuid('id').primaryKey().defaultRandom(),
  cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id),
  targetServerId: varchar('target_server_id', { length: 160 }).notNull(),
  targetRequestId: uuid('target_request_id').notNull(),
  challenge: text('challenge').notNull(),
  package: text('package').notNull(),
  status: varchar('status', { length: 20 }).$type<'pending' | 'imported' | 'rejected'>().notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('transfer_export_cultivator_unique').on(table.cultivatorId).where(sql`${table.status} <> 'rejected'`),
  uniqueIndex('transfer_export_target_request_unique').on(table.targetServerId, table.targetRequestId),
]);

export const cultivatorAutoStrategies = pgTable(
  'wanjiedaoyou_cultivator_auto_strategies',
  {
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    pathId: varchar('path_id', { length: 160 }).notNull(),
    strategy: jsonb('strategy')
      .$type<AutoBookV2 | AutoStrategyBook | AutoStrategy>()
      .notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.cultivatorId, table.pathId] })],
);

export const autoStrategyShares = pgTable(
  'wanjiedaoyou_auto_strategy_shares',
  {
    code: varchar('code', { length: 12 }).primaryKey(),
    cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
    digest: varchar('digest', { length: 64 }).notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('auto_strategy_share_owner_digest').on(table.cultivatorId, table.digest)],
);

// 个人灵田领域聚合：不再寄生 cultivators.game_settings。
export const spiritFields = pgTable(
  'wanjiedaoyou_spirit_fields',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    selfHarvestCount: integer('self_harvest_count').notNull().default(0),
    totalCareCount: integer('total_care_count').notNull().default(0),
    starterClaimed: boolean('starter_claimed').notNull().default(false),
    plots: jsonb('plots').$type<LegacySpiritFieldPlotState[]>().notNull().default([]),
    // Null retains legacy plots; reads only project unknown occupants until an explicit write.
    garden: jsonb('garden').$type<SpiritGardenState>(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('spirit_fields_cultivator_uidx').on(table.cultivatorId),
    index('spirit_fields_updated_idx').on(table.updatedAt),
  ],
);

export type AccountDeletionStatus = 'pending' | 'completed';

// 账号注销留档：不关联 Better Auth 或角色外键，确保账号删除后仍可用于后续清理。
export const accountDeletionRecords = pgTable(
  'wanjiedaoyou_account_deletion_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    cultivatorIds: uuid('cultivator_ids').array().notNull(),
    status: varchar('status', { length: 20 })
      .$type<AccountDeletionStatus>()
      .notNull()
      .default('pending'),
    requestedAt: timestamp('requested_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
    socialCleanupStatus: varchar('social_cleanup_status', { length: 16 })
      .$type<'pending' | 'completed'>().notNull().default('pending'),
    socialCleanupAttempts: integer('social_cleanup_attempts').notNull().default(0),
    socialCleanupError: text('social_cleanup_error'),
    socialCleanupCompletedAt: timestamp('social_cleanup_completed_at'),
  },
  (table) => [
    uniqueIndex('account_deletion_records_user_uidx').on(table.userId),
    index('account_deletion_records_status_requested_idx').on(
      table.status,
      table.requestedAt,
    ),
  ],
);

export const playVerificationAccounts = pgTable('wanjiedaoyou_play_verification_accounts', {
  userId: uuid('user_id').primaryKey(),
  round: integer('round').notNull().default(1),
  elapsedMs: integer('elapsed_ms').notNull().default(0),
  checkpoint: bigint('checkpoint', { mode: 'number' }).notNull().default(0),
  liveUntil: bigint('live_until', { mode: 'number' }).notNull().default(0),
  failures: integer('failures').notNull().default(0),
  retryAt: bigint('retry_at', { mode: 'number' }).notNull().default(0),
  lastReceipt: jsonb('last_receipt').$type<{ challengeId: string; sessionId: string; gained: number }>(),
});

export const qiLogs = pgTable(
  'wanjiedaoyou_qi_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    actionInstanceId: varchar('action_instance_id', { length: 128 }).notNull(),
    status: varchar('status', { length: 32 }).notNull(),
    qiCost: integer('qi_cost').notNull().default(0),
    qiGain: integer('qi_gain').notNull().default(0),
    qiBefore: integer('qi_before').notNull(),
    qiAfter: integer('qi_after').notNull(),
    source: varchar('source', { length: 64 }),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('qi_logs_action_instance_uidx').on(table.actionInstanceId),
    index('qi_logs_cultivator_created_idx').on(
      table.cultivatorId,
      table.createdAt,
    ),
    index('qi_logs_status_created_idx').on(table.status, table.createdAt),
  ],
);

export const resourceScopes = pgTable(
  'wanjiedaoyou_resource_scopes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scopeKind: varchar('scope_kind', { length: 24 })
      .$type<ResourceScopeKind>()
      .notNull(),
    scopeKey: varchar('scope_key', { length: 128 }).notNull(),
    scopeVersion: bigint('scope_version', { mode: 'number' })
      .notNull()
      .default(0),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('resource_scopes_kind_key_unique').on(
      table.scopeKind,
      table.scopeKey,
    ),
  ],
);

export const resourceVersions = pgTable(
  'wanjiedaoyou_resource_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scopeId: uuid('scope_id')
      .references(() => resourceScopes.id, { onDelete: 'cascade' })
      .notNull(),
    resourceKey: varchar('resource_key', { length: 96 })
      .$type<ResourceTopic>()
      .notNull(),
    version: bigint('version', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('resource_versions_scope_key_unique').on(
      table.scopeId,
      table.resourceKey,
    ),
    index('resource_versions_resource_idx').on(table.resourceKey),
  ],
);

export const sectMemberships = pgTable(
  'wanjiedaoyou_sect_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    sectId: varchar('sect_id', { length: 64 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('prospect'),
    experiencedAt: timestamp('experienced_at'),
    joinedAt: timestamp('joined_at'),
    contribution: integer('contribution').notNull().default(0),
    lifetimeContribution: integer('lifetime_contribution').notNull().default(0),
    discipleRank: varchar('disciple_rank', { length: 16 })
      .notNull()
      .default('registered'),
    office: varchar('office', { length: 16 }).notNull().default('none'),
    promotedAt: timestamp('promoted_at'),
    configVersion: integer('config_version').notNull().default(2),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('sect_memberships_cultivator_sect_unique').on(
      table.cultivatorId,
      table.sectId,
    ),
    uniqueIndex('sect_memberships_active_cultivator_unique')
      .on(table.cultivatorId)
      .where(sql`${table.status} = 'active'`),
    index('sect_memberships_sect_status_idx').on(table.sectId, table.status),
  ],
);

export const sectFacilities = pgTable(
  'wanjiedaoyou_sect_facilities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sectId: varchar('sect_id', { length: 64 }).notNull(),
    facilityKey: varchar('facility_key', { length: 32 }).notNull(),
    level: integer('level').notNull().default(1),
    progress: integer('progress').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('sect_facilities_sect_key_unique').on(
      table.sectId,
      table.facilityKey,
    ),
  ],
);

export const transactionalMessages = pgTable(
  'wanjiedaoyou_transactional_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageKey: varchar('message_key', { length: 128 }).notNull(),
    destination: varchar('destination', { length: 160 }).notNull(),
    payload: jsonb('payload').notNull(),
    deduplicationKey: varchar('deduplication_key', { length: 256 }),
    publishedAt: timestamp('published_at'),
    publishAttempts: integer('publish_attempts').notNull().default(0),
    lastPublishError: text('last_publish_error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('transactional_messages_dedupe_unique')
      .on(table.messageKey, table.deduplicationKey)
      .where(sql`${table.deduplicationKey} is not null`),
    index('transactional_messages_pending_idx')
      .on(table.createdAt)
      .where(sql`${table.publishedAt} is null`),
  ],
);

// The single counter row is locked until commit, so its sequence is a safe replay watermark.
export const chatSequence = pgTable('wanjiedaoyou_chat_sequence', {
  key: varchar('key', { length: 16 }).primaryKey(),
  value: bigint('value', { mode: 'number' }).notNull().default(0),
});

export const chatMessages = pgTable('wanjiedaoyou_chat_messages', {
  id: varchar('id', { length: 160 }).primaryKey(),
  sequence: bigint('sequence', { mode: 'number' }).notNull(),
  channel: varchar('channel', { length: 16 }).$type<WorldChatMessageChannel>().notNull(),
  sectId: varchar('sect_id', { length: 64 }),
  senderUserId: varchar('sender_user_id', { length: 128 }).notNull(),
  senderCultivatorId: uuid('sender_cultivator_id'),
  senderName: varchar('sender_name', { length: 100 }).notNull(),
  senderRealm: varchar('sender_realm', { length: 32 }).notNull(),
  senderRealmStage: varchar('sender_realm_stage', { length: 16 }).notNull(),
  messageType: varchar('message_type', { length: 32 }).$type<WorldChatMessageType>().notNull(),
  textContent: text('text_content'),
  payload: jsonb('payload').$type<WorldChatPayload>().notNull(),
  reply: jsonb('reply').$type<WorldChatReply>(),
  clientMessageId: uuid('client_message_id'),
  requestFingerprint: varchar('request_fingerprint', { length: 64 }),
  status: varchar('status', { length: 16 }).$type<'active' | 'hidden' | 'deleted'>().notNull().default('active'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => [
  uniqueIndex('chat_messages_sequence_unique').on(table.sequence),
  uniqueIndex('chat_messages_client_unique').on(table.senderUserId, table.clientMessageId).where(sql`${table.clientMessageId} is not null`),
  index('chat_messages_channel_sequence_idx').on(table.channel, table.sectId, table.sequence),
  index('chat_messages_created_idx').on(table.createdAt),
]);

// Account-owned financial receipts deliberately have no cascading character/message FK.
export const chatRedPackets = pgTable('wanjiedaoyou_chat_red_packets', {
  id: uuid('id').primaryKey().defaultRandom(),
  messageId: uuid('message_id').notNull(),
  messageSnapshot: jsonb('message_snapshot').$type<WorldChatMessageDTO>(),
  senderUserId: uuid('sender_user_id').notNull(),
  senderCultivatorId: uuid('sender_cultivator_id').notNull(),
  clientMessageId: uuid('client_message_id').notNull(),
  requestFingerprint: varchar('request_fingerprint', { length: 64 }).notNull(),
  channel: varchar('channel', { length: 16 }).$type<'world' | 'sect'>().notNull(),
  sectId: varchar('sect_id', { length: 64 }),
  amount: integer('amount').notNull(),
  count: integer('count').notNull(),
  amounts: jsonb('amounts').$type<number[]>().notNull(),
  maxRealm: varchar('max_realm', { length: 30 }),
  mode: varchar('mode', { length: 16 }).$type<'random' | 'equal'>().notNull(),
  greeting: varchar('greeting', { length: 100 }).notNull(),
  remainingAmount: integer('remaining_amount').notNull(),
  remainingCount: integer('remaining_count').notNull(),
  status: varchar('status', { length: 16 }).$type<'open' | 'exhausted' | 'expired'>().notNull().default('open'),
  revision: integer('revision').notNull().default(0),
  refundStatus: varchar('refund_status', { length: 16 }).$type<'none' | 'pending' | 'refunded'>().notNull().default('none'),
  refundAmount: integer('refund_amount').notNull().default(0),
  refundCultivatorId: uuid('refund_cultivator_id'),
  refundedAt: timestamp('refunded_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  expiresAt: timestamp('expires_at').notNull(),
}, (table) => [
  uniqueIndex('chat_red_packets_request_unique').on(table.senderUserId, table.clientMessageId),
  index('chat_red_packets_expiry_idx').on(table.status, table.expiresAt),
  index('chat_red_packets_refunds_idx').on(table.senderUserId, table.refundStatus),
  check('chat_red_packets_amounts_check', sql`${table.amount} >= 50000 and ${table.amount} <= 10000000 and ${table.count} >= 1 and ${table.count} <= 100 and ${table.remainingAmount} >= 0 and ${table.remainingCount} >= 0 and ${table.remainingCount} <= ${table.count} and ${table.refundAmount} >= 0`),
]);

export const chatRedPacketClaims = pgTable('wanjiedaoyou_chat_red_packet_claims', {
  id: uuid('id').primaryKey().defaultRandom(),
  packetId: uuid('packet_id').notNull().references(() => chatRedPackets.id, { onDelete: 'restrict' }),
  claimerUserId: uuid('claimer_user_id').notNull(),
  cultivatorId: uuid('cultivator_id').notNull(),
  senderName: varchar('sender_name', { length: 100 }).notNull(),
  amount: integer('amount').notNull(),
  claimedAt: timestamp('claimed_at').notNull().defaultNow(),
}, (table) => [
  uniqueIndex('chat_red_packet_claims_account_unique').on(table.packetId, table.claimerUserId),
  check('chat_red_packet_claims_amount_check', sql`${table.amount} > 0`),
]);

export const messageConsumptions = pgTable(
  'wanjiedaoyou_message_consumptions',
  {
    consumerName: varchar('consumer_name', { length: 96 }).notNull(),
    messageId: uuid('message_id').notNull(),
    messageKey: varchar('message_key', { length: 128 }).notNull(),
    processedAt: timestamp('processed_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.consumerName, table.messageId] }),
    index('message_consumptions_processed_idx').on(table.processedAt),
  ],
);

export const sectTaskRecords = pgTable(
  'wanjiedaoyou_sect_task_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    membershipId: uuid('membership_id')
      .references(() => sectMemberships.id, { onDelete: 'cascade' })
      .notNull(),
    taskId: varchar('task_id', { length: 64 }).notNull(),
    kind: varchar('kind', { length: 16 }).notNull(),
    periodKey: varchar('period_key', { length: 16 }).notNull(),
    attempt: integer('attempt').notNull().default(1),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    progress: integer('progress').notNull().default(0),
    payload: jsonb('payload').notNull().default({}),
    detailsExpired: boolean('details_expired').notNull().default(false),
    completedAt: timestamp('completed_at'),
    claimedAt: timestamp('claimed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('sect_task_membership_period_task_attempt_unique').on(
      table.membershipId,
      table.periodKey,
      table.taskId,
      table.attempt,
    ),
    index('sect_task_membership_kind_period_idx').on(
      table.membershipId,
      table.kind,
      table.periodKey,
    ),
    index('sect_task_unsettled_battle_idx')
      .on(table.membershipId)
      .where(sql`${table.payload}->'executorData'->>'activeBattleId' IS NOT NULL
        AND ${table.payload}->'executorData'->>'battleSettled' = 'false'`),
    index('sect_task_history_retention_idx')
      .on(table.updatedAt, table.id)
      .where(sql`NOT ${table.detailsExpired} AND ${table.kind} IN ('daily', 'weekly')
        AND (${table.status} = 'abandoned' OR (${table.status} = 'completed' AND ${table.claimedAt} IS NOT NULL))`),
  ],
);

export const sectStipendClaims = pgTable(
  'wanjiedaoyou_sect_stipend_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    membershipId: uuid('membership_id')
      .references(() => sectMemberships.id, { onDelete: 'cascade' })
      .notNull(),
    weekKey: varchar('week_key', { length: 10 }).notNull(),
    spiritStones: integer('spirit_stones').notNull(),
    claimedAt: timestamp('claimed_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sect_stipend_member_week_unique').on(
      table.membershipId,
      table.weekKey,
    ),
    index('sect_stipend_claimed_idx').on(table.claimedAt),
  ],
);

// ===== 角色资产与宗门战斗进度 =====
export const cultivatorBeasts = pgTable(
  'wanjiedaoyou_cultivator_beasts',
  {
    id: uuid('id').primaryKey(),
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    individual: jsonb('individual')
      .$type<Omit<SummonedBeast, 'id' | 'ownerCultivatorId'>>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('cultivator_beasts_owner_idx').on(table.cultivatorId)],
);

export const cultivatorBeastFusions = pgTable(
  'wanjiedaoyou_cultivator_beast_fusions',
  {
    id: uuid('id').primaryKey(),
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').notNull(),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    parents: jsonb('parents').$type<[SummonedBeast, SummonedBeast]>().notNull(),
    result: jsonb('result').$type<SummonedBeast>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('cultivator_beast_fusions_request_unique').on(
      table.cultivatorId,
      table.requestId,
    ),
  ],
);

export const cultivatorBeastLineups = pgTable(
  'wanjiedaoyou_cultivator_beast_lineups',
  {
    cultivatorId: uuid('cultivator_id')
      .primaryKey()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    lineup: jsonb('lineup').$type<BeastLineup>().notNull(),
    starterClaimedAt: timestamp('starter_claimed_at', { withTimezone: true }),
  },
);

export const sectCombatStates = pgTable(
  'wanjiedaoyou_sect_combat_states',
  {
    membershipId: uuid('membership_id')
      .primaryKey()
      .references(() => sectMemberships.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull().default(0),
    activePathId: varchar('active_path_id', { length: 160 }),
    meridianDepth: integer('meridian_depth').notNull().default(0),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'sect_combat_progress_valid',
      sql`${table.revision} >= 0 AND ${table.meridianDepth} BETWEEN 0 AND 7`,
    ),
  ],
);

export const sectMethodProgress = pgTable(
  'wanjiedaoyou_sect_method_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    membershipId: uuid('membership_id')
      .references(() => sectMemberships.id, { onDelete: 'cascade' })
      .notNull(),
    methodId: varchar('method_id', { length: 160 }).notNull(),
    level: integer('level').notNull().default(0),
  },
  (table) => [
    uniqueIndex('sect_method_membership_method_unique').on(
      table.membershipId,
      table.methodId,
    ),
  ],
);

export const sectMeridianLoadouts = pgTable(
  'wanjiedaoyou_sect_meridian_loadouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    membershipId: uuid('membership_id')
      .references(() => sectMemberships.id, { onDelete: 'cascade' })
      .notNull(),
    pathId: varchar('path_id', { length: 160 }).notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (table) => [
    uniqueIndex('sect_meridian_membership_path_unique').on(
      table.membershipId,
      table.pathId,
    ),
  ],
);

export const sectMeridianNodes = pgTable(
  'wanjiedaoyou_sect_meridian_nodes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    loadoutId: uuid('loadout_id')
      .references(() => sectMeridianLoadouts.id, { onDelete: 'cascade' })
      .notNull(),
    nodeId: varchar('node_id', { length: 160 }).notNull(),
    layer: integer('layer').notNull(),
  },
  (table) => [
    uniqueIndex('sect_meridian_loadout_node_unique').on(
      table.loadoutId,
      table.nodeId,
    ),
    uniqueIndex('sect_meridian_loadout_layer_unique').on(
      table.loadoutId,
      table.layer,
    ),
  ],
);

export const cultivatorManualStates = pgTable(
  'wanjiedaoyou_cultivator_manual_states',
  {
    cultivatorId: uuid('cultivator_id')
      .primaryKey()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull().default(0),
    learned: jsonb('learned')
      .$type<CultivatorManualStateV1['learned']>()
      .notNull()
      .default([]),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check('cultivator_manual_revision_valid', sql`${table.revision} >= 0`),
  ],
);

export const cultivatorManualSlots = pgTable(
  'wanjiedaoyou_cultivator_manual_slots',
  {
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    slot: integer('slot').notNull(),
    manualId: varchar('manual_id', { length: 160 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cultivatorId, table.slot] }),
    uniqueIndex('cultivator_manual_unique').on(
      table.cultivatorId,
      table.manualId,
    ),
  ],
);

export const inventoryItems = pgTable(
  'wanjiedaoyou_inventory_items',
  {
    id: varchar('id', { length: 160 }).primaryKey(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    location: varchar('location', { length: 16 })
      .$type<'bag' | 'storage' | 'equipped'>()
      .notNull(),
    slotIndex: integer('slot_index'),
    definitionId: varchar('definition_id', { length: 160 }).notNull(),
    isLocked: boolean('is_locked').notNull().default(false),
    stackKey: varchar('stack_key', { length: 200 }),
    quantity: integer('quantity').notNull(),
    instanceData: jsonb('instance_data'),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('inventory_owner_id_unique').on(table.cultivatorId, table.id),
    index('inventory_owner_location_idx').on(
      table.cultivatorId,
      table.location,
    ),
    index('inventory_stack_lookup_idx').on(
      table.cultivatorId,
      table.location,
      table.definitionId,
      table.stackKey,
    ),
    uniqueIndex('inventory_bag_slot_unique')
      .on(table.cultivatorId, table.slotIndex)
      .where(sql`${table.location} = 'bag'`),
    check(
      'inventory_quantity_positive',
      sql`${table.quantity} > 0 AND ${table.revision} >= 0`,
    ),
    check(
      'inventory_slot_valid',
      sql`(${table.location} = 'bag' AND ${table.slotIndex} IS NOT NULL AND ${table.slotIndex} >= 0) OR (${table.location} = 'storage' AND ${table.slotIndex} IS NULL) OR (${table.location} = 'equipped' AND ${table.slotIndex} IS NULL AND ${table.definitionId} = 'equipment.v6')`,
    ),
  ],
);

export const cultivatorEquipmentSlots = pgTable(
  'wanjiedaoyou_cultivator_equipment_slots',
  {
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    slot: varchar('slot', { length: 32 }).notNull(),
    equipmentInstanceId: varchar('equipment_instance_id', {
      length: 160,
    }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cultivatorId, table.slot] }),
    uniqueIndex('cultivator_equipment_instance_unique').on(
      table.equipmentInstanceId,
    ),
    foreignKey({
      columns: [table.cultivatorId, table.equipmentInstanceId],
      foreignColumns: [inventoryItems.cultivatorId, inventoryItems.id],
    }).onDelete('no action'),
  ],
);

export const resourceEvents = pgTable(
  'wanjiedaoyou_resource_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scopeId: uuid('scope_id')
      .references(() => resourceScopes.id, { onDelete: 'cascade' })
      .notNull(),
    scopeVersion: bigint('scope_version', { mode: 'number' }).notNull(),
    resourceVersion: bigint('resource_version', { mode: 'number' }).notNull(),
    resourceKey: varchar('resource_key', { length: 96 })
      .$type<ResourceTopic>()
      .notNull(),
    operation: varchar('operation', { length: 24 })
      .$type<ResourceChangeOperation>()
      .notNull(),
    eventType: varchar('event_type', { length: 96 }).notNull(),
    payload: jsonb('payload'),
    actorCultivatorId: uuid('actor_cultivator_id').references(
      () => cultivators.id,
      { onDelete: 'set null' },
    ),
    actorUserId: uuid('actor_user_id'),
    source: varchar('source', { length: 96 }).notNull(),
    requestId: varchar('request_id', { length: 128 }),
    mutationOrdinal: integer('mutation_ordinal').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('resource_events_scope_version_ordinal_unique').on(
      table.scopeId,
      table.scopeVersion,
      table.mutationOrdinal,
    ),
    index('resource_events_scope_version_idx').on(
      table.scopeId,
      table.scopeVersion,
      table.mutationOrdinal,
    ),
    index('resource_events_replay_idx').on(
      table.actorCultivatorId,
      table.source,
      table.requestId,
      table.mutationOrdinal,
    ),
    index('resource_events_created_idx').on(table.createdAt),
  ],
);

// Journal rows are also execution receipts; do not age them out with replay events.
export const playerJournal = pgTable(
  'wanjiedaoyou_player_journal',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id').notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    operationKey: varchar('operation_key', { length: 160 }).notNull(),
    requestFingerprint: varchar('request_fingerprint', { length: 128 }),
    // Null only while the owning transaction is executing; never committed empty.
    event: jsonb('event').$type<PlayerJournalEvent>(),
    createdAt: timestamp('created_at', { precision: 3 }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('player_journal_operation_unique').on(table.cultivatorId, table.operationKey),
    index('player_journal_timeline_idx').on(table.cultivatorId, table.createdAt, table.id),
  ],
);

export const playerMutationRequests = pgTable(
  'wanjiedaoyou_player_mutation_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    source: varchar('source', { length: 96 }).notNull(),
    requestId: varchar('request_id', { length: 128 }).notNull(),
    requestFingerprint: varchar('request_fingerprint', {
      length: 128,
    }).notNull(),
    result: jsonb('result').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('player_mutation_requests_scope_unique').on(
      table.cultivatorId,
      table.source,
      table.requestId,
    ),
    index('player_mutation_requests_created_idx').on(table.createdAt),
  ],
);

// 灵根表（1对多）
export const spiritualRoots = pgTable(
  'wanjiedaoyou_spiritual_roots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    element: varchar('element', { length: 10 }).notNull(), // 金 | 木 | 水 | 火 | 土 | 风 | 雷 | 冰 | 无
    strength: integer('strength').notNull(), // 0-100
    marrowWashBonus: integer('marrow_wash_bonus').notNull().default(0),
    grade: varchar('grade', { length: 20 }), // 天灵根 | 真灵根 | 伪灵根 | 变异灵根
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('spiritual_roots_cultivator_idx').on(table.cultivatorId)],
);

// 先天命格表（1对多）
export const preHeavenFates = pgTable(
  'wanjiedaoyou_pre_heaven_fates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    quality: varchar('quality', { length: 10 }), // 凡品 | 灵品 | 玄品 | 真品
    details: jsonb('details').default({}),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('pre_heaven_fates_cultivator_idx').on(table.cultivatorId)],
);

/** @deprecated 旧藏宝库材料；仅供历史查询和丢弃，当前背包使用 inventoryItems。保留表结构，后续单独退役。 */
export const materials = pgTable(
  'wanjiedaoyou_materials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    type: varchar('type', { length: 20 }).notNull(), // herb | ore | monster | other
    rank: varchar('rank', { length: 20 }).notNull(), // 凡品 | 下品 | 中品 | 上品 | 极品 | 仙品 | 神品
    element: varchar('element', { length: 10 }),
    description: text('description'),
    details: jsonb('details').default({}), // 额外属性
    quantity: integer('quantity').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('materials_cultivator_idx').on(table.cultivatorId),
    index('materials_cultivator_name_idx').on(table.cultivatorId, table.name),
    index('materials_cultivator_name_rank_idx').on(
      table.cultivatorId,
      table.name,
      table.rank,
    ),
  ],
);

/** @deprecated 旧藏宝库消耗品；不作为当前背包权威。保留历史查询和丢弃，后续单独退役。 */
export const consumables = pgTable(
  'wanjiedaoyou_consumables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    type: varchar('type', { length: 20 }).notNull(), // 丹药 | 符箓
    prompt: varchar('prompt', { length: 200 }).notNull().default(''), // 提示词
    quality: varchar('quality', { length: 20 }).notNull().default('凡品'), // 凡品 | 下品 | 中品 | 上品 | 极品 | 仙品 | 神品
    spec: jsonb('spec').notNull().default({}),
    // 仅由新写入的消耗品填充；历史库存不回填，也不参与新堆叠合并。
    stackKey: varchar('stack_key', { length: 128 }),
    quantity: integer('quantity').notNull().default(1),
    description: text('description'),
    score: integer('score').notNull().default(0), // 评分
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('consumables_cultivator_idx').on(table.cultivatorId),
    index('consumables_cultivator_name_quality_idx').on(
      table.cultivatorId,
      table.name,
      table.quality,
    ),
    index('consumables_cultivator_stack_key_idx').on(
      table.cultivatorId,
      table.stackKey,
    ),
    uniqueIndex('consumables_cultivator_stack_unique')
      .on(
        table.cultivatorId,
        table.name,
        table.quality,
        table.type,
        table.stackKey,
      )
      .where(sql`${table.stackKey} is not null`),
    index('consumables_score_idx').on(table.score),
  ],
);

export const alchemyFormulas = pgTable(
  'wanjiedaoyou_alchemy_formulas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    description: text('description').notNull().default(''),
    family: varchar('family', { length: 20 }).$type<PillFamily>().notNull(),
    pattern: jsonb('pattern').$type<AlchemyFormulaPattern>().notNull(),
    blueprint: jsonb('blueprint').$type<AlchemyFormulaBlueprint>().notNull(),
    mastery: jsonb('mastery')
      .$type<AlchemyFormulaMastery>()
      .notNull()
      .default({ level: 0, exp: 0 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('alchemy_formulas_cultivator_updated_idx').on(
      table.cultivatorId,
      table.updatedAt,
    ),
    index('alchemy_formulas_cultivator_family_idx').on(
      table.cultivatorId,
      table.family,
    ),
  ],
);

export const retreatRecords = pgTable(
  'wanjiedaoyou_retreat_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    realm: varchar('realm', { length: 20 }).notNull(),
    realm_stage: varchar('realm_stage', { length: 10 }).notNull(),
    years: integer('years').notNull(),
    success: boolean('success').notNull().default(false),
    chance: doublePrecision('chance').notNull(),
    roll: doublePrecision('roll').notNull(),
    timestamp: timestamp('timestamp').defaultNow().notNull(),
    modifiers: jsonb('modifiers').notNull(),
  },
  (table) => [
    index('retreat_records_cultivator_timestamp_idx').on(
      table.cultivatorId,
      table.timestamp,
    ),
  ],
);

export const breakthroughHistory = pgTable(
  'wanjiedaoyou_breakthrough_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    from_realm: varchar('from_realm', { length: 20 }).notNull(),
    from_stage: varchar('from_stage', { length: 10 }).notNull(),
    to_realm: varchar('to_realm', { length: 20 }).notNull(),
    to_stage: varchar('to_stage', { length: 10 }).notNull(),
    age: integer('age').notNull(),
    years_spent: integer('years_spent').notNull(),
    story: text('story'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('breakthrough_history_cultivator_created_idx').on(
      table.cultivatorId,
      table.createdAt,
    ),
  ],
);

export const cultivatorTasks = pgTable(
  'wanjiedaoyou_cultivator_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    definitionId: varchar('definition_id', { length: 120 }).notNull(),
    category: varchar('category', { length: 40 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    currentStage: varchar('current_stage', { length: 120 }),
    objectives: jsonb('objectives').notNull().default([]),
    metadata: jsonb('metadata').notNull().default({}),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('cultivator_tasks_cultivator_status_updated_idx').on(
      table.cultivatorId,
      table.status,
      table.updatedAt,
    ),
    uniqueIndex('cultivator_tasks_cultivator_definition_unique').on(
      table.cultivatorId,
      table.definitionId,
    ),
  ],
);

export const cultivatorStories = pgTable(
  'wanjiedaoyou_cultivator_stories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    track: varchar('track', { length: 32 }).$type<StoryTrack>().notNull(),
    storyId: varchar('story_id', { length: 80 }).notNull(),
    beatId: varchar('beat_id', { length: 80 }).notNull(),
    status: varchar('status', { length: 20 })
      .$type<StoryStatus>()
      .notNull()
      .default('active'),
    acks: jsonb('acks').$type<string[]>().notNull().default([]),
    grants: jsonb('grants').$type<string[]>().notNull().default([]),
    marks: jsonb('marks').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('cultivator_stories_owner_track_story_unique').on(
      table.cultivatorId,
      table.track,
      table.storyId,
    ),
    index('cultivator_stories_owner_track_status_idx').on(
      table.cultivatorId,
      table.track,
      table.status,
    ),
  ],
);

// combat-v6活动战局、指令与RNG仅存在Redis。
export const combatReplayArchives = pgTable(
  'wanjiedaoyou_combat_replay_archives',
  {
    battleId: uuid('battle_id').primaryKey(),
    metadataVersion: integer('metadata_version').notNull(),
    sourceType: varchar('source_type', { length: 64 }).notNull(),
    battleType: varchar('battle_type', { length: 64 }).notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    engineVersion: varchar('engine_version', { length: 40 }).notNull(),
    rulesetVersion: varchar('ruleset_version', { length: 60 }).notNull(),
    startedAt: timestamp('started_at').notNull(),
    finishedAt: timestamp('finished_at').notNull(),
    outcome: varchar('outcome', { length: 24 }).notNull(),
    // Non-competitive battles retain settlement receipts without replay payloads.
    replay: jsonb('replay').$type<CombatV6ReplayV1>(),
    shareCode: uuid('share_code'),
    shareViewerCultivatorId: uuid('share_viewer_cultivator_id'),
    roundCount: integer('round_count').notNull().default(0),
    sides: jsonb('sides')
      .$type<[string[], string[]]>()
      .notNull()
      .default([[], []]),
    archivedAt: timestamp('archived_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('combat_replay_source_idempotency_uidx').on(
      table.sourceType,
      table.idempotencyKey,
    ),
    index('combat_replay_finished_idx').on(table.finishedAt),
    index('combat_replay_unshared_retention_idx')
      .on(table.finishedAt, table.battleId)
      .where(sql`${table.replay} IS NOT NULL AND ${table.shareCode} IS NULL`),
    uniqueIndex('combat_replay_share_code_uidx').on(table.shareCode),
  ],
);

// 不关联角色生命周期：删除角色不应连带删除历史战斗及参与记录。
export const combatReplayParticipants = pgTable(
  'wanjiedaoyou_combat_replay_participants',
  {
    battleId: uuid('battle_id')
      .notNull()
      .references(() => combatReplayArchives.battleId, {
        onDelete: 'cascade',
      }),
    cultivatorId: uuid('cultivator_id').notNull(),
    side: integer('side').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.battleId, table.cultivatorId] }),
    index('combat_replay_participant_cultivator_idx').on(
      table.cultivatorId,
      table.battleId,
    ),
  ],
);

// 邮件/传音玉简表
// Published campaigns are immutable; mails are the durable per-role delivery receipt.
export const systemMailCampaigns = pgTable(
  'wanjiedaoyou_system_mail_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creationFingerprint: text('creation_fingerprint').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    content: text('content').notNull(),
    rewardSelections: jsonb('reward_selections').$type<RewardSelection[]>().notNull(),
    conditions: jsonb('conditions').$type<SystemMailConditions>().notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: varchar('status', { length: 20 }).$type<'draft' | 'published' | 'stopped'>().notNull().default('draft'),
    revision: integer('revision').notNull().default(1),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  table => [index('system_mail_campaigns_window_idx').on(table.status, table.endsAt, table.startsAt)],
);

export const mails = pgTable(
  'wanjiedaoyou_mails',
  {
    systemMailCampaignId: uuid('system_mail_campaign_id').references(() => systemMailCampaigns.id, { onDelete: 'restrict' }),
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    content: text('content').notNull(),
    type: varchar('type', { length: 20 }).notNull().default('system'), // system | reward
    attachments: jsonb('attachments'), // Array of { type, id?, name, quantity, data? }
    isRead: boolean('is_read').notNull().default(false),
    isClaimed: boolean('is_claimed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mails_campaign_cultivator_unique').on(table.systemMailCampaignId, table.cultivatorId),
    index('mails_cultivator_created_idx').on(
      table.cultivatorId,
      table.createdAt,
    ),
    index('mails_cultivator_is_read_created_idx').on(
      table.cultivatorId,
      table.isRead,
      table.createdAt,
    ),
  ],
);

// 好友名录：双向好友会写入两条记录，便于按当前角色快速查询
export const cultivatorFriends = pgTable(
  'wanjiedaoyou_cultivator_friends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    friendCultivatorId: uuid('friend_cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cultivator_friends_pair_uidx').on(
      table.cultivatorId,
      table.friendCultivatorId,
    ),
    index('cultivator_friends_friend_idx').on(table.friendCultivatorId),
  ],
);

// 兑换码表
export const redeemCodes = pgTable(
  'wanjiedaoyou_redeem_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 64 }).notNull(),
    rewardPresetId: varchar('reward_preset_id', { length: 100 }).notNull(),
    rewardAttachments: jsonb('reward_attachments').$type<MailAttachment[]>(),
    mailTitle: varchar('mail_title', { length: 200 }).notNull(),
    mailContent: text('mail_content').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('active'), // active | disabled
    totalLimit: integer('total_limit'),
    claimedCount: integer('claimed_count').notNull().default(0),
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    createdBy: uuid('created_by').notNull(),
    updatedBy: uuid('updated_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('redeem_codes_code_unique').on(table.code),
    index('redeem_codes_status_created_idx').on(table.status, table.createdAt),
    index('redeem_codes_created_idx').on(table.createdAt),
  ],
);

// 兑换记录表
export const redeemCodeClaims = pgTable(
  'wanjiedaoyou_redeem_code_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    redeemCodeId: uuid('redeem_code_id')
      .references(() => redeemCodes.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id').notNull(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    mailId: uuid('mail_id').references(() => mails.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('redeem_code_claims_code_user_unique').on(
      table.redeemCodeId,
      table.userId,
    ),
    index('redeem_code_claims_user_idx').on(table.userId),
    index('redeem_code_claims_code_idx').on(table.redeemCodeId),
  ],
);

// 应用级键值配置（运营可改，避免发版）
export const appSettings = pgTable('wanjiedaoyou_app_settings', {
  key: varchar('key', { length: 128 }).primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  updatedBy: uuid('updated_by'),
});

export type SponsorshipVerificationStatus =
  | 'received'
  | 'signature_verified'
  | 'api_verifying'
  | 'verified'
  | 'rejected'
  | 'needs_attention';

export type SponsorshipFulfillmentStatus =
  | 'pending'
  | 'linked'
  | 'awaiting_claim'
  | 'fulfilling'
  | 'fulfilled'
  | 'retry_wait'
  | 'needs_attention'
  | 'revoked';

export const sponsorshipCheckoutIntents = pgTable(
  'wanjiedaoyou_sponsorship_checkout_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: varchar('provider', { length: 32 }).notNull(),
    userId: uuid('user_id'),
    cultivatorId: uuid('cultivator_id').references(() => cultivators.id, {
      onDelete: 'set null',
    }),
    tier: varchar('tier', { length: 32 }).$type<SponsorshipTierId>().notNull(),
    expectedPlanId: varchar('expected_plan_id', { length: 80 }),
    publicListing: boolean('public_listing').notNull().default(true),
    status: varchar('status', { length: 24 }).notNull().default('pending'),
    providerOrderId: varchar('provider_order_id', { length: 80 }),
    configSnapshot: jsonb('config_snapshot').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_checkout_provider_order_uidx').on(
      table.provider,
      table.providerOrderId,
    ),
    index('sponsorship_checkout_user_created_idx').on(
      table.userId,
      table.createdAt,
    ),
    index('sponsorship_checkout_status_expires_idx').on(
      table.status,
      table.expiresAt,
    ),
  ],
);

export const sponsorshipOrders = pgTable(
  'wanjiedaoyou_sponsorship_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: varchar('provider', { length: 32 }).notNull(),
    providerOrderId: varchar('provider_order_id', { length: 80 }).notNull(),
    customOrderId: varchar('custom_order_id', { length: 128 }),
    providerUserId: varchar('provider_user_id', { length: 80 }),
    planId: varchar('plan_id', { length: 80 }),
    skuId: varchar('sku_id', { length: 80 }),
    productType: integer('product_type'),
    totalAmountFen: integer('total_amount_fen'),
    showAmountFen: integer('show_amount_fen'),
    month: integer('month'),
    providerStatus: integer('provider_status'),
    providerCreatedAt: timestamp('provider_created_at'),
    verificationStatus: varchar('verification_status', { length: 24 })
      .$type<SponsorshipVerificationStatus>()
      .notNull()
      .default('received'),
    fulfillmentStatus: varchar('fulfillment_status', { length: 24 })
      .$type<SponsorshipFulfillmentStatus>()
      .notNull()
      .default('pending'),
    settlementVersion: integer('settlement_version'),
    resolvedTier: varchar('resolved_tier', {
      length: 32,
    }).$type<SponsorshipTierId>(),
    checkoutIntentId: uuid('checkout_intent_id').references(
      () => sponsorshipCheckoutIntents.id,
      { onDelete: 'set null' },
    ),
    recipientCultivatorId: uuid('recipient_cultivator_id').references(
      () => cultivators.id,
      { onDelete: 'set null' },
    ),
    configSnapshot: jsonb('config_snapshot'),
    retryCount: integer('retry_count').notNull().default(0),
    lastErrorCode: varchar('last_error_code', { length: 80 }),
    lastErrorMessage: text('last_error_message'),
    signatureVerifiedAt: timestamp('signature_verified_at'),
    verifiedAt: timestamp('verified_at'),
    fulfilledAt: timestamp('fulfilled_at'),
    revokedAt: timestamp('revoked_at'),
    sensitivePurgedAt: timestamp('sensitive_purged_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_orders_provider_order_uidx').on(
      table.provider,
      table.providerOrderId,
    ),
    index('sponsorship_orders_verification_created_idx').on(
      table.verificationStatus,
      table.createdAt,
    ),
    index('sponsorship_orders_fulfillment_created_idx').on(
      table.fulfillmentStatus,
      table.createdAt,
    ),
    index('sponsorship_orders_provider_user_idx').on(table.providerUserId),
  ],
);

export const sponsorshipOrderSnapshots = pgTable(
  'wanjiedaoyou_sponsorship_order_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => sponsorshipOrders.id, { onDelete: 'cascade' })
      .notNull(),
    source: varchar('source', { length: 24 }).notNull(),
    payload: jsonb('payload').notNull(),
    purgeAfter: timestamp('purge_after').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('sponsorship_snapshots_order_created_idx').on(
      table.orderId,
      table.createdAt,
    ),
    index('sponsorship_snapshots_purge_idx').on(table.purgeAfter),
  ],
);

export const sponsorshipMeritProfiles = pgTable(
  'wanjiedaoyou_sponsorship_merit_profiles',
  {
    cultivatorId: uuid('cultivator_id')
      .primaryKey()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    isPublic: boolean('is_public').notNull().default(true),
    highestTier: varchar('highest_tier', { length: 32 })
      .$type<SponsorshipTierId>()
      .notNull(),
    meritCount: integer('merit_count').notNull().default(0),
    firstSupportedAt: timestamp('first_supported_at').notNull(),
    lastSupportedAt: timestamp('last_supported_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('sponsorship_merit_public_tier_first_idx').on(
      table.isPublic,
      table.highestTier,
      table.firstSupportedAt,
    ),
  ],
);

export const sponsorshipMeritRecords = pgTable(
  'wanjiedaoyou_sponsorship_merit_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id').references(() => sponsorshipOrders.id, {
      onDelete: 'set null',
    }),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    tier: varchar('tier', { length: 32 }).$type<SponsorshipTierId>().notNull(),
    source: varchar('source', { length: 32 }).notNull(),
    supportedAt: timestamp('supported_at').notNull(),
    mailId: uuid('mail_id').references(() => mails.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_merit_order_uidx').on(table.orderId),
    index('sponsorship_merit_cultivator_supported_idx').on(
      table.cultivatorId,
      table.supportedAt,
    ),
  ],
);

export const sponsorshipClaims = pgTable(
  'wanjiedaoyou_sponsorship_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => sponsorshipOrders.id, { onDelete: 'cascade' })
      .notNull(),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    code: text('code').notNull(),
    publicListing: boolean('public_listing').notNull().default(true),
    version: integer('version').notNull().default(1),
    status: varchar('status', { length: 24 }).notNull().default('active'),
    expiresAt: timestamp('expires_at').notNull(),
    cultivatorId: uuid('cultivator_id').references(() => cultivators.id, {
      onDelete: 'set null',
    }),
    claimedAt: timestamp('claimed_at'),
    messageStatus: varchar('message_status', { length: 24 })
      .notNull()
      .default('pending'),
    messageAttempts: integer('message_attempts').notNull().default(0),
    lastMessageError: text('last_message_error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_claims_order_uidx').on(table.orderId),
    uniqueIndex('sponsorship_claims_code_hash_uidx').on(table.codeHash),
    index('sponsorship_claims_status_expires_idx').on(
      table.status,
      table.expiresAt,
    ),
  ],
);

export const sponsorshipAdminActions = pgTable(
  'wanjiedaoyou_sponsorship_admin_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id').notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    orderId: uuid('order_id').references(() => sponsorshipOrders.id, {
      onDelete: 'set null',
    }),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('sponsorship_admin_actions_admin_created_idx').on(
      table.adminUserId,
      table.createdAt,
    ),
    index('sponsorship_admin_actions_order_created_idx').on(
      table.orderId,
      table.createdAt,
    ),
  ],
);

export const sponsorshipProviderLinks = pgTable(
  'wanjiedaoyou_sponsorship_provider_links',
  {
    provider: varchar('provider', { length: 32 }).notNull(),
    providerUserId: varchar('provider_user_id', { length: 80 }).notNull(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    boundAt: timestamp('bound_at').notNull().defaultNow(),
    reboundBy: uuid('rebound_by'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerUserId] }),
    index('sponsorship_provider_links_cultivator_idx').on(table.cultivatorId),
  ],
);

export const sponsorshipSubscriptionTerms = pgTable(
  'wanjiedaoyou_sponsorship_subscription_terms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id').references(() => cultivators.id, {
      onDelete: 'set null',
    }),
    provider: varchar('provider', { length: 32 }).notNull(),
    providerUserId: varchar('provider_user_id', { length: 80 }),
    baselineCultivatorId: uuid('baseline_cultivator_id'),
    baselineStartsAt: timestamp('baseline_starts_at'),
    baselineEndsAt: timestamp('baseline_ends_at'),
    planKey: varchar('plan_key', { length: 64 }).notNull(),
    level: integer('level').notNull(),
    afdianPlanId: varchar('afdian_plan_id', { length: 80 }).notNull(),
    startsAt: timestamp('starts_at').notNull(),
    endsAt: timestamp('ends_at'),
    provisional: boolean('provisional').notNull().default(false),
    lastSyncedAt: timestamp('last_synced_at'),
    sourceOrderId: uuid('source_order_id').references(
      () => sponsorshipOrders.id,
      {
        onDelete: 'set null',
      },
    ),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_terms_role_plan_uidx').on(
      table.cultivatorId,
      table.planKey,
    ),
    index('sponsorship_terms_cultivator_idx').on(table.cultivatorId),
    index('sponsorship_terms_provider_user_idx').on(
      table.provider,
      table.providerUserId,
    ),
    index('sponsorship_terms_provisional_end_idx').on(
      table.provisional,
      table.endsAt,
    ),
  ],
);

export const sponsorshipSubscriptionGrants = pgTable(
  'wanjiedaoyou_sponsorship_subscription_grants',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    orderId: uuid('order_id').references(() => sponsorshipOrders.id).unique(),
    giftId: uuid('gift_id').unique(),
    giftedBy: uuid('gifted_by'),
    giftReason: varchar('gift_reason', { length: 200 }),
    termId: uuid('term_id').notNull().references(() => sponsorshipSubscriptionTerms.id),
    cultivatorId: uuid('cultivator_id').notNull(),
    planKey: varchar('plan_key', { length: 64 }).notNull(),
    months: integer('months'),
    days: integer('days').notNull(),
    effectiveAt: timestamp('effective_at').notNull(),
    previousEndsAt: timestamp('previous_ends_at'),
    newEndsAt: timestamp('new_ends_at'),
    revokedAt: timestamp('revoked_at'),
  },
  (table) => [
    check('sponsorship_grant_source', sql`
      (${table.orderId} is not null and ${table.months} is not null and ${table.giftId} is null and ${table.giftedBy} is null and ${table.giftReason} is null)
      or (${table.orderId} is null and ${table.months} is null and ${table.giftId} is not null and ${table.giftedBy} is not null and ${table.giftReason} is not null and ${table.days} between 1 and 3650)
    `),
    index('sponsorship_grants_term_idx').on(table.termId, table.id),
  ],
);

export const sponsorshipDailyGrants = pgTable(
  'wanjiedaoyou_sponsorship_daily_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id').references(() => cultivators.id, {
      onDelete: 'set null',
    }),
    subscriptionTermId: uuid('subscription_term_id').references(
      () => sponsorshipSubscriptionTerms.id,
      { onDelete: 'restrict' },
    ),
    grantDate: date('grant_date', { mode: 'string' }).notNull(),
    planKey: varchar('plan_key', { length: 64 }).notNull(),
    level: integer('level').notNull(),
    mailId: uuid('mail_id').references(() => mails.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sponsorship_daily_grants_cultivator_date_uidx').on(
      table.cultivatorId,
      table.grantDate,
    ),
    uniqueIndex('sponsorship_daily_grants_term_date_uidx').on(
      table.subscriptionTermId,
      table.grantDate,
    ),
  ],
);

export const itemLibrary = pgTable(
  'wanjiedaoyou_item_library',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemId: varchar('item_id', { length: 120 }).notNull(),
    type: varchar('type', { length: 20 }).notNull(), // Current authoring: material only; consumable/artifact are deprecated historical rows.
    status: varchar('status', { length: 20 }).notNull().default('published'),
    name: varchar('name', { length: 100 }).notNull(),
    description: text('description'),
    quality: varchar('quality', { length: 20 }),
    element: varchar('element', { length: 10 }),
    category: varchar('category', { length: 40 }),
    sampleKey: doublePrecision('sample_key').notNull().default(0),
    payload: jsonb('payload').$type<ItemLibraryPayload>().notNull(),
    editorConfig: jsonb('editor_config')
      .$type<ItemLibraryEditorConfig>()
      .notNull()
      .default({}),
    createdBy: uuid('created_by').notNull(),
    updatedBy: uuid('updated_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('item_library_item_id_unique').on(table.itemId),
    index('item_library_status_type_idx').on(table.status, table.type),
    index('item_library_material_sample_idx').on(
      table.type,
      table.status,
      table.category,
      table.quality,
      table.sampleKey,
    ),
    index('item_library_name_idx').on(table.name),
  ],
);

// Analytics survive catalog changes. Never cascade historical totals from a live item.
const shopDay = () => ({
  shop: text('shop').notNull(),
  day: date('day').notNull(),
});
const shopTotals = () => ({
  purchases: bigint('purchases', { mode: 'number' }).notNull(),
  quantity: bigint('quantity', { mode: 'number' }).notNull(),
  spent: bigint('spent', { mode: 'number' }).notNull(),
});

// Checkout enqueues one key per cart line in its purchase transaction. Null keys rebuild a day.
export const shopAnalyticsQueue = pgTable('wanjiedaoyou_shop_analytics_queue', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  ...shopDay(),
  item: uuid('item'),
  buyer: uuid('buyer'),
});
export const shopAnalyticsState = pgTable('wanjiedaoyou_shop_analytics_state', {
  shop: text('shop').primaryKey(),
  coveredFrom: date('covered_from').notNull(),
  calibrated: date('calibrated'),
  changedAt: timestamp('changed_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
export const shopBuyerDaily = pgTable(
  'wanjiedaoyou_shop_buyer_daily_stats',
  {
    ...shopDay(),
    item: uuid('item').notNull(),
    buyer: uuid('buyer').notNull(),
    ...shopTotals(),
  },
  (t) => [
    primaryKey({ columns: [t.shop, t.day, t.item, t.buyer] }),
    index('shop_buyer_expiry').on(t.day),
  ],
);
export const shopItemDaily = pgTable(
  'wanjiedaoyou_shop_item_daily_stats',
  {
    ...shopDay(),
    item: uuid('item').notNull(),
    name: text('name').notNull(),
    buyers: integer('buyers').notNull(),
    ...shopTotals(),
  },
  (t) => [
    primaryKey({ columns: [t.shop, t.day, t.item] }),
    index('shop_item_history').on(t.shop, t.item, t.day),
  ],
);

const shopPeriod = () => ({
  shop: text('shop').notNull(),
  period: text('period').notNull(),
  version: uuid('version').notNull(),
});
export const shopSnapshots = pgTable(
  'wanjiedaoyou_shop_analytics_snapshots',
  {
    ...shopPeriod(),
    through: timestamp('through', { withTimezone: true }).notNull(),
    overview: jsonb('overview').$type<ShopOverview>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.shop, t.period] })],
);
export const shopItemSnapshots = pgTable(
  'wanjiedaoyou_shop_item_snapshots',
  {
    ...shopPeriod(),
    item: uuid('item').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull(),
    buyers: integer('buyers').notNull(),
    ...shopTotals(),
    summary: jsonb('summary').$type<ShopSalesRow>().notNull(),
    detail: jsonb('detail').$type<ShopSalesDetail>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.shop, t.period, t.item] }),
    index('shop_rank_purchases').on(t.shop, t.period, t.purchases, t.item),
    index('shop_rank_buyers').on(t.shop, t.period, t.buyers, t.item),
    index('shop_rank_spent').on(t.shop, t.period, t.spent, t.item),
  ],
);

export const reputationShopItems = pgTable(
  'wanjiedaoyou_reputation_shop_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemLibraryItemId: varchar('item_library_item_id', { length: 120 })
      .references(() => itemLibrary.itemId),
    itemSnapshot: jsonb('item_snapshot').$type<Omit<ItemGrant, 'quantity'>>(),
    price: integer('price').notNull(),
    quantity: integer('quantity').notNull().default(1),
    perUserLimit: integer('per_user_limit'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdBy: uuid('created_by').notNull(),
    updatedBy: uuid('updated_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('reputation_shop_status_sort_idx').on(
      table.status,
      table.sortOrder,
      table.updatedAt,
    ),
  ],
);

export const sectShopItems = pgTable(
  'wanjiedaoyou_sect_shop_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemLibraryItemId: varchar('item_library_item_id', { length: 120 })
      .references(() => itemLibrary.itemId),
    itemSnapshot: jsonb('item_snapshot').$type<Omit<ItemGrant, 'quantity'>>(),
    price: integer('price').notNull(),
    quantity: integer('quantity').notNull().default(1),
    perUserLimit: integer('per_user_limit'),
    status: varchar('status', { length: 20 }).notNull().default('active'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdBy: uuid('created_by').notNull(),
    updatedBy: uuid('updated_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('sect_shop_status_sort_idx').on(
      table.status,
      table.sortOrder,
      table.updatedAt,
    ),
  ],
);

export const sectShopPurchases = pgTable(
  'wanjiedaoyou_sect_shop_purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Legacy receipts represent one portion.
    purchaseCount: integer('purchase_count').notNull().default(1),
    shopItemId: uuid('shop_item_id')
      .notNull()
      .references(() => sectShopItems.id, { onDelete: 'cascade' }),
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id').references(() => sectMemberships.id, {
      onDelete: 'set null',
    }),
    itemLibraryItemId: varchar('item_library_item_id', {
      length: 120,
    }),
    quantity: integer('quantity').notNull(),
    contributionCost: integer('contribution_cost').notNull(),
    purchaseWeek: varchar('purchase_week', { length: 10 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    check('sect_shop_positive_count', sql`${table.purchaseCount} > 0`),
    index('sect_shop_purchases_cultivator_item_idx').on(
      table.cultivatorId,
      table.shopItemId,
    ),
    index('sect_shop_purchases_week_idx').on(
      table.cultivatorId,
      table.shopItemId,
      table.purchaseWeek,
    ),
    index('sect_shop_purchases_created_idx').on(table.createdAt),
  ],
);

export const reputationShopPurchases = pgTable(
  'wanjiedaoyou_reputation_shop_purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Legacy receipts represent one portion.
    purchaseCount: integer('purchase_count').notNull().default(1),
    shopItemId: uuid('shop_item_id')
      .notNull()
      .references(() => reputationShopItems.id, { onDelete: 'cascade' }),
    cultivatorId: uuid('cultivator_id')
      .notNull()
      .references(() => cultivators.id, { onDelete: 'cascade' }),
    itemLibraryItemId: varchar('item_library_item_id', {
      length: 120,
    }),
    quantity: integer('quantity').notNull(),
    reputationCost: integer('reputation_cost').notNull(),
    purchaseWeek: varchar('purchase_week', { length: 10 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    check('reputation_shop_positive_count', sql`${table.purchaseCount} > 0`),
    index('reputation_shop_purchases_cultivator_item_idx').on(
      table.cultivatorId,
      table.shopItemId,
    ),
    index('reputation_shop_purchases_week_idx').on(
      table.cultivatorId,
      table.shopItemId,
      table.purchaseWeek,
    ),
    index('reputation_shop_purchases_created_idx').on(table.createdAt),
  ],
);

// 单人副本历史记录表
// 永久保留首次 S 级的奖励节点数，不依赖七天后清理的案卷。
export const dungeonQuickUnlocks = pgTable(
  'wanjiedaoyou_dungeon_quick_unlocks',
  {
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    mapNodeId: varchar('map_node_id', { length: 100 }).notNull(),
    mode: text('mode').$type<'mystery' | 'exorcism'>().notNull(),
    clues: integer('clues').notNull(),
    battles: integer('battles').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cultivatorId, table.mapNodeId, table.mode] }),
  ],
);

export const dungeonHistories = pgTable(
  'wanjiedaoyou_dungeon_histories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    theme: varchar('theme', { length: 100 }).notNull(), // 副本主题
    result: jsonb('result').notNull(), // 副本结算结果 { ending_narrative, settlement: { reward_tier, potential_items, resource_loss } }
    log: text('log').notNull(), // 完整交互日志
    realGains: jsonb('real_gains'), // 实际发放的奖励 ResourceOperation[]
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('dungeon_histories_cultivator_created_idx').on(
      table.cultivatorId,
      table.createdAt,
    ),
  ],
);

// 进行中副本权威状态表
export const dungeonRuns = pgTable(
  'wanjiedaoyou_dungeon_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    mapNodeId: varchar('map_node_id', { length: 100 }).notNull(),
    status: varchar('status', { length: 30 }).notNull().default('EXPLORING'),
    currentRound: integer('current_round').notNull().default(1),
    maxRounds: integer('max_rounds').notNull().default(5),
    dangerScore: integer('danger_score').notNull().default(10),
    runState: jsonb('run_state').notNull(),
    costLedger: jsonb('cost_ledger').notNull().default([]),
    gainLedger: jsonb('gain_ledger').notNull().default([]),
    pendingAction: jsonb('pending_action'),
    activeBattleId: uuid('active_battle_id'),
    battlePayload: jsonb('battle_payload'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    endedAt: timestamp('ended_at'),
  },
  (table) => [
    index('dungeon_runs_cultivator_status_updated_idx').on(
      table.cultivatorId,
      table.status,
      table.updatedAt,
    ),
    index('dungeon_runs_status_updated_idx').on(table.status, table.updatedAt),
    index('dungeon_runs_unfinished_cultivator_idx')
      .on(table.cultivatorId)
      .where(sql`${table.status} <> 'FINISHED'`),
    index('dungeon_runs_open_cultivator_updated_idx')
      .on(table.cultivatorId, table.updatedAt)
      .where(sql`${table.endedAt} IS NULL`),
  ],
);

// 解谜副本全服剧本库：开局只从这里选本，案卷含真相，仅服务端读取。
export const dungeonScenarios = pgTable(
  'wanjiedaoyou_dungeon_scenarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mapNodeId: varchar('map_node_id', { length: 100 }).notNull(),
    templateId: varchar('template_id', { length: 60 }).notNull(),
    title: varchar('title', { length: 60 }).notNull(),
    caseFile: jsonb('case_file').$type<MysteryCaseFile>().notNull(),
    source: varchar('source', { length: 20 })
      .$type<'generated' | 'seed'>()
      .notNull(),
    generatorVersion: integer('generator_version').notNull(),
    status: varchar('status', { length: 20 })
      .$type<'active' | 'retired'>()
      .notNull()
      .default('active'),
    reviewIssueCount: integer('review_issue_count').notNull().default(0),
    generation: jsonb('generation').$type<Record<string, unknown>>(),
    playCount: integer('play_count').notNull().default(0),
    completionCount: integer('completion_count').notNull().default(0),
    scoreSum: integer('score_sum').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    retiredAt: timestamp('retired_at'),
  },
  (table) => [
    index('dungeon_scenarios_slot_status_idx').on(
      table.mapNodeId,
      table.templateId,
      table.status,
    ),
  ],
);

// 角色玩过哪些剧本；开局即写入，结案时更新是否看过真相与最好成绩。
export const dungeonScenarioPlays = pgTable(
  'wanjiedaoyou_dungeon_scenario_plays',
  {
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    scenarioId: uuid('scenario_id')
      .references(() => dungeonScenarios.id, { onDelete: 'cascade' })
      .notNull(),
    mapNodeId: varchar('map_node_id', { length: 100 }).notNull(),
    templateId: varchar('template_id', { length: 60 }).notNull(),
    playCount: integer('play_count').notNull().default(1),
    completed: boolean('completed').notNull().default(false),
    bestTotal: integer('best_total'),
    firstPlayedAt: timestamp('first_played_at').defaultNow().notNull(),
    lastPlayedAt: timestamp('last_played_at').defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cultivatorId, table.scenarioId] }),
    index('dungeon_scenario_plays_cultivator_node_idx').on(
      table.cultivatorId,
      table.mapNodeId,
    ),
  ],
);

// 剧本生成任务，表即队列；同一槽同时只允许一个待生成任务。
export const dungeonScenarioJobs = pgTable(
  'wanjiedaoyou_dungeon_scenario_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mapNodeId: varchar('map_node_id', { length: 100 }).notNull(),
    templateId: varchar('template_id', { length: 60 }).notNull(),
    status: varchar('status', { length: 20 })
      .$type<'queued' | 'running' | 'succeeded' | 'failed'>()
      .notNull()
      .default('queued'),
    reason: varchar('reason', { length: 20 })
      .$type<'exhausted' | 'low_stock' | 'cold_start' | 'warmup' | 'admin'>()
      .notNull(),
    requestedBy: uuid('requested_by'),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    scenarioId: uuid('scenario_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    index('dungeon_scenario_jobs_status_created_idx').on(
      table.status,
      table.createdAt,
    ),
    index('dungeon_scenario_jobs_slot_finished_idx').on(
      table.mapNodeId,
      table.templateId,
      table.status,
      table.finishedAt,
    ),
  ],
);

// 拍卖行表
export const auctionListings = pgTable(
  'wanjiedaoyou_auction_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // 卖家信息
    sellerId: uuid('seller_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    sellerName: varchar('seller_name', { length: 100 }).notNull(), // 冗余存储，方便展示

    // 物品信息
    itemType: varchar('item_type', { length: 20 }).notNull(), // ItemDefinition.kind 或 beast
    itemId: uuid('item_id').notNull(), // 原资产ID；灵兽交付保留此身份
    itemName: varchar('item_name', { length: 200 }).notNull().default(''),
    itemQuality: varchar('item_quality', { length: 20 }).notNull().default(''),
    itemCategory: varchar('item_category', { length: 50 })
      .notNull()
      .default(''),

    // 物品快照（完整数据，保证下架后仍能展示）
    itemSnapshot: jsonb('item_snapshot').notNull(),

    // 价格与状态
    price: integer('price').notNull(), // 单件一口价（灵石）
    initialQuantity: integer('initial_quantity').notNull().default(1),
    remainingQuantity: integer('remaining_quantity').notNull().default(1),
    status: varchar('status', { length: 20 }).notNull().default('active'), // active | sold | expired | cancelled
    visibility: varchar('visibility', { length: 20 })
      .notNull()
      .default('public'), // public | private
    targetCultivatorId: uuid('target_cultivator_id').references(
      () => cultivators.id,
      { onDelete: 'set null' },
    ),
    targetCultivatorName: varchar('target_cultivator_name', { length: 100 }),

    // 时间戳
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(), // 上架时间 + 48小时
    soldAt: timestamp('sold_at'), // 售出时间
  },
  (table) => [
    // 复合索引：用于筛选 active 并处理过期扫描
    index('auction_status_expires_created_idx').on(
      table.status,
      table.expiresAt,
      table.createdAt,
    ),
    // 复合索引：用于校验寄售位数量
    index('auction_seller_status_idx').on(table.sellerId, table.status),
    // 复合索引：用于 active 列表按价格排序/过滤
    index('auction_status_expires_price_idx').on(
      table.status,
      table.expiresAt,
      table.price,
    ),
    index('auction_status_type_expires_created_idx').on(
      table.status,
      table.itemType,
      table.expiresAt,
      table.createdAt,
    ),
    // 复合索引：用于 active 列表按类型筛选
    index('auction_status_expires_item_type_idx').on(
      table.status,
      table.expiresAt,
      table.itemType,
    ),
    index('auction_status_type_category_expires_created_idx').on(
      table.status,
      table.itemType,
      table.itemCategory,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_status_type_quality_expires_created_idx').on(
      table.status,
      table.itemType,
      table.itemQuality,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_status_item_name_expires_created_idx').on(
      table.status,
      table.itemName,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_status_seller_name_expires_created_idx').on(
      table.status,
      table.sellerName,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_visibility_target_status_idx').on(
      table.visibility,
      table.targetCultivatorId,
      table.status,
    ),
  ],
);

// 拍卖行收购单表：买家冻结灵石，卖家从背包供货
export const auctionBuyOrders = pgTable(
  'wanjiedaoyou_auction_buy_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // 1 为旧定向供货订单，2 由新版撮合入口显式写入。
    bookVersion: integer('book_version').notNull().default(1),
    priority: bigserial('priority', { mode: 'number' }).notNull(),

    buyerId: uuid('buyer_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    buyerName: varchar('buyer_name', { length: 100 }).notNull(),

    // 收购目标：精确堆叠，或材料品质／类型／五行条件
    targetMode: varchar('target_mode', { length: 20 })
      .notNull()
      .default('exact'), // exact | condition
    itemType: varchar('item_type', { length: 20 }).notNull(),
    itemName: varchar('item_name', { length: 200 }).notNull().default(''),
    itemQuality: varchar('item_quality', { length: 20 }).notNull().default(''),
    itemCategory: varchar('item_category', { length: 50 })
      .notNull()
      .default(''),
    targetDefinitionId: varchar('target_definition_id', {
      length: 160,
    }).notNull(),
    targetStackKey: varchar('target_stack_key', { length: 200 }),
    targetSnapshot: jsonb('target_snapshot'),
    targetConditions: jsonb('target_conditions'),

    // 价格与数量；冻结额可由剩余数量 × 单价推导
    price: integer('price').notNull(),
    initialQuantity: integer('initial_quantity').notNull(),
    remainingQuantity: integer('remaining_quantity').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('active'), // active | filled | expired | cancelled

    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    filledAt: timestamp('filled_at'),
  },
  (table) => [
    index('auction_buy_order_exact_match_idx')
      .on(
        table.bookVersion,
        table.status,
        table.targetDefinitionId,
        table.targetStackKey,
        table.price.desc(),
        table.priority,
      )
      .where(sql`${table.targetMode} = 'exact'`),
    index('auction_buy_order_condition_match_idx')
      .on(
        table.bookVersion,
        table.status,
        table.itemQuality,
        table.price.desc(),
        table.priority,
      )
      .where(sql`${table.targetMode} = 'condition'`),
    index('auction_buy_order_status_expires_price_idx').on(
      table.status,
      table.expiresAt,
      table.price,
    ),
    index('auction_buy_order_status_expires_created_idx').on(
      table.status,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_buy_order_status_type_expires_created_idx').on(
      table.status,
      table.itemType,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_buy_order_status_name_expires_created_idx').on(
      table.status,
      table.itemName,
      table.expiresAt,
      table.createdAt,
    ),
    index('auction_buy_order_buyer_status_idx').on(
      table.buyerId,
      table.status,
    ),
  ],
);

// 成交明细保留双方和实物快照，角色删除后仍可复核市场交易。
export const auctionBuyOrderFills = pgTable(
  'wanjiedaoyou_auction_buy_order_fills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id').notNull(),
    buyOrderId: uuid('buy_order_id').notNull(),
    buyerId: uuid('buyer_id').notNull(),
    sellerId: uuid('seller_id').notNull(),
    item: jsonb('item').$type<ItemGrant>().notNull(),
    unitPrice: integer('unit_price').notNull(),
    feeAmount: integer('fee_amount').notNull(),
    sellerAmount: integer('seller_amount').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('auction_buy_order_fill_request_idx').on(
      table.sellerId,
      table.requestId,
      table.buyOrderId,
    ),
    index('auction_buy_order_fill_order_idx').on(table.buyOrderId),
    index('auction_buy_order_fill_time_idx').on(table.createdAt),
  ],
);

// 用户反馈表
export const feedbacks = pgTable(
  'wanjiedaoyou_feedbacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    cultivatorId: uuid('cultivator_id').references(() => cultivators.id, {
      onDelete: 'set null',
    }),
    type: varchar('type', { length: 20 }).notNull(), // bug | feature | balance | other
    content: text('content').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'), // pending | processing | resolved | closed
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('feedback_user_created_at_idx').on(table.userId, table.createdAt),
    index('feedback_status_type_created_at_idx').on(
      table.status,
      table.type,
      table.createdAt,
    ),
  ],
);

/** @deprecated 旧造物存档；仅供旧藏宝库及法宝、功法兑换。当前道装和功法使用独立 V6 模型。保留表结构。 */
export const creationProducts = pgTable(
  'wanjiedaoyou_creation_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id')
      .references(() => cultivators.id, { onDelete: 'cascade' })
      .notNull(),
    productType: varchar('product_type', { length: 20 }).notNull(), // skill | artifact | gongfa
    name: varchar('name', { length: 100 }).notNull(),
    description: text('description'),
    element: varchar('element', { length: 10 }), // 主元素，从 abilityTags 提取
    quality: varchar('quality', { length: 20 }), // 品质等级，从 balanceMetrics 推算
    slot: varchar('slot', { length: 20 }), // 仅 artifact: weapon | armor | accessory
    score: integer('score').notNull().default(0), // 排行榜评分
    isEquipped: boolean('is_equipped').notNull().default(false), // 三类产物通用生效态；法宝表示装备状态
    productModel: jsonb('product_model').notNull(), // 完整 CreationProductModel 快照
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('creation_products_cultivator_type_idx').on(
      table.cultivatorId,
      table.productType,
    ),
    index('creation_products_type_score_idx').on(
      table.productType,
      table.score,
    ),
    index('creation_products_equipped_idx').on(
      table.cultivatorId,
      table.isEquipped,
    ),
  ],
);

/** 一名角色只保留最近一次寻觅；扣费与替换结果在同一事务中提交。 */
export const wildSearches = pgTable('wanjiedaoyou_wild_searches', {
  cultivatorId: uuid('cultivator_id').primaryKey().references(() => cultivators.id, { onDelete: 'cascade' }),
  encounter: jsonb('encounter').$type<WildEncounter>().notNull(),
  // 开战意图先持久化，再发布 Redis 战局；中断后可原样重试，不能重抽或重复创建。
  preparedBattle: jsonb('prepared_battle').$type<WildRuntime>(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// 每角色只保留最近一次求签；新的一天仅覆盖已发奖的记录。
export const dailyDivinations = pgTable('wanjiedaoyou_daily_divinations', {
  // 逻辑关联角色；归属校验和删除清理由应用层负责，不创建数据库外键。
  cultivatorId: uuid('cultivator_id').primaryKey(),
  drawId: uuid('draw_id').notNull(),
  dayKey: varchar('day_key', { length: 10 }).notNull(),
  direction: varchar('direction', { length: 24 }).$type<DivinationDirection>().notNull(),
  dice: jsonb('dice').$type<DivinationDice>().notNull(),
  omenId: varchar('omen_id', { length: 32 }).notNull(),
  generationId: uuid('generation_id'),
  interpretation: text('interpretation'),
  fallback: boolean('fallback').notNull().default(false),
  rewardGrantedAt: timestamp('reward_granted_at'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// One current receipt per character; one immutable configuration per calendar week.
export const towerRewardStates = pgTable('wanjiedaoyou_tower_reward_states', {
  cultivatorId: uuid('cultivator_id')
    .primaryKey()
    .references(() => cultivators.id, { onDelete: 'cascade' }),
  seasonKey: varchar('season_key', { length: 40 }).notNull(),
  claims: jsonb('claims').$type<TowerClaims>().notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
export const towerWeeks = pgTable('wanjiedaoyou_tower_weeks', {
  seasonKey: varchar('season_key', { length: 40 }).primaryKey(),
  schemaVersion: integer('schema_version').notNull(),
  contentVersion: varchar('content_version', { length: 60 }).notNull(),
  generatorVersion: varchar('generator_version', { length: 60 }).notNull(),
  config: jsonb('config').$type<StoredTowerWeek>().notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

/** @deprecated 随机上品传承灵印的旧销量表，保留供旧版本使用。 */
export const wandererBookSales = pgTable(
  'wanjiedaoyou_wanderer_book_sales',
  {
    windowId: varchar('window_id', { length: 40 }).primaryKey(),
    sales: integer('sales').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('wanderer_book_sales_count_check', sql`${table.sales} >= 0`),
  ],
);

export const wandererItemSales = pgTable(
  'wanjiedaoyou_wanderer_item_sales',
  {
    windowId: varchar('window_id', { length: 40 }).notNull(),
    productId: varchar('product_id', { length: 160 }).notNull(),
    sales: integer('sales').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.windowId, table.productId] }),
    check('wanderer_item_sales_count_check', sql`${table.sales} >= 0`),
  ],
);

export const wandererBagPurchases = pgTable(
  'wanjiedaoyou_wanderer_bag_purchases',
  {
    cultivatorId: uuid('cultivator_id').notNull(),
    windowId: varchar('window_id', { length: 40 }).notNull(),
    productId: varchar('product_id', { length: 160 }).notNull(),
    purchases: integer('purchases').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'wanderer_bag_purchases_pk',
      columns: [table.cultivatorId, table.windowId, table.productId],
    }),
    foreignKey({
      name: 'wanderer_bag_purchases_cultivator_fk',
      columns: [table.cultivatorId],
      foreignColumns: [cultivators.id],
    }).onDelete('cascade'),
    check('wanderer_bag_purchases_count_check', sql`${table.purchases} > 0`),
  ],
);

type SocialRequestStatus =
  'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';

// Social identities survive character deletion. Account erasure anonymizes them explicitly.
export const socialAccounts = pgTable('wanjiedaoyou_social_accounts', {
  userId: uuid('user_id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const friendRequests = pgTable(
  'wanjiedaoyou_friend_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pairKey: varchar('pair_key', { length: 80 }).notNull(),
    requesterCultivatorId: uuid('requester_cultivator_id').notNull(),
    recipientCultivatorId: uuid('recipient_cultivator_id').notNull(),
    requesterUserId: uuid('requester_user_id').notNull(),
    recipientUserId: uuid('recipient_user_id').notNull(),
    status: varchar('status', { length: 16 })
      .$type<SocialRequestStatus>()
      .notNull()
      .default('pending'),
    requestId: uuid('request_id').notNull(),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('friend_requests_pending_pair_uidx')
      .on(t.pairKey)
      .where(sql`${t.status} = 'pending'`),
    uniqueIndex('friend_requests_request_uidx').on(
      t.requesterUserId,
      t.requestId,
    ),
    index('friend_requests_recipient_idx').on(
      t.recipientUserId,
      t.status,
      t.expiresAt,
    ),
    index('friend_requests_requester_idx').on(t.requesterUserId, t.createdAt),
  ],
);

export const socialBlocks = pgTable(
  'wanjiedaoyou_social_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    blockedUserId: uuid('blocked_user_id').notNull(),
    targetName: varchar('target_name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex('social_blocks_pair_uidx').on(t.userId, t.blockedUserId)],
);

export const directConversations = pgTable(
  'wanjiedaoyou_direct_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pairKey: varchar('pair_key', { length: 80 }).notNull().unique(),
    lastSequence: bigint('last_sequence', { mode: 'number' })
      .notNull()
      .default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export const directConversationMembers = pgTable(
  'wanjiedaoyou_direct_conversation_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => directConversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id'),
    originalCultivatorId: uuid('original_cultivator_id'),
    name: varchar('name', { length: 100 }).notNull(),
    lastReadSequence: bigint('last_read_sequence', { mode: 'number' })
      .notNull()
      .default(0),
  },
  (t) => [
    uniqueIndex('direct_members_character_uidx').on(
      t.conversationId,
      t.originalCultivatorId,
    ),
    index('direct_members_user_idx').on(t.userId, t.conversationId),
  ],
);

export const directMessages = pgTable(
  'wanjiedaoyou_direct_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => directConversations.id, { onDelete: 'cascade' }),
    senderMemberId: uuid('sender_member_id')
      .notNull()
      .references(() => directConversationMembers.id),
    senderName: varchar('sender_name', { length: 100 }).notNull(),
    sequence: bigint('sequence', { mode: 'number' }).notNull(),
    textContent: text('text_content'),
    ext: jsonb('ext').$type<DirectMessageExt>(),
    clientMessageId: uuid('client_message_id').notNull(),
    requestFingerprint: varchar('request_fingerprint', {
      length: 64,
    }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('direct_messages_sequence_uidx').on(
      t.conversationId,
      t.sequence,
    ),
    uniqueIndex('direct_messages_request_uidx').on(
      t.senderMemberId,
      t.clientMessageId,
    ),
    index('direct_messages_created_idx').on(t.createdAt),
  ],
);

export const mentorshipProfiles = pgTable('wanjiedaoyou_mentorship_profiles', {
  userId: uuid('user_id').primaryKey(),
  cultivatorId: uuid('cultivator_id'),
  open: boolean('open').notNull().default(false),
  directions: text('directions')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  availableTimes: text('available_times').notNull().default(''),
  introduction: text('introduction').notNull().default(''),
  revision: integer('revision').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const mentorshipRequests = pgTable(
  'wanjiedaoyou_mentorship_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mentorUserId: uuid('mentor_user_id').notNull(),
    discipleUserId: uuid('disciple_user_id').notNull(),
    mentorCultivatorId: uuid('mentor_cultivator_id').notNull(),
    discipleCultivatorId: uuid('disciple_cultivator_id').notNull(),
    initiatorUserId: uuid('initiator_user_id').notNull(),
    requestId: uuid('request_id').notNull(),
    status: varchar('status', { length: 16 })
      .$type<SocialRequestStatus>()
      .notNull()
      .default('pending'),
    revision: integer('revision').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('mentorship_requests_pending_uidx')
      .on(t.mentorCultivatorId, t.discipleCultivatorId)
      .where(sql`${t.status} = 'pending'`),
    uniqueIndex('mentorship_requests_request_uidx').on(
      t.initiatorUserId,
      t.requestId,
    ),
    index('mentorship_requests_disciple_idx').on(t.discipleUserId, t.status),
    index('mentorship_requests_mentor_idx').on(t.mentorUserId, t.status),
  ],
);

export const mentorshipRelations = pgTable(
  'wanjiedaoyou_mentorship_relations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mentorUserId: uuid('mentor_user_id').notNull(),
    discipleUserId: uuid('disciple_user_id').notNull(),
    mentorCultivatorId: uuid('mentor_cultivator_id'),
    discipleCultivatorId: uuid('disciple_cultivator_id'),
    mentorOriginalCultivatorId: uuid('mentor_original_cultivator_id').notNull(),
    discipleOriginalCultivatorId: uuid(
      'disciple_original_cultivator_id',
    ).notNull(),
    mentorName: varchar('mentor_name', { length: 100 }).notNull(),
    discipleName: varchar('disciple_name', { length: 100 }).notNull(),
    status: varchar('status', { length: 16 })
      .$type<'active' | 'graduated' | 'dissolved'>()
      .notNull()
      .default('active'),
    mentorSeat: integer('mentor_seat').notNull(),
    revision: integer('revision').notNull().default(0),
    // Retired guidance watermarks remain only for historical data compatibility.
    guidanceSequence: bigint('guidance_sequence', { mode: 'number' })
      .notNull()
      .default(0),
    apprenticeSeenGuidanceSequence: bigint(
      'apprentice_seen_guidance_sequence',
      { mode: 'number' },
    )
      .notNull()
      .default(0),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endReason: text('end_reason'),
    graduationRewardedAt: timestamp('graduation_rewarded_at', { withTimezone: true }),
    mentorReputationReward: integer('mentor_reputation_reward'),
    discipleReputationReward: integer('disciple_reputation_reward'),
  },
  (t) => [
    uniqueIndex('mentorship_active_disciple_uidx')
      .on(t.discipleUserId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex('mentorship_active_seat_uidx')
      .on(t.mentorUserId, t.mentorSeat)
      .where(sql`${t.status} = 'active'`),
    check('mentorship_seat_check', sql`${t.mentorSeat} in (1, 2)`),
    index('mentorship_relations_mentor_idx').on(t.mentorUserId, t.startedAt),
    index('mentorship_relations_disciple_idx').on(
      t.discipleUserId,
      t.startedAt,
    ),
  ],
);

export const mentorshipAccountStates = pgTable(
  'wanjiedaoyou_mentorship_account_states',
  {
    userId: uuid('user_id').primaryKey(),
    firstMentorUserId: uuid('first_mentor_user_id'),
    firstMentorCultivatorId: uuid('first_mentor_cultivator_id'),
    firstBoundAt: timestamp('first_bound_at', { withTimezone: true }),
    // Retired one-time cultivation supply; new graduations award reputation.
    supplyClaimedAt: timestamp('supply_claimed_at', { withTimezone: true }),
    supplyCultivatorId: uuid('supply_cultivator_id'),
    revision: integer('revision').notNull().default(0),
  },
);

/** Retired guidance archive, retained for account-erasure cleanup only. */
export const mentorshipGuidance = pgTable(
  'wanjiedaoyou_mentorship_guidance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    relationId: uuid('relation_id')
      .notNull()
      .references(() => mentorshipRelations.id),
    mentorUserId: uuid('mentor_user_id').notNull(),
    discipleUserId: uuid('disciple_user_id').notNull(),
    milestoneKey: varchar('milestone_key', { length: 32 }).notNull(),
    content: text('content').notNull(),
    baselineValue: integer('baseline_value').notNull(),
    sequence: bigint('sequence', { mode: 'number' }).notNull(),
    creditedAt: timestamp('credited_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('mentorship_guidance_sequence_uidx').on(
      t.relationId,
      t.sequence,
    ),
    index('mentorship_guidance_relation_idx').on(t.relationId, t.createdAt),
  ],
);

export const achievementUnlocks = pgTable(
  'wanjiedaoyou_achievement_unlocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
    achievementId: varchar('achievement_id', { length: 160 }).notNull(),
    sourceKey: varchar('source_key', { length: 200 }).notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }).notNull().defaultNow(),
    rewardClaimedAt: timestamp('reward_claimed_at', { withTimezone: true }),
    claimedReputation: integer('claimed_reputation'),
  },
  (t) => [
    uniqueIndex('achievement_unlocks_character_definition_uidx').on(t.cultivatorId, t.achievementId),
    index('achievement_unlocks_character_time_idx').on(t.cultivatorId, t.unlockedAt),
    check('achievement_unlocks_reward_valid', sql`(${t.rewardClaimedAt} is null and ${t.claimedReputation} is null) or (${t.rewardClaimedAt} is not null and ${t.claimedReputation} is not null and ${t.claimedReputation} between 5 and 80)`),
  ],
);

export const achievementMetrics = pgTable(
  'wanjiedaoyou_achievement_metrics',
  {
    cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
    metric: varchar('metric', { length: 160 }).notNull(),
    value: integer('value').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.cultivatorId, t.metric] }),
    check('achievement_metrics_value_valid', sql`${t.value} >= 0`),
  ],
);


export const alchemyContestRounds = pgTable('wanjiedaoyou_alchemy_contest_rounds', {
  week: date('week').primaryKey(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  paper: jsonb('paper').$type<ContestPaper>().notNull(),
  reserve: jsonb('reserve').$type<ContestPaper>(),
  rewardPool: jsonb('reward_pool').$type<{ version: 1; materials: ItemGrant[] }>().notNull(),
  announcedAt: timestamp('announced_at', { withTimezone: true }),
  settledAt: timestamp('settled_at', { withTimezone: true }),
}, (table) => [
  index('alchemy_contest_round_settlement_idx').on(table.closesAt).where(sql`${table.settledAt} is null`),
]);

export const alchemyContestEntries = pgTable('wanjiedaoyou_alchemy_contest_entries', {
  week: date('week').notNull().references(() => alchemyContestRounds.week),
  userId: uuid('user_id').notNull(),
  cultivatorId: uuid('cultivator_id').notNull(),
  name: text('name').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  attempts: jsonb('attempts').$type<(ContestAttempt & { requestId: string })[]>().notNull().default([]),
  standing: jsonb('standing').$type<ContestStandingDetail>(),
  rank: integer('rank'),
  reward: jsonb('reward').$type<{ reputation: number }>(),
  completionReward: jsonb('completion_reward').$type<ContestCompletionReward>(),
  mailedAt: timestamp('mailed_at', { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.week, table.userId] }),
  index('alchemy_contest_rank_idx').on(table.week, table.rank),
  index('alchemy_contest_mail_idx').on(table.week).where(sql`${table.reward} is not null and ${table.mailedAt} is null`),
]);


export function baixiaoSearchPrompt(question: SQLWrapper) {
  return sql`regexp_replace(lower(normalize(${question}->>'prompt', NFKC)), '[[:punct:][:space:]]', '', 'g')`;
}

export const baixiaoQuestions = pgTable('wanjiedaoyou_baixiao_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  knowledgeKey: text('knowledge_key').notNull(),
  question: jsonb('question').$type<BaixiaoQuestionData>().notNull(),
  sampleKey: doublePrecision('sample_key').notNull().default(sql`random()`),
  status: text('status').$type<BaixiaoQuestionStatus>().notNull().default('published'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('baixiao_question_status_valid', sql`${table.status} in ('published', 'retired')`),
  uniqueIndex('baixiao_published_knowledge_idx').on(table.knowledgeKey).where(sql`${table.status} = 'published'`),
  index('baixiao_published_sample_idx').on(
    sql`(${table.question}->>'category')`,
    sql`(${table.question}->>'difficulty')`,
    sql`(${table.question}->>'kind')`,
    table.sampleKey,
    table.id,
  ).where(sql`${table.status} = 'published'`),
  index('baixiao_question_prompt_search_idx').using(
    'gin',
    sql`(${baixiaoSearchPrompt(table.question)}) gin_trgm_ops`,
  ),
]);

export const baixiaoRounds = pgTable('wanjiedaoyou_baixiao_rounds', {
  week: date('week').primaryKey(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  questionIds: uuid('question_ids').array().notNull().default(sql`'{}'::uuid[]`),
  materials: jsonb('materials').$type<ItemGrant[]>().notNull(),
  announcedAt: timestamp('announced_at', { withTimezone: true }),
  settledAt: timestamp('settled_at', { withTimezone: true }),
}, (table) => [
  index('baixiao_round_settlement_idx').on(table.closesAt).where(sql`${table.settledAt} is null`),
]);

export const baixiaoEntries = pgTable('wanjiedaoyou_baixiao_entries', {
  week: date('week').notNull().references(() => baixiaoRounds.week),
  userId: uuid('user_id').notNull(),
  cultivatorId: uuid('cultivator_id').notNull(),
  name: text('name').notNull(),
  title: text('title'),
  gender: text('gender'),
  realm: text('realm').$type<RealmType>().notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  challengeId: uuid('challenge_id'),
  verificationPosition: integer('verification_position'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  paper: jsonb('paper').$type<BaixiaoPaperSlot[]>().notNull(),
  answers: jsonb('answers').$type<BaixiaoAnswer[]>().notNull().default([]),
  focusPenalties: integer('focus_penalties').notNull().default(0),
  status: text('status').$type<BaixiaoFinish>(),
  budget: jsonb('budget').$type<BaixiaoResources>().notNull(),
  earned: jsonb('earned').$type<BaixiaoResources>().notNull(),
  score: jsonb('score').$type<BaixiaoScore>(),
  rank: integer('rank'),
  reward: jsonb('reward').$type<BaixiaoReward>(),
}, (table) => [
  primaryKey({ columns: [table.week, table.userId] }),
  check('baixiao_entry_status_valid', sql`${table.status} in ('cleared', 'eliminated', 'expired')`),
  index('baixiao_entry_rank_idx').on(table.week, table.rank),
]);


export const invasionWeeks = pgTable('wanjiedaoyou_invasion_weeks', {
  week: date('week').primaryKey(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  enemyContentRevision: text('enemy_content_revision'),
  materials: jsonb('materials').$type<ItemGrant[]>().notNull(),
  announcedAt: timestamp('announced_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
});

export const invasionRuns = pgTable('wanjiedaoyou_invasion_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  week: date('week').notNull().references(() => invasionWeeks.week),
  partyId: uuid('party_id').notNull(),
  partyRevision: integer('party_revision').notNull(),
  leaderId: uuid('leader_id').notNull(),
  realm: text('realm').$type<RealmType>().notNull(),
  members: jsonb('members').$type<InvasionMember[]>().notNull(),
  phase: text('phase').$type<Exclude<InvasionPhase, 'assembling'>>().notNull(),
  wave: integer('wave').notNull(),
  startedAt: bigint('started_at', { mode: 'number' }).notNull(),
  dueAt: bigint('due_at', { mode: 'number' }),
  battleId: uuid('battle_id'),
  launchId: uuid('launch_id').notNull(),
  ready: uuid('ready').array().notNull().default(sql`'{}'::uuid[]`),
  playerFormation: jsonb('player_formation').$type<FormationSnapshot>(),
  selectedCards: jsonb('selected_cards').$type<Record<string, InvasionCard>>().notNull().default({}),
}, (table) => [
  index('invasion_runs_due_idx').on(table.dueAt).where(sql`${table.dueAt} is not null`),
  index('invasion_runs_week_phase_idx').on(table.week, table.phase),
  check('invasion_runs_phase_valid', sql`${table.phase} in ('launching', 'battle', 'rest', 'finished')`),
  check('invasion_runs_wave_valid', sql`${table.wave} > 0`),
]);

export const invasionProgress = pgTable('wanjiedaoyou_invasion_progress', {
  week: date('week').notNull().references(() => invasionWeeks.week),
  userId: uuid('user_id').notNull(),
  cultivatorId: uuid('cultivator_id').notNull(),
  rewardRealm: text('reward_realm').$type<RealmType>().notNull(),
  rewardStage: text('reward_stage').$type<RealmStage>().notNull(),
  activeRunId: uuid('active_run_id').references(() => invasionRuns.id),
  completedWave: integer('completed_wave').notNull().default(0),
  lastRunId: uuid('last_run_id').references(() => invasionRuns.id),
  lastBattleId: uuid('last_battle_id'),
  cards: jsonb('cards').$type<InvasionCards & { selected?: InvasionCard }>().notNull().default({}),
  rewardedWave: integer('rewarded_wave').notNull().default(0),
  reward: jsonb('reward').$type<InvasionRewardSummary>(),
}, (table) => [
  primaryKey({ columns: [table.week, table.userId] }),
  index('invasion_progress_active_idx').on(table.activeRunId).where(sql`${table.activeRunId} is not null`),
  index('invasion_progress_cultivator_idx').on(table.cultivatorId).where(sql`${table.activeRunId} is not null`),
  index('invasion_progress_pending_idx').on(table.week, table.userId).where(sql`${table.rewardedWave} < ${table.completedWave}`),
  check('invasion_progress_waves_valid', sql`${table.rewardedWave} >= 0 and ${table.completedWave} >= ${table.rewardedWave}`),
  check('invasion_progress_score_valid', sql`(${table.completedWave} = 0 and ${table.lastRunId} is null) or (${table.completedWave} > 0 and ${table.lastRunId} is not null)`),
]);

export const cultivatorFormations = pgTable('wanjiedaoyou_cultivator_formations', {
  cultivatorId: uuid('cultivator_id').notNull().references(() => cultivators.id, { onDelete: 'cascade' }),
  formationId: text('formation_id').$type<FormationId>().notNull(),
}, (table) => [primaryKey({ columns: [table.cultivatorId, table.formationId] })]);

export const parties = pgTable('wanjiedaoyou_parties', {
  id: uuid('id').primaryKey().defaultRandom(),
  leaderId: uuid('leader_id').notNull(),
  revision: integer('revision').notNull().default(1),
  formation: jsonb('formation').$type<FormationSelection>(),
});

export const partyMembers = pgTable('wanjiedaoyou_party_members', {
  userId: uuid('user_id').primaryKey(),
  cultivatorId: uuid('cultivator_id').notNull(),
  partyId: uuid('party_id').notNull().references(() => parties.id, { onDelete: 'cascade' }),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('party_member_cultivator_idx').on(table.cultivatorId),
  index('party_member_party_idx').on(table.partyId),
]);

export const invasionRecruitments = pgTable('wanjiedaoyou_invasion_recruitments', {
  week: date('week').notNull().references(() => invasionWeeks.week),
  partyId: uuid('party_id').notNull().references(() => parties.id, { onDelete: 'cascade' }),
  partyRevision: integer('party_revision').notNull(),
  ready: uuid('ready').array().notNull().default(sql`'{}'::uuid[]`),
  advertised: boolean('advertised').notNull().default(false),
}, (table) => [
  primaryKey({ columns: [table.week, table.partyId] }),
]);

export const friendTrades = pgTable('wanjiedaoyou_friend_trades', {
  id: uuid('id').primaryKey(),
  senderId: uuid('sender_id').notNull(),
  recipientId: uuid('recipient_id').notNull(),
  sender: jsonb('sender').$type<TradeSide>().notNull(),
  recipient: jsonb('recipient').$type<TradeSide>().notNull(),
  status: text('status').$type<TradeStatus>().notNull(),
  revision: integer('revision').notNull().default(0),
  offerRevision: integer('offer_revision').notNull().default(0),
  notice: text('notice'),
  inviteReadAt: timestamp('invite_read_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, t => [
  index('friend_trades_live_recipient_idx').on(t.recipientId, t.expiresAt).where(sql`${t.status} IN ('invited', 'open')`),
  index('friend_trades_live_sender_idx').on(t.senderId, t.expiresAt).where(sql`${t.status} IN ('invited', 'open')`),
  index('friend_trades_sender_completed_idx').on(t.senderId, t.completedAt).where(sql`${t.completedAt} IS NOT NULL`),
  index('friend_trades_recipient_completed_idx').on(t.recipientId, t.completedAt).where(sql`${t.completedAt} IS NOT NULL`),
  index('friend_trades_live_expiry_idx').on(t.expiresAt).where(sql`${t.status} IN ('invited', 'open')`),
]);
export const friendTradeSeats = pgTable('wanjiedaoyou_friend_trade_seats', {
  cultivatorId: uuid('cultivator_id').primaryKey(),
  tradeId: uuid('trade_id').notNull().references(() => friendTrades.id, { onDelete: 'cascade' }),
}, t => [index('friend_trade_seats_trade_idx').on(t.tradeId)]);
