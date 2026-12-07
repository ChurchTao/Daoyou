import {
  CAP_EVENT_OUTCOMES,
  CAP_EVENT_STAGES,
  CAP_REJECTION_REASONS,
  type AdminCaptchaEvent,
  type AdminCaptchaEventDetail,
  type AdminCaptchaEventsPage,
  type AdminCaptchaOutcome,
  type AdminCaptchaOverview,
  type AdminCaptchaRejectionReason,
  type AdminCaptchaSensitiveDetail,
  type AdminCaptchaSignals,
  type AdminCaptchaStage,
} from '@daoyou/contracts/admin/captcha';
import { Logger, NotFoundException } from '@nestjs/common';
import { db } from '@server/lib/drizzle/db.js';
import {
  captchaEventDetails,
  captchaEvents,
} from '@server/lib/drizzle/schema.js';
import type { ValidateChallengeResult } from 'capjs-core';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CapRequestContext } from './cap-request.js';
import { CAP_SCENES, type CapContext, type CapScene } from './cap-scenes.js';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;
const RETENTION_DAYS = 30;
const SENSITIVE_RETENTION_MS = 2 * DAY_MS;
const PAGE_SIZE = 20;
const DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
const logger = new Logger('CapEvents');
let writesInFlight = 0;
let lastWriteWarning = 0;

const cursorSchema = z
  .string()
  .transform((value, ctx) => {
    const [at, id, extra] = value.split('~');
    const uuid = z.uuid().safeParse(id);
    if (!/^\d{13}$/.test(at) || !uuid.success || extra !== undefined) {
      ctx.addIssue({ code: 'custom', message: '无效的分页游标' });
      return z.NEVER;
    }
    return { at: new Date(Number(at)), id: uuid.data };
  })
  .optional();

export const AdminCaptchaEventsQuerySchema = z
  .strictObject({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    scene: z.enum(Object.keys(CAP_SCENES) as CapScene[]).optional(),
    stage: z.enum(CAP_EVENT_STAGES).optional(),
    outcome: z.enum(CAP_EVENT_OUTCOMES).optional(),
    reason: z.enum(CAP_REJECTION_REASONS).optional(),
    before: cursorSchema,
    after: cursorSchema,
  })
  .refine(({ before, after }) => !before || !after)
  .refine(
    ({ from, to }) =>
      !from ||
      !to ||
      (from <= to &&
        Date.parse(to) - Date.parse(from) < RETENTION_DAYS * DAY_MS),
  );

const rejectionReasons = new Map<string, AdminCaptchaRejectionReason>([
  ['instr_automated_browser', 'automated_browser'],
  ['behavior_agent', 'agent'],
  ['instr_automated_interaction', 'interaction'],
  ['behavior_automated', 'interaction'],
  ['behavior_missing', 'interaction'],
  ['behavior_no_interaction', 'interaction'],
  ['instr_missing', 'browser_check'],
  ['instr_corrupted', 'browser_check'],
  ['instr_timeout', 'browser_check'],
  ['instr_failed', 'browser_check'],
  ['instr_probe_missing', 'browser_check'],
  ['instr_stale', 'browser_check'],
  ['instr_host_unreachable', 'browser_check'],
  ['expired', 'expired'],
  ['instr_expired', 'expired'],
  ['already_redeemed', 'already_redeemed'],
  ['invalid_token', 'invalid'],
  ['invalid_solution', 'invalid'],
  ['invalid_solutions', 'invalid'],
  ['missing_solutions', 'invalid'],
  ['scope_mismatch', 'invalid'],
]);

function safeCodes(values: string[] | undefined) {
  return [
    ...new Set(values?.filter((value) => /^[a-z0-9_:-]{1,64}$/i.test(value))),
  ].slice(0, 32);
}

function extractSignals(
  result: ValidateChallengeResult,
): AdminCaptchaSignals | null {
  const behavior = result.behavior;
  const agent = behavior?.agent ?? (result.success ? result.agent : undefined);
  const flags = safeCodes([
    ...(result.success ? result.riskFlags : []),
    ...(behavior?.flags ?? []),
  ]);
  const blockedBy = safeCodes(result.success ? undefined : result.blockedBy);
  if (!flags.length && !blockedBy.length && !behavior && !agent?.detected)
    return null;
  return {
    flags,
    blockedBy,
    ...(behavior && {
      behavior: { score: behavior.score, verdict: behavior.verdict },
    }),
    ...(agent?.detected && {
      agent: {
        name: agent.name?.slice(0, 64) ?? null,
        confidence: agent.confidence,
        verified: agent.verified,
      },
    }),
  };
}

function warnWrite(reason: string) {
  const now = Date.now();
  if (now - lastWriteWarning < 60_000) return;
  lastWriteWarning = now;
  logger.warn(reason);
}

export async function recordCapEvent({
  context,
  request,
  stage,
  outcome,
  reasonCode,
  result,
  startedAt,
  secret,
  challengeToken,
}: {
  context: CapContext;
  request: CapRequestContext;
  stage: AdminCaptchaStage;
  outcome: AdminCaptchaOutcome;
  reasonCode?: string;
  result?: ValidateChallengeResult;
  startedAt: number;
  secret: string;
  challengeToken?: string;
}) {
  // Telemetry is best effort and must not queue unbounded work on the gameplay pool.
  if (writesInFlight >= 8) {
    warnWrite('Cap 事件写入拥塞，部分记录被跳过');
    return;
  }
  writesInFlight++;
  try {
    const occurredAt = new Date();
    const id = randomUUID();
    const ip = request.ip;
    const policyVersion = createHash('sha256')
      .update(JSON.stringify(CAP_SCENES[context.scene]))
      .digest('hex')
      .slice(0, 16);
    const challengeRef = challengeToken
      ? createHmac('sha256', secret)
          .update('cap-event:')
          .update(context.scope)
          .update(':')
          .update(challengeToken)
          .digest('hex')
          .slice(0, 32)
      : null;
    const knownReason =
      reasonCode &&
      (rejectionReasons.has(reasonCode) ||
        reasonCode === 'nonce_store_error' ||
        reasonCode === 'service_unavailable')
        ? reasonCode
        : null;
    const event = {
      id,
      occurredAt,
      sceneId: context.scene,
      stage,
      outcome,
      reason:
        outcome === 'rejected'
          ? (rejectionReasons.get(reasonCode ?? '') ?? ('other' as const))
          : null,
      reasonCode: knownReason,
      policyVersion,
      challengeRef,
      serverMs: Math.round(performance.now() - startedAt),
      challengeAgeMs:
        result?.success && result.iat !== undefined
          ? Math.max(0, occurredAt.getTime() - result.iat)
          : null,
      browser: request.browser,
      os: request.os,
      device: request.device,
      ipSource: request.ipSource,
      ipNetwork: ip
        ? sql`network(set_masklen(${ip}::inet, case family(${ip}::inet) when 4 then 24 else 48 end))`
        : null,
      signals: result ? extractSignals(result) : null,
      accountId: context.accountId,
      matchWeek: context.matchWeek,
      questionPosition: context.questionPosition,
    };
    if (!request.userAgent && !ip) {
      await db.insert(captchaEvents).values(event);
      return;
    }
    await db.transaction(async (tx) => {
      await tx.insert(captchaEvents).values(event);
      await tx.insert(captchaEventDetails).values({
        eventId: id,
        expiresAt: new Date(occurredAt.getTime() + SENSITIVE_RETENTION_MS),
        userAgent: request.userAgent,
        ip,
      });
    });
  } catch {
    warnWrite('Cap 事件写入 PostgreSQL 失败');
  } finally {
    writesInFlight--;
  }
}

function dateRange(from?: string, to?: string) {
  const today = DATE.format();
  const toDate = to ?? today;
  const fromDate =
    from ??
    DATE.format(
      Date.parse(`${toDate}T00:00:00+08:00`) - (WINDOW_DAYS - 1) * DAY_MS,
    );
  const start = Date.parse(`${fromDate}T00:00:00+08:00`);
  const end = Date.parse(`${toDate}T00:00:00+08:00`) + DAY_MS;
  return {
    fromDate,
    toDate,
    start: new Date(
      Math.max(
        start,
        end - RETENTION_DAYS * DAY_MS,
        Date.now() - RETENTION_DAYS * DAY_MS,
      ),
    ),
    end: new Date(end),
  };
}

function retained() {
  return gte(
    captchaEvents.occurredAt,
    new Date(Date.now() - RETENTION_DAYS * DAY_MS),
  );
}

const listFields = {
  id: captchaEvents.id,
  sceneId: captchaEvents.sceneId,
  occurredAt: captchaEvents.occurredAt,
  stage: captchaEvents.stage,
  outcome: captchaEvents.outcome,
  reason: captchaEvents.reason,
  browser: captchaEvents.browser,
  os: captchaEvents.os,
  device: captchaEvents.device,
  ipNetwork: captchaEvents.ipNetwork,
  serverMs: captchaEvents.serverMs,
  challengeAgeMs: captchaEvents.challengeAgeMs,
  flagged: sql<boolean>`coalesce(jsonb_array_length(${captchaEvents.signals}->'flags') > 0 or ${captchaEvents.signals} ? 'agent', false)`,
};

type ListRow = Pick<
  typeof captchaEvents.$inferSelect,
  Exclude<keyof typeof listFields, 'flagged'>
> & { flagged: boolean };
function presentEvent({
  sceneId,
  occurredAt,
  ...fields
}: ListRow): AdminCaptchaEvent {
  return {
    ...fields,
    scene: Object.hasOwn(CAP_SCENES, sceneId)
      ? CAP_SCENES[sceneId as CapScene].label
      : sceneId,
    occurredAt: occurredAt.getTime(),
  };
}

type Cursor = { at: Date; id: string };
function cursorCondition(cursor: Cursor, ascending: boolean) {
  const current = sql`(${captchaEvents.occurredAt}, ${captchaEvents.id})`;
  const boundary = sql`(${cursor.at.toISOString()}::timestamptz, ${cursor.id}::uuid)`;
  return ascending
    ? sql`${current} > ${boundary}`
    : sql`${current} < ${boundary}`;
}

export async function readCapEvents(
  query: z.infer<typeof AdminCaptchaEventsQuerySchema>,
): Promise<AdminCaptchaEventsPage> {
  const range = dateRange(query.from, query.to);
  const where = and(
    gte(captchaEvents.occurredAt, range.start),
    lt(captchaEvents.occurredAt, range.end),
    query.scene ? eq(captchaEvents.sceneId, query.scene) : undefined,
    query.stage ? eq(captchaEvents.stage, query.stage) : undefined,
    query.outcome ? eq(captchaEvents.outcome, query.outcome) : undefined,
    query.reason ? eq(captchaEvents.reason, query.reason) : undefined,
  );
  const cursor = query.before ?? query.after;
  const ascending = Boolean(query.after);
  const order = ascending ? asc : desc;
  const rows = await db
    .select(listFields)
    .from(captchaEvents)
    .where(and(where, cursor ? cursorCondition(cursor, ascending) : undefined))
    .orderBy(order(captchaEvents.occurredAt), order(captchaEvents.id))
    .limit(PAGE_SIZE + 1);
  const more = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);
  if (ascending) page.reverse();
  const first = page.at(0);
  const last = page.at(-1);
  const edge = ascending ? last : first;
  const opposite =
    cursor && edge
      ? await db
          .select({ id: captchaEvents.id })
          .from(captchaEvents)
          .where(
            and(
              where,
              cursorCondition({ at: edge.occurredAt, id: edge.id }, !ascending),
            ),
          )
          .limit(1)
      : [];
  const encode = (row: ListRow) => `${row.occurredAt.getTime()}~${row.id}`;
  return {
    items: page.map(presentEvent),
    newerCursor:
      first && (ascending ? more : opposite.length) ? encode(first) : null,
    olderCursor:
      last && (ascending ? opposite.length : more) ? encode(last) : null,
    retentionDays: RETENTION_DAYS,
    fromDate: range.fromDate,
    toDate: range.toDate,
  };
}

export async function readCapEvent(
  id: string,
  canReadSensitive: boolean,
): Promise<AdminCaptchaEventDetail> {
  const [row] = await db
    .select({
      ...listFields,
      reasonCode: captchaEvents.reasonCode,
      policyVersion: captchaEvents.policyVersion,
      challengeRef: captchaEvents.challengeRef,
      ipSource: captchaEvents.ipSource,
      signals: captchaEvents.signals,
      accountId: captchaEvents.accountId,
      matchWeek: captchaEvents.matchWeek,
      questionPosition: captchaEvents.questionPosition,
    })
    .from(captchaEvents)
    .where(and(eq(captchaEvents.id, id), retained()));
  if (!row) throw new NotFoundException('验证记录已过期或不存在。');
  const {
    reasonCode,
    policyVersion,
    challengeRef,
    ipSource,
    signals,
    accountId,
    matchWeek,
    questionPosition,
    ...summary
  } = row;
  return {
    ...presentEvent(summary),
    reasonCode,
    policyVersion,
    challengeRef,
    ipSource,
    signals,
    accountId,
    matchWeek,
    questionPosition,
    canReadSensitive,
  };
}

export async function readCapSensitiveDetail(
  id: string,
  adminId: string,
): Promise<AdminCaptchaSensitiveDetail> {
  const [row] = await db
    .select({
      userAgent: captchaEventDetails.userAgent,
      ip: captchaEventDetails.ip,
      expiresAt: captchaEventDetails.expiresAt,
    })
    .from(captchaEventDetails)
    .where(
      and(
        eq(captchaEventDetails.eventId, id),
        gt(captchaEventDetails.expiresAt, new Date()),
      ),
    );
  if (!row) throw new NotFoundException('原始请求信息已过期或未采集。');
  logger.log({ message: '管理员查看 Cap 原始请求信息', adminId, eventId: id });
  return { ...row, expiresAt: row.expiresAt.getTime() };
}

export async function pruneCapEvents(now: number) {
  const batchSize = 5_000;
  const expiredDetails = db
    .select({ id: captchaEventDetails.eventId })
    .from(captchaEventDetails)
    .where(lt(captchaEventDetails.expiresAt, new Date(now)))
    .orderBy(captchaEventDetails.expiresAt)
    .limit(batchSize);
  const expiredEvents = db
    .select({ id: captchaEvents.id })
    .from(captchaEvents)
    .where(
      lt(captchaEvents.occurredAt, new Date(now - RETENTION_DAYS * DAY_MS)),
    )
    .orderBy(captchaEvents.occurredAt)
    .limit(batchSize);
  let total = 0;
  for (;;) {
    const details = await db
      .delete(captchaEventDetails)
      .where(inArray(captchaEventDetails.eventId, expiredDetails));
    const events = await db
      .delete(captchaEvents)
      .where(inArray(captchaEvents.id, expiredEvents));
    total += (details.rowCount ?? 0) + (events.rowCount ?? 0);
    if (details.rowCount !== batchSize && events.rowCount !== batchSize)
      return total;
  }
}

function countOutcome(outcome: AdminCaptchaOutcome): SQL<number> {
  return sql<number>`count(*) filter (where ${captchaEvents.outcome} = ${outcome})`.mapWith(
    Number,
  );
}

export async function readCapOverview(
  enabled: boolean,
): Promise<AdminCaptchaOverview> {
  const range = dateRange();
  const rows = await db
    .select({
      scene: captchaEvents.sceneId,
      issued: countOutcome('issued'),
      passed: countOutcome('passed'),
      rejected: countOutcome('rejected'),
      unavailable: countOutcome('unavailable'),
    })
    .from(captchaEvents)
    .where(
      and(
        gte(captchaEvents.occurredAt, range.start),
        lt(captchaEvents.occurredAt, range.end),
      ),
    )
    .groupBy(captchaEvents.sceneId);
  const counts = new Map(rows.map(({ scene, ...count }) => [scene, count]));
  return {
    enabled,
    fromDate: range.fromDate,
    toDate: range.toDate,
    scenes: Object.entries(CAP_SCENES).map(([id, policy]) => {
      const { instrumentation, behavior } = policy.challenge;
      return {
        id,
        label: policy.label,
        interaction: policy.interaction,
        protocols: policy.challenge.protocols,
        hashwxDifficulty: policy.challenge.hashwxDifficulty,
        hashwxChallengeCount: policy.challenge.hashwxChallengeCount,
        hashwxNoncesPerHash: policy.challenge.hashwxNoncesPerHash,
        challengeTtlMs: policy.challengeTtlMs,
        tokenTtlMs: policy.tokenTtlMs,
        blockAutomatedBrowsers: instrumentation.blockAutomatedBrowsers === true,
        blockAutomatedBehavior: behavior !== false && behavior.block === true,
        automatedInteractions: instrumentation.blockAutomatedInteractions
          ? 'block'
          : instrumentation.detectAutomatedInteractions
            ? 'observe'
            : 'off',
        blockAgents: behavior && (behavior.blockAgents ?? false),
        counts: counts.get(id) ?? {
          issued: 0,
          passed: 0,
          rejected: 0,
          unavailable: 0,
        },
      };
    }),
  };
}
