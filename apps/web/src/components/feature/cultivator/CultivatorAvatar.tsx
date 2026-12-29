import { Avatar } from '@app/components/design-system/avatar';
import { GameIcon } from '@app/components/ui/GameIcon';
import { GameImage } from '@app/components/ui/GameImage';
import { cn } from '@app/lib/cn';
import type {
  AvatarSize,
  CultivatorPortraitRef,
} from '@daoyou/contracts/player/avatar';
import { useState, type ReactNode } from 'react';
import { avatarSource } from './avatarSource';
import './cultivator-avatar.css';

export function AvatarArtwork({
  id,
  size,
  alt,
  className,
  fallback,
  lazy,
  reveal,
}: {
  id: string;
  size: AvatarSize;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  lazy?: boolean;
  reveal?: boolean;
}) {
  const src = avatarSource(id, size);
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  if (!src || failed === src)
    return (
      fallback ?? (
        <span className="text-ink-secondary grid size-full place-content-center px-1 text-center text-sm">
          {src ? (
            <button
              type="button"
              className="min-h-11 underline underline-offset-4"
              onClick={() => setFailed(undefined)}
            >
              重试加载头像
            </button>
          ) : (
            '头像暂不可用'
          )}
        </span>
      )
    );
  return (
    <GameImage
      src={src}
      alt={alt}
      onError={() => setFailed(src)}
      onLoad={reveal ? () => setLoaded(src) : undefined}
      data-revealing={reveal && loaded === src ? 'true' : undefined}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      draggable={false}
      className={cn(
        'block shrink-0 object-contain',
        reveal && 'avatar-artwork-reveal',
        className,
      )}
    />
  );
}

type AvatarAction = {
  kind: 'swap' | 'zoom';
  label: string;
  onClick: () => void;
};

export function AvatarFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('cultivator-avatar-frame', className)}>{children}</span>
  );
}

export type CultivatorPortrait = CultivatorPortraitRef & {
  name: string;
};

type CultivatorAvatarProps = CultivatorPortrait & {
  className?: string;
  size?: AvatarSize;
  lazy?: boolean;
  decorative?: boolean;
};

export function CultivatorAvatar({
  avatarId,
  gender,
  name,
  className,
  size = '384',
  lazy,
  decorative,
}: CultivatorAvatarProps) {
  const alt = decorative ? '' : `${name}的墨像`;
  const imageClass = cn('size-full', className);
  const defaultIcon =
    gender === '女' ? 'icon:cultivator-female-avatar' : 'icon:cultivator-male-avatar';
  const fallback = (
    <GameIcon
      purpose="artwork"
      value={size === '1024' ? `${defaultIcon}-large` : defaultIcon}
      label={alt}
      className={imageClass}
    />
  );
  const src = avatarSource(avatarId, size);
  return (
    <Avatar.Root className={cn('rounded-none bg-transparent', imageClass)}>
      {src ? (
        <Avatar.Image
          render={<GameImage />}
          keepMounted
          src={src}
          alt={alt}
          loading={lazy ? 'lazy' : undefined}
          decoding="async"
          draggable={false}
          className="block size-full object-contain"
        />
      ) : null}
      <Avatar.Fallback className="size-full">{fallback}</Avatar.Fallback>
    </Avatar.Root>
  );
}

export function RoundCultivatorAvatar({
  action,
  className,
  ...portrait
}: CultivatorAvatarProps & { action?: AvatarAction }) {
  return (
    <RoundAvatar action={action} className={className}>
      <CultivatorAvatar
        {...portrait}
        decorative={!!action || portrait.decorative}
      />
    </RoundAvatar>
  );
}

export function RoundAvatar({
  action,
  className,
  children,
}: {
  action?: AvatarAction;
  className?: string;
  children: ReactNode;
}) {
  const classes = cn('cultivator-avatar-round', className);
  const thumbnail = (
    <span className="cultivator-avatar-thumbnail">{children}</span>
  );
  if (!action) return <span className={classes}>{thumbnail}</span>;
  return (
    <button
      type="button"
      className={classes}
      data-action={action.kind}
      aria-label={action.label}
      aria-haspopup="dialog"
      title={action.kind === 'zoom' ? '查看墨像' : action.label}
      onClick={action.onClick}
    >
      {thumbnail}
    </button>
  );
}
