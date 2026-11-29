import { apiFetch } from '@app/lib/api/fetch';
import { useAuth } from '@app/lib/auth/useAuth';
import type { ApiSuccess } from '@daoyou/contracts/http';
import type {
  AvatarLikeState,
  SetAvatarLikeInput,
} from '@daoyou/contracts/player/avatar';
import { useSyncExternalStore } from 'react';

type Vote = {
  pending: boolean;
  update?: { data: AvatarLikeState; at: number };
};
type VoteOutcome = { stamp: boolean } | { error: string; stale: boolean };

const changes = new EventTarget();
const votes = new Map<string, Vote>();
const revisions = new Map<string, { holdRankingUntil: number }>();

function subscribe(listener: () => void) {
  changes.addEventListener('change', listener);
  return () => changes.removeEventListener('change', listener);
}

export function useAvatarLikeRevision() {
  const { user } = useAuth();
  return useSyncExternalStore(subscribe, () => revisions.get(user?.id ?? ''));
}

export function useAvatarVote(
  avatarId: string,
  data: AvatarLikeState,
  readAt: number,
) {
  const { user } = useAuth();
  const viewerId = user?.id;
  const key = `${viewerId}:${avatarId}`;
  const vote = useSyncExternalStore(subscribe, () => votes.get(key));
  return {
    state: vote?.update && vote.update.at > readAt ? vote.update.data : data,
    pending: vote?.pending ?? false,
    async setLike(
      cultivatorId: string,
      input: SetAvatarLikeInput,
    ): Promise<VoteOutcome | undefined> {
      const previous = votes.get(key);
      if (!viewerId || previous?.pending) return;
      votes.set(key, { ...previous, pending: true });
      changes.dispatchEvent(new Event('change'));
      try {
        const response = await apiFetch(
          `/api/cultivator/avatars/likes/${cultivatorId}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
          },
        );
        const body = await response.json();
        if (!response.ok)
          return {
            error: body.error ?? body.message ?? '暂时无法更新点赞，请重试',
            stale: response.status === 409,
          };
        const { data: result } = body as ApiSuccess<AvatarLikeState>;
        const at = performance.now();
        const animate = window.matchMedia(
          '(prefers-reduced-motion: no-preference)',
        ).matches;
        const stamp = animate && result.likedByMe;
        votes.set(key, {
          pending: false,
          update: { data: result, at },
        });
        // If a vote moves its row, let the feedback finish in its original seat.
        const settleAt =
          input.source === 'ranking' && animate ? at + (stamp ? 340 : 140) : 0;
        revisions.set(viewerId, {
          holdRankingUntil: Math.max(
            revisions.get(viewerId)?.holdRankingUntil ?? 0,
            settleAt,
          ),
        });
        return { stamp };
      } catch {
        return { error: '暂时无法更新点赞，请重试', stale: false };
      } finally {
        if (votes.get(key)?.pending) {
          if (previous) votes.set(key, previous);
          else votes.delete(key);
        }
        changes.dispatchEvent(new Event('change'));
      }
    },
  };
}
