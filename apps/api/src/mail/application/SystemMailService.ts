import { db, type DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivators,
  mails,
  sponsorshipMeritProfiles,
  systemMailCampaigns,
} from '@server/lib/drizzle/schema.js';
import { createDomainEvent } from '@server/lib/mq/domainEventWriter.js';
import { publishTransactionalMessageBestEffort } from '@server/lib/mq/transactionalMessagePublisher.js';
import { redis } from '@server/lib/redis/index.js';
import { runIfLockAvailable } from '@server/lib/redis/lock.js';
import {
  materializeRewardAttachments,
  rewardAttachments,
} from '@daoyou/game-rules/rewards/materials';
import type { DomainEventEnvelope } from '@daoyou/contracts/events';
import { SystemMailAudienceSnapshotSchema, SystemMailConditionsSchema } from '@daoyou/game-domain/mail';
import { isSystemMailInWindow, matchesSystemMailConditions } from '@daoyou/game-rules/mail';
import { and, asc, eq, gt, lte, notExists, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { MailService } from '@server/mail/application/MailService.js';
import { grantSubscriptionDailySupply } from '@server/sponsorship/application/SubscriptionPassService.js';

export async function observeSystemMailAudience(
  cultivatorId: string,
  source: 'connection' | 'heartbeat' | 'mailbox',
): Promise<void> {
  const key = `system-mail:observation:${cultivatorId}`;
  const cooldownMs = source === 'heartbeat' ? 300_000 : 15_000;
  const coolingDown = async () =>
    Date.now() - Number(await redis.get(key)) < cooldownMs;
  // Most heartbeats need just one GET. Recheck after acquisition in case
  // another connection committed between the first read and the lock.
  if (await coolingDown()) return;
  await runIfLockAvailable(
    { key: `${key}:lease`, context: 'system-mail-observation', timeoutMs: 30_000 },
    async (lease) => {
      if (await coolingDown()) return;
      const event = await recordAudienceObservation(cultivatorId);
      if (event)
        publishTransactionalMessageBestEffort(event.id, {
          source: 'system_mail_observation',
          cultivatorId,
        });
      lease.assertHeld();
      await redis.set(key, String(Date.now()), 'EX', 600);
    },
  );
}

function recordAudienceObservation(cultivatorId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: cultivators.id,
        createdAt: cultivators.createdAt,
        realm: cultivators.realm,
        stage: cultivators.realm_stage,
        highestTier: sponsorshipMeritProfiles.highestTier,
      })
      .from(cultivators)
      .leftJoin(
        sponsorshipMeritProfiles,
        eq(sponsorshipMeritProfiles.cultivatorId, cultivators.id),
      )
      .where(
        and(
          eq(cultivators.id, cultivatorId),
          eq(cultivators.status, 'active'),
        ),
      )
      .limit(1);
    if (!row) return null;
    const data = SystemMailAudienceSnapshotSchema.parse({
      cultivatorId: row.id,
      createdAt: row.createdAt!.toISOString(),
      realm: { realm: row.realm, stage: row.stage },
      highestSponsorshipTier: row.highestTier,
      checkedAt: new Date().toISOString(),
    });
    return createDomainEvent(
      {
        type: 'cultivator.mail-audience.observed',
        aggregate: { type: 'cultivator', id: cultivatorId },
        data,
      },
      tx,
    );
  });
}

export function scheduleSystemMailObservation(
  cultivatorId: string,
  source: 'connection' | 'heartbeat' | 'mailbox',
): void {
  void observeSystemMailAudience(cultivatorId, source).catch((error) => {
    console.warn(
      '[system-mail] observation enqueue failed; next activity will retry',
      { cultivatorId, source, error },
    );
  });
}

export async function projectSystemMailAudience(
  event: DomainEventEnvelope<'cultivator.mail-audience.observed'>,
  tx: DbTransaction,
) {
  const facts = event.data;
  const checkedAt = new Date(facts.checkedAt);
  // Character removal/status changes cannot race a delivery transaction.
  const [actor] = await tx
    .select({ id: cultivators.id })
    .from(cultivators)
    .where(
      and(
        eq(cultivators.id, facts.cultivatorId),
        eq(cultivators.status, 'active'),
      ),
    )
    .for('share');
  if (!actor) return { result: { delivered: 0 }, resourceChanges: [] };
  let cursor: string | undefined;
  let delivered = 0;
  while (true) {
    const campaigns = await tx
      .select()
      .from(systemMailCampaigns)
      .where(
        and(
          eq(systemMailCampaigns.status, 'published'),
          lte(systemMailCampaigns.publishedAt, checkedAt),
          lte(systemMailCampaigns.startsAt, checkedAt),
          gt(systemMailCampaigns.endsAt, checkedAt),
          cursor ? gt(systemMailCampaigns.id, cursor) : undefined,
          notExists(
            tx
              .select({ one: sql`1` })
              .from(mails)
              .where(
                and(
                  eq(mails.systemMailCampaignId, systemMailCampaigns.id),
                  eq(mails.cultivatorId, facts.cultivatorId),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(systemMailCampaigns.id))
      .limit(100)
      .for('share');
    for (const campaign of campaigns) {
      if (
        !isSystemMailInWindow(
          {
            publishedAt: campaign.publishedAt!.toISOString(),
            startsAt: campaign.startsAt.toISOString(),
            endsAt: campaign.endsAt.toISOString(),
          },
          facts.checkedAt,
        )
      )
        continue;
      if (
        !matchesSystemMailConditions(
          SystemMailConditionsSchema.parse(campaign.conditions),
          facts,
          campaign.publishedAt!.toISOString(),
        )
      )
        continue;
      if (
        await MailService.sendCampaignRewardMail(
          {
            campaignId: campaign.id,
            cultivatorId: facts.cultivatorId,
            title: campaign.title,
            content: campaign.content,
            attachments: materializeRewardAttachments(
              rewardAttachments(campaign.rewardSelections),
              randomUUID,
            ),
          },
          tx,
        )
      )
        delivered += 1;
    }
    if (campaigns.length < 100) break;
    cursor = campaigns.at(-1)!.id;
  }
  await grantSubscriptionDailySupply({
    cultivatorId: facts.cultivatorId,
    checkedAt: new Date(facts.checkedAt),
    tx,
  });
  return { result: { delivered }, resourceChanges: [] };
}
