import { redis } from '@server/lib/redis/index.js';
import { randomUUID } from 'node:crypto';
import {
  publishNatsCoreMessage,
  subscribeNatsCoreSubject,
  waitForNatsCoreSubjectReady,
} from './natsCorePubSub.js';

const PREFIX = 'ws:v1:';
const ACCOUNT_LIMIT = 3;
const IP_LIMIT = 40;
const ARENA_LIMIT = 4;
const PENDING_MS = 15_000;
const ACTIVE_MS = 75_000;

// One atomic operation covers all quota dimensions. Sorted sets expire stale
// members even when a different connection keeps the same index alive.
const COMMON = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local function key(id) return 'ws:v1:slot:' .. id end
local function read(id)
  local data = redis.call('GET', key(id))
  if data then return cjson.decode(data) end
end
local function save(slot, ttl)
  redis.call('SET', key(slot.id), cjson.encode(slot), 'PX', ttl)
  for _, index in ipairs(slot.indexes) do
    redis.call('ZADD', index, now + ttl, slot.id)
    redis.call('PEXPIRE', index, ${ACTIVE_MS * 2})
  end
end
local function remove(slot)
  for _, index in ipairs(slot.indexes) do
    redis.call('ZREM', index, slot.id)
  end
  redis.call('DEL', key(slot.id))
end
`;

const RESERVE =
  COMMON +
  `
local id, session, requested = ARGV[1], ARGV[2], ARGV[3]
local limit = tonumber(ARGV[4])
local counts = {}
for i, index in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', index, '-inf', now)
  counts[i] = redis.call('ZCARD', index)
end
if KEYS[2] and counts[2] >= ${IP_LIMIT} then return {'ip', counts[2]} end
local previous = ''
local actorFull = KEYS[3] and counts[3] >= limit
if counts[1] >= limit or actorFull then
  if not KEYS[2] or counts[1] ~= limit then return {'full', counts[1]} end
  local candidates, sessions = {}, {}
  for _, member in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
    local slot = read(member)
    if slot and slot.previous ~= '' then return {'full', counts[1]} end
    if slot and slot.active and (not actorFull or slot.indexes[3] == KEYS[3]) then
      table.insert(candidates, slot)
      sessions[slot.session] = (sessions[slot.session] or 0) + 1
    end
  end
  -- Prefer the most represented session, then the oldest reservation.
  local target
  for _, slot in ipairs(candidates) do
    if not target or sessions[slot.session] > sessions[target.session]
      or (sessions[slot.session] == sessions[target.session] and slot.created < target.created)
    then target = slot end
  end
  if not target then return {'full', counts[1]} end
  if requested ~= target.id then return {'full', counts[1], target.id} end
  previous = target.id
end
if id ~= '' then
  save({id=id, session=session, indexes=KEYS, previous=previous,
        active=false, created=time[1] .. string.format('%06d', time[2])}, ${PENDING_MS})
end
return {'ok', counts[1]}
`;

const UPDATE =
  COMMON +
  `
local id, action = ARGV[1], ARGV[2]
local slot = read(id)
if not slot then
  if redis.call('EXISTS', 'ws:v1:replaced:' .. id) == 1 then return 'replaced' end
  return 'expired'
end
if action == 'release' then remove(slot) return 'released' end
if action == 'renew' and not slot.active then return 'expired' end
local previous = slot.previous
if action == 'activate' and previous ~= '' then
  local old = read(previous)
  if old and old.indexes[1] == slot.indexes[1] then
    remove(old)
    redis.call('SET', 'ws:v1:replaced:' .. previous, '1', 'PX', ${ACTIVE_MS})
  end
  slot.previous = ''
end
slot.active = true
save(slot, ${ACTIVE_MS})
return previous
`;

const subject = (id: string) => `daoyou.realtime.replace.${id}`;

type Admission =
  | { kind: 'ip' | 'full'; count: number; limit: number; replaceId?: string }
  | { kind: 'ok'; lease: ConnectionLease };

export async function reserveConnection(
  userId: string,
  realtime?: {
    sessionId: string;
    ip: string;
    cultivatorId: string | null;
    probe: boolean;
    replace: string | null;
  },
): Promise<Admission> {
  const indexes = realtime
    ? [`${PREFIX}user:${userId}`, `${PREFIX}ip:${realtime.ip}`]
    : [`${PREFIX}arena:${userId}`];
  if (realtime?.cultivatorId)
    indexes.push(`${PREFIX}actor:${realtime.cultivatorId}`);
  const id = realtime?.probe ? '' : randomUUID();
  const [kind, count, replaceId] = (await redis.eval(
    RESERVE,
    indexes.length,
    ...indexes,
    id,
    realtime?.sessionId ?? '',
    realtime?.replace ?? '',
    realtime ? ACCOUNT_LIMIT : ARENA_LIMIT,
  )) as ['ip' | 'full' | 'ok', number, string?];
  if (kind !== 'ok') {
    const limit =
      kind === 'ip' ? IP_LIMIT : realtime ? ACCOUNT_LIMIT : ARENA_LIMIT;
    return { kind, count, limit, replaceId };
  }
  return { kind, lease: new ConnectionLease(id) };
}

export class ConnectionLease {
  private released = false;
  private unsubscribe?: () => void;

  constructor(readonly id: string) {}

  private async update(action: 'activate' | 'renew' | 'release') {
    return (await redis.eval(UPDATE, 0, this.id, action)) as string;
  }

  async activate(onReplaced?: () => void) {
    if (this.released) return false;
    if (onReplaced) {
      const channel = subject(this.id);
      this.unsubscribe = subscribeNatsCoreSubject(channel, onReplaced);
      await waitForNatsCoreSubjectReady(channel);
      if (this.released) return false;
    }
    const result = await this.update('activate');
    if (result === 'expired' || result === 'replaced') return false;
    if (result) await publishNatsCoreMessage(subject(result), 'replaced');
    return !this.released;
  }

  async renew() {
    return this.update('renew');
  }

  release = () => {
    if (this.released) return;
    this.released = true;
    this.unsubscribe?.();
    void this.update('release').catch((error) =>
      console.warn('[ws] lease release failed', error),
    );
  };
}
