import { Button } from '@app/components/design-system/button';
import { PreviewSlot } from '@app/components/feature/items/ItemSlot';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import { formatFullGameNumber } from '@daoyou/game-rules/presentation/numbers';

export type LotteryTile = {
  title: string;
  icon: string;
  titleColor: string;
  caption?: string;
  quantity: number;
  quantityColor?: string;
  maxQuantity?: number;
  description?: string;
};

function LotteryPrizePreview({
  tile,
  close,
}: {
  tile: LotteryTile;
  close: () => void;
}) {
  const {
    title,
    titleColor,
    quantity,
    quantityColor,
    maxQuantity = quantity,
    description,
  } = tile;
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={cn('text-base font-semibold', titleColor)}>{title}</h2>
          <dl className="flex items-baseline gap-x-2">
            <dt className="text-ink-secondary shrink-0">数量</dt>
            <dd
              className={cn(
                'font-mono font-semibold tracking-tight',
                quantityColor,
              )}
            >
              {formatFullGameNumber(quantity)}
              {maxQuantity !== quantity
                ? `–${formatFullGameNumber(maxQuantity)}`
                : null}
            </dd>
          </dl>
        </div>
        <Button
          type="button"
          variant="icon"
          className="-mt-1 -mr-1 size-9 shrink-0"
          aria-label="关闭奖品预览"
          onClick={close}
        >
          ×
        </Button>
      </div>
      {description ? (
        <p className="text-ink-secondary border-ink/15 mt-2 border-t pt-2">
          {description}
        </p>
      ) : null}
    </div>
  );
}

export function LotteryGrid({
  tiles,
  activeIndex,
  winningIndex,
}: {
  tiles: readonly LotteryTile[];
  activeIndex: number | null;
  winningIndex: number | null;
}) {
  return (
    <ul
      aria-label="奖品宫格"
      className="border-wood/35 bg-wood/8 mx-auto grid w-full max-w-[23rem] grid-cols-5 gap-1 rounded-sm border p-1.5 sm:gap-1.5 sm:p-2"
    >
      {tiles.map((tile, index) => {
        const { icon, title, titleColor, caption, quantityColor } = tile;
        return (
          <li
            key={index}
            className="min-w-0"
            data-active={activeIndex === index || undefined}
            data-winner={winningIndex === index || undefined}
          >
            <PreviewSlot
              item={{ name: title, icon, color: titleColor, quantity: 1 }}
              className={cn(
                'border-wood/20 block w-full rounded-sm focus-visible:outline-current',
                activeIndex === index &&
                  'outline-crimson bg-crimson/10 outline-2 -outline-offset-2',
                winningIndex === index &&
                  'outline-teal bg-teal/12 outline-2 -outline-offset-2',
              )}
              customTrigger={{
                label: caption ? `${title}，${caption}` : title,
                render: () => (
                  <span className="pointer-events-none flex h-full flex-col items-center justify-center gap-0.5 px-0.5">
                    <GameIcon
                      value={icon}
                      purpose="artwork"
                      className="text-[clamp(1.125rem,40cqw,1.875rem)] leading-none"
                    />
                    <span
                      className={cn(
                        'max-w-full text-center text-[clamp(0.625rem,19cqw,0.75rem)] leading-tight wrap-anywhere',
                        titleColor,
                      )}
                    >
                      {title}
                    </span>
                    {caption ? (
                      <span
                        className={cn(
                          'font-mono text-[clamp(0.5625rem,17cqw,0.6875rem)] leading-none',
                          quantityColor ?? 'text-ink-secondary',
                        )}
                      >
                        {caption}
                      </span>
                    ) : null}
                  </span>
                ),
              }}
              renderPreview={(close) => (
                <LotteryPrizePreview tile={tile} close={close} />
              )}
            />
          </li>
        );
      })}
    </ul>
  );
}
