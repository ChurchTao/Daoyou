import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { TextareaField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { BeastPickerPager } from '@app/components/feature/beasts/beastPicker';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { useBeastPicker } from '@app/components/feature/beasts/useBeastPicker';
import { InventoryHeader } from '@app/components/feature/items/InventoryHeader';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import { useInventoryBag } from '@app/lib/resources/bag';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { WorldChatCreateMessageRequest } from '@daoyou/contracts/world-chat';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { useRef, useState } from 'react';

type ShowcaseSelection = Extract<
  WorldChatCreateMessageRequest,
  { messageType: 'item_showcase' | 'beast_showcase' }
>;

export function ChatShowcaseDialog({
  channelName,
  posting,
  send,
  onClose,
}: {
  channelName: string;
  posting: boolean;
  send(input: ShowcaseSelection): Promise<boolean>;
  onClose(): void;
}) {
  const bagQuery = useInventoryBag();
  const bag = bagQuery.data;
  const bagUnavailable = !bag || bagQuery.isRefreshing || !!bagQuery.error;
  const [selectedRef, setSelected] = useState<InventoryView['items'][number]>();
  const [selectedBeast, setSelectedBeast] = useState<SummonedBeast>();
  const [source, setSource] = useState<'items' | 'beasts'>('items');
  const beastPicker = useBeastPicker({ active: source === 'beasts' });
  const selected = [...(bag?.items ?? []), ...(bag?.equippedItems ?? [])].find(
    (item) =>
      item.id === selectedRef?.id && item.revision === selectedRef.revision,
  );
  const [text, setText] = useState('');
  const error = bagQuery.error;
  const loading = bagQuery.loading;
  const [bagOpen, setBagOpen] = useState(false);
  const pending = useRef(false);
  const refresh = () => {
    setSelected(undefined);
    return bagQuery.reload();
  };
  const busy = posting || bagUnavailable;
  function choose(item: InventoryView['items'][number]) {
    if (busy || pending.current) return;
    setSelected(item);
    setBagOpen(false);
  }
  async function submit() {
    if (
      (!selected && !selectedBeast) ||
      posting ||
      pending.current ||
      (source === 'items' && busy)
    )
      return;
    pending.current = true;
    try {
      const sent = selectedBeast
        ? await send({
            messageType: 'beast_showcase',
            beastId: selectedBeast.id,
            revision: selectedBeast.revision,
            textContent: text.trim() || undefined,
          })
        : await send({
            messageType: 'item_showcase',
            itemId: selected!.id,
            revision: selected!.revision,
            textContent: text.trim() || undefined,
          });
      if (sent) onClose();
    } finally {
      pending.current = false;
    }
  }
  const renderInventory = (inDrawer = false) => (
    <div className="space-y-3">
      <InventoryHeader
        inDrawer={inDrawer}
        capacity={<> {bag?.used ?? '—'} / 40</>}
        actions={
          <Button
            disabled={posting || bagQuery.isRefreshing}
            onClick={() => void refresh()}
          >
            刷新选物
          </Button>
        }
      />
      <InventoryItems
        items={bag?.items ?? []}
        slotProps={(item) => ({
          disabled: !item || busy,
          selected: !!item && selected?.id === item.id,
          onQuickAction: item ? () => choose(item) : undefined,
          children: item
            ? (close) => (
                <Button
                  disabled={busy}
                  onClick={() => {
                    close();
                    choose(item);
                  }}
                >
                  选择展示
                </Button>
              )
            : undefined,
        })}
      />
      {bag?.equippedItems.length ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">已穿戴装备</p>
          <div className="grid grid-cols-5 gap-1.5">
            {bag.equippedItems.map((item) => (
              <ItemSlot
                key={item.id}
                item={item}
                disabled={busy}
                selected={selected?.id === item.id}
                onQuickAction={() => choose(item)}
              >
                {(close) => (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      close();
                      choose(item);
                    }}
                  >
                    选择展示
                  </Button>
                )}
              </ItemSlot>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
  return (
    <Dialog.Root
      busy={posting}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (posting || pending.current) return;
            if (bagOpen) setBagOpen(false);
            else onClose();
          })();
      }}
    >
      <Dialog.Surface
        footer={
          <DialogActions>
            <Button variant="secondary" disabled={posting} onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={posting}
              disabled={
                posting ||
                (source === 'items' ? busy || !selected : !selectedBeast)
              }
              onClick={() => void submit()}
            >
              发送展示
            </Button>
          </DialogActions>
        }
        title={`展示给 ${channelName}`}
        size="full"
      >
        <div className="grid min-w-0 gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-4 lg:sticky lg:top-0 lg:self-start">
            {loading ? <p className="text-sm">正在读取背包…</p> : null}
            {error ? <Notice tone="warning">{error}</Notice> : null}
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  setSource('items');
                  setSelectedBeast(undefined);
                }}
              >
                背包道具
              </Button>
              <Button
                onClick={() => {
                  setSource('beasts');
                  setSelected(undefined);
                }}
              >
                灵兽
              </Button>
            </div>
            {source === 'items' && (
              <div className="lg:hidden">
                <Button disabled={posting} onClick={() => setBagOpen(true)}>
                  选择随身物品
                </Button>
              </div>
            )}
            <div className="flex items-center gap-3">
              <div className="w-20 shrink-0">
                {source === 'items' ? (
                  <ItemSlot
                    item={selected}
                    emptyLabel="待展示"
                    className="w-full"
                  />
                ) : selectedBeast ? (
                  <BeastIcon
                    speciesId={selectedBeast.speciesId}
                    isMutant={selectedBeast.isMutant}
                    className="text-5xl"
                  />
                ) : null}
              </div>
              <p className="text-sm">
                {selectedBeast?.name ??
                  selected?.name ??
                  (source === 'items' ? '选择一件道具' : '选择一只灵兽')}
              </p>
            </div>
            {source === 'beasts' && selectedBeast ? (
              <VerticalScroll
                label="灵兽详情"
                viewportClassName="max-h-64"
                contentClassName="pr-2"
              >
                <BeastTradeDetails beast={selectedBeast} tradeNotice={false} />
              </VerticalScroll>
            ) : null}
            <TextareaField
              label="附言（可选）"
              value={text}

              rows={3}
              disabled={posting}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setText(Array.from(value).slice(0, 100).join(''));
              }}
              hint={`${Array.from(text).length}/100`}
            />
            <p className="text-ink-secondary text-sm">
              道友看到的是发送时的状态。
            </p>
          </div>
          <section className="min-w-0" aria-label="选择展示物品">
            {source === 'items' ? (
              <div className="hidden lg:block">{renderInventory()}</div>
            ) : (
              <VerticalScroll
                label="可展示灵兽"
                viewportClassName="max-h-[65vh]"
                contentClassName="space-y-2 pr-2"
              >
                {beastPicker.error ? (
                  <ContentState kind="error">{beastPicker.error}</ContentState>
                ) : null}
                {!beastPicker.data && beastPicker.loading ? (
                  <p className="text-ink-secondary text-sm">正在读取灵兽……</p>
                ) : null}
                {beastPicker.data?.beasts.map((beast) => (
                  <button
                    key={beast.id}
                    type="button"
                    className={`hover:border-ink/50 w-full border p-2 text-left ${selectedBeast?.id === beast.id ? 'border-teal' : 'border-ink/20'}`}
                    onClick={() => setSelectedBeast(beast)}
                  >
                    <span className="font-semibold">{beast.name}</span> ·{' '}
                    {beast.skills.length}技能{beast.isMutant ? ' · 变异' : ''}
                  </button>
                ))}
                {beastPicker.data && !beastPicker.data.total ? (
                  <ContentState kind="empty">尚未拥有灵兽</ContentState>
                ) : null}
                {beastPicker.data ? (
                  <BeastPickerPager
                    page={beastPicker.data.page}
                    total={beastPicker.data.total}
                    loading={beastPicker.loading}
                    onPage={beastPicker.setPage}
                  />
                ) : null}
              </VerticalScroll>
            )}
          </section>
        </div>
        <Drawer.Root
          open={bagOpen}
          onOpenChange={(open) => {
            if (!open) (() => setBagOpen(false))();
          }}
        >
          <Drawer.Surface layout="workspace" title="随身物品" size="sm">
            {renderInventory(true)}
          </Drawer.Surface>
        </Drawer.Root>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
