import { GameIcon, type GameIconProps } from '@app/components/ui/GameIcon';
import { useId } from 'react';

import { mutantHue } from './mutantHue';

function MutantChromaFilter({ id, hue }: { id: string; hue: number }) {
  return (
    <svg
      width="0"
      height="0"
      className="pointer-events-none absolute"
      aria-hidden
    >
      <filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix
          in="SourceGraphic"
          type="matrix"
          result="gray"
          values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
        />
        <feBlend
          in="SourceGraphic"
          in2="gray"
          mode="difference"
          result="diff"
        />
        <feColorMatrix
          in="diff"
          result="mask"
          type="matrix"
          values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  8 8 8 0 -0.7"
        />
        <feColorMatrix
          in="SourceGraphic"
          type="hueRotate"
          values={String(hue)}
          result="shifted"
        />
        <feComposite in="shifted" in2="mask" operator="in" result="color" />
        <feComposite
          in="SourceGraphic"
          in2="mask"
          operator="out"
          result="ink"
        />
        <feMerge result="merged">
          <feMergeNode in="ink" />
          <feMergeNode in="color" />
        </feMerge>
        <feComposite in="merged" in2="SourceGraphic" operator="in" />
      </filter>
    </svg>
  );
}

/** Shared by owned beasts and frozen battle/replay appearances. */
export function BeastPortrait({
  isMutant,
  value,
  className,
  ...props
}: GameIconProps & { isMutant?: boolean }) {
  const hue = isMutant ? mutantHue(value) : undefined;
  const filterId = `beast-mutant-${useId().replace(/:/g, '')}`;
  return (
    <>
      {hue == null ? null : <MutantChromaFilter id={filterId} hue={hue} />}
      <GameIcon
        purpose="artwork"
        {...props}
        value={value}
        className={className}
        style={hue == null ? undefined : { filter: `url(#${filterId})` }}
      />
    </>
  );
}
