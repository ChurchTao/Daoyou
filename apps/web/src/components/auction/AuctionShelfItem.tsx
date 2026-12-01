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
    <InventoryGrid className="grid-cols-2 items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {children}
    </InventoryGrid>
  );
}

export const auctionShelfButtonClass =
  '@container w-full min-w-0 aspect-auto cursor-pointer rounded-sm border border-wood/25 bg-paper-2 p-1.5 text-left transition-colors hover:border-crimson/50 focus-visible:border-crimson focus-visible:outline-crimson focus-visible:outline-2 focus-visible:outline-offset-2';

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
    <span className="flex h-full min-w-0 flex-col items-center justify-start gap-1.5 @min-[11rem]:flex-row @min-[11rem]:gap-2">
      <span className="bg-paper border-ink/15 @container relative block aspect-square w-full max-w-20 shrink-0 overflow-hidden border @min-[11rem]:size-16">
        <ItemSlotFace item={item} badge={badge} artwork={artwork} hideName />
      </span>
      <span className="flex max-w-full min-w-0 flex-col items-center gap-1 text-center @min-[11rem]:items-start @min-[11rem]:text-left">
        <span
          className={cn(
            'line-clamp-2 text-sm leading-snug font-semibold wrap-anywhere',
            item.color,
          )}
        >
          {item.name}
        </span>
        <span className="text-xs @min-[11rem]:text-sm">
          <span className="sr-only">单价</span>
          <SpiritStones
            amount={price}
            className="max-w-full flex-wrap justify-center gap-y-0 font-semibold"
          />
        </span>
      </span>
    </span>
  );
}
