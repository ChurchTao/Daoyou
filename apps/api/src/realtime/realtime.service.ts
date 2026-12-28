import type { WorldChatMessageDTO } from '@daoyou/contracts/world-chat';
import { visibleChatEvent, type ChatEvent } from './infrastructure/chatVisibility.js';
import {
  REALTIME_CHANNELS,
  REALTIME_LIMIT_MESSAGES,
  REALTIME_REPLACED_REASON,
  type RealtimeChannel,
  type RealtimeLimitCode,
  type RealtimeServerEvent,
} from '@daoyou/contracts/realtime';
import type { ResourceScope } from '@daoyou/contracts/resources';
import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { DbClient } from '@server/lib/drizzle/db.js';
import { cultivators, sectMemberships } from '@server/lib/drizzle/schema.js';
import { isAllowedRealtimeOrigin } from '@server/lib/http/realtimeOrigin.js';
import { getRequestIp } from '@server/lib/http/requestIp.js';
import { scheduleSystemMailObservation } from '@server/mail/application/SystemMailService.js';
import { PresenceService } from '@server/presence/presence.service.js';
import { subscribeArenaRoomChanges } from '@server/realtime/infrastructure/arenaRoomBroadcaster.js';
import { subscribeHuntTeamChat } from '@server/realtime/infrastructure/huntTeamChatBroadcaster.js';
import { subscribeHuntTeamStart } from '@server/realtime/infrastructure/huntTeamStartBroadcaster.js';
import {
  subscribePartyChanges,
  waitForPartyChangesReady,
} from '@server/realtime/infrastructure/partyBroadcaster.js';
import { subscribeResourceEvents } from '@server/realtime/infrastructure/playerStateBroadcaster.js';
import { subscribeSectChatMessages } from '@server/realtime/infrastructure/sectChatBroadcaster.js';
import { subscribeWorldChatMessages } from '@server/realtime/infrastructure/worldChatBroadcaster.js';
import { subscribeSocialNotifications } from '@server/social/social-notifications.js';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { WebSocket } from 'ws';
import { SessionService } from '../auth/session.service.js';
import { PlayVerificationService } from '../play-verification/play.service.js';
import { subscribeRedPacketUpdates } from './infrastructure/redPacketBroadcaster.js';

const ACCOUNT_LIMIT = 3;
const IP_LIMIT = 40;

type Reservation = {
  id: string;
  replace?: () => void;
  previous?: Reservation;
  sessionId: string;
  userId: string;
  cultivatorId: string | null;
  sectId: string | null;
  release: () => void;
};

type Admission<Granted> = (
  | {
      status: number;
      message: string;
      body?: {
        success: false;
        error: string;
        code: RealtimeLimitCode;
        replaceId?: string;
      };
    }
  | Granted
) & { headers?: Headers };

type Verification = Admission<{ reservation: Reservation }>;
type AdmissionCheck = Admission<{ available: true }>;

@Injectable()
export class RealtimeService {
  private readonly users = new Map<string, Set<Reservation>>();
  private readonly cultivators = new Map<string, number>();
  private readonly ips = new Map<string, number>();
  private readonly pending = new WeakMap<IncomingMessage, Reservation>();

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly database: DbClient,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(PlayVerificationService)
    private readonly play: PlayVerificationService,
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  async verify(request: IncomingMessage): Promise<Verification> {
    const headers = fromNodeHeaders(request.headers);
    const result = await this.checkAdmission(headers, request);
    if ('status' in result) return result;
    const { reservation } = result;
    if (request.socket.destroyed) {
      reservation.release();
      return { status: 400, message: 'Connection closed' };
    }
    this.pending.set(request, reservation);
    request.socket.once('close', reservation.release);
    return result;
  }

  // HTTP fallback and upgrades share identity and connection quota checks.
  checkAdmission(headers: Headers): Promise<AdmissionCheck>;
  checkAdmission(
    headers: Headers,
    upgrade: IncomingMessage,
  ): Promise<Verification>;
  async checkAdmission(
    headers: Headers,
    upgrade?: IncomingMessage,
  ): Promise<Verification | AdmissionCheck> {
    if (!isAllowedRealtimeOrigin(headers.get('origin')))
      return { status: 403, message: 'Forbidden origin' };
    const session = await this.sessions.getSession(headers);
    const user = session.response?.user;
    if (!user)
      return { status: 401, message: '未授权访问', headers: session.headers };
    const active = await this.database.query.cultivators.findFirst({
      columns: { id: true },
      where: and(
        eq(cultivators.userId, user.id),
        eq(cultivators.status, 'active'),
      ),
    });
    const sect = active
      ? await this.database.query.sectMemberships.findFirst({
          columns: { sectId: true },
          where: and(
            eq(sectMemberships.cultivatorId, active.id),
            eq(sectMemberships.status, 'active'),
          ),
        })
      : undefined;
    if (upgrade?.socket.destroyed)
      return { status: 400, message: 'Connection closed' };
    const ip = getRequestIp(headers) ?? 'unknown';
    const ipCount = this.ips.get(ip) ?? 0;
    const slots = this.users.get(user.id) ?? new Set<Reservation>();
    const actorCount = active ? (this.cultivators.get(active.id) ?? 0) : 0;
    const rejectLimit = (
      code: RealtimeLimitCode,
      count: number,
      limit: number,
      replaceId?: string,
    ) => {
      if (upgrade)
        console.warn('[realtime] admission denied', {
          code,
          userId: user.id,
          count,
          limit,
          ...(code === 'REALTIME_IP_FULL' ? { ip } : {}),
        });
      const message = REALTIME_LIMIT_MESSAGES[code];
      return {
        status: 429,
        message,
        body: { success: false as const, error: message, code, replaceId },
        headers: session.headers,
      };
    };
    if (ipCount >= IP_LIMIT)
      return rejectLimit('REALTIME_IP_FULL', ipCount, IP_LIMIT);

    let previous: Reservation | undefined;
    if (slots.size >= ACCOUNT_LIMIT || actorCount >= ACCOUNT_LIMIT) {
      // A pending handoff counts until its upgrade completes or the transport closes.
      const candidates =
        slots.size === ACCOUNT_LIMIT
          ? [...slots].filter(
              (slot) =>
                slot.replace &&
                (actorCount < ACCOUNT_LIMIT ||
                  slot.cultivatorId === active?.id),
            )
          : [];
      const counts = new Map<string, number>();
      for (const slot of candidates)
        counts.set(slot.sessionId, (counts.get(slot.sessionId) ?? 0) + 1);
      // Set insertion order breaks ties in favour of the oldest connection.
      const target = candidates.sort(
        (a, b) => counts.get(b.sessionId)! - counts.get(a.sessionId)!,
      )[0];
      const requested =
        upgrade &&
        new URL(upgrade.url ?? '/', 'http://localhost').searchParams.get(
          'replace',
        );
      if (!target || target.id !== requested) {
        return rejectLimit(
          'REALTIME_ACCOUNT_FULL',
          slots.size,
          ACCOUNT_LIMIT,
          target?.id,
        );
      }
      previous = target;
    }

    if (!upgrade) return { available: true, headers: session.headers };

    const counters: [Map<string, number>, string][] = [[this.ips, ip]];
    if (active) counters.push([this.cultivators, active.id]);
    const reservation: Reservation = {
      id: randomUUID(),
      previous,
      sessionId: session.response!.session.id,
      userId: user.id,
      cultivatorId: active?.id ?? null,
      sectId: sect?.sectId ?? null,
      release: () => {
        if (!slots.delete(reservation)) return;
        if (!slots.size) this.users.delete(user.id);
        for (const [map, key] of counters) {
          const next = map.get(key)! - 1;
          if (next === 0) map.delete(key);
          else map.set(key, next);
        }
      },
    };
    for (const [map, key] of counters) map.set(key, (map.get(key) ?? 0) + 1);
    slots.add(reservation);
    this.users.set(user.id, slots);
    return { reservation, headers: session.headers };
  }

  connect(socket: WebSocket, request: IncomingMessage): void {
    const reservation = this.pending.get(request);
    this.pending.delete(request);
    if (!reservation) {
      socket.close(1011, 'Missing connection identity');
      return;
    }
    const rawChannels = new URL(
      request.url ?? '/',
      'http://localhost',
    ).searchParams.get('channels');
    const selected =
      rawChannels
        ?.split(',')
        .map((value) => value.trim())
        .filter((value): value is RealtimeChannel =>
          REALTIME_CHANNELS.some((channel) => channel === value),
        ) ?? [];
    const channels = selected.length
      ? [...new Set(selected)]
      : [...REALTIME_CHANNELS];
    const { cultivatorId } = reservation;
    const resourceScopes: ResourceScope[] = [
      { kind: 'account', id: reservation.userId },
      ...(cultivatorId
        ? [{ kind: 'cultivator', id: cultivatorId } as const]
        : []),
      ...(reservation.sectId
        ? [{ kind: 'sect', id: reservation.sectId } as const]
        : []),
    ];
    let lastActivityAt = Date.now();
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const setup = new AbortController();
    const unsubscribers: (() => void)[] = [];
    const connectionId = reservation.id;
    let pendingClock = Promise.resolve();
    const updatePlayClock = (online: boolean) => {
      if (!cultivatorId || !this.play.enabled) return;
      pendingClock = pendingClock
        .then(async () => {
          if (online && closed) return;
          const payload = await this.play.connection(
            reservation.userId,
            reservation.sessionId,
            connectionId,
            online,
          );
          if (online) send({ type: 'play-verification.clock', payload });
        })
        .catch((error) =>
          console.warn('[play-verification] clock update failed', error),
        );
    };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      delete reservation.replace;
      setup.abort();
      if (heartbeat) clearInterval(heartbeat);
      for (const unsubscribe of unsubscribers) {
        try {
          unsubscribe();
        } catch (error) {
          console.warn('[realtime] unsubscribe failed', {
            cultivatorId,
            error,
          });
        }
      }
      reservation.release();
      updatePlayClock(false);
      if (cultivatorId) this.presence.recordConnectionClose(cultivatorId);
    };
    const close = (code: number, reason: string) => {
      socket.close(code, reason);
      cleanup();
    };
    const send = (event: RealtimeServerEvent) => {
      if (closed || socket.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount > 1_048_576) {
        close(1013, 'backpressure limit');
        return;
      }
      socket.send(JSON.stringify(event), (error) => {
        if (error) {
          cleanup();
          socket.terminate();
        }
      });
    };
    const sendSectEvent = (event: RealtimeServerEvent) => {
      void (async () => {
        if (!cultivatorId || !reservation.sectId || closed) return;
        const membership = await this.database.query.sectMemberships.findFirst({
          columns: { id: true },
          where: and(
            eq(sectMemberships.cultivatorId, cultivatorId),
            eq(sectMemberships.sectId, reservation.sectId),
            eq(sectMemberships.status, 'active'),
          ),
        });
        const active = await this.database.query.cultivators.findFirst({
          columns: { id: true },
          where: and(
            eq(cultivators.id, cultivatorId),
            eq(cultivators.userId, reservation.userId),
            eq(cultivators.status, 'active'),
          ),
        });
        if (!membership || !active) {
          close(4001, 'sect membership changed');
          return;
        }
        send(event);
      })().catch(() => close(1011, 'sect identity check failed'));
    };
    const verifyConnectionIdentity = async () => {
      if (closed) return false;
      const session = await this.sessions.getSession(
        fromNodeHeaders(request.headers),
      );
      if (
        session.response?.user.id !== reservation.userId ||
        session.response.session.id !== reservation.sessionId
      ) {
        close(4001, 'session changed');
        return false;
      }
      const current = await this.database.query.cultivators.findFirst({
        columns: { id: true },
        where: and(
          eq(cultivators.userId, reservation.userId),
          eq(cultivators.status, 'active'),
        ),
      });
      if ((current?.id ?? null) !== cultivatorId) {
        close(4001, 'character changed');
        return false;
      }
      return true;
    };
    socket.once('close', cleanup);
    socket.once('error', cleanup);
    socket.on('message', (data, binary) => {
      if (binary || data.toString().length > 512) {
        close(1003, 'invalid client message');
        return;
      }
      lastActivityAt = Date.now();
    });
    // Commit the handoff only after ws has actually upgraded the new transport.
    if (reservation.previous?.replace) {
      reservation.previous.replace();
      console.info('[realtime] connection replaced', {
        userId: reservation.userId,
      });
    }
    delete reservation.previous;
    reservation.replace = () => close(1008, REALTIME_REPLACED_REASON);
    updatePlayClock(true);
    if (cultivatorId) {
      this.presence.recordConnectionOpen(cultivatorId);
      scheduleSystemMailObservation(cultivatorId, 'connection');
    }
    try {
      unsubscribers.push(
        subscribeHuntTeamStart(reservation.userId, (payload) =>
          send({ type: 'hunt-team.started', payload }),
        ),
        subscribeHuntTeamChat(reservation.userId, (message) =>
          send({ type: 'hunt-team.chat', payload: message }),
        ),
        subscribePartyChanges(reservation.userId, cultivatorId, send),
      );
      if (channels.includes('player-state')) {
        unsubscribers.push(
          subscribeResourceEvents(resourceScopes, (changes) =>
            send({ type: 'player-state.events', payload: { changes } }),
          ),
        );
      }
      if (channels.includes('social')) {
        unsubscribers.push(
          subscribeSocialNotifications(reservation.userId, (payload) => {
            if (
              payload.cultivatorId !== null &&
              payload.cultivatorId !== cultivatorId
            )
              return;
            void verifyConnectionIdentity()
              .then((valid) => {
                if (valid) send({ type: 'social.changed', payload });
              })
              .catch(() => close(1011, 'social identity check failed'));
          }),
        );
      }
      if (channels.includes('world-chat')) {
        const deliver = (event: ChatEvent) => {
          if (
            event.payload.channel === 'sect' &&
            event.payload.sectId !== reservation.sectId
          )
            return;
          void visibleChatEvent(this.database, reservation.userId, event)
            .then((visible) => {
              if (!visible) return;
              if (visible.payload.channel === 'sect') sendSectEvent(visible);
              else send(visible);
            })
            .catch(() => close(1011, 'chat visibility check failed'));
        };
        const messageListener = (payload: WorldChatMessageDTO) =>
          deliver({ type: 'world-chat.message', payload });
        unsubscribers.push(
          subscribeWorldChatMessages(messageListener),
          subscribeRedPacketUpdates((payload) =>
            deliver({ type: 'world-chat.red-packet', payload }),
          ),
        );
        if (reservation.sectId) {
          unsubscribers.push(
            subscribeSectChatMessages(reservation.sectId, messageListener),
          );
        }
      }
      if (channels.includes('arena-room')) {
        unsubscribers.push(
          subscribeArenaRoomChanges(reservation.userId, (payload) =>
            send({ type: 'arena-room.changed', payload }),
          ),
        );
      }
      heartbeat = setInterval(() => {
        if (Date.now() - lastActivityAt > 50_000) {
          close(4000, 'heartbeat timeout');
          return;
        }
        if (cultivatorId) {
          this.presence.recordConnectionHeartbeat(cultivatorId);
          scheduleSystemMailObservation(cultivatorId, 'heartbeat');
        }
        if (
          channels.includes('social') ||
          (cultivatorId && this.play.enabled)
        ) {
          void verifyConnectionIdentity()
            .then((valid) => {
              if (valid && !closed) updatePlayClock(true);
            })
            .catch(() => close(1011, 'social identity check failed'));
        }
        send({
          type: 'ping',
          payload: { serverTime: new Date().toISOString() },
        });
      }, 25_000);
      void Promise.all([
        waitForPartyChangesReady(reservation.userId, setup.signal),
        pendingClock,
      ])
        .then(() =>
          send({
            type: 'ready',
            payload: { cultivatorId, channels, resourceScopes },
          }),
        )
        .catch((error: unknown) => {
          if (closed) return;
          console.error('[realtime] party subscription setup failed', error);
          close(1011, 'Connection setup failed');
        });
    } catch (error) {
      console.error('[realtime] connection setup failed', error);
      close(1011, 'Connection setup failed');
    }
  }
}
