import { InkButton } from '@app/components/ui/InkButton';
import { useAuth } from '@app/lib/auth/useAuth';
import { fetchJsonCached } from '@app/lib/client/requestCache';
import type { ApiSuccess } from '@daoyou/contracts/http';
import type { CharacterCard } from '@daoyou/contracts/player/card';
import { useEffect, useState, type ReactNode } from 'react';
import { CharacterCardView } from './CharacterCardView';

export function CharacterCardContent({
  id,
  path,
  fallback,
  actions,
}: {
  id: string;
  path?: string;
  fallback?: ReactNode;
  actions?: ReactNode;
}) {
  const { user } = useAuth();
  const viewerId = user?.id;
  const url = path ?? `/api/cultivator/${id}/card`;
  const [result, setResult] = useState<{
    viewerId: string;
    url: string;
    readAt: number;
    card: CharacterCard;
  }>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!viewerId) return;
    let cancelled = false;
    const request = path || attempt ? new AbortController() : undefined;
    const readAt = performance.now();
    fetchJsonCached<ApiSuccess<CharacterCard>>(url, {
      key: `character-card:${viewerId}:${url}`,
      signal: request?.signal,
    })
      .then((response) => {
        if (!cancelled) {
          setResult({ viewerId, url, readAt, card: response.data });
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : '名片读取失败');
      });
    return () => {
      cancelled = true;
      request?.abort();
    };
  }, [url, path, attempt, viewerId]);

  const retry = () => {
    setError('');
    setAttempt((value) => value + 1);
  };
  if (result?.viewerId === viewerId && result?.url === url) {
    return (
      <>
        {notice && (
          <p role="status" className="text-ink-secondary px-2 text-sm">
            {notice}
          </p>
        )}
        <CharacterCardView
          card={result.card}
          readAt={result.readAt}
          onAvatarStale={(message) => {
            setNotice(message);
            setResult(undefined);
            retry();
          }}
        />
        {actions}
      </>
    );
  }

  return (
    <div className="space-y-2">
      {fallback}
      {error ? (
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <p role="alert" className="text-ink-secondary">
            {error}
          </p>
          <InkButton variant="secondary" className="min-h-11" onClick={retry}>
            重试
          </InkButton>
        </div>
      ) : (
        <p role="status" className="text-ink-secondary py-2 text-sm">
          正在展开名片……
        </p>
      )}
    </div>
  );
}
