import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Pagination } from '@app/components/design-system/pagination';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { useBeastPicker } from '@app/components/feature/beasts/useBeastPicker';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import {
  InventoryGrid,
  ItemSlotFace,
  PreviewSlot,
} from '@app/components/feature/items/ItemSlot';
import { useInventoryBag } from '@app/lib/resources/bag';
import type { InventoryView } from '@daoyou/contracts/inventory';
import {
  TRADE_BEAST_SLOTS,
  TRADE_ITEM_SLOTS,
  type TradeOffer,
} from '@daoyou/contracts/trades';
import type { BeastTradePreview } from '@daoyou/game-domain/beasts';
import {
  tradeBeastBlockReason,
  tradeItemBlockReason,
} from '@daoyou/game-rules/inventory';

export type BagItem = InventoryView['items'][number];

export function TradeBeastTile({
  beast,
  selected,
  reason,
  add,
  remove,
}: {
  beast: BeastTradePreview;
  selected?: boolean;
  reason?: string | null;
  add?: () => void;
  remove?: () => void;
}) {
  return (
    <PreviewSlot
      className="w-full"
      item={{ name: beast.name, quantity: 1, color: 'text-ink', icon: '🐾' }}
      selected={selected}
      quickOnTouch={!!add}
      onQuickAction={add}
      customTrigger={{
        label: beast.name,
        render: (item) => (
          <ItemSlotFace
            item={item}
            artwork={
              <BeastIcon
                speciesId={beast.speciesId}
                isMutant={beast.isMutant}
              />
            }
            slotMark={beast.level + '级'}
            badge={
              selected ? { text: '已选', tone: 'accent' as const } : undefined
            }
          />
        ),
      }}
      renderPreview={(close) => (
        <>
          <BeastTradeDetails beast={beast} />
          {reason && <p>{reason}</p>}
          {add && (
            <Button
              onClick={() => {
                close();
                add();
              }}
            >
              放入报价
            </Button>
          )}
          {remove && (
            <Button
              onClick={() => {
                close();
                remove();
              }}
            >
              移出报价
            </Button>
          )}
        </>
      )}
    />
  );
}

export function TradeAssets({
  bag,
  tab,
  setTab,
  offer,
  editable,
  drawer,
  error,
  busy,
  closeDrawer,
  selectItem,
  update,
}: {
  tab: string;
  setTab: (value: string) => void;
  bag: ReturnType<typeof useInventoryBag>;
  offer: TradeOffer;
  editable: boolean;
  drawer: boolean;
  error?: string | null;
  busy: boolean;
  closeDrawer: () => void;
  selectItem: (item: BagItem) => void;
  update: (offer: TradeOffer) => Promise<boolean>;
}) {
  const picker = useBeastPicker({ active: tab === 'beasts', location: 'bag' });
  const source = tab === 'items' ? bag : picker;
  const assets = (
    <>
      {source.error && (
        <ContentState
          kind="error"
          action={<Button onClick={() => void source.reload()}>重试</Button>}
        >
          {source.error}
        </ContentState>
      )}
      {source.loading && !source.data && <p>读取中……</p>}
      <div className="my-3">
        {tab === 'items' ? (
          bag.data && (
            <InventoryItems
              className="w-full grid-cols-5 gap-1.5 sm:grid-cols-5 md:grid-cols-4 md:@min-[23rem]:grid-cols-5"
              items={bag.data.items.filter((item) => !item.isLocked)}
              slotProps={(item) => {
                if (!item) return {};
                const selected = offer.items.find((i) => i.id === item.id);
                const reason =
                  tradeItemBlockReason(item) ||
                  (!selected && offer.items.length >= TRADE_ITEM_SLOTS
                    ? '道具三格已满，请先移出一格'
                    : null);
                const choose =
                  editable && !reason && (!selected || item.quantity > 1)
                    ? () => selectItem(item)
                    : undefined;
                return {
                  selected: !!selected,
                  badge: selected
                    ? {
                        text: '已选 ' + selected.quantity,
                        tone: 'accent' as const,
                      }
                    : undefined,
                  quickOnTouch: !!choose,
                  onQuickAction: choose,
                  children: (close) =>
                    reason ? (
                      <p>{reason}</p>
                    ) : choose ? (
                      <Button
                        onClick={() => {
                          close();
                          choose();
                        }}
                      >
                        {selected ? '修改数量' : '放入报价'}
                      </Button>
                    ) : null,
                };
              }}
            />
          )
        ) : (
          <InventoryGrid className="grid-cols-4 gap-1.5 sm:grid-cols-4">
            {picker.data?.beasts.map((beast) => {
              const selected = offer.beasts.some((b) => b.id === beast.id);
              const reason =
                tradeBeastBlockReason(beast, picker.data!.lineup) ||
                (!selected && offer.beasts.length >= TRADE_BEAST_SLOTS
                  ? '灵兽格已满，请先移出报价中的灵兽'
                  : null);
              return (
                <TradeBeastTile
                  key={beast.id}
                  beast={beast}
                  reason={reason}
                  selected={selected}
                  add={
                    editable && !reason && !selected
                      ? () =>
                          void update({
                            ...offer,
                            beasts: [
                              { id: beast.id, revision: beast.revision },
                            ],
                          })
                      : undefined
                  }
                />
              );
            })}
          </InventoryGrid>
        )}
      </div>
      {tab === 'items' && bag.data?.items.length === 0 && (
        <ContentState kind="empty">储物袋为空</ContentState>
      )}
      {tab === 'beasts' && picker.data?.total === 0 && (
        <ContentState kind="empty">灵兽袋为空</ContentState>
      )}
    </>
  );
  const renderContent = (inDrawer: boolean) => (
    <Tabs.Root className="contents" value={tab} onValueChange={setTab}>
      <TabStrip
        label="交易资产"
        options={[
          { value: 'items', label: '储物袋' },
          { value: 'beasts', label: '灵兽袋' },
        ]}
      />
      <Tabs.Panel
        value={tab}
        className={inDrawer ? undefined : 'flex min-h-0 flex-1 flex-col'}
      >
        {inDrawer ? (
          assets
        ) : (
          <VerticalScroll
            key={tab}
            label={tab === 'items' ? '储物袋物品' : '袋中灵兽'}
            className="min-h-0 flex-1"
            viewportClassName="h-full"
            contentClassName="py-0.5 pr-3 pl-0.5"
          >
            {assets}
          </VerticalScroll>
        )}

        {tab === 'beasts' &&
          picker.data &&
          picker.data.total > picker.data.pageSize && (
            <Pagination.Root>
              <Pagination.Previous
                disabled={picker.page <= 1}
                onClick={() => picker.setPage(picker.page - 1)}
              />
              <Pagination.Next
                disabled={
                  picker.page * picker.data.pageSize >= picker.data.total
                }
                onClick={() => picker.setPage(picker.page + 1)}
              />
            </Pagination.Root>
          )}
      </Tabs.Panel>
    </Tabs.Root>
  );
  return (
    <>
      <aside aria-label="我的资产" className="trade-bag hidden md:flex">
        {renderContent(false)}
      </aside>
      <Drawer.Root
        busy={busy}
        open={drawer}
        onOpenChange={(open) => {
          if (!open) closeDrawer();
        }}
      >
        <Drawer.Surface
          layout="workspace"
          title="选择交易资产"
          size="lg"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm" aria-live="polite">
                物品{' '}
                <span className="font-mono">
                  {offer.items.length}/{TRADE_ITEM_SLOTS}
                </span>{' '}
                · 灵兽{' '}
                <span className="font-mono">
                  {offer.beasts.length}/{TRADE_BEAST_SLOTS}
                </span>
              </span>
              <Button variant="primary" disabled={busy} onClick={closeDrawer}>
                返回报价
              </Button>
            </div>
          }
        >
          {error && (
            <p role="alert" className="text-crimson">
              {error}
            </p>
          )}
          {renderContent(true)}
        </Drawer.Surface>
      </Drawer.Root>
    </>
  );
}
