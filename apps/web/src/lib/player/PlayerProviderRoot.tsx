import { usePlayerSession } from '@app/lib/resources/player';
import { resourceStore } from '@app/lib/resources/store';
import {
  PlayerSessionShellContext,
  type SessionSnapshot,
} from '@app/lib/player/sessionShell';
import { usePlayerSessionShellState } from '@app/lib/player/usePlayerSessionShellState';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect } from 'react';

export function PlayerProvider({
  accountId,
  children,
}: {
  accountId: string;
  children: ReactNode;
}) {
  const query = usePlayerSession();
  const shell = usePlayerSessionShellState(accountId, query);
  const accountBound = resourceStore.isBoundToAccount(accountId);
  const snapshot: SessionSnapshot | null = accountBound
    ? shell.snapshot
    : null;
  const cultivatorId = snapshot?.activeCultivator?.id ?? null;
  const sectId = snapshot?.activeCultivator?.sectId ?? null;

  useLayoutEffect(() => {
    resourceStore.bindAccount(accountId);
    return () => resourceStore.clear();
  }, [accountId]);

  useLayoutEffect(() => {
    resourceStore.bindSession(cultivatorId, sectId);
  }, [cultivatorId, sectId]);

  useEffect(() => {
    resourceStore.setRealtimeScopes(accountId, cultivatorId, sectId);
  }, [accountId, cultivatorId, sectId]);

  return (
    <PlayerSessionShellContext.Provider value={shell}>
      {children}
    </PlayerSessionShellContext.Provider>
  );
}
