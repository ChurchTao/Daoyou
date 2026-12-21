import { cn } from '@app/lib/cn';
import type { CSSProperties } from 'react';
import { GameArtwork, GameImage, type GameImagePurpose } from './GameImage';
import { iconRegistry, posterEmoji } from './icons/registry';

export interface GameIconProps {
  value: string;
  className?: string;
  style?: CSSProperties;
  /** Omit when adjacent text already names the icon. */
  label?: string;
  purpose?: GameImagePurpose;
  /** Use the registered image as a silhouette in the inherited text color. */
  monochrome?: boolean;
}

/** Emoji or registered SVG/WebP/PNG via icon:name; size follows the font. */
export function GameIcon({
  value,
  className,
  style,
  label,
  purpose = 'interface',
  monochrome = false,
}: GameIconProps) {
  const isRegisteredIcon = value.startsWith('icon:');
  const source = GameIcon.resolveSource(value);
  const content =
    source && monochrome ? (
      <span
        className="block size-full bg-current"
        style={{ mask: `url("${source}") center / contain no-repeat` }}
      />
    ) : source ? (
      <GameImage
        purpose="interface"
        src={source}
        alt=""
        draggable={false}
        className="block size-full object-contain"
      />
    ) : isRegisteredIcon || !value.trim() ? (
      '❔'
    ) : (
      value
    );

  return (
    <span
      className={cn(
        'font-emoji inline-flex h-[1em] w-[1em] shrink-0 items-center justify-center align-[-0.125em] leading-none font-normal [font-synthesis:none] [font-variant-emoji:emoji]',
        className,
      )}
      role={label ? 'img' : undefined}
      style={style}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      {purpose === 'artwork' ? (
        <GameArtwork className="inline-flex size-full items-center justify-center">
          {content}
        </GameArtwork>
      ) : (
        content
      )}
    </span>
  );
}

/** Canvas renderers share the same registered assets without parsing icon values. */
GameIcon.resolveSource = (value: string): string | undefined =>
  value.startsWith('icon:') ? iconRegistry.get(value.slice(5)) : undefined;

GameIcon.posterSource = (value: string) =>
  GameIcon.resolveSource(value) ?? posterEmoji.get(value);
