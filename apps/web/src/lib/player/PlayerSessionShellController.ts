import type { PlayerSessionResource } from '@daoyou/contracts/player';
import type { ResourceStatus } from '@app/lib/resources/store';
import {
  initialConnectionState,
  isRetryableSessionStatus,
  sessionRetryDelay,
  type ConnectionState,
  type PlayerSessionShellState,
  type SessionSnapshot,
} from './sessionShell';

export type PlayerSessionQueryObservation = {
  status: ResourceStatus;
  data?: PlayerSessionResource;
  version: number;
  error?: string;
  errorStatus?: number;
  reload(): Promise<void>;
};

type SnapshotState = {
  snapshot: SessionSnapshot | null;
  connection: ConnectionState;
};

export class PlayerSessionShellController {
  private readonly accountId: string;
  private readonly listeners = new Set<() => void>();
  private state: SnapshotState;
  private view: PlayerSessionShellState;
  private query: PlayerSessionQueryObservation | null = null;
  private reload: (() => Promise<void>) | null = null;
  private retryTimer: number | null = null;
  private attempt = 0;
  private browserOnline =
    typeof navigator === 'undefined' || navigator.onLine !== false;
  private wasOffline = !this.browserOnline;
  private handledFailureKey: string | null = null;

  constructor(accountId: string) {
    this.accountId = accountId;
    this.state = {
      snapshot: null,
      connection: this.browserOnline
        ? initialConnectionState
        : this.offlineConnection(null),
    };
    this.view = {
      snapshot: null,
      connection: this.state.connection,
      retry: this.retry,
    };
  }

  readonly retry = (): void => {
    if (!this.browserOnline) return;
    this.launchRetry();
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): PlayerSessionShellState => this.view;

  syncQuery(next: PlayerSessionQueryObservation): void {
    this.reload = next.reload;
    const previous = this.query;
    this.query = next;
    if (
      previous &&
      previous.status === next.status &&
      previous.data === next.data &&
      previous.version === next.version &&
      previous.error === next.error &&
      previous.errorStatus === next.errorStatus
    ) {
      return;
    }
    this.evaluateQuery();
  }

  setBrowserOnline(online: boolean): void {
    if (this.browserOnline === online) return;
    this.browserOnline = online;
    if (!online) {
      this.wasOffline = true;
      this.attempt = 0;
      this.handledFailureKey = null;
      this.clearRetryTimer();
      this.setConnection(this.offlineConnection(this.state.connection.lastError));
      return;
    }
    if (this.wasOffline) {
      this.wasOffline = false;
      this.attempt = 0;
      this.launchRetry();
    }
  }

  retryIfStalled(): void {
    if (!this.browserOnline || this.state.connection.phase !== 'reconnecting') {
      return;
    }
    this.launchRetry();
  }

  dispose(): void {
    this.clearRetryTimer();
  }

  private evaluateQuery(): void {
    const query = this.query;
    if (!query) return;

    if (query.status === 'ready' && query.data) {
      this.handledFailureKey = null;
      this.applySuccess(query.data, query.version);
      return;
    }

    if (!this.browserOnline) return;

    const failed =
      query.status === 'error' ||
      (query.status === 'stale' && Boolean(query.error));
    if (!failed) {
      this.handledFailureKey = null;
      return;
    }

    const failureKey = `${query.status}:${query.errorStatus ?? ''}:${query.error ?? ''}`;
    if (this.handledFailureKey === failureKey) return;
    this.handledFailureKey = failureKey;
    this.handleFailure(query.errorStatus, query.error ?? null);
  }

  private applySuccess(data: PlayerSessionResource, version: number): void {
    const active = data.activeCultivator;
    const previous = this.state.snapshot;
    let snapshot = previous;
    if (
      !previous ||
      previous.accountId !== this.accountId ||
      previous.resourceVersion !== version ||
      previous.activeCultivator?.id !== active?.id ||
      previous.activeCultivator?.sectId !== active?.sectId ||
      previous.note !== data.note
    ) {
      snapshot = {
        accountId: this.accountId,
        activeCultivator: active,
        ...(data.note !== undefined ? { note: data.note } : {}),
        resourceVersion: version,
        receivedAt: Date.now(),
      };
    }
    this.clearRetryTimer();
    this.attempt = 0;
    const connection: ConnectionState = this.browserOnline
      ? this.state.connection.phase === 'online'
        ? this.state.connection
        : {
            phase: 'online',
            attempt: 0,
            nextRetryAt: null,
            lastError: null,
          }
      : this.state.connection;

    if (snapshot === this.state.snapshot && connection === this.state.connection) {
      return;
    }
    this.state = { snapshot, connection };
    this.emit();
  }

  private handleFailure(
    status: number | undefined,
    message: string | null,
  ): void {
    if (status === 401) {
      this.clearRetryTimer();
      this.attempt = 0;
      this.setConnection({
        phase: 'auth-expired',
        attempt: 0,
        nextRetryAt: null,
        lastError: message,
      });
      return;
    }

    if (!isRetryableSessionStatus(status)) {
      this.clearRetryTimer();
      this.setConnection({
        phase: 'failed',
        attempt: this.attempt,
        nextRetryAt: null,
        lastError: message,
      });
      return;
    }

    const delay = sessionRetryDelay(this.attempt);
    const nextRetryAt = Date.now() + delay;
    this.setConnection({
      phase: 'reconnecting',
      attempt: this.attempt,
      nextRetryAt,
      lastError: message,
    });
    this.clearRetryTimer();
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.launchRetry();
    }, delay);
  }

  private launchRetry(): void {
    if (!this.reload) return;
    this.clearRetryTimer();
    this.attempt += 1;
    this.setConnection({
      phase: 'reconnecting',
      attempt: this.attempt,
      nextRetryAt: null,
      lastError: this.state.connection.lastError,
    });
    void this.reload();
  }

  private offlineConnection(lastError: string | null): ConnectionState {
    return {
      phase: 'offline',
      attempt: 0,
      nextRetryAt: null,
      lastError,
    };
  }

  private setConnection(connection: ConnectionState): void {
    if (
      this.state.connection.phase === connection.phase &&
      this.state.connection.attempt === connection.attempt &&
      this.state.connection.nextRetryAt === connection.nextRetryAt &&
      this.state.connection.lastError === connection.lastError
    ) {
      return;
    }
    this.state = { ...this.state, connection };
    this.emit();
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private emit(): void {
    this.view = {
      snapshot: this.state.snapshot,
      connection: this.state.connection,
      retry: this.retry,
    };
    for (const listener of this.listeners) listener();
  }
}
