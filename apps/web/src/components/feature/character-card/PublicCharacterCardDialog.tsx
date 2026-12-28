import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { BlacklistDialog } from '@app/components/feature/friends/BlacklistDialog';
import { useSocialQuery } from '@app/components/feature/friends/socialApi';
import { TradeCardAction } from '@app/components/feature/trades/TradeInvite';

import { useAuth } from '@app/lib/auth/useAuth';
import { fetchJsonCached } from '@app/lib/client/requestCache';
import { usePlayerSession } from '@app/lib/resources/player';
import type {
  FriendCultivatorSummary,
  FriendListResponse,
} from '@daoyou/contracts/friends';
import type { ApiSuccess } from '@daoyou/contracts/http';
import type { CharacterCard } from '@daoyou/contracts/player/card';
import { useEffect, useState, type ReactNode } from 'react';
import { CharacterCardDialog } from './CharacterCardDialog';
import { CharacterCardRelationshipActions } from './CharacterCardRelationshipActions';
import { CharacterCardView } from './CharacterCardView';

export function PublicCharacterCardDialog({
  id,
  path,
  fallback,
  knownFriend,
  actions,
  onSelectFriend,
  onClose,
  children,
}: {
  id: string | null;
  onClose: () => void;
  onSelectFriend?: (id: string) => void;
  children?: ReactNode;
  path?: string;
  fallback?: ReactNode;
  knownFriend?: FriendCultivatorSummary;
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
  const [blocking, setBlocking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!viewerId || !id) return;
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
  }, [id, url, path, attempt, viewerId]);

  const retry = () => {
    setError('');
    setAttempt((value) => value + 1);
  };
  const loaded =
    id && result?.viewerId === viewerId && result?.url === url ? result : null;
  const ownerId = usePlayerSession().data?.activeCultivator?.id;
  const friends = useSocialQuery<FriendListResponse>(
    loaded && ownerId && loaded.card.id !== ownerId ? '/api/friends' : null,
  );
  const liveFriend = friends.data?.friends.find((friend) => friend.id === id);
  const friend = friends.data ? liveFriend : knownFriend;
  return (
    <CharacterCardDialog
      onClose={onClose}
      footer={
        <>
          {loaded && liveFriend?.status === 'active' && (
            <TradeCardAction key={liveFriend.id} friend={liveFriend} />
          )}
          {loaded &&
            onSelectFriend &&
            ownerId &&
            loaded.card.id !== ownerId &&
            (loaded.card.blacklistedByMe ? (
              <span className="text-ink-secondary text-sm">已断绝</span>
            ) : (
              <>
                <Button variant="primary" onClick={() => setBlocking(true)}>
                  断绝
                </Button>
                {blocking && (
                  <BlacklistDialog
                    target={loaded.card}
                    onClose={() => setBlocking(false)}
                    onBlocked={onClose}
                  />
                )}
              </>
            ))}
          {loaded && onSelectFriend && (
            <Button
              onClick={() => {
                onClose();
                onSelectFriend(loaded.card.id);
              }}
            >
              {friend ? '联系道友' : '收录道友'}
            </Button>
          )}
          {actions}
          {friend && (
            <CharacterCardRelationshipActions
              key={friend.id}
              friend={friend}
              onClose={onClose}
            />
          )}
        </>
      }
    >
      {notice && (
        <p role="status" className="text-ink-secondary px-2 text-sm">
          {notice}
        </p>
      )}
      {loaded ? (
        <CharacterCardView
          card={loaded.card}
          readAt={loaded.readAt}
          onAvatarStale={(message) => {
            setNotice(message);
            setResult(undefined);
            retry();
          }}
        />
      ) : (
        <div className="space-y-2">
          {fallback}
          {id &&
            (error ? (
              <ContentState
                kind="error"
                action={
                  <Button
                    variant="secondary"

                    onClick={retry}
                  >
                    重试
                  </Button>
                }
              >
                {error}
              </ContentState>
            ) : (
              <p role="status" className="text-ink-secondary py-2 text-sm">
                正在展开名片……
              </p>
            ))}
        </div>
      )}
      {children}
    </CharacterCardDialog>
  );
}
