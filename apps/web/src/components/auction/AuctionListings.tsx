import { Dialog } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { BeastPortrait } from '@app/components/feature/beasts/BeastPortrait';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';

import type { AuctionListingView } from '@daoyou/contracts/auction';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { useState, type ReactNode } from 'react';
import {
  AuctionShelfGrid,
  AuctionShelfItem,
  auctionShelfButtonClass,
} from './AuctionShelfItem';

type Actions = (listing: AuctionListingView, close: () => void) => ReactNode;

function BeastListing({
  listing,
  actions,
}: {
  listing: Extract<AuctionListingView, { itemType: 'beast' }>;
  actions: Actions;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const beast = listing.beast;
  const species = BEAST_SPECIES.find((entry) => entry.id === beast.speciesId);
  const icon = species?.icon ?? '🐾';
  return (
    <>
      <button
        type="button"
        className={auctionShelfButtonClass}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`查看灵兽${beast.name}，${species?.name ?? '灵兽'}，${beast.level}级，单价${listing.price}灵石`}
      >
        <AuctionShelfItem
          item={{
            name: beast.name,
            icon,
            color: 'text-ink',
            quantity: 1,
          }}
          artwork={
            <BeastPortrait
              value={icon}
              isMutant={beast.isMutant}
              className="absolute top-1/2 left-1/2 -translate-1/2 text-[94cqw]"
            />
          }
          price={listing.price}
          badge={
            beast.isMutant ? { text: '变异', tone: 'rare' as const } : undefined
          }
        />
      </button>
      {open && (
        <Dialog.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <Dialog.Surface
            title="灵兽详情"
            footer={<Button onClick={close}>关闭</Button>}
          >
            <BeastTradeDetails beast={listing.beast} />
            <div className="border-ink/15 mt-4 border-t pt-4">
              {actions(listing, close)}
            </div>
          </Dialog.Surface>
        </Dialog.Root>
      )}
    </>
  );
}

/** Market and personal listings share rendering and differ only in allowed actions. */
export function AuctionListings({
  listings,
  ownerId,
  actions,
}: {
  listings: AuctionListingView[];
  ownerId?: string;
  actions: Actions;
}) {
  return (
    <AuctionShelfGrid>
      {listings.map((listing) =>
        listing.itemType === 'beast' ? (
          <BeastListing key={listing.id} listing={listing} actions={actions} />
        ) : (
          <ItemSlot
            key={listing.id}
            className={auctionShelfButtonClass}
            item={{ ...listing.item, quantity: listing.remainingQuantity }}
            quantityLabel="库存"
            customTrigger={{
              label: `查看${listing.itemName}，库存${listing.remainingQuantity}件，单价${listing.price}灵石`,
              render: (item) => (
                <AuctionShelfItem
                  item={item}
                  price={listing.price}
                  badge={
                    listing.visibility === 'private'
                      ? { text: '专属', tone: 'info' as const }
                      : listing.sellerId === ownerId
                        ? { text: '我', tone: 'info' as const }
                        : undefined
                  }
                />
              ),
            }}
          >
            {(close) => actions(listing, close)}
          </ItemSlot>
        ),
      )}
    </AuctionShelfGrid>
  );
}
