import { isRedisConfigured, redis } from './index.js';

const KEY = 'world_chat:clear_sequence';
export const CHAT_RETENTION_DAYS = 30;

export async function readWorldClearSequence() {
  if (!isRedisConfigured()) return 0;
  const stored = await redis.get(KEY);
  if (stored === null) return 0;
  const sequence = Number(stored);
  if (!Number.isSafeInteger(sequence) || sequence <= 0)
    throw new Error('Invalid Redis world chat clear sequence');
  return sequence;
}

// A retried or out-of-order notification cannot shorten a newer clear boundary.
export async function advanceWorldClearSequence(
  value: number,
  createdAt: string,
) {
  const expiresAt = Date.parse(createdAt) + CHAT_RETENTION_DAYS * 86_400_000;
  if (!Number.isSafeInteger(value) || value <= 0 || !Number.isFinite(expiresAt))
    throw new Error('Invalid world chat clear notification');
  if (expiresAt <= Date.now()) return false;
  const active = await redis.eval(
    `local current = tonumber(redis.call('GET', KEYS[1]) or '0')
     local requested = tonumber(ARGV[1])
     if current > requested then return 0 end
     if current < requested then
       redis.call('SET', KEYS[1], ARGV[1], 'PXAT', ARGV[2])
     end
     return 1`,
    1,
    KEY,
    value,
    expiresAt,
  );
  return active === 1;
}
