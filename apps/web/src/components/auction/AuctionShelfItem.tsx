import {
  InventoryGrid,
  ItemSlotFace,
  type SlotItem,
} from '@app/components/feature/items/ItemSlot';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';

export function AuctionShelfGrid({ children }: { children: ReactNode }) {
  return (
    <div className="@container/shelf">
      <InventoryGrid className="grid-cols-2 items-stretch gap-1 sm:grid-cols-2 sm:gap-2 lg:@min-[44rem]/shelf:grid-cols-4">
        {children}
      </InventoryGrid>
    </div>
  );
}

export const auctionShelfButtonClass =
  '@container relative w-full min-h-11 min-w-0 aspect-auto cursor-pointer rounded-sm border border-wood/25 bg-paper-2 p-1 sm:p-1.5 text-left transition-colors hover:border-crimson/50 focus-visible:border-crimson focus-visible:outline-crimson focus-visible:outline-2 focus-visible:outline-offset-2';

export function AuctionShelfItem({
  item,
  price,
  badge,
  artwork,
}: {
  item: SlotItem;
  price: number;
  badge?: string;
  artwork?: ReactNode;
}) {
  return (
    <span className="flex h-full min-w-0 items-center gap-1 @min-[11rem]:gap-2">
      <span className="bg-paper border-ink/15 @container relative block size-8 shrink-0 overflow-hidden border @min-[9rem]:size-11 @min-[11rem]:size-16">
        <ItemSlotFace item={item} artwork={artwork} hideName />
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
        <span className="flex w-full min-w-0 items-start justify-between gap-0.5">
          <span
            className={cn(
              'line-clamp-2 min-w-0 text-xs leading-snug font-semibold wrap-anywhere @min-[11rem]:text-sm',
              badge && '@min-[11rem]:pr-7',
              item.color,
            )}
          >
            {item.name}
          </span>
          {badge && (
            <span className="text-crimson shrink-0 text-[10px] leading-4 @min-[11rem]:absolute @min-[11rem]:top-0.5 @min-[11rem]:right-1 @min-[11rem]:leading-3">
              {badge}
            </span>
          )}
        </span>
        <span className="text-xs @min-[11rem]:text-sm">
          <span className="sr-only">单价</span>
          {price >= 1000000 && (
            <SpiritStones
              amount={price}
              mode="compact"
              className="font-semibold @min-[7rem]:hidden"
            />
          )}
          <SpiritStones
            amount={price}
            className={cn(
              'max-w-full flex-wrap gap-x-0.5 gap-y-0 font-semibold',
              price >= 1000000 && 'hidden @min-[7rem]:inline-flex',
            )}
          />
        </span>
      </span>
    </span>
  );
}
