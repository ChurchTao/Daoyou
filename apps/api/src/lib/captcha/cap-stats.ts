import type {
  AdminCaptchaCounts,
  AdminCaptchaOverview,
} from '@daoyou/contracts/admin/captcha';
import { Logger } from '@nestjs/common';
import { redis } from '@server/lib/redis/index.js';
import { CAP_SCENES, type CapScene } from './cap-scenes.js';

const DAY_SECONDS = 86_400;
const WINDOW_DAYS = 7;
const DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
const logger = new Logger('CapStats');
let reportedWriteFailure = false;

function statsKey(date: string) {
  return `captcha:cap:stats:${date}`;
}

export async function recordCapOutcome(
  scene: CapScene,
  outcome: keyof AdminCaptchaCounts,
) {
  const key = statsKey(DATE.format());
  try {
    const results = await redis
      .multi()
      .hincrby(key, `${scene}:${outcome}`, 1)
      .expire(key, (WINDOW_DAYS + 1) * DAY_SECONDS)
      .exec();
    const failure = results?.find(([error]) => error)?.[0];
    if (!results || failure) throw failure ?? new Error('Cap count aborted');
    reportedWriteFailure = false;
  } catch {
    if (!reportedWriteFailure)
      logger.warn('Cap verification counts unavailable');
    reportedWriteFailure = true;
  }
}

export async function readCapOverview(
  enabled: boolean,
): Promise<AdminCaptchaOverview> {
  const now = Date.now();
  const dates = Array.from({ length: WINDOW_DAYS }, (_, index) =>
    DATE.format(now - (WINDOW_DAYS - 1 - index) * DAY_SECONDS * 1000),
  );
  let days: Record<string, string>[] | null;
  try {
    days = await Promise.all(
      dates.map((date) => redis.hgetall(statsKey(date))),
    );
  } catch {
    days = null;
  }
  return {
    enabled,
    fromDate: dates[0],
    toDate: dates[WINDOW_DAYS - 1],
    scenes: Object.entries(CAP_SCENES).map(([id, policy]) => {
      const challenge = policy.challenge;
      const count = (outcome: keyof AdminCaptchaCounts) =>
        days?.reduce(
          (total, day) => total + Number(day[`${id}:${outcome}`] ?? 0),
          0,
        ) ?? 0;
      return {
        id,
        label: policy.label,
        interaction: policy.interaction,
        protocols: challenge.protocols,
        hashwxDifficulty: challenge.hashwxDifficulty,
        hashwxChallengeCount: challenge.hashwxChallengeCount,
        hashwxNoncesPerHash: challenge.hashwxNoncesPerHash,
        challengeTtlMs: policy.challengeTtlMs,
        tokenTtlMs: policy.tokenTtlMs,
        blockAutomatedBrowsers:
          challenge.instrumentation.blockAutomatedBrowsers,
        blockAgents: challenge.behavior && challenge.behavior.blockAgents,
        counts: days && {
          issued: count('issued'),
          passed: count('passed'),
          rejected: count('rejected'),
        },
      };
    }),
  };
}
