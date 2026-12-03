import type { FormationSnapshot } from '@daoyou/game-domain/formations';
import { partyChatKey } from '@server/parties/party-chat.js';
import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import {
  ARENA_SPARRING_RULES_V1,
  type ArenaRoomV1,
} from '@daoyou/contracts/arena';
import type { HuntLobby, HuntTeamCommand } from '@daoyou/contracts/hunts';
import { HUNT_BOSSES } from '@daoyou/game-content/hunts';
import type { HuntMember, HuntTeam } from '@daoyou/game-domain/hunts';
import { type HuntEvent } from '@daoyou/game-domain/hunts';
import {
  huntEventById,
  huntIsOpen,
  huntRealmAllowed,
  huntStartError,
} from '@daoyou/game-rules/hunts';
import { hasActiveCombat } from '@server/combat/application/CombatOccupancy.js';
import {
  ArenaV6Error,
  createArenaV6,
} from '@server/combat/application/CombatV6ArenaService.js';
import { CombatV6ArenaStore } from '@server/combat/application/CombatV6ArenaStore.js';
import { readCultivatorPublicIdentity } from '@server/cultivator/facts.js';
import { db } from '@server/lib/drizzle/db.js';
import { cultivators, playerJournal } from '@server/lib/drizzle/schema.js';
import { redis } from '@server/lib/redis/index.js';
import {
  withRedisLock,
  type RedisLeaseContext,
} from '@server/lib/redis/lock.js';
import { checkAndAcquireCooldown } from '@server/lib/redis/worldChatLimiter.js';
import { journalOperationKey } from '@server/lib/repositories/playerJournalRepository.js';
import {
  importParty,
  freezePartyFormation,
  partyForUser,
  partyOwns,
  readParty,
  type Party,
} from '@server/parties/party.service.js';
import { publishHuntTeamStart } from '@server/realtime/infrastructure/huntTeamStartBroadcaster.js';
import { createAndPublishWorldChatMessage } from '@server/social/application/chatDelivery.js';
import { and, eq } from 'drizzle-orm';
export type HuntActor = { userId: string; cultivatorId: string };
export const huntTeamKey = (id: string) => `hunt:v1:team:${id}`;
export const huntMemberKey = (id: string) => `hunt:v1:member:${id}`;
const teamKey = huntTeamKey;
const memberKey = huntMemberKey;
const eventTeamsKey = (id: string) => `hunt:v1:teams:${id}`;
const battleStore = new CombatV6ArenaStore();
const lock = <T>(task: (lease: RedisLeaseContext) => Promise<T>) =>
  withRedisLock(
    {
      key: 'lock:hunt:v1:teams',
      context: 'hunt-team',
      timeoutMs: 60000,
      retries: 10,
    },
    task,
  );

type StoredHuntTeam = HuntTeam & {
  partyRevision?: number;
  playerFormation?: FormationSnapshot;
};
async function readStoredTeam(id: string): Promise<StoredHuntTeam | null> {
  const raw = await redis.get(teamKey(id));
  return raw ? (JSON.parse(raw) as StoredHuntTeam) : null;
}

function huntParty(
  party: Party,
  saved?: StoredHuntTeam | null,
): StoredHuntTeam {
  const synchronized = saved?.partyRevision === party.revision;
  const members = party.members.map(
    ({ userId, cultivatorId, name, realm, gender }): HuntMember => {
      const old = saved?.members.find(
        (entry) =>
          entry.userId === userId && entry.cultivatorId === cultivatorId,
      );
      return {
        userId,
        cultivatorId,
        name,
        realm: realm as RealmType,
        gender: gender === '男' || gender === '女' ? gender : undefined,
        ready: synchronized && Boolean(old?.ready),
        assisting: Boolean(old?.assisting),
      };
    },
  );
  return {
    id: party.id,
    event: null,
    minRealm: REALM_VALUES[0],
    maxRealm: REALM_VALUES.at(-1)!,
    status: 'assembling',
    ...saved,
    members,
    leaderId:
      members.find(({ userId }) => userId === party.leaderId)?.cultivatorId ??
      '',
    partyRevision: party.revision,
    playerFormation: undefined,
    revision:
      (saved?.revision ?? 0) +
      (synchronized ? 0 : party.revision - (saved?.partyRevision ?? 0)),
  };
}

async function readTeam(
  id: string,
  importLegacy = true,
): Promise<StoredHuntTeam | null> {
  const saved = await readStoredTeam(id);
  if (saved && saved.status !== 'assembling') return saved;
  let party = await readParty(id);
  if (!party && saved && saved.partyRevision === undefined && importLegacy) {
    const leader = saved.members.find(
      ({ cultivatorId }) => cultivatorId === saved.leaderId,
    );
    if (leader) party = await importParty(id, leader.userId, saved.members);
    if (party) {
      const upgraded = { ...saved, partyRevision: party.revision };
      await redis.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('SET', KEYS[1], ARGV[2]) end",
        1,
        teamKey(id),
        JSON.stringify(saved),
        JSON.stringify(upgraded),
      );
      return huntParty(party, upgraded);
    }
  }
  return party ? huntParty(party, saved) : null;
}
export async function huntClaimed(eventId: string, cultivatorId: string) {
  return !!(
    await db
      .select({ id: playerJournal.cultivatorId })
      .from(playerJournal)
      .where(
        and(
          eq(
            playerJournal.operationKey,
            journalOperationKey('hunt_reward', eventId),
          ),
          eq(playerJournal.cultivatorId, cultivatorId),
        ),
      )
      .limit(1)
  )[0];
}
async function member(
  actor: HuntActor,
  event: HuntEvent | null,
): Promise<HuntMember> {
  const row = await db.query.cultivators.findFirst({
    columns: { name: true, realm: true, gender: true },
    where: and(
      eq(cultivators.id, actor.cultivatorId),
      eq(cultivators.userId, actor.userId),
      eq(cultivators.status, 'active'),
    ),
  });
  if (!row || !REALM_VALUES.includes(row.realm as RealmType))
    throw new ArenaV6Error('这位道友暂时无法出战');
  return {
    userId: actor.userId,
    cultivatorId: actor.cultivatorId,
    name: row.name,
    gender: row.gender === '男' || row.gender === '女' ? row.gender : undefined,
    realm: row.realm as RealmType,
    ready: false,
    assisting: event ? await huntClaimed(event.id, actor.cultivatorId) : false,
  };
}
function withoutTarget(team: StoredHuntTeam): StoredHuntTeam {
  return {
    ...team,
    event: null,
    status: 'assembling',
    members: team.members.map((m) => ({
      ...m,
      ready: false,
      assisting: false,
    })),
    battleId: undefined,
    startRequestId: undefined,
    revision: team.revision + 1,
  };
}
// Keep the hunt target and start receipt in one Redis update. Membership is held by the shared party.
async function saveTeam(
  team: StoredHuntTeam,
  previous: StoredHuntTeam | null,
  lease: RedisLeaseContext,
) {
  const raw = await redis.get(teamKey(team.id));
  lease.assertHeld();
  const result = await redis.eval(
    `
local raw = redis.call('GET', KEYS[1]) or ''
if raw ~= ARGV[1] then return 0 end
local next = cjson.decode(ARGV[2])
local prevEvent = ARGV[3]
local nextEvent = ARGV[4]
if prevEvent ~= '' then redis.call('SREM', 'hunt:v1:teams:' .. prevEvent, next.id) end
if #next.members == 0 then
 redis.call('DEL', KEYS[1], ARGV[6])
else
 redis.call('SET', KEYS[1], ARGV[2])
 if nextEvent ~= '' then
  redis.call('SADD', 'hunt:v1:teams:' .. nextEvent, next.id)
  redis.call('ZADD', 'hunt:v1:team-events', tonumber(ARGV[5]), nextEvent)
 end
end
return 1`,
    1,
    teamKey(team.id),
    raw ?? '',
    JSON.stringify(team),
    previous?.event?.id ?? '',
    team.event?.id ?? '',
    String(team.event?.expiresAt ?? 0),
    partyChatKey(team.id),
  );
  if (Number(result) !== 1) throw new ArenaV6Error('队伍有变，请重新查看');
  if (
    team.status === 'in_battle' &&
    team.battleId &&
    previous?.status !== 'in_battle'
  )
    publishHuntTeamStart(
      team.members.map((member) => member.userId),
      { teamId: team.id },
    );
}
async function currentTeam(actor: HuntActor, lease: RedisLeaseContext) {
  const party = await partyForUser(actor.userId);
  if (party && !partyOwns(party, actor)) return null;
  const id = party?.id ?? (await redis.get(memberKey(actor.userId)));
  if (!id) return null;
  const team = await readTeam(id);
  if (!team) {
    await redis.eval(
      "if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('DEL',KEYS[1]) end",
      1,
      memberKey(actor.userId),
      id,
    );
    return null;
  }
  if (
    !team.members.some(
      (m) => m.userId === actor.userId && m.cultivatorId === actor.cultivatorId,
    )
  )
    return null;
  if (team.status === 'starting' && team.startRequestId) {
    const battleId = await battleStore.source(team.id, team.startRequestId);
    if (battleId) {
      const next = {
        ...team,
        status: 'in_battle' as const,
        battleId,
        revision: team.revision + 1,
      };
      await saveTeam(next, team, lease);
      return next;
    }
    // A crashed starter has no active battle; retry with the same frozen request.
  }
  if (
    team.event &&
    !huntIsOpen(team.event, Date.now()) &&
    team.status !== 'in_battle'
  ) {
    const next = withoutTarget(team);
    await saveTeam(next, team, lease);
    return next;
  }
  return team;
}
function requireEvent(id: string, open = true) {
  const event = huntEventById(id);
  if (!event || (open && !huntIsOpen(event, Date.now())))
    throw new ArenaV6Error('此处异动已平息', 404);
  return event;
}
async function eventTeams(id: string) {
  const ids = await redis.smembers(eventTeamsKey(id));
  const teams = await Promise.all(ids.map((id) => readTeam(id)));
  return teams.filter(
    (t): t is HuntTeam => !!t && t.members.length > 0 && t.event?.id === id,
  );
}
export async function huntLobby(
  id: string,
  actor: HuntActor,
): Promise<HuntLobby> {
  const event = requireEvent(id, false);
  const myTeam = await lock((lease) => currentTeam(actor, lease));
  const open = huntIsOpen(event, Date.now());
  const claimed = await huntClaimed(id, actor.cultivatorId);
  return {
    event,
    open,
    myTeam,
    claimed,
    serverNow: Date.now(),
  };
}
export async function readMyHuntTeam(
  actor: HuntActor,
): Promise<HuntTeam | null> {
  const party = await partyForUser(actor.userId);
  if (party && !partyOwns(party, actor)) return null;
  const id = party?.id ?? (await redis.get(memberKey(actor.userId)));
  if (!id) return null;
  const team = await readTeam(id);
  if (
    !team?.members.some(
      (m) => m.userId === actor.userId && m.cultivatorId === actor.cultivatorId,
    )
  )
    return null;
  return team;
}
export async function createHuntTeam(
  actor: HuntActor,
  input: { eventId?: string; minRealm: RealmType; maxRealm: RealmType },
) {
  return lock(async (lease) => {
    const event = input.eventId ? requireEvent(input.eventId) : null;
    const current = await currentTeam(actor, lease);
    if (current && current.leaderId !== actor.cultivatorId)
      throw new ArenaV6Error('只有队长可以设置讨伐招募', 403);
    if (await hasActiveCombat(actor.cultivatorId))
      throw new ArenaV6Error('上一场战斗尚未结束，请稍候');
    const self = await member(actor, event);
    if (!huntRealmAllowed(input, self.realm))
      throw new ArenaV6Error('招募的境界范围也需包含你自己');
    const party = current && (await readParty(current.id));
    if (!party) throw new ArenaV6Error('请先在组队中组建队伍');
    const base = huntParty(party, current);
    if (base.status !== 'assembling')
      throw new ArenaV6Error('出战中不能更换目标');
    const members = [];
    for (const entry of base.members) {
      const facts = await member(entry, event);
      if (!huntRealmAllowed(input, facts.realm))
        throw new ArenaV6Error('队员境界不在招募范围内');
      members.push(facts);
    }
    const team: StoredHuntTeam = {
      ...base,
      event,
      minRealm: input.minRealm,
      maxRealm: input.maxRealm,
      leaderId: actor.cultivatorId,
      members,
      revision: base.revision + 1,
    };
    await saveTeam(team, current, lease);
    return team;
  });
}
export function withHuntRecruitment<T>(task: () => Promise<T>): Promise<T> {
  return lock(task);
}

export async function huntRecruitmentFor(party: Party, eventId: string | null, realm: RealmType) {
  const saved = await readStoredTeam(party.id);
  if (!saved || saved.status !== 'assembling' || (saved.event?.id ?? null) !== eventId)
    return null;
  if ((saved.event && !huntIsOpen(saved.event, Date.now())) || !huntRealmAllowed(saved, realm))
    return null;
  return {
    label: saved.event
      ? `${saved.event.realm}期 · ${HUNT_BOSSES[saved.event.bossId].name}`
      : '结伴讨伐',
    requirement: `${saved.minRealm}至${saved.maxRealm}`,
    deadline: saved.event?.expiresAt,
  };
}

export { eventTeams as huntRecruitingTeams };

function arenaRoom(team: StoredHuntTeam): ArenaRoomV1 {
  const event = team.event;
  if (!event) throw new ArenaV6Error('请先选定讨伐目标');
  const seats = team.members.map((m, slot) => ({
    userId: m.userId,
    cultivatorId: m.cultivatorId,
    displayName: m.name,
    realm: m.realm,
    slot,
    ready: true,
    joinedAt: event.startsAt,
    lastSeenAt: Date.now(),
  }));
  return {
    version: 'arena_room_v1',
    roomId: team.id,
    mode: 'arena_sparring_v1',
    rules: ARENA_SPARRING_RULES_V1,
    inviteCode: '',
    hostUserId: team.members.find((m) => m.cultivatorId === team.leaderId)!
      .userId,
    revision: team.revision,
    createdAt: event.startsAt,
    updatedAt: Date.now(),
    expiresAt: event.expiresAt,
    status: 'starting',
    startRequestId: team.startRequestId,
    teams: { alpha: seats, beta: [] },
    frozenRoster: {
      version: 'arena_frozen_roster_v1',
      startRequestId: team.startRequestId!,
      frozenAt: Date.now(),
      playerFormation: team.playerFormation,
      seats: seats.map((s) => ({ ...s, teamId: 'alpha' })),
    },
  };
}
export async function commandHuntTeam(
  actor: HuntActor,
  id: string,
  command: HuntTeamCommand,
) {
  return lock(async (lease) => {
    const team = await currentTeam(actor, lease);
    if (
      !team ||
      team.id !== id ||
      !team.members.some(
        (m) =>
          m.cultivatorId === actor.cultivatorId && m.userId === actor.userId,
      )
    )
      throw new ArenaV6Error('你尚未加入这支队伍', 403);
    if (
      command.type === 'start' &&
      team.status === 'in_battle' &&
      team.leaderId === actor.cultivatorId
    )
      return team;
    if (command.type !== 'recruit' && team.revision !== command.revision)
      throw new ArenaV6Error('队员有变，请确认名单后再试');
    if (team.status === 'in_battle')
      throw new ArenaV6Error('战斗中不能调整队伍');
    if (command.type === 'ready') {
      if (team.status !== 'assembling') throw new ArenaV6Error('正在开战');
      const self = await member(actor, team.event);
      if (!huntRealmAllowed(team, self.realm))
        throw new ArenaV6Error('你的境界不在这支队伍的招募范围内');
      const next = {
        ...team,
        members: team.members.map((m) =>
          m.cultivatorId === actor.cultivatorId
            ? { ...self, ready: command.ready }
            : m,
        ),
        revision: team.revision + 1,
      };
      await saveTeam(next, team, lease);
      return next;
    }
    if (command.type === 'target') {
      if (team.leaderId !== actor.cultivatorId)
        throw new ArenaV6Error('只有队长可以更换目标', 403);
      if (team.status !== 'assembling')
        throw new ArenaV6Error('出战中不能更换目标');
      const event = command.eventId ? requireEvent(command.eventId) : null;
      if ((team.event?.id ?? null) === (event?.id ?? null)) return team;
      const members: HuntMember[] = [];
      for (const current of team.members)
        members.push({ ...(await member(current, event)), ready: false });
      const next = {
        ...team,
        event,
        members,
        revision: team.revision + 1,
      };
      await saveTeam(next, team, lease);
      return next;
    }
    if (command.type === 'recruit') {
      if (team.leaderId !== actor.cultivatorId)
        throw new ArenaV6Error('只有队长可以召集', 403);
      if (team.status !== 'assembling')
        throw new ArenaV6Error('出战中无法召集');
      if (team.members.length >= 4) throw new ArenaV6Error('队伍已满');
      const identity = await readCultivatorPublicIdentity(actor.cultivatorId);
      const cooldown = await checkAndAcquireCooldown(
        actor.cultivatorId,
        identity.realm,
      );
      if (!cooldown.allowed)
        throw new ArenaV6Error(`请 ${cooldown.remainingSeconds} 秒后再召集`);
      const target = team.event
        ? `目标${team.event.realm}期·${HUNT_BOSSES[team.event.bossId].name}（${team.event.locationName}）`
        : '尚未选定讨伐目标';
      const text = `${identity.name}召集道友结伴。${team.minRealm}至${team.maxRealm}。${target}。现有${team.members.length}/4人。`;
      await createAndPublishWorldChatMessage({
        senderUserId: actor.userId,
        senderCultivatorId: actor.cultivatorId,
        senderName: identity.name,
        senderRealm: identity.realm,
        senderRealmStage: identity.realmStage,
        channel: 'world',
        messageType: 'hunt_recruit',
        textContent: text,
        payload: {
          version: 1,
          teamId: team.id,
          text,
          minRealm: team.minRealm,
          maxRealm: team.maxRealm,
          memberCount: team.members.length,
          ...(team.event
            ? {
                eventId: team.event.id,
                targetLabel: `${team.event.realm}期·${HUNT_BOSSES[team.event.bossId].name}`,
              }
            : {}),
        },
      });
      return team;
    }
    if (team.leaderId !== actor.cultivatorId)
      throw new ArenaV6Error('只有队长可以开战', 403);
    if (
      team.status === 'starting' &&
      command.eventId &&
      team.event?.id !== command.eventId
    )
      throw new ArenaV6Error('队伍正在向另一目标出战');
    const event = command.eventId ? requireEvent(command.eventId) : team.event;
    // Re-read every actor at admission before freezing the roster.
    const members: HuntMember[] = [];
    for (const m of team.members)
      members.push(await member(m, event));
    const error = huntStartError(
      { ...team, event, members, status: 'assembling' },
      actor.cultivatorId,
      Date.now(),
    );
    if (error) throw new ArenaV6Error(error);
    const starting: StoredHuntTeam = {
      ...team,
      event,
      members,
      status: 'starting',
      startRequestId:
        team.status === 'starting' ? team.startRequestId : crypto.randomUUID(),
      battleId: undefined,
      revision: team.revision + 1,
    };
    if (team.status !== 'starting') {
      await db.transaction(async (tx) => {
        const party = await readParty(team.id, tx, 'update');
        if (
          !party ||
          party.revision !== team.partyRevision ||
          !partyOwns(party, actor)
        )
          throw new ArenaV6Error('队员有变，请确认名单后再试');
        starting.playerFormation = freezePartyFormation(party);
        await saveTeam(starting, team, lease);
      });
    } else await saveTeam(starting, team, lease);
    try {
      const battleId = await createArenaV6(arenaRoom(starting), starting);
      const next = {
        ...starting,
        status: 'in_battle' as const,
        battleId,
        revision: starting.revision + 1,
      };
      await saveTeam(next, starting, lease);
      return next;
    } catch (error) {
      // If creation succeeded but its response was lost, leave the frozen roster for recovery.
      if (!(await battleStore.source(starting.id, starting.startRequestId!)))
        await saveTeam(
          {
            ...team,
            status: 'assembling',
            startRequestId: undefined,
            revision: starting.revision + 1,
          },
          starting,
          lease,
        );
      throw error;
    }
  });
}
export async function finishHuntTeam(
  id: string,
  battleId: string,
  startRequestId: string,
) {
  return lock(async (lease) => {
    const team = await readTeam(id);
    if (
      !team ||
      team.startRequestId !== startRequestId ||
      (team.battleId && team.battleId !== battleId) ||
      team.status === 'assembling'
    )
      return;
    const open = !!team.event && huntIsOpen(team.event, Date.now());
    const members: HuntMember[] = [];
    for (const m of team.members)
      members.push({
        ...m,
        ready: false,
        assisting:
          open && team.event
            ? await huntClaimed(team.event.id, m.cultivatorId)
            : false,
      });
    const party = await readParty(team.id);
    const next = party
      ? huntParty(party, { ...team, members })
      : team.partyRevision === undefined
        ? { ...team, members }
        : { ...team, members: [] };
    await saveTeam(
      {
        ...next,
        event: open ? team.event : null,
        status: 'assembling',
        battleId: undefined,
        lastBattleId: battleId,
        startRequestId: undefined,
        revision: team.revision + 1,
      },
      team,
      lease,
    );
  });
}
export async function cleanupHuntTeams() {
  const ids = await redis.zrangebyscore(
    'hunt:v1:team-events',
    0,
    Date.now(),
    'LIMIT',
    0,
    100,
  );
  for (const id of ids)
    await lock(async (lease) => {
      const indexed = await redis.smembers(eventTeamsKey(id));
      const eventParties = await eventTeams(id);
      const stale = indexed.filter(
        (partyId) => !eventParties.some((team) => team.id === partyId),
      );
      if (stale.length) await redis.srem(eventTeamsKey(id), ...stale);
      for (const team of eventParties) {
        if (team.status === 'in_battle') continue;
        if (
          team.status === 'starting' &&
          team.startRequestId &&
          (await battleStore.source(team.id, team.startRequestId))
        )
          continue;
        await saveTeam(withoutTarget(team), team, lease);
      }
      if (!(await redis.scard(eventTeamsKey(id)))) {
        await redis.del(eventTeamsKey(id));
        await redis.zrem('hunt:v1:team-events', id);
      }
    });
}
