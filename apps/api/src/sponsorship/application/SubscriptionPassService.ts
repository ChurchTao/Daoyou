import type {
  SubscriptionCalendar,
  SubscriptionGift,
  SubscriptionGiftOverview,
} from '@daoyou/contracts/sponsorship';
import {
  SPONSORSHIP_TIER_IDS,
  type AfdianSponsorshipConfig,
} from '@daoyou/game-domain/sponsorship';
import {
  materializeRewardAttachments,
  rewardAttachments,
} from '@daoyou/game-rules/rewards/materials';
import {
  applySubscriptionDays,
  replaySubscriptionGrants,
  readSubscriptionRewards,
  selectActiveSubscriptionPlan,
  sponsorshipCalendarDate,
  subscriptionDays,
  type SubscriptionPlanFact,
  type SubscriptionTermFact,
} from '@daoyou/game-rules/sponsorship';
import { db, type DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivators,
  sponsorshipAdminActions,
  sponsorshipDailyGrants,
  sponsorshipOrders,
  sponsorshipSubscriptionGrants,
  sponsorshipSubscriptionTerms,
} from '@server/lib/drizzle/schema.js';
import { getAfdianSponsorshipConfig } from '@server/lib/repositories/appSettingsRepository.js';
import { MailService } from '@server/mail/application/MailService.js';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

export class SubscriptionPassError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = 'SubscriptionPassError';
  }
}

function planFacts(config: AfdianSponsorshipConfig): SubscriptionPlanFact[] {
  return config.subscriptionPlans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    enabled: plan.enabled,
    dailyRewardCount: readSubscriptionRewards(plan.dailyRewards)?.length ?? 0,
  }));
}

function termFacts(
  rows: (typeof sponsorshipSubscriptionTerms.$inferSelect)[],
): SubscriptionTermFact[] {
  return rows.map((row) => ({
    id: row.id,
    planId: row.planKey,
    level: row.level,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  }));
}

// Called under the order and recipient row locks, in the merit transaction.
export async function grantSubscriptionOrder(
  tx: DbTransaction,
  order: typeof sponsorshipOrders.$inferSelect,
  cultivatorId: string,
  plan: AfdianSponsorshipConfig['subscriptionPlans'][number],
  config: AfdianSponsorshipConfig,
  effectiveAt: Date,
) {
  const months = order.month!;
  const days = subscriptionDays(months);
  if (!days) throw new SubscriptionPassError('赞助月份无效');
  return extendSubscription(tx, cultivatorId, plan, config, effectiveAt, {
    orderId: order.id,
    months,
    days,
    provider: order.provider,
    afdianPlanId: order.planId!,
  });
}

async function extendSubscription(
  tx: DbTransaction,
  cultivatorId: string,
  plan: AfdianSponsorshipConfig['subscriptionPlans'][number],
  config: AfdianSponsorshipConfig,
  effectiveAt: Date,
  source:
    | {
        orderId: string;
        months: number;
        days: number;
        provider: string;
        afdianPlanId: string;
      }
    | {
        giftId: string;
        giftedBy: string;
        giftReason: string;
        days: number;
        expectedEndsAt: string;
      },
) {
  const [current] = await tx
    .select()
    .from(sponsorshipSubscriptionTerms)
    .where(
      and(
        eq(sponsorshipSubscriptionTerms.cultivatorId, cultivatorId),
        eq(sponsorshipSubscriptionTerms.planKey, plan.id),
      ),
    )
    .for('update');
  const period = applySubscriptionDays(
    current ?? null,
    effectiveAt,
    source.days,
  );
  if (
    'giftId' in source &&
    period.endsAt?.toISOString() !== source.expectedEndsAt
  ) {
    throw new SubscriptionPassError(
      '订阅期限已变化或为永久订阅，请重新查询',
      409,
    );
  }
  const values = {
    startsAt: period.startsAt,
    endsAt: period.endsAt,
    sourceOrderId:
      'orderId' in source ? source.orderId : current?.sourceOrderId,
    updatedAt: effectiveAt,
    level:
      'giftId' in source &&
      current &&
      current.endsAt &&
      current.endsAt > effectiveAt
        ? current.level
        : plan.level,
    provisional: false,
  };
  const [term] = current
    ? await tx
        .update(sponsorshipSubscriptionTerms)
        .set(values)
        .where(eq(sponsorshipSubscriptionTerms.id, current.id))
        .returning()
    : await tx
        .insert(sponsorshipSubscriptionTerms)
        .values({
          ...values,
          cultivatorId,
          planKey: plan.id,
          provider: 'orderId' in source ? source.provider : 'afdian',
          afdianPlanId:
            'orderId' in source ? source.afdianPlanId : plan.afdianPlanId,
        })
        .returning();
  await tx.insert(sponsorshipSubscriptionGrants).values({
    termId: term.id,
    ...('orderId' in source
      ? { orderId: source.orderId, months: source.months }
      : {
          giftId: source.giftId,
          giftedBy: source.giftedBy,
          giftReason: source.giftReason,
        }),
    cultivatorId,
    planKey: plan.id,
    days: source.days,
    effectiveAt,
    previousEndsAt: current?.endsAt,
    newEndsAt: period.endsAt,
  });
  await grantSubscriptionDailySupply({
    tx,
    cultivatorId,
    checkedAt: effectiveAt,
    config,
  });
  return period;
}

export async function grantSubscriptionDailySupply(args: {
  cultivatorId: string;
  checkedAt: Date;
  tx: DbTransaction;
  config?: AfdianSponsorshipConfig;
}): Promise<void> {
  const config = args.config ?? (await getAfdianSponsorshipConfig(args.tx));
  await args.tx
    .select({ id: cultivators.id })
    .from(cultivators)
    .where(eq(cultivators.id, args.cultivatorId))
    .for('update');
  // Transfer takes the same row lock, so ownership cannot change during delivery.
  const rows = await args.tx
    .select()
    .from(sponsorshipSubscriptionTerms)
    .where(eq(sponsorshipSubscriptionTerms.cultivatorId, args.cultivatorId))
    .orderBy(asc(sponsorshipSubscriptionTerms.id))
    .for('update');
  const active = selectActiveSubscriptionPlan(
    termFacts(rows),
    planFacts(config),
    args.checkedAt,
    { requireRewards: true },
  );
  if (!active) return;
  const plan = config.subscriptionPlans.find(
    (item) => item.id === active.planId,
  );
  const rewards = plan ? readSubscriptionRewards(plan.dailyRewards) : null;
  if (!plan || !rewards?.length) return;
  const [cultivator] = await args.tx
    .select({ name: cultivators.name })
    .from(cultivators)
    .where(eq(cultivators.id, args.cultivatorId))
    .limit(1);
  const grantDate = sponsorshipCalendarDate(args.checkedAt);
  const [reserved] = await args.tx
    .insert(sponsorshipDailyGrants)
    .values({
      cultivatorId: args.cultivatorId,
      subscriptionTermId: active.termId,
      grantDate,
      planKey: plan.id,
      level: active.level,
    })
    .onConflictDoNothing()
    .returning({ id: sponsorshipDailyGrants.id });
  if (!reserved) return;
  const mail = await MailService.sendMail(
    args.cultivatorId,
    `【订阅】${plan.name} · ${grantDate}`,
    [
      `${cultivator?.name ?? '道友'}道友：`,
      '',
      '感谢你对《万界道友》开发与服务器建设的支持。',
      `今日「${plan.name}」的心意已备好，请在传音中收下。`,
    ].join('\n'),
    materializeRewardAttachments(rewardAttachments(rewards), randomUUID),
    'reward',
    args.tx,
  );
  await args.tx
    .update(sponsorshipDailyGrants)
    .set({ mailId: mail.id })
    .where(eq(sponsorshipDailyGrants.id, reserved.id));
}

export async function readSubscriptionOverview(cultivatorId: string) {
  const now = new Date();
  const today = sponsorshipCalendarDate(now);
  const grants = sponsorshipDailyGrants;
  const [config, terms, dailyGrants] = await Promise.all([
    getAfdianSponsorshipConfig(),
    db.query.sponsorshipSubscriptionTerms.findMany({
      where: eq(sponsorshipSubscriptionTerms.cultivatorId, cultivatorId),
      orderBy: [desc(sponsorshipSubscriptionTerms.level)],
    }),
    db
      .select({ date: grants.grantDate })
      .from(grants)
      .where(
        and(
          eq(grants.cultivatorId, cultivatorId),
          gte(grants.grantDate, today.slice(0, 8) + '01'),
          lte(grants.grantDate, today),
        ),
      )
      .orderBy(asc(grants.grantDate)),
  ]);
  const facts = planFacts(config);
  const rows = termFacts(terms);
  const plans = rows.flatMap((term) => {
    const active = selectActiveSubscriptionPlan([term], facts, now);
    if (!active) return [];
    const plan = config.subscriptionPlans.find(
      (item) => item.id === term.planId,
    )!;
    return [
      {
        id: term.planId,
        name: active.name,
        tier:
          SPONSORSHIP_TIER_IDS.find(
            (id) => config.tiers[id].planId === plan.afdianPlanId,
          ) ?? null,
        endsAt: active.endsAt?.toISOString() ?? null,
      },
    ];
  });
  const calendar: SubscriptionCalendar = {
    today,
    plans,
    grantDates: dailyGrants.map(({ date }) => date),
  };
  // Older clients still render the single highest active plan.
  const active = selectActiveSubscriptionPlan(rows, facts, now);
  if (!active) return { calendar, pass: null };
  const plan = config.subscriptionPlans.find(
    (item) => item.id === active.planId,
  );
  const pass = {
    name: active.name,
    level: active.level,
    endsAt: active.endsAt?.toISOString() ?? null,
    permanent: active.endsAt === null,
    deliveredToday: calendar.grantDates.includes(today),
    rewardsConfigured: active.hasRewards,
    dailyRewards: plan
      ? (readSubscriptionRewards(plan.dailyRewards) ?? [])
      : [],
  };
  return { calendar, pass };
}

// Never reconcile role balances against the payer's aggregate expiry.
export async function inspectSubscriptionSettlement() {
  const orders = sponsorshipOrders;
  const grants = sponsorshipSubscriptionGrants;
  const terms = sponsorshipSubscriptionTerms;
  const [summary] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${orders.fulfillmentStatus} not in ('fulfilled','revoked'))::int`,
      missing: sql<number>`count(*) filter (where ${orders.settlementVersion}=2
      and ${orders.fulfillmentStatus}='fulfilled' and ${orders.productType}=0
      and ${grants.id} is null and exists (
        select 1 from jsonb_array_elements(${orders.configSnapshot}->'subscriptionPlans') p
        where p->>'afdianPlanId' = ${orders.planId}
      ))::int`,
      inconsistent: sql<number>`count(*) filter (where ${grants.id} is not null and (
      ${grants.days} <> ${grants.months}::bigint * 31 or
      ${grants.planKey} <> ${terms.planKey} or
      (${orders.fulfillmentStatus}='revoked') <> (${grants.revokedAt} is not null) or
      ${terms.endsAt} < ${terms.startsAt} or ${terms.endsAt} < ${terms.baselineEndsAt}
    ))::int`,
    })
    .from(orders)
    .leftJoin(grants, eq(grants.orderId, orders.id))
    .leftJoin(terms, eq(terms.id, grants.termId));
  return summary;
}

export async function listSponsorshipSubscriptionsForAdmin(
  providerUserId?: string,
) {
  const config = await getAfdianSponsorshipConfig();
  const rows = await db
    .select({
      id: sponsorshipSubscriptionTerms.id,
      providerUserId: sponsorshipSubscriptionTerms.providerUserId,
      name: sponsorshipSubscriptionTerms.planKey,
      afdianPlanId: sponsorshipSubscriptionTerms.afdianPlanId,
      cultivatorId: sponsorshipSubscriptionTerms.cultivatorId,
      cultivatorName: cultivators.name,
      endsAt: sponsorshipSubscriptionTerms.endsAt,
    })
    .from(sponsorshipSubscriptionTerms)
    .leftJoin(
      cultivators,
      eq(cultivators.id, sponsorshipSubscriptionTerms.cultivatorId),
    )
    .where(
      providerUserId
        ? or(
            eq(sponsorshipSubscriptionTerms.providerUserId, providerUserId),
            inArray(
              sponsorshipSubscriptionTerms.id,
              db
                .select({ id: sponsorshipSubscriptionGrants.termId })
                .from(sponsorshipSubscriptionGrants)
                .innerJoin(
                  sponsorshipOrders,
                  eq(
                    sponsorshipOrders.id,
                    sponsorshipSubscriptionGrants.orderId,
                  ),
                )
                .where(eq(sponsorshipOrders.providerUserId, providerUserId)),
            ),
          )
        : undefined,
    )
    .orderBy(desc(sponsorshipSubscriptionTerms.updatedAt))
    .limit(200);
  return rows.map((row) => ({
    ...row,
    name:
      config.subscriptionPlans.find((plan) => plan.id === row.name)?.name ??
      row.name,
  }));
}

export async function transferSponsorshipSubscription(args: {
  adminUserId: string;
  subscriptionId: string;
  expectedCultivatorId: string | null;
  cultivatorId: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const roles = args.expectedCultivatorId
      ? [args.expectedCultivatorId, args.cultivatorId]
      : [args.cultivatorId];
    await tx
      .select({ id: cultivators.id })
      .from(cultivators)
      .where(inArray(cultivators.id, roles))
      .orderBy(asc(cultivators.id))
      .for('update');
    const [term] = await tx
      .select()
      .from(sponsorshipSubscriptionTerms)
      .where(eq(sponsorshipSubscriptionTerms.id, args.subscriptionId))
      .for('update');
    if (!term) throw new SubscriptionPassError('订阅权益不存在', 404);
    if (term.cultivatorId !== args.expectedCultivatorId) {
      throw new SubscriptionPassError('订阅归属已变化，请刷新后重试', 409);
    }
    const cultivator = await tx.query.cultivators.findFirst({
      columns: { id: true },
      where: and(
        eq(cultivators.id, args.cultivatorId),
        eq(cultivators.status, 'active'),
      ),
    });
    if (!cultivator)
      throw new SubscriptionPassError('目标角色不存在或已非活跃角色', 404);
    if (term.cultivatorId === args.cultivatorId) return;
    const conflict = await tx.query.sponsorshipSubscriptionTerms.findFirst({
      where: and(
        eq(sponsorshipSubscriptionTerms.cultivatorId, args.cultivatorId),
        eq(sponsorshipSubscriptionTerms.planKey, term.planKey),
      ),
    });
    if (conflict)
      throw new SubscriptionPassError('目标角色已有同方案记录，不能覆盖', 409);
    await tx
      .update(sponsorshipSubscriptionTerms)
      .set({ cultivatorId: args.cultivatorId, updatedAt: new Date() })
      .where(eq(sponsorshipSubscriptionTerms.id, term.id));
    await tx.insert(sponsorshipAdminActions).values({
      adminUserId: args.adminUserId,
      action: 'transfer_subscription',
      metadata: {
        subscriptionId: term.id,
        previousCultivatorId: term.cultivatorId,
        cultivatorId: args.cultivatorId,
      },
    });
  });
}

export async function releaseSubscriptionTermForRevokedOrder(
  tx: DbTransaction,
  orderId: string,
) {
  const grants = sponsorshipSubscriptionGrants;
  const [grant] = await tx
    .select()
    .from(grants)
    .where(eq(grants.orderId, orderId));
  // Legacy orders are already included in a frozen balance, never subtract them.
  if (!grant || grant.revokedAt) return null;
  return revokeGrant(tx, grant);
}

async function revokeGrant(
  tx: DbTransaction,
  grant: typeof sponsorshipSubscriptionGrants.$inferSelect,
  expectedCultivatorId?: string,
) {
  const grants = sponsorshipSubscriptionGrants;
  const [term] = await tx
    .select()
    .from(sponsorshipSubscriptionTerms)
    .where(eq(sponsorshipSubscriptionTerms.id, grant.termId))
    .for('update');
  if (expectedCultivatorId && term.cultivatorId !== expectedCultivatorId) {
    throw new SubscriptionPassError('订阅归属已变化，请重新查询', 409);
  }
  const now = new Date();
  const [changed] = await tx
    .update(grants)
    .set({ revokedAt: now })
    .where(and(eq(grants.id, grant.id), isNull(grants.revokedAt)))
    .returning({ id: grants.id });
  if (!changed) return null;
  const remaining = await tx
    .select()
    .from(grants)
    .where(and(eq(grants.termId, term.id), isNull(grants.revokedAt)))
    .orderBy(asc(grants.id));
  const baseline = term.baselineStartsAt
    ? { startsAt: term.baselineStartsAt, endsAt: term.baselineEndsAt }
    : null;
  const period = replaySubscriptionGrants(baseline, remaining);
  const endsAt = period ? period.endsAt : term.startsAt;
  await tx
    .update(sponsorshipSubscriptionTerms)
    .set({
      startsAt: period?.startsAt ?? term.startsAt,
      endsAt,
      updatedAt: now,
      sourceOrderId: grant.orderId
        ? (remaining.findLast((row) => row.orderId !== null)?.orderId ?? null)
        : term.sourceOrderId,
    })
    .where(eq(sponsorshipSubscriptionTerms.id, term.id));
  return {
    termId: term.id,
    cultivatorId: term.cultivatorId,
    previousEndsAt: term.endsAt,
    endsAt,
  };
}

export async function subscriptionGiftOverview(
  cultivatorId: string,
): Promise<SubscriptionGiftOverview> {
  const [role] = await db
    .select({ name: cultivators.name })
    .from(cultivators)
    .where(
      and(eq(cultivators.id, cultivatorId), eq(cultivators.status, 'active')),
    );
  if (!role)
    throw new SubscriptionPassError('目标角色不存在或已非活跃角色', 404);
  const config = await getAfdianSponsorshipConfig();
  const terms = sponsorshipSubscriptionTerms;
  const grants = sponsorshipSubscriptionGrants;
  const current = await db
    .select({ planId: terms.planKey, endsAt: terms.endsAt })
    .from(terms)
    .where(eq(terms.cultivatorId, cultivatorId));
  const rows = await db
    .select({
      giftId: grants.giftId,
      giftedBy: grants.giftedBy,
      reason: grants.giftReason,
      planId: grants.planKey,
      days: grants.days,
      effectiveAt: grants.effectiveAt,
      revokedAt: grants.revokedAt,
    })
    .from(grants)
    .innerJoin(terms, eq(terms.id, grants.termId))
    .where(and(eq(terms.cultivatorId, cultivatorId), isNotNull(grants.giftId)))
    .orderBy(desc(grants.id));
  return {
    cultivatorId,
    name: role.name,
    plans: config.subscriptionPlans
      .filter((p) => p.enabled)
      .map(({ id, name }) => {
        const term = current.find((t) => t.planId === id);
        return {
          id,
          name,
          endsAt: term ? (term.endsAt?.toISOString() ?? null) : undefined,
        };
      }),
    gifts: rows.map((row) => ({
      giftId: row.giftId!,
      giftedBy: row.giftedBy!,
      reason: row.reason!,
      days: row.days,
      planName:
        config.subscriptionPlans.find((p) => p.id === row.planId)?.name ??
        row.planId,
      effectiveAt: row.effectiveAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
    })),
  };
}

export async function grantSubscriptionGift(
  adminUserId: string,
  input: SubscriptionGift,
) {
  return db.transaction(async (tx) => {
    const [role] = await tx
      .select({ id: cultivators.id })
      .from(cultivators)
      .where(
        and(
          eq(cultivators.id, input.cultivatorId),
          eq(cultivators.status, 'active'),
        ),
      )
      .for('update');
    if (!role)
      throw new SubscriptionPassError('目标角色不存在或已非活跃角色', 404);
    const config = await getAfdianSponsorshipConfig(tx);
    const plan = config.subscriptionPlans.find(
      (p) => p.id === input.planId && p.enabled,
    );
    if (!plan) throw new SubscriptionPassError('订阅方案不存在或已停用', 409);
    const existing = await tx.query.sponsorshipSubscriptionGrants.findFirst({
      where: eq(sponsorshipSubscriptionGrants.giftId, input.giftId),
    });
    if (existing)
      throw new SubscriptionPassError('该赠送已处理，请重新查询', 409);
    const period = await extendSubscription(
      tx,
      role.id,
      plan,
      config,
      new Date(),
      {
        giftId: input.giftId,
        giftedBy: adminUserId,
        giftReason: input.reason,
        days: input.days,
        expectedEndsAt: input.expectedEndsAt,
      },
    );
    if (input.sendMail)
      await MailService.sendMail(
        role.id,
        '【订阅赠送】' + plan.name,
        `已为道友赠送「${plan.name}」订阅 ${input.days} 天，至北京时间 ${sponsorshipCalendarDate(period.endsAt!)} 零时到期。`,
        [],
        'system',
        tx,
      );
    await tx
      .insert(sponsorshipAdminActions)
      .values({ adminUserId, action: 'gift_subscription', metadata: input });
    return period;
  });
}

export async function revokeSubscriptionGift(
  adminUserId: string,
  giftId: string,
  cultivatorId: string,
) {
  return db.transaction(async (tx) => {
    const grant = await tx.query.sponsorshipSubscriptionGrants.findFirst({
      where: eq(sponsorshipSubscriptionGrants.giftId, giftId),
    });
    if (!grant) throw new SubscriptionPassError('赠送记录不存在', 404);
    const result = await revokeGrant(tx, grant, cultivatorId);
    if (!result) throw new SubscriptionPassError('赠送已撤销，请重新查询', 409);
    await tx.insert(sponsorshipAdminActions).values({
      adminUserId,
      action: 'revoke_subscription_gift',
      metadata: { giftId, ...result },
    });
    return result;
  });
}
