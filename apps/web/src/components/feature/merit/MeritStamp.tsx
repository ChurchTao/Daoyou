import { GameImage } from '@app/components/ui/GameImage';
import { cn } from '@app/lib/cn';
import type { SponsorshipTierId } from '@daoyou/game-domain/sponsorship';
import { SPONSORSHIP_TIER_META } from '@daoyou/game-domain/sponsorship';

type MeritStampPresentation = {
  stampSrc: string;
  stampClassName: string;
};

const MERIT_STAMP_PRESENTATION: Record<
  SponsorshipTierId,
  MeritStampPresentation
> = {
  faint_light: {
    stampSrc: '/assets/sponsors/yidengweiguang.webp',
    stampClassName: 'rotate-[1.5deg]',
  },
  fellow_traveler: {
    stampSrc: '/assets/sponsors/shanshuitongcheng.webp',
    stampClassName: '-rotate-[1deg]',
  },
  night_guardian: {
    stampSrc: '/assets/sponsors/changyehudao.webp',
    stampClassName: 'rotate-[0.5deg]',
  },
  immortality_witness: {
    stampSrc: '/assets/sponsors/gongzhengchangsheng.webp',
    stampClassName: '-rotate-[0.5deg]',
  },
};

export function MeritStamp({
  tier,
  className,
  besideName = false,
}: {
  tier: SponsorshipTierId;
  className?: string;
  besideName?: boolean;
}) {
  const presentation = MERIT_STAMP_PRESENTATION[tier];
  return (
    <GameImage
      purpose="interface"
      src={presentation.stampSrc}
      alt={`${SPONSORSHIP_TIER_META[tier].name}印戳`}
      className={cn(
        'pointer-events-none block aspect-square size-8 object-contain drop-shadow-[0_1px_1px_rgba(91,15,10,0.18)]',
        presentation.stampClassName,
        besideName && 'size-5 shrink-0 opacity-90 md:size-6',
        className,
      )}
    />
  );
}
