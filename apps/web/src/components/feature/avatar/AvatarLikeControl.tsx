import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import type {
  AvatarLikeState,
  SetAvatarLikeInput,
} from '@daoyou/contracts/player/avatar';
import { formatCompactGameNumber } from '@daoyou/game-rules/presentation/numbers';
import { useState } from 'react';
import './avatar-like.css';
import { useAvatarVote } from './avatarLikeState';

export function AvatarLikeControl({
  avatarId,
  cultivatorId,
  source,
  data,
  readAt,
  onStale,
  className,
  layout = 'inline',
  compactCount = false,
}: {
  avatarId: string;
  cultivatorId: string;
  source: SetAvatarLikeInput['source'];
  data: AvatarLikeState;
  readAt: number;
  onStale?: (message: string) => void;
  className?: string;
  layout?: 'inline' | 'stacked';
  compactCount?: boolean;
}) {
  const { state, pending, setLike } = useAvatarVote(avatarId, data, readAt);
  const [error, setError] = useState('');
  const [stamp, setStamp] = useState(false);
  const count = state.likeCount.toLocaleString('zh-CN');
  const countLabel = compactCount
    ? formatCompactGameNumber(state.likeCount)
    : count;
  const label = state.likedByMe ? '撤回点赞' : '点赞';
  const stacked = layout === 'stacked';
  const scoreClassName = cn(
    'text-ink-secondary inline-flex min-h-11 items-center justify-center font-mono text-sm font-semibold',
    stacked ? 'min-w-12 flex-col gap-0.5 px-1 py-1' : 'gap-1.5 px-2',
  );
  async function submit() {
    if (pending) return;
    setError('');
    setStamp(false);
    const result = await setLike(cultivatorId, {
      avatarId,
      source,
      liked: !state.likedByMe,
    });
    if (!result) return;
    if ('stamp' in result) setStamp(result.stamp);
    else if (result.stale && onStale) onStale(result.error);
    else setError(result.error);
  }
  return (
    <div className={cn('grid min-w-0 justify-items-start', className)}>
      <button
        type="button"
        className={cn(
          scoreClassName,
          'avatar-like-button hover:bg-crimson/8 focus-visible:outline-crimson min-w-11 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 aria-busy:cursor-wait aria-busy:opacity-60',
        )}
        title={`${label}，${count} 赞`}
        aria-label={`${label}，${count} 赞`}
        aria-pressed={state.likedByMe}
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        onClick={() => void submit()}
      >
        <span
          className="avatar-like-mark"
          data-liked={state.likedByMe}
          data-stamped={stamp || undefined}
          onAnimationEnd={() => setStamp(false)}
        >
          <GameIcon
            value="icon:avatar-heart-outline"
            monochrome
            className="avatar-like-outline"
          />
          <GameIcon
            value="icon:avatar-heart-filled"
            monochrome
            className="avatar-like-fill"
          />
        </span>
        <span className="min-w-[3ch] text-center">{countLabel}</span>
      </button>
      <p className="sr-only" aria-live="polite">
        {count} 赞
      </p>
      {error && (
        <p
          className={cn(
            'text-crimson',
            stacked ? 'max-w-20 text-xs' : 'max-w-40 text-sm',
          )}
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
