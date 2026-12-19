import type { PlayerSessionResource } from '@daoyou/contracts/player';
import { createContext, useContext } from 'react';

export type SessionSnapshot = {
  accountId: string;
  activeCultivator: PlayerSessionResource['activeCultivator'];
  note?: string;
  resourceVersion: number;
  receivedAt: number;
};

export type SessionConnectionPhase =
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'offline'
  | 'failed'
  | 'auth-expired';

export type ConnectionState = {
  phase: SessionConnectionPhase;
  attempt: number;
  nextRetryAt: number | null;
  lastError: string | null;
};

export type PlayerSessionShellState = {
  snapshot: SessionSnapshot | null;
  connection: ConnectionState;
  retry(): void;
};

export const initialConnectionState: ConnectionState = {
  phase: 'connecting',
  attempt: 0,
  nextRetryAt: null,
  lastError: null,
};

const RETRY_DELAYS_MS = [800, 1_600, 3_000, 5_000, 8_000, 12_000] as const;

export function isRetryableSessionStatus(status: number | undefined): boolean {
  return (
    status === undefined ||
    status === 408 ||
    status === 425 ||
    status === 428 ||
    status === 429 ||
    status >= 500
  );
}

export function sessionRetryDelay(attempt: number): number {
  const index = Math.min(Math.max(attempt, 0), RETRY_DELAYS_MS.length - 1);
  const base = RETRY_DELAYS_MS[index];
  const jitter = base * 0.2;
  return Math.round(base - jitter + Math.random() * jitter * 2);
}

export const PlayerSessionShellContext = createContext<
  PlayerSessionShellState | undefined
>(undefined);

export function usePlayerSessionShell(): PlayerSessionShellState {
  const value = useContext(PlayerSessionShellContext);
  if (!value) {
    throw new Error('usePlayerSessionShell must be used within PlayerProvider');
  }
  return value;
}
