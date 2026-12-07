import { AUTH_CAP_ACTIONS, type AuthCapAction } from '@daoyou/contracts/http';
import { ServiceUnavailableException } from '@nestjs/common';
import { getRuntimeEnvironment } from '@server/lib/config/environment.js';
import { redis } from '@server/lib/redis/index.js';
import { generateChallenge, validateChallenge } from 'capjs-core';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { CapRequestContext } from './cap-request.js';
import { CAP_SCENES, authCapContext, type CapContext } from './cap-scenes.js';
import { recordCapEvent } from './cap-stats.js';

export const CAP_REDEEM_BODY_LIMIT = 256 * 1024;

export const AuthCapActionSchema = z.enum(AUTH_CAP_ACTIONS);

const InstrumentationSchema = z.object({
  i: z.string(),
  state: z.record(z.string(), z.number()),
  d: z.string(),
});

export const CapSolutionSchema = z.object({
  token: z
    .string()
    .min(1)
    .max(128 * 1024),
  solutions: z
    .array(
      z.union([
        z.object({
          nonce: z.union([
            z.number().int().nonnegative(),
            z.string().regex(/^\d{1,20}$/),
          ]),
        }),
        z.object({
          instr: InstrumentationSchema.optional(),
          blocked: z.boolean().optional(),
          timeout: z.boolean().optional(),
          error: z.string().optional(),
        }),
      ]),
    )
    .max(8),
  instr: InstrumentationSchema.optional(),
});

export type CapSolution = z.infer<typeof CapSolutionSchema>;

export function isCapEnabled() {
  return Boolean(getRuntimeEnvironment().CAP_SECRET);
}

function capSecret() {
  const secret = getRuntimeEnvironment().CAP_SECRET;
  if (!secret) throw new ServiceUnavailableException('人机验证服务未配置。');
  return secret;
}

export async function createCapChallenge(
  context: CapContext,
  request: CapRequestContext,
  remainingMs?: number,
) {
  const policy = CAP_SCENES[context.scene];
  const secret = capSecret();
  const startedAt = performance.now();
  const event = {
    context,
    request,
    secret,
    startedAt,
    stage: 'challenge' as const,
  };
  const challenge = await generateChallenge(secret, {
    ...policy.challenge,
    scope: context.scope,
    expiresMs: Math.min(policy.challengeTtlMs, remainingMs ?? Infinity),
  }).catch((error: unknown) => {
    void recordCapEvent({
      ...event,
      outcome: 'unavailable',
      reasonCode: 'service_unavailable',
    });
    throw error;
  });
  void recordCapEvent({
    ...event,
    outcome: 'issued',
    challengeToken: challenge.token,
  });
  return challenge;
}

export async function redeemCapChallenge(
  context: CapContext,
  request: CapRequestContext,
  solution: CapSolution,
) {
  const secret = capSecret();
  const startedAt = performance.now();
  const event = {
    context,
    request,
    secret,
    startedAt,
    stage: 'redeem' as const,
    challengeToken: solution.token,
  };
  const result = await validateChallenge(secret, solution, {
    scope: context.scope,
    tokenTtlMs: CAP_SCENES[context.scene].tokenTtlMs,
    consumeNonce: async (signature, ttlMs) =>
      (await redis.set(
        `captcha:cap:nonce:${signature}`,
        '1',
        'PX',
        ttlMs,
        'NX',
      )) === 'OK',
  }).catch((error: unknown) => {
    void recordCapEvent({
      ...event,
      outcome: 'unavailable',
      reasonCode: 'service_unavailable',
    });
    throw error;
  });
  if (result.success) {
    void recordCapEvent({ ...event, outcome: 'passed', result });
  } else if (result.reason === 'nonce_store_error') {
    void recordCapEvent({
      ...event,
      outcome: 'unavailable',
      reasonCode: result.reason,
    });
    throw new ServiceUnavailableException('人机验证服务暂不可用，请稍后重试。');
  } else {
    void recordCapEvent({
      ...event,
      outcome: 'rejected',
      reasonCode: result.reason,
      result,
    });
  }
  return result;
}

function authTokenKey(scope: string, token: string) {
  const digest = createHash('sha256').update(token).digest('hex');
  return `captcha:cap:pass:${scope}:${digest}`;
}

export async function storeAuthCapToken(
  action: AuthCapAction,
  token: string,
  expires: number,
) {
  const { scope } = authCapContext(action);
  await redis.set(authTokenKey(scope, token), '1', 'PXAT', expires);
}

export async function consumeAuthCapToken(
  action: AuthCapAction,
  token: string,
) {
  if (token.length > 256) return false;
  const { scope } = authCapContext(action);
  return (await redis.getdel(authTokenKey(scope, token))) === '1';
}
