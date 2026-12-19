import type { ResourceQuery } from '@app/lib/resources/hooks';
import { resourceStore } from '@app/lib/resources/store';
import type { PlayerSessionResource } from '@daoyou/contracts/player';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  PlayerSessionShellController,
  type PlayerSessionQueryObservation,
} from './PlayerSessionShellController';
import type { PlayerSessionShellState } from './sessionShell';

export function usePlayerSessionShellState(
  accountId: string,
  query: ResourceQuery<PlayerSessionResource>,
): PlayerSessionShellState {
  const controller = useMemo(
    () => new PlayerSessionShellController(accountId),
    [accountId],
  );
  const accountBound = resourceStore.isBoundToAccount(accountId);

  useEffect(() => () => controller.dispose(), [controller]);

  useEffect(() => {
    const observation: PlayerSessionQueryObservation = {
      status: accountBound ? query.status : 'idle',
      data: accountBound ? query.data : undefined,
      version: accountBound ? query.version : 0,
      error: accountBound ? query.error : undefined,
      errorStatus: accountBound ? query.errorStatus : undefined,
      reload: query.reload,
    };
    controller.syncQuery(observation);
  }, [
    accountBound,
    controller,
    query.data,
    query.error,
    query.errorStatus,
    query.reload,
    query.status,
    query.version,
  ]);

  useEffect(() => {
    const handleOnline = () => controller.setBrowserOnline(true);
    const handleOffline = () => controller.setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [controller]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') controller.retryIfStalled();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () =>
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange,
      );
  }, [controller]);

  return useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
}
