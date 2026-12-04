import { apiFetch } from '@app/lib/api/fetch';
import { useEffect, useState } from 'react';

export function useAuctionResults<T>(
  url: string | null,
  owner: string | undefined,
  refresh: number,
) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  const key = owner && url ? `${owner}:${url}:${refresh}` : null;
  useEffect(() => {
    if (!url || !key) return;
    const controller = new AbortController();
    // Skip the request if this effect is cleaned up in the same turn.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await apiFetch(url, { signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || '读取货架失败');
        if (!controller.signal.aborted) setResult({ key, data: payload });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({
            key,
            error: error instanceof Error ? error.message : '读取货架失败',
          });
      }
    });
    return () => controller.abort();
  }, [key, url]);
  return result?.key === key ? result : undefined;
}
