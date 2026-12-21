import {
  ShareSnapshotSchema,
  type CreateShareInput,
  type ShareSelection,
} from '@daoyou/contracts/sharing';
import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '@server/config/app-config.service.js';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { DbClient, DbTransaction } from '@server/lib/drizzle/db.js';
import { shareSnapshots as shares } from '@server/lib/drizzle/schema.js';
import { withRedisLock } from '@server/lib/redis/lock.js';
import { and, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { readShare, stalePreview } from './share-content.js';
import { ShareStorage } from './share-storage.js';

type RecordRow = typeof shares.$inferSelect;
const isolation = { isolationLevel: 'repeatable read' } as const;
const leaseEnd = sql`now()+interval '2 minutes'`;

@Injectable()
export class SharingService {
  private readonly logger = new Logger(SharingService.name);
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: DbClient,
    @Inject(AppConfigService) private readonly config: AppConfigService,
    @Inject(ShareStorage) private readonly storage: ShareStorage,
  ) {}

  private checkEnabled(input: ShareSelection) {
    const setting =
      input.template === 'cultivator_portrait_v1'
        ? 'SHARE_CULTIVATOR'
        : 'SHARE_BEAST';
    if (this.config.get(setting) !== 'on' || !this.storage.configured)
      throw new HttpException('暂未开放公开分享', 503);
  }

  async preview(actor: ActiveCultivatorRef, input: ShareSelection) {
    this.checkEnabled(input);
    const { content, previewVersion } = await this.db.transaction(
      (tx) => readShare(tx, actor, input),
      { ...isolation, accessMode: 'read only' },
    );
    return { content, previewVersion };
  }

  private async reserve(
    tx: DbTransaction,
    actor: ActiveCultivatorRef,
    input: CreateShareInput,
  ) {
    const { content, subjectId, previewVersion, contentHash } = await readShare(
      tx,
      actor,
      input,
    );
    if (previewVersion !== input.previewVersion) stalePreview();
    const { userId, cultivatorId } = actor;
    const [existing] = await tx
      .select()
      .from(shares)
      .where(
        and(
          eq(shares.cultivatorId, cultivatorId),
          eq(shares.template, input.template),
          eq(shares.subjectId, subjectId),
          eq(shares.contentHash, contentHash),
        ),
      );
    if (existing) {
      if (existing.userId !== userId || existing.status === 'removed')
        throw new HttpException('该内容已停止分享', 409);
      if (existing.status === 'published') return { record: existing, content };
      const [recovered] = await tx
        .update(shares)
        .set({ status: 'pending', leaseUntil: leaseEnd })
        .where(
          and(
            eq(shares.id, existing.id),
            eq(shares.status, existing.status),
            sql`(${shares.leaseUntil} is null or ${shares.leaseUntil}<=now())`,
          ),
        )
        .returning();
      if (!recovered) throw new HttpException('名帖正在生成，请稍后重试', 409);
      return { record: recovered, content };
    }
    // Redis serializes the account. Count durable reservations so restarts and retries never reset the budget.
    const [quota] = await tx
      .select({
        minute:
          sql<number>`count(*) filter (where ${shares.createdAt}>now()-interval '1 minute')`.mapWith(
            Number,
          ),
        today:
          sql<number>`count(*) filter (where ${shares.createdAt}>=date_trunc('day',now(),'Asia/Shanghai'))`.mapWith(
            Number,
          ),
      })
      .from(shares)
      .where(
        and(
          eq(shares.userId, userId),
          sql`${shares.createdAt} >= now()-interval '24 hours'`,
        ),
      );
    if (quota.minute >= 5 || quota.today >= 30)
      throw new HttpException('新建分享次数已达上限，请稍后再试', 429);
    const [record] = await tx
      .insert(shares)
      .values({
        userId,
        cultivatorId,
        subjectId,
        contentHash,
        template: input.template,
        token: randomBytes(16).toString('base64url'),
        status: 'pending',
        leaseUntil: leaseEnd,
      })
      .onConflictDoNothing()
      .returning();
    if (!record) throw new HttpException('分享请求冲突，请重试', 409);
    return { record, content };
  }

  private async finish(record: RecordRow, status: 'published' | 'failed') {
    if (!record.leaseUntil) throw new Error('Missing publication lease');
    // Only the holder of this exact reservation may finish it. A takedown always wins.
    const [updated] = await this.db
      .update(shares)
      .set({
        status,
        leaseUntil: null,
        publishedAt: status === 'published' ? sql`now()` : null,
      })
      .where(
        and(
          eq(shares.id, record.id),
          eq(shares.status, 'pending'),
          eq(shares.leaseUntil, record.leaseUntil),
        ),
      )
      .returning({ id: shares.id });
    if (!updated) throw new HttpException('分享状态已变动，请重试', 409);
  }

  async publish(actor: ActiveCultivatorRef, input: CreateShareInput) {
    this.checkEnabled(input);
    return withRedisLock(
      {
        key: 'lock:sharing:' + actor.userId,
        context: 'sharing',
        retries: 5,
        delayMs: 100,
      },
      async (lease) => {
        const { record, content } = await this.db.transaction(
          (tx) => this.reserve(tx, actor, input),
          isolation,
        );
        const snapshot = ShareSnapshotSchema.parse({
          ...content,
          schemaVersion: 1,
          createdAt: record.createdAt.toISOString(),
        });
        const created = record.status === 'pending';
        lease.assertHeld();
        try {
          await this.storage.verifyOrCreate(
            record.token,
            Buffer.from(JSON.stringify(snapshot)),
            created,
          );
        } catch {
          this.logger.error(
            `Share storage or verification failed for record ${record.id}`,
          );
          if (created) await this.finish(record, 'failed');
          throw new HttpException('分享存储暂不可用，请稍后重试', 503);
        }
        lease.assertHeld();
        if (created) await this.finish(record, 'published');
        return { snapshot, token: record.token, created };
      },
    );
  }
}
