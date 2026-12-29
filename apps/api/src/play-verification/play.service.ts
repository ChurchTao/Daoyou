import type {
  PlayAnswerResponse,
  PlayChallenge,
  PlayChallengeResponse,
} from '@daoyou/contracts/play-verification';
import type { ResourceChange } from '@daoyou/contracts/resources';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import type { CapRequestContext } from '@server/lib/captcha/cap-request.js';
import {
  createCapChallenge,
  isCapEnabled,
  redeemCapChallenge,
  type CapSolution,
} from '@server/lib/captcha/cap.js';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { qiCurrencyChange } from '../cultivator/application/QiResourceChanges.js';
import { QiService } from '../cultivator/application/QiService.js';
import { DRIZZLE_DATABASE } from '../database/database.service.js';
import type { ActiveCultivatorRef } from '../lib/auth/types.js';
import { getRuntimeEnvironment } from '../lib/config/environment.js';
import type { DbClient, DbTransaction } from '../lib/drizzle/db.js';
import {
  playVerificationAccounts as accounts,
  cultivators,
} from '../lib/drizzle/schema.js';
import { redis } from '../lib/redis/index.js';
import { resourceEventCommitter } from '../player/application/state/ResourceEventCommitter.js';
import { publishResourceEvents } from '../realtime/infrastructure/playerStateBroadcaster.js';
import { chooseGame, verificationGames } from './games.js';

const HOUR = 3_600_000;
const LEASE_MS = 55_000;
const PUZZLE_TTL = 180;
const UPDATE_LEASE = `
  local key, now, ttl, member = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), ARGV[3]
  redis.call('zremrangebyscore', key, '-inf', now)
  if ARGV[4] == '1' then
    redis.call('zadd', key, now + ttl, member)
    redis.call('pexpire', key, ttl * 2)
  else
    redis.call('zrem', key, member)
  end
  local latest = redis.call('zrevrange', key, 0, 0, 'WITHSCORES')
  return latest[2] or 0
`;
type Account = typeof accounts.$inferSelect;
type StoredPuzzle = { challenge: PlayChallenge; solution: number[] };

function elapsed(row: Account, now: number) {
  return Math.min(
    HOUR,
    row.elapsedMs + Math.max(0, Math.min(now, row.liveUntil) - row.checkpoint),
  );
}

const leasesKey = (user: string) => 'play:connections:' + user;
const puzzleKey = (user: string, session: string, round: number) =>
  `play:puzzle:${user}:${round}:${session}`;

// The random puzzle ID belongs to one account, session and round.
const capPassKey = (id: string) => `play:cap:${id}`;

async function lockAccount(tx: DbTransaction, userId: string) {
  const [row] = await tx
    .select()
    .from(accounts)
    .where(eq(accounts.userId, userId))
    .for('update');
  return row;
}

function offline(): never {
  throw new HttpException(
    {
      success: false,
      code: 'PLAY_OFFLINE',
      error: '实时连接尚未就绪，请在重连后重试',
    },
    409,
  );
}

async function requireOnline(userId: string, sessionId: string) {
  const members = await redis.zrangebyscore(
    leasesKey(userId),
    '(' + Date.now(),
    '+inf',
  );
  if (!members.some((member) => member.startsWith(sessionId + ':'))) offline();
}

@Injectable()
export class PlayVerificationService {
  readonly enabled = getRuntimeEnvironment().PLAY_VERIFICATION === 'on';
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DbClient) {}

  // Serialize socket changes across instances and checkpoint the union of live intervals.
  // Expired leases bound the counted time even when an instance dies without a close event.
  async connection(
    userId: string,
    sessionId: string,
    connectionId: string,
    online: boolean,
  ) {
    return this.db.transaction(async (tx) => {
      await tx.insert(accounts).values({ userId }).onConflictDoNothing();
      const row = (await lockAccount(tx, userId))!;
      const now = Date.now();
      const key = leasesKey(userId);
      const member = sessionId + ':' + connectionId;
      const latest = await redis.eval(
        UPDATE_LEASE,
        1,
        key,
        now,
        LEASE_MS,
        member,
        online ? '1' : '0',
      );
      const elapsedMs = elapsed(row, now);
      await tx
        .update(accounts)
        .set({ elapsedMs, checkpoint: now, liveUntil: Number(latest ?? 0) })
        .where(eq(accounts.userId, userId));
      return { round: row.round, remainingMs: HOUR - elapsedMs };
    });
  }

  async admit(userId: string, sessionId: string) {
    if (!this.enabled) return;
    try {
      await requireOnline(userId, sessionId);
      const [row] = await this.db
        .select()
        .from(accounts)
        .where(eq(accounts.userId, userId));
      if (!row) offline();
      if (elapsed(row, Date.now()) >= HOUR)
        throw new HttpException(
          {
            success: false,
            code: 'PLAY_VERIFICATION_REQUIRED',
            error: '本次操作未执行，请在完成在线验证后重试',
          },
          428,
        );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(
        { success: false, error: '在线验证暂不可用，请稍后重试' },
        503,
      );
    }
  }

  async challenge(
    userId: string,
    sessionId: string,
  ): Promise<PlayChallengeResponse> {
    if (!this.enabled) return { state: 'ready' };
    return this.db.transaction(async (tx) => {
      const row = await lockAccount(tx, userId);
      await requireOnline(userId, sessionId);
      if (!row || elapsed(row, Date.now()) < HOUR) return { state: 'ready' };
      if (row.retryAt > Date.now())
        return { state: 'cooldown', retryAt: row.retryAt };
      const key = puzzleKey(userId, sessionId, row.round);
      const cached = await redis.get(key);
      if (cached)
        return {
          state: 'challenge',
          capRequired: isCapEnabled(),
          challenge: (JSON.parse(cached) as StoredPuzzle).challenge,
        };
      const { puzzle, solution } = await chooseGame().create();
      const challenge = {
        id: randomUUID(),
        round: row.round,
        expiresAt: Date.now() + PUZZLE_TTL * 1000,
        puzzle,
      };
      await redis.set(
        key,
        JSON.stringify({ challenge, solution } satisfies StoredPuzzle),
        'EX',
        PUZZLE_TTL,
      );
      return { state: 'challenge', capRequired: isCapEnabled(), challenge };
    });
  }

  private async capPuzzle(userId: string, sessionId: string, id: string) {
    if (!this.enabled || !isCapEnabled())
      throw new HttpException({ error: '当前无需核验' }, 409);
    await requireOnline(userId, sessionId);
    const [row] = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId));
    const now = Date.now();
    const cached =
      row && elapsed(row, now) >= HOUR && row.retryAt <= now
        ? await redis.get(puzzleKey(userId, sessionId, row.round))
        : null;
    const challenge = cached && (JSON.parse(cached) as StoredPuzzle).challenge;
    if (!challenge || challenge.id !== id || challenge.expiresAt <= Date.now())
      throw new HttpException({ error: '请重新取题' }, 409);
    return {
      context: {
        scene: 'play-verification' as const,
        scope: `play:${id}`,
        accountId: userId,
      },
      expiresAt: challenge.expiresAt,
    };
  }

  async capChallenge(
    userId: string,
    sessionId: string,
    id: string,
    request: CapRequestContext,
  ) {
    const { context, expiresAt } = await this.capPuzzle(userId, sessionId, id);
    return createCapChallenge(context, request, expiresAt - Date.now());
  }

  async capRedeem(
    userId: string,
    sessionId: string,
    id: string,
    request: CapRequestContext,
    solution: CapSolution,
  ) {
    const { context, expiresAt } = await this.capPuzzle(userId, sessionId, id);
    const result = await redeemCapChallenge(context, request, solution);
    if (!result.success)
      return { success: false, reason: result.reason, error: result.reason };
    const expires = Math.min(result.expires, expiresAt);
    await redis.set(capPassKey(id), '1', 'PXAT', expires);
    return { success: true, token: result.token, expires };
  }

  async answer(
    actor: ActiveCultivatorRef,
    sessionId: string,
    id: string,
    answer: number[],
  ): Promise<PlayAnswerResponse> {
    if (!this.enabled) return { state: 'expired' };
    let changes: ResourceChange[] = [];
    const result = await this.db.transaction(
      async (tx): Promise<PlayAnswerResponse> => {
        const row = await lockAccount(tx, actor.userId);
        await requireOnline(actor.userId, sessionId);
        if (
          row?.lastReceipt?.challengeId === id &&
          row.lastReceipt.sessionId === sessionId
        )
          return { state: 'passed', gained: row.lastReceipt.gained };
        if (!row || elapsed(row, Date.now()) < HOUR)
          return { state: 'expired' };
        if (row.retryAt > Date.now())
          return { state: 'cooldown', retryAt: row.retryAt };
        const key = puzzleKey(actor.userId, sessionId, row.round);
        const cached = await redis.get(key);
        if (!cached) return { state: 'expired' };
        const { challenge, solution } = JSON.parse(cached) as StoredPuzzle;
        if (challenge.id !== id || challenge.expiresAt <= Date.now())
          return { state: 'expired' };
        if (isCapEnabled() && (await redis.getdel(capPassKey(id))) !== '1')
          throw new HttpException({ error: '请刷新页面后重新验证' }, 403);
        if (
          !verificationGames[challenge.puzzle.kind].matches(solution, answer)
        ) {
          await redis.del(key);
          const failures = row.failures + 1;
          const retryAt = failures >= 3 ? Date.now() + 30_000 : 0;
          await tx
            .update(accounts)
            .set({ failures, retryAt })
            .where(eq(accounts.userId, actor.userId));
          return retryAt
            ? { state: 'cooldown', retryAt }
            : { state: 'incorrect' };
        }
        const [owner] = await tx
          .select({ id: cultivators.id })
          .from(cultivators)
          .where(
            and(
              eq(cultivators.id, actor.cultivatorId),
              eq(cultivators.userId, actor.userId),
              eq(cultivators.status, 'active'),
            ),
          )
          .for('update');
        if (!owner)
          throw new HttpException({ error: '当前角色已变更，请重新确认' }, 409);
        let gained = 0;
        if (getRuntimeEnvironment().QI_SYSTEM_ENABLED !== 'false') {
          const qi = await QiService.restoreQi({
            cultivatorId: owner.id,
            amount: 2,
            source: 'play_verification',
            actionInstanceId: `play:${actor.userId}:${row.round}`,
            tx,
          });
          const committed = await resourceEventCommitter.commit(tx, {
            actor,
            source: 'play_verification',
            scopeDefaults: { cultivatorId: owner.id },
            changes: [qiCurrencyChange('play.verified', qi)],
          });
          changes = committed.changes;
          gained = qi.restored;
        }

        await tx
          .update(accounts)
          .set({
            round: row.round + 1,
            elapsedMs: 0,
            checkpoint: Date.now(),
            retryAt: 0,
            failures: 0,
            lastReceipt: { challengeId: id, sessionId, gained },
          })
          .where(eq(accounts.userId, actor.userId));
        return { state: 'passed', gained };
      },
    );
    publishResourceEvents(changes);
    return result;
  }
}
