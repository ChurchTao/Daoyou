import type {
  AutoMutation,
  AutoSettings,
  AutoShareRequest,
  AutoShareResults,
} from '@daoyou/contracts/combat/auto';
import type { AutoCatalogV2 } from '@daoyou/game-rules/combat/auto';
import { useEffect, useState } from 'react';
import { apiFetch } from './fetch';

type View = AutoSettings<AutoCatalogV2>;

export async function requestAutoStrategy(input?: AutoMutation): Promise<View> {
  const res = await apiFetch(
    '/api/combat-v6/auto-strategy',
    input
      ? {
          method:
            input.op === 'useDefault' || input.op === 'removeSlot'
              ? 'DELETE'
              : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }
      : { method: 'GET' },
  );
  const payload = await res.json();
  if (!res.ok || !payload.success)
    throw new Error(payload.error ?? '战术请求失败，请稍后重试');
  return payload.data;
}

export function useAutoStrategy() {
  const [view, load] = useState<View>();
  const [error, fail] = useState('');
  const [retry, reload] = useState(0);
  useEffect(() => {
    let live = true;
    requestAutoStrategy()
      .then((v) => {
        if (live) load(v);
      })
      .catch((e) => {
        if (live) fail(e instanceof Error ? e.message : '战术读取失败');
      });
    return () => {
      live = false;
    };
  }, [retry]);
  return {
    view,
    load,
    error,
    refresh() {
      load(undefined);
      fail('');
      reload((n) => n + 1);
    },
  };
}

export async function requestAutoShare<T extends AutoShareRequest>(
  input: T,
): Promise<AutoShareResults[T['op']]> {
  const res = await apiFetch('/api/combat-v6/auto-strategy/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const payload = await res.json();
  if (!res.ok || !payload.success)
    throw new Error(payload.error ?? '分享请求失败，请稍后重试');
  return payload.data;
}
