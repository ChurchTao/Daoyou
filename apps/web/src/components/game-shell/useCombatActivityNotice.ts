import { apiFetch } from '@app/lib/api/fetch';
import {
  CombatActivityNoticeSchema,
  type CombatActivityNotice,
} from '@daoyou/contracts/combat/activity';
import { useEffect, useState } from 'react';

const POLL_MS = 30_000;

export function useCombatActivityNotice(enabled: boolean) {
  const [notice, setNotice] = useState<CombatActivityNotice | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      timer = window.setTimeout(refresh, POLL_MS);
      apiFetch('/api/combat-v6/activity', { cache: 'no-store' })
        .then(async (response) => {
          const body = (await response.json()) as {
            success?: boolean;
            data?: unknown;
          };
          if (!response.ok || !body.success) return;
          const parsed = CombatActivityNoticeSchema.nullable().safeParse(
            body.data ?? null,
          );
          if (!cancelled && parsed.success) setNotice(parsed.data);
        })
        .catch(() => undefined);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  return enabled ? notice : null;
}
