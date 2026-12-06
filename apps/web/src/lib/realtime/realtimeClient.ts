import { apiFetch } from '@app/lib/api/fetch';
import { resolveRealtimeUrl } from '@app/lib/api/url';
import {
  REALTIME_LIMIT_MESSAGES,
  REALTIME_REPLACED_REASON,
  type RealtimeChannel,
  type RealtimeLimitCode,
  type RealtimeServerEvent,
  type RealtimeServerEventType,
} from '@daoyou/contracts/realtime';

export type RealtimeConnectionState =
  'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline' | 'blocked';

export type RealtimeChannelStatus = {
  state: RealtimeConnectionState;
  enabled: boolean;
  lastConnectedAt: number | null;
  lastDisconnectedAt: number | null;
  lastError: string | null;
  reconnectAttempt: number;
  nextReconnectAt: number | null;
};

export type RealtimeBlock = RealtimeLimitCode | 'replaced';

export const REALTIME_BLOCK_MESSAGES = {
  ...REALTIME_LIMIT_MESSAGES,
  replaced: '已在其他页面继续，此页的实时连接已暂停。',
};

export type RealtimeStatusSnapshot = {
  block: RealtimeBlock | null;
  canReplace: boolean;
  connection: RealtimeConnectionState;
  readyCultivatorId: string | null;
  channels: Record<RealtimeChannel, RealtimeChannelStatus>;
};

type RealtimeListener<T extends RealtimeServerEventType> = (
  event: Extract<RealtimeServerEvent, { type: T }>,
) => void;
type RealtimeStatusListener = (status: RealtimeStatusSnapshot) => void;

const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;
export const REALTIME_CONNECT_DEBOUNCE_MS = 80;

function createChannelStatus(enabled = false): RealtimeChannelStatus {
  return {
    state: 'idle',
    enabled,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: null,
    reconnectAttempt: 0,
    nextReconnectAt: null,
  };
}

function cloneStatus(status: RealtimeStatusSnapshot): RealtimeStatusSnapshot {
  return {
    block: status.block,
    canReplace: status.canReplace,
    connection: status.connection,
    readyCultivatorId: status.readyCultivatorId,
    channels: {
      'world-chat': { ...status.channels['world-chat'] },
      'player-state': { ...status.channels['player-state'] },
      'arena-room': { ...status.channels['arena-room'] },
      social: { ...status.channels.social },
    },
  };
}

export class RealtimeClient {
  private socket: WebSocket | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private channelRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private identityKey: string | null = null;
  private admissionCheck: AbortController | null = null;
  private pausedAccount: string | null = null;
  private replaceId: string | null = null;
  private enabledChannels = new Set<RealtimeChannel>();
  private intentionallyClosedSockets = new WeakSet<WebSocket>();
  private listeners = new Map<
    RealtimeServerEventType,
    Set<(event: RealtimeServerEvent) => void>
  >();
  private statusListeners = new Set<RealtimeStatusListener>();
  private status: RealtimeStatusSnapshot = {
    block: null,
    canReplace: false,
    connection: 'idle',
    readyCultivatorId: null,
    channels: {
      'world-chat': createChannelStatus(),
      'player-state': createChannelStatus(),
      'arena-room': createChannelStatus(),
      social: createChannelStatus(),
    },
  };
  private onlineListener: (() => void) | null = null;
  private offlineListener: (() => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.onlineListener = () => {
        if (this.shouldConnect()) {
          this.reconnectAttempts = 0;
          this.scheduleConnect(0);
        }
      };
      this.offlineListener = () => {
        if (this.status.block) return;
        this.clearConnectTimer();
        this.clearReconnectTimer();
        this.clearChannelRestartTimer();
        this.closeSocket();
        this.updateStatus('offline', {
          lastError: '浏览器离线',
          nextReconnectAt: null,
        });
      };
      window.addEventListener('online', this.onlineListener);
      window.addEventListener('offline', this.offlineListener);
    }
  }

  setIdentityKey(identityKey: string | null) {
    if (this.identityKey === identityKey) {
      return;
    }
    this.identityKey = identityKey;
    const account = identityKey?.split(':')[0];
    if (account && this.pausedAccount !== account) this.pausedAccount = null;
    this.replaceId = null;
    this.status.block =
      account && this.pausedAccount === account ? 'replaced' : null;
    this.reconnectAttempts = 0;
    this.clearConnectTimer();
    this.clearReconnectTimer();
    this.clearChannelRestartTimer();
    this.closeSocket();
    this.updateStatus(
      this.status.block
        ? 'blocked'
        : this.shouldConnect()
          ? 'connecting'
          : 'idle',
    );
    if (this.shouldConnect()) {
      this.scheduleConnect();
    }
  }

  enableChannel(channel: RealtimeChannel) {
    if (this.enabledChannels.has(channel)) {
      return;
    }
    this.enabledChannels.add(channel);
    this.status.channels[channel] = {
      ...this.status.channels[channel],
      enabled: true,
      state:
        this.status.connection === 'idle' ? 'idle' : this.status.connection,
    };
    this.emitStatus();
    if (!this.identityKey) {
      return;
    }
    if (this.connectTimer) {
      return;
    }
    this.restartForChannelChange();
  }

  disableChannel(channel: RealtimeChannel) {
    if (!this.enabledChannels.delete(channel)) {
      return;
    }
    this.status.channels[channel] = createChannelStatus(false);
    this.emitStatus();
    if (!this.identityKey) {
      return;
    }
    if (!this.shouldConnect()) {
      this.clearConnectTimer();
      this.clearReconnectTimer();
      this.clearChannelRestartTimer();
      this.closeSocket();
      this.updateStatus('idle');
      return;
    }
    if (this.connectTimer) {
      return;
    }
    this.restartForChannelChange();
  }

  resumeHere() {
    if (!this.status.block) return;
    this.retryBlocked(this.replaceId);
  }

  private retryBlocked(replaceId: string | null) {
    this.pausedAccount = null;
    this.status.block = null;
    this.replaceId = null;
    this.clearReconnectTimer();
    this.openSocket(replaceId);
  }

  connect() {
    this.openSocket(null);
  }

  private openSocket(replaceId: string | null) {
    if (
      this.status.block ||
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined' ||
      this.socket?.readyState === WebSocket.OPEN ||
      this.socket?.readyState === WebSocket.CONNECTING ||
      !this.shouldConnect()
    ) {
      return;
    }

    this.clearConnectTimer();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.updateStatus('offline', { lastError: '浏览器离线' });
      return;
    }

    this.updateStatus(
      this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
    );
    const channels = Array.from(this.enabledChannels).sort();
    this.admissionCheck?.abort();
    const url = new URL(resolveRealtimeUrl(channels));
    if (replaceId) url.searchParams.set('replace', replaceId);
    const socket = new WebSocket(url);
    let opened = false;
    this.socket = socket;

    socket.onopen = () => {
      opened = true;
    };
    socket.onmessage = (event) => {
      if (this.socket === socket) this.handleMessage(event.data);
    };
    socket.onerror = () => {
      if (this.socket === socket)
        this.updateStatus(this.status.connection, {
          lastError: '实时连接异常',
        });
    };
    socket.onclose = (event) => {
      if (this.intentionallyClosedSockets.delete(socket)) {
        return;
      }

      if (this.socket !== socket) return;
      this.socket = null;
      this.clearChannelRestartTimer();

      if (!this.shouldConnect()) {
        this.updateStatus('idle', { lastDisconnectedAt: Date.now() });
        return;
      }

      if (event.code === 1008 && event.reason === REALTIME_REPLACED_REASON) {
        this.pausedAccount = this.identityKey?.split(':')[0] ?? null;
        this.block('replaced');
        return;
      }
      if (!opened) {
        void this.checkAdmission();
        return;
      }
      if (event.code === 1008) {
        this.updateStatus('blocked', {
          lastDisconnectedAt: Date.now(),
          lastError: '实时连接受限',
        });
        return;
      }

      this.scheduleReconnect();
    };
  }

  private block(reason: RealtimeBlock, replaceId: string | null = null) {
    this.clearConnectTimer();
    this.clearReconnectTimer();
    this.clearChannelRestartTimer();
    this.status.block = reason;
    this.replaceId = replaceId;
    // Quota refusals recover automatically when a slot opens. Only a user
    // click may include a replacement id; a displaced page stays paused.
    const retryAt = reason === 'replaced' ? null : Date.now() + 30_000;
    if (retryAt !== null) {
      this.reconnectTimer = setTimeout(() => this.retryBlocked(null), 30_000);
    }
    this.updateStatus('blocked', {
      lastDisconnectedAt: Date.now(),
      nextReconnectAt: retryAt,
      lastError: REALTIME_BLOCK_MESSAGES[reason],
    });
  }

  // Browsers hide the HTTP status of a rejected upgrade. Check the same quotas
  // using the current login before deciding whether ordinary backoff will help.
  private async checkAdmission() {
    this.admissionCheck?.abort();
    const check = new AbortController();
    this.admissionCheck = check;
    try {
      const response = await apiFetch('/api/realtime/admission', {
        cache: 'no-store',
        signal: AbortSignal.any([check.signal, AbortSignal.timeout(4000)]),
      });
      if (response.status === 429) {
        const body = await response.json();
        if (check.signal.aborted) return;
        if (
          body.code === 'REALTIME_ACCOUNT_FULL' ||
          body.code === 'REALTIME_IP_FULL'
        ) {
          this.block(
            body.code,
            body.code === 'REALTIME_ACCOUNT_FULL' &&
              typeof body.replaceId === 'string'
              ? body.replaceId
              : null,
          );
          return;
        }
      }
    } catch {
      // Network errors and older API versions still use normal backoff.
    } finally {
      if (this.admissionCheck === check) this.admissionCheck = null;
    }
    if (!check.signal.aborted) this.scheduleReconnect();
  }

  disconnect() {
    this.clearConnectTimer();
    this.clearReconnectTimer();
    this.clearChannelRestartTimer();
    this.closeSocket();
    this.updateStatus(this.shouldConnect() ? 'offline' : 'idle', {
      lastDisconnectedAt: Date.now(),
      nextReconnectAt: null,
    });
  }

  subscribe<T extends RealtimeServerEventType>(
    type: T,
    listener: RealtimeListener<T>,
  ): () => void {
    const set = this.listeners.get(type) ?? new Set();
    const wrapped = listener as (event: RealtimeServerEvent) => void;
    set.add(wrapped);
    this.listeners.set(type, set);

    return () => {
      set.delete(wrapped);
      if (set.size === 0) {
        this.listeners.delete(type);
      }
    };
  }

  subscribeStatus(listener: RealtimeStatusListener): () => void {
    this.statusListeners.add(listener);
    listener(cloneStatus(this.status));
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  getStatus(): RealtimeStatusSnapshot {
    return cloneStatus(this.status);
  }

  private restartForChannelChange() {
    if (this.status.block) return;
    if (!this.shouldConnect()) {
      this.clearConnectTimer();
      this.clearReconnectTimer();
      this.clearChannelRestartTimer();
      this.closeSocket();
      this.updateStatus('idle');
      return;
    }

    if (!this.socket) {
      this.scheduleConnect();
      return;
    }

    if (this.channelRestartTimer) {
      return;
    }

    this.channelRestartTimer = setTimeout(() => {
      this.channelRestartTimer = null;
      this.applyRestartForChannelChange();
    }, REALTIME_CONNECT_DEBOUNCE_MS);
  }

  private applyRestartForChannelChange() {
    if (!this.shouldConnect()) {
      this.closeSocket();
      this.updateStatus('idle');
      return;
    }
    this.clearReconnectTimer();
    this.closeSocket();
    this.updateStatus(this.shouldConnect() ? 'connecting' : 'idle');
    if (this.shouldConnect()) {
      this.scheduleConnect(0);
    }
  }

  private shouldConnect() {
    return Boolean(this.identityKey && this.enabledChannels.size > 0);
  }

  private closeSocket() {
    this.admissionCheck?.abort();
    this.admissionCheck = null;
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState !== 3) {
      this.intentionallyClosedSockets.add(socket);
      socket.close();
    }
  }

  private handleMessage(raw: unknown) {
    if (typeof raw !== 'string') {
      return;
    }

    let event: RealtimeServerEvent;
    try {
      event = JSON.parse(raw) as RealtimeServerEvent;
    } catch {
      return;
    }

    if (!event || typeof event.type !== 'string') {
      return;
    }

    if (event.type === 'ping') {
      this.socket?.send(JSON.stringify({ type: 'pong' }));
    }
    if (event.type === 'ready') {
      // A socket can open and then fail subscription setup before ready.
      this.reconnectAttempts = 0;
      this.status.readyCultivatorId = event.payload.cultivatorId;
      this.updateStatus('online', {
        lastConnectedAt: Date.now(),
        nextReconnectAt: null,
        lastError: null,
      });
    }

    const set = this.listeners.get(event.type);
    if (!set) {
      return;
    }

    for (const listener of set) {
      listener(event);
    }
  }

  private scheduleReconnect() {
    if (
      this.status.block ||
      this.reconnectTimer ||
      this.connectTimer ||
      !this.shouldConnect()
    ) {
      return;
    }

    const baseDelay =
      RECONNECT_DELAYS_MS[
        Math.min(this.reconnectAttempts, RECONNECT_DELAYS_MS.length - 1)
      ];
    const jitter = Math.floor(Math.random() * 250);
    const delay = baseDelay + jitter;
    const nextReconnectAt = Date.now() + delay;
    this.reconnectAttempts += 1;
    this.updateStatus('reconnecting', {
      lastDisconnectedAt: Date.now(),
      lastError: '实时连接已断开',
      nextReconnectAt,
      reconnectAttempt: this.reconnectAttempts,
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private scheduleConnect(delay = REALTIME_CONNECT_DEBOUNCE_MS) {
    if (
      this.status.block ||
      this.connectTimer ||
      this.socket?.readyState === WebSocket.OPEN ||
      this.socket?.readyState === WebSocket.CONNECTING ||
      !this.shouldConnect()
    ) {
      return;
    }

    this.updateStatus(
      this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
    );
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      this.connect();
    }, delay);
  }

  private clearConnectTimer() {
    if (!this.connectTimer) {
      return;
    }
    clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearReconnectTimer() {
    if (!this.reconnectTimer) {
      return;
    }
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private clearChannelRestartTimer() {
    if (!this.channelRestartTimer) {
      return;
    }
    clearTimeout(this.channelRestartTimer);
    this.channelRestartTimer = null;
  }

  private updateStatus(
    connection: RealtimeConnectionState,
    patch: Partial<RealtimeChannelStatus> = {},
  ) {
    this.status = {
      block: this.status.block,
      canReplace: this.replaceId !== null,
      connection,
      readyCultivatorId:
        connection === 'online' ? this.status.readyCultivatorId : null,
      channels: {
        'world-chat': this.nextChannelStatus('world-chat', connection, patch),
        'player-state': this.nextChannelStatus(
          'player-state',
          connection,
          patch,
        ),
        'arena-room': this.nextChannelStatus('arena-room', connection, patch),
        social: this.nextChannelStatus('social', connection, patch),
      },
    };
    this.emitStatus();
  }

  private nextChannelStatus(
    channel: RealtimeChannel,
    connection: RealtimeConnectionState,
    patch: Partial<RealtimeChannelStatus>,
  ): RealtimeChannelStatus {
    const prev = this.status.channels[channel];
    if (!this.enabledChannels.has(channel)) {
      return createChannelStatus(false);
    }

    return {
      ...prev,
      ...patch,
      enabled: true,
      state: connection,
      reconnectAttempt: patch.reconnectAttempt ?? this.reconnectAttempts,
    };
  }

  private emitStatus() {
    const snapshot = cloneStatus(this.status);
    for (const listener of this.statusListeners) {
      listener(snapshot);
    }
  }
}

export const realtimeClient = new RealtimeClient();
