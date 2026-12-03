import { apiFetch } from '@app/lib/api/fetch';
import type { Preview } from '@app/routes/transfer/preview';
import { useCallback, useEffect, useState } from 'react';

export type TransferReview = {
  id: string;
  userId: string;
  sourceServerId: string;
  sourceCultivatorId: string;
  submittedAt: string;
  packageHash: string;
  preview: Preview;
};
export type TrustedServer = {
  serverId: string;
  signingPublicKey: string;
  enabled: boolean;
};
export type LocalIdentity =
  | { enabled: true; serverId: string; signingPublicKey: string }
  | { enabled: false };

export function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : '操作失败';
}

export async function adminTransferApi<T>(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await apiFetch(`/api/admin/transfers${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new Error(
      payload.error || payload.message || `请求失败（${response.status}）`,
    );
  }
  return (await response.json()) as T;
}

export function useTransferData<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError('');
      try {
        const result = await adminTransferApi<T>(path, undefined, signal);
        if (!signal?.aborted) setData(result);
      } catch (cause) {
        if (!signal?.aborted) setError(errorMessage(cause));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void refresh(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [refresh]);

  return { data, error, loading, refresh, setData };
}
