import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Pagination } from '@app/components/design-system/pagination';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { RangeSlider } from '@app/components/design-system/slider';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import type { MaterialType } from '@app/components/feature/items/inventoryFilterModel';
import { GameSceneFrame } from '@app/components/game-shell/GameSceneFrame';
import { apiFetch } from '@app/lib/api/fetch';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { inventoryBagResource, useInventoryBag } from '@app/lib/resources/bag';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import { usePlayerSession } from '@app/lib/resources/player';
import { resourceStore } from '@app/lib/resources/store';
import {
  QUALITY_ORDER,
  QUALITY_VALUES,
  type Quality,
} from '@daoyou/constants/qualities';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type {
  RecycleQuote,
  RecycleResult,
  RecycleSelection,
} from '@daoyou/contracts/recycle';
import { findItemDefinition } from '@daoyou/game-content/items';
import {
  ConsumableFactsSchema,
  INVENTORY_MATERIAL_TYPES,
  MATERIAL_TYPE_NAMES,
  SeedFactsSchema,
  materialFactsOf,
} from '@daoyou/game-domain/inventory';
import { recycleBlockingReason } from '@daoyou/game-rules/inventory/recycle';
import { useEffect, useRef, useState } from 'react';

type Item = InventoryView['items'][number];
type RecycleCategory =
  | 'all'
  | 'material'
  | 'seed'
  | 'equipment'
  | 'blueprint'
  | 'manual_jade'
  | 'pill'
  | 'fruit';
const categories: { value: RecycleCategory; label: string }[] = [
  { value: 'all', label: '全部可回收' },
  { value: 'material', label: '材料' },
  { value: 'seed', label: '灵种' },
  { value: 'equipment', label: '道装' },
  { value: 'blueprint', label: '道装图纸' },
  { value: 'manual_jade', label: '功法玉简' },
  { value: 'pill', label: '丹药' },
  { value: 'fruit', label: '灵果' },
];
function itemCategory(item: Item): RecycleCategory | undefined {
  const kind = findItemDefinition(item.definitionId)?.kind;
  if (kind === 'consumable') {
    const facts = ConsumableFactsSchema.safeParse(item.instanceData);
    return facts.success
      ? facts.data.spec.kind === 'pill'
        ? 'pill'
        : facts.data.spec.kind === 'spirit_fruit'
          ? 'fruit'
          : undefined
      : undefined;
  }
  return categories.some((entry) => entry.value === kind)
    ? (kind as RecycleCategory)
    : undefined;
}
function itemQuality(item: Item): Quality | undefined {
  if (item.definitionId === 'material.v1')
    return materialFactsOf(item.instanceData).rank;
  if (item.definitionId === 'seed.v1')
    return SeedFactsSchema.parse(item.instanceData).seedSpec.plant.quality;
  if (item.definitionId === 'consumable.v1')
    return ConsumableFactsSchema.parse(item.instanceData).quality;
  return undefined;
}
async function readStorage(
  page: number,
  category: RecycleCategory,
  minQuality: number,
  maxQuality: number,
  materialType: MaterialType | undefined,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    location: 'storage',
    page: String(page),
    recycleCategory: category,
  });
  if (minQuality > 0)
    query.set('recycleMinQuality', QUALITY_VALUES[minQuality]);
  if (maxQuality < QUALITY_VALUES.length - 1)
    query.set('recycleMaxQuality', QUALITY_VALUES[maxQuality]);
  if (category === 'material' && materialType)
    query.set('materialType', materialType);
  return readJson<InventoryView>(`/api/combat-v6/inventory?${query}`, {
    signal,
  });
}
async function readJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(url, init);
  const body = await response.json();
  if (!response.ok || !body.success)
    throw new Error(body.error ?? '暂时无法读取，请稍后再试。');
  return body.data as T;
}
function QuantityChoice({
  item,
  selected,
  disabled,
  choose,
}: {
  item: Item;
  selected?: RecycleSelection;
  disabled: boolean;
  choose(quantity: number): void;
}) {
  const [quantity, setQuantity] = useState(String(selected?.quantity ?? 1));
  const amount = Number(quantity);
  const valid =
    Number.isInteger(amount) && amount >= 1 && amount <= item.quantity;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !disabled) choose(amount);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span>出售份数</span>
        <QuantityInput
          label={`${item.name}出售份数`}
          value={quantity}
          onValueChange={setQuantity}
          max={item.quantity}
          disabled={disabled}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={disabled || !valid}>
          {selected ? '更新份数' : '加入报价'}
        </Button>
        {selected ? (
          <Button disabled={disabled} onClick={() => choose(0)}>
            不卖这件
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export default function MarketRecyclePage() {
  const owner = usePlayerSession().data?.activeCultivator?.id;
  const bagQuery = useInventoryBag();
  const view = bagQuery.data;
  const [storageRefresh, setStorageRefresh] = useState(0);
  const [location, setLocation] = useState<'bag' | 'storage'>('bag');
  const [storagePage, setStoragePage] = useState(0);
  const [storageSnapshot, setStorageSnapshot] = useState<{
    key: string;
    items: Item[];
    total: number;
    error?: string;
  }>();
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterCategory, setFilterCategory] = useState<RecycleCategory>('all');
  const [minQuality, setMinQuality] = useState(0);
  const [maxQuality, setMaxQuality] = useState(QUALITY_VALUES.length - 1);
  const [materialType, setMaterialType] = useState<MaterialType>();
  const [draftCategory, setDraftCategory] = useState<RecycleCategory>('all');
  const [draftMinQuality, setDraftMinQuality] = useState(0);
  const [draftMaxQuality, setDraftMaxQuality] = useState(
    QUALITY_VALUES.length - 1,
  );
  const [draftMaterialType, setDraftMaterialType] = useState<MaterialType>();
  const storageKey = `${owner ?? ''}:${storageRefresh}:${storagePage}:${filterCategory}:${minQuality}:${maxQuality}:${materialType ?? ''}`;
  const storageLoading = !!owner && storageSnapshot?.key !== storageKey;
  const storageItems =
    storageSnapshot?.key === storageKey ? storageSnapshot.items : [];
  const storageError =
    storageSnapshot?.key === storageKey ? (storageSnapshot.error ?? '') : '';
  const [onePerStack, setOnePerStack] = useState(false);
  const [selection, setSelection] = useState<RecycleSelection[]>([]);
  const [quote, setQuote] = useState<{ key: string; value: RecycleQuote }>();
  const [message, setMessage] = useState(
    '把要出手的材料、灵种、道装、图纸、功法玉简、丹药和灵果挑出来，我给你报个实价。',
  );
  const [receipts, setReceipts] = useState<
    { quantity: number; total: number }[]
  >([]);
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const readError = bagQuery.error;
  const [quoteError, setQuoteError] = useState('');
  const [quoteExpanded, setQuoteExpanded] = useState(
    () => window.matchMedia('(min-width: 1024px)').matches,
  );
  const busy = useRef(false);
  const quoteReader = useRef<AbortController | null>(null);
  const storageReader = useRef<AbortController | null>(null);
  const storageTotal =
    storageSnapshot?.key === storageKey ? storageSnapshot.total : 0;
  const storagePages = Math.max(1, Math.ceil(storageTotal / 40));
  const visibleItems = location === 'bag' ? (view?.items ?? []) : storageItems;
  const qualityLimited =
    minQuality > 0 || maxQuality < QUALITY_VALUES.length - 1;
  const filteredItems = visibleItems.filter((item) => {
    if (recycleBlockingReason(item)) return false;
    if (filterCategory !== 'all' && itemCategory(item) !== filterCategory)
      return false;
    if (
      filterCategory === 'material' &&
      materialType &&
      materialFactsOf(item.instanceData).type !== materialType
    )
      return false;
    if (qualityLimited) {
      const quality = itemQuality(item);
      if (
        !quality ||
        QUALITY_ORDER[quality] < minQuality ||
        QUALITY_ORDER[quality] > maxQuality
      )
        return false;
    }
    return true;
  });
  const selectionKey = JSON.stringify({ owner, selection });
  const selectionCurrent = selection.every((ref) =>
    visibleItems.some(
      (item) =>
        item.id === ref.id &&
        item.revision === ref.revision &&
        item.quantity >= ref.quantity,
    ),
  );
  const currentQuote =
    quote?.key === selectionKey && selectionCurrent ? quote.value : undefined;
  const frozen =
    pending ||
    (location === 'bag'
      ? !view || bagQuery.isRefreshing || !!readError
      : storageLoading || !!storageError);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    storageReader.current = controller;
    void readStorage(
      storagePage,
      filterCategory,
      minQuality,
      maxQuality,
      materialType,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          setStorageSnapshot({
            key: storageKey,
            items: result.items,
            total: result.total,
          });
          if (result.page !== storagePage) setStoragePage(result.page);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setStorageSnapshot({
            key: storageKey,
            items: [],
            total: 0,
            error: error instanceof Error ? error.message : '储藏室读取失败。',
          });
      });
    return () => controller.abort();
  }, [
    owner,
    storageKey,
    storagePage,
    filterCategory,
    minQuality,
    maxQuality,
    materialType,
  ]);
  useEffect(() => {
    const controller = new AbortController();
    quoteReader.current = controller;
    const input = JSON.parse(selectionKey) as {
      owner?: string;
      selection: RecycleSelection[];
    };
    if (!input.owner || !input.selection.length)
      return () => controller.abort();
    const timer = setTimeout(() => {
      void readJson<RecycleQuote>('/api/market/recycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase: 'preview', items: input.selection }),
        signal: controller.signal,
      })
        .then((value) => {
          if (!controller.signal.aborted)
            setQuote({ key: selectionKey, value });
        })
        .catch((error) => {
          if (!controller.signal.aborted) setQuoteError(error.message);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selectionKey, refresh]);
  useEffect(() => {
    if (!currentQuote) return;
    const timer = setTimeout(
      () => {
        setQuote(undefined);
        setQuoteError('这份报价已过期，请重新询价。');
      },
      Math.max(0, currentQuote.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [currentQuote]);
  function choose(item: Item, quantity: number) {
    if (busy.current || frozen) return;
    const reason = recycleBlockingReason(item);
    if (reason) {
      setMessage(reason);
      return;
    }
    setQuote(undefined);
    setQuoteError('');
    setSelection((previous) => {
      const rest = previous.filter((entry) => entry.id !== item.id);
      return quantity
        ? [...rest, { id: item.id, revision: item.revision, quantity }].sort(
            (a, b) => a.id.localeCompare(b.id),
          )
        : rest;
    });
    setMessage(
      quantity ? '我看看这批货。份数无误，便可成交。' : '不急，挑好了再给我。',
    );
  }
  function changePage(page: number) {
    setStoragePage(page);
    setSelection([]);
    setQuote(undefined);
    setQuoteError('');
  }
  function changeLocation(next: 'bag' | 'storage') {
    if (next === location) return;
    setLocation(next);
    setSelection([]);
    setQuote(undefined);
    setQuoteError('');
  }
  function selectFiltered() {
    if (
      busy.current ||
      (location === 'bag'
        ? !view || bagQuery.isRefreshing || readError
        : storageLoading || storageError)
    )
      return;
    const selected = filteredItems;
    if (!selected.length) {
      setMessage('没有符合条件的可回收物品，请调整筛选条件。');
      return;
    }
    setSelection(
      selected
        .map((item) => ({
          id: item.id,
          revision: item.revision,
          quantity: onePerStack ? 1 : Math.min(item.quantity, 99),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
    setQuote(undefined);
    setQuoteError('');
    setMessage(`本页已选中 ${selected.length} 格，请核对报价后出售。`);
  }
  function reload() {
    if (busy.current) return;
    setQuote(undefined);
    setQuoteError('');
    setSelection([]);
    void bagQuery.reload();
    setStorageRefresh((value) => value + 1);
    setRefresh((value) => value + 1);
  }
  async function requote() {
    if (busy.current || !owner) return;
    busy.current = true;
    setPending(true);
    quoteReader.current?.abort();
    setQuote(undefined);
    setQuoteError('');
    try {
      const key = resourceStore.register(inventoryBagResource, undefined);
      if (!key) return;
      storageReader.current?.abort();
      const controller = new AbortController();
      storageReader.current = controller;
      const [, updatedStorage] = await Promise.all([
        resourceStore.reload(key),
        readStorage(
          storagePage,
          filterCategory,
          minQuality,
          maxQuality,
          materialType,
          controller.signal,
        ),
      ]);
      const snapshot = resourceStore.getSnapshot<InventoryView>(key);
      if (snapshot.error || !snapshot.data)
        throw new Error(snapshot.error ?? '物品栏读取失败');
      const updated = snapshot.data;
      setStorageSnapshot({
        key: storageKey,
        items: updatedStorage.items,
        total: updatedStorage.total,
      });
      const currentItems =
        location === 'bag' ? updated.items : updatedStorage.items;
      setSelection((previous) =>
        previous.flatMap((ref) => {
          const item = currentItems.find((row) => row.id === ref.id);
          return item && !recycleBlockingReason(item)
            ? [
                {
                  id: item.id,
                  revision: item.revision,
                  quantity: Math.min(ref.quantity, item.quantity),
                },
              ]
            : [];
        }),
      );
      setMessage('已按当前页重新点货，请核对数量与报价。');
      setRefresh((value) => value + 1);
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : '重新询价失败。');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function sell() {
    if (busy.current || !currentQuote) return;
    busy.current = true;
    setPending(true);
    quoteReader.current?.abort();
    try {
      const result = await consumeResourceMutation<RecycleResult>(
        await apiFetch('/api/market/recycle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phase: 'confirm', quoteId: currentQuote.id }),
        }),
      );
      setReceipts((previous) => [
        ...previous.slice(-4),
        { quantity: result.quantity, total: result.total },
      ]);
      setMessage('银货两清。还有要出手的，尽管拿来。');
      setSelection([]);
      setQuote(undefined);
      setQuoteError('');
      setStorageRefresh((value) => value + 1);
      setRefresh((value) => value + 1);
    } catch (error) {
      bagQuery.invalidate();
      setStorageRefresh((value) => value + 1);
      setQuoteError(
        error instanceof Error ? error.message : '成交未确认，请重试。',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <GameSceneFrame variant="workflow">
      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-5" aria-label="回收掌柜对话">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center text-3xl"
            >
              🧮
            </span>
            <div>
              <p className="text-ink-secondary mb-1 text-xs">掌柜</p>
              <p className="text-sm leading-relaxed" aria-live="polite">
                {message}
              </p>
            </div>
          </div>
          {selection.length ? (
            <div
              className="border-ink/15 space-y-4 border-t pt-4"
              aria-label="当前报价"
            >
              {currentQuote ? (
                <>
                  <Disclosure
                    open={quoteExpanded}
                    onToggle={(event) =>
                      setQuoteExpanded(event.currentTarget.open)
                    }
                    className="text-sm"
                  >
                    <DisclosureSummary>
                      报价明细 ·{' '}
                      <span className="font-mono">
                        {currentQuote.items.length}
                      </span>{' '}
                      项
                    </DisclosureSummary>
                    <VerticalScroll
                      label="回收清单"
                      className="mt-3"
                      viewportClassName="max-h-60"
                      contentClassName="pr-2"
                    >
                      <ul className="space-y-3">
                        {currentQuote.items.map((item) => (
                          <li key={item.id}>
                            <div className="flex items-start justify-between gap-3">
                              <span>
                                {item.name}{' '}
                                <span className="font-mono">
                                  ×{item.quantity}
                                </span>
                              </span>
                              <span className="shrink-0">
                                <SpiritStones amount={item.unitPrice} />
                                /份
                              </span>
                            </div>
                            {item.comment ? (
                              <Disclosure className="text-ink-secondary mt-1 text-xs">
                                <DisclosureSummary>掌柜评语</DisclosureSummary>
                                <p className="pt-1 leading-relaxed">
                                  {item.comment}
                                </p>
                              </Disclosure>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </VerticalScroll>
                  </Disclosure>
                  <p className="hidden justify-between text-sm lg:flex">
                    <span>合计</span>
                    <strong>
                      <SpiritStones amount={currentQuote.total} />
                    </strong>
                  </p>
                </>
              ) : !quoteError ? (
                <p role="status" className="text-ink-secondary text-sm">
                  掌柜正在估价……
                </p>
              ) : null}
              {quoteError ? (
                <ContentState kind="error">{quoteError}</ContentState>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {currentQuote ? (
                  <Button
                    className="hidden lg:inline-flex"
                    disabled={pending}
                    onClick={() => void sell()}
                  >
                    {pending ? '正在成交……' : '出售所选'}
                  </Button>
                ) : null}
                {quoteError ? (
                  <Button disabled={pending} onClick={() => void requote()}>
                    重新询价
                  </Button>
                ) : null}
                <Button
                  disabled={pending}
                  onClick={() => {
                    setSelection([]);
                    setQuote(undefined);
                    setQuoteError('');
                  }}
                >
                  清空选择
                </Button>
              </div>
            </div>
          ) : null}
          {receipts.length ? (
            <Disclosure className="text-ink-secondary text-xs">
              <DisclosureSummary>
                本次成交记录
              </DisclosureSummary>
              <VerticalScroll
                label="本次成交记录"
                className="mt-2"
                viewportClassName="max-h-28"
                contentClassName="space-y-2 pr-2"
              >
                {receipts.map((receipt, index) => (
                  <p key={index}>
                    收妥 {receipt.quantity} 份，付你{' '}
                    <SpiritStones amount={receipt.total} />。
                  </p>
                ))}
              </VerticalScroll>
            </Disclosure>
          ) : null}
        </section>
        <section className="min-w-0 space-y-3" aria-label="待售物品栏">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex gap-3 text-sm"
              role="group"
              aria-label="物品位置"
            >
              <Button
                variant={location === 'bag' ? 'primary' : 'default'}
                onClick={() => changeLocation('bag')}
              >
                储物袋
              </Button>
              <Button
                variant={location === 'storage' ? 'primary' : 'default'}
                onClick={() => changeLocation('storage')}
              >
                储藏室
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={pending}
                onClick={() => {
                  setDraftCategory(filterCategory);
                  setDraftMinQuality(minQuality);
                  setDraftMaxQuality(maxQuality);
                  setDraftMaterialType(materialType);
                  setFilterOpen(true);
                }}
              >
                筛选
              </Button>
              <Button
                disabled={frozen || !filteredItems.length}
                onClick={selectFiltered}
              >
                批量选本页
              </Button>
              <Button disabled={pending} onClick={reload}>
                刷新
              </Button>
            </div>
          </div>
          {location === 'bag' && readError ? (
            <ContentState kind="error">{readError}</ContentState>
          ) : null}
          {location === 'storage' && storageLoading ? (
            <p role="status" className="text-ink-secondary text-sm">
              正在读取储藏室……
            </p>
          ) : null}
          {location === 'storage' && storageError ? (
            <ContentState kind="error">{storageError}</ContentState>
          ) : null}
          <InventoryItems
            location={location}
            compact={
              location === 'bag' && (filterCategory !== 'all' || qualityLimited)
            }
            items={filteredItems}
            slotProps={(item) => {
              const chosen =
                item && selection.find((entry) => entry.id === item.id);
              return {
                disabled: frozen || !item,
                selected: Boolean(chosen),
                badge: chosen
                  ? { text: `售 ${chosen.quantity}`, tone: 'accent' as const }
                  : item && !recycleBlockingReason(item)
                    ? { text: '可选' }
                    : undefined,
                onQuickAction:
                  item && !recycleBlockingReason(item)
                    ? () => choose(item, chosen ? 0 : 1)
                    : undefined,
                children: item
                  ? (close) => {
                      const reason = recycleBlockingReason(item);
                      return reason ? (
                        <p className="text-ink-secondary text-sm">{reason}</p>
                      ) : (
                        <QuantityChoice
                          key={`${item.id}:${chosen?.quantity ?? 0}`}
                          item={item}
                          selected={chosen || undefined}
                          disabled={frozen}
                          choose={(quantity) => {
                            choose(item, quantity);
                            close();
                          }}
                        />
                      );
                    }
                  : undefined,
              };
            }}
          />
          {location === 'storage' && storagePages > 1 ? (
            <Pagination.Root>
              <Pagination.Previous
                disabled={storagePage === 0}
                onClick={() => changePage(storagePage - 1)}
              />
              <Pagination.Count>
                {storagePage + 1} / {storagePages}
              </Pagination.Count>
              <Pagination.Next
                disabled={storagePage + 1 >= storagePages}
                onClick={() => changePage(storagePage + 1)}
              />
            </Pagination.Root>
          ) : null}
          <p className="text-ink-secondary text-xs">
            点击物品询价，详情中可调整份数；批量选择仅选中当前页。
          </p>
        </section>
      </div>
      {selection.length ? (
        <div className="bg-paper border-ink/20 sticky bottom-[var(--game-bottom-offset)] z-20 mt-4 flex items-center justify-between gap-2 border-t py-3 lg:hidden">
          <span className="text-sm">
            {currentQuote ? (
              <>
                合计 <SpiritStones amount={currentQuote.total} />
              </>
            ) : (
              '等待重新报价'
            )}
          </span>
          <Button
            disabled={pending || !currentQuote}
            onClick={() => void sell()}
          >
            {pending ? '正在成交……' : '出售所选'}
          </Button>
        </div>
      ) : null}
      <Dialog.Root
        open={filterOpen}
        onOpenChange={(open) => {
          if (!open) (() => setFilterOpen(false))();
        }}
      >
        <Dialog.Surface
          footer={
            <DialogActions>
              <Dialog.Close render={<Button variant="secondary" />}>
                取消
              </Dialog.Close>
              <Button
                type="submit"
                form="recycle-filter"
                disabled={pending}
                variant="primary"
              >
                应用筛选
              </Button>
            </DialogActions>
          }
          title="筛选待售物品"
        >
          <form
            id="recycle-filter"
            className="space-y-4 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              setFilterCategory(draftCategory);
              setMinQuality(draftMinQuality);
              setMaxQuality(draftMaxQuality);
              setMaterialType(
                draftCategory === 'material' ? draftMaterialType : undefined,
              );
              setStoragePage(0);
              setSelection([]);
              setQuote(undefined);
              setQuoteError('');
              setFilterOpen(false);
            }}
          >
            <label className="block space-y-1">
              <span>种类</span>
              <SelectField
                value={draftCategory}
                onValueChange={(nextValue) => {
                  setDraftCategory(nextValue as RecycleCategory);
                }}
              >
                {categories.map((entry) => (
                  <SelectOption key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectOption>
                ))}
              </SelectField>
            </label>
            {draftCategory === 'material' ? (
              <label className="block space-y-1">
                <span>材料类型</span>
                <SelectField
                  value={draftMaterialType ?? ''}
                  onValueChange={(nextValue) =>
                    setDraftMaterialType(
                      (nextValue || undefined) as MaterialType | undefined,
                    )
                  }
                >
                  <SelectOption value="">全部材料</SelectOption>
                  {INVENTORY_MATERIAL_TYPES.map((type) => (
                    <SelectOption key={type} value={type}>
                      {MATERIAL_TYPE_NAMES[type]}
                    </SelectOption>
                  ))}
                </SelectField>
              </label>
            ) : null}
            <div className="space-y-2">
              <RangeSlider
                label="品质"
                options={QUALITY_VALUES}
                min={draftMinQuality}
                max={draftMaxQuality}
                onValueChange={(min, max) => {
                  setDraftMinQuality(min);
                  setDraftMaxQuality(max);
                }}
              />
              <p className="text-ink-secondary text-xs">
                缩小范围后，仅显示有品质的材料、灵种、丹药和灵果。
              </p>
            </div>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={onePerStack}
                onCheckedChange={(checked) => setOnePerStack(checked)}
              />
              批量选择时每格只出售 1 份
            </label>
          </form>
        </Dialog.Surface>
      </Dialog.Root>
    </GameSceneFrame>
  );
}
