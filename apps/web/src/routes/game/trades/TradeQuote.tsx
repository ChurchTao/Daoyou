import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { TRADE_ITEM_SLOTS, type TradeSide } from '@daoyou/contracts/trades';
import type { ReactNode } from 'react';
import { TradeBeastTile } from './TradeAssets';

type BagTab = 'items' | 'beasts';
function EmptySlot({
  kind,
  openBag,
}: {
  kind: BagTab;
  openBag?: (tab: BagTab) => void;
}) {
  const label = kind === 'items' ? '道具' : '灵兽';
  return (
    <div
      className="trade-empty text-ink-secondary grid place-items-center text-xs"
      aria-label={'空' + label + '格'}
    >
      {openBag && (
        <button
          type="button"
          className="trade-add h-full w-full md:hidden"
          aria-label={'选择' + label}
          onClick={() => openBag(kind)}
        >
          <span aria-hidden>＋</span>选{label}
        </button>
      )}
      <span className={openBag ? 'hidden md:inline' : ''}>{label}</span>
    </div>
  );
}
export function TradeQuote({
  side,
  title,
  final,
  editMoney,
  unlock,
  openBag,
  editQuantity,
  remove,
  changes,
}: {
  side: TradeSide;
  title: string;
  final: boolean;
  editMoney?: ReactNode;
  unlock?: ReactNode;
  openBag?: (tab: BagTab) => void;
  editQuantity?: (id: string) => void;
  remove?: (kind: 'items' | 'beasts', id: string) => void;
  changes?: { ids: Set<string>; previousStones?: number };
}) {
  const itemTile = (item: TradeSide['items'][number]) => (
    <ItemSlot
      key={item.id}
      item={item}
      className={
        'w-full ' + (changes?.ids.has(item.id) ? 'border-crimson' : '')
      }
    >
      {(close) =>
        remove && (
          <div className="flex gap-2">
            {editQuantity && (
              <Button
                onClick={() => {
                  close();
                  editQuantity(item.id);
                }}
              >
                修改数量
              </Button>
            )}
            <Button
              onClick={() => {
                close();
                remove('items', item.id);
              }}
            >
              移出报价
            </Button>
          </div>
        )
      }
    </ItemSlot>
  );
  const beastTile = (beast: TradeSide['beasts'][number]) => (
    <div
      key={beast.id}
      className={changes?.ids.has(beast.id) ? 'outline-crimson outline' : ''}
    >
      <TradeBeastTile
        beast={beast}
        remove={remove ? () => remove('beasts', beast.id) : undefined}
      />
    </div>
  );
  return (
    <section aria-label={title} className="trade-quote">
      <header className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        {!final && (
          <div className="flex items-center">
            <StatusLabel
              tone={side.confirmed ? 'good' : side.locked ? 'info' : 'neutral'}
            >
              {side.confirmed ? '已确认' : side.locked ? '已锁定' : '编辑中'}
            </StatusLabel>
            {unlock}
          </div>
        )}
      </header>
      <div className="trade-money">
        <span>灵石</span>
        <SpiritStones
          amount={side.offer.stones}
          className={
            'text-lg font-semibold' +
            (changes?.previousStones !== undefined
              ? ' border-crimson border-b'
              : '')
          }
        />
        {editMoney}
        <small className="text-ink-secondary ml-auto">
          道具 {side.items.length}/{TRADE_ITEM_SLOTS}
        </small>
      </div>
      <div className="trade-grid">
        {Array.from({ length: TRADE_ITEM_SLOTS }, (_, i) =>
          side.items[i] ? (
            itemTile(side.items[i])
          ) : (
            <EmptySlot
              key={'empty-' + i}
              kind="items"
              openBag={i === side.items.length ? openBag : undefined}
            />
          ),
        )}
        {side.beasts[0] ? (
          beastTile(side.beasts[0])
        ) : (
          <EmptySlot kind="beasts" openBag={openBag} />
        )}
      </div>
      {(side.items.length > TRADE_ITEM_SLOTS || side.beasts.length > 1) && (
        <Disclosure className="mt-2">
          <DisclosureSummary>旧报价中的其他资产</DisclosureSummary>
          <div className="trade-grid">
            {side.items.slice(TRADE_ITEM_SLOTS).map(itemTile)}
            {side.beasts.slice(1).map(beastTile)}
          </div>
        </Disclosure>
      )}
    </section>
  );
}
