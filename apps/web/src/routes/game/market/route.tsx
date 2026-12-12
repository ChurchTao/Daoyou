import { StatusLabel } from '@app/components/design-system/badge';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Drawer } from '@app/components/design-system/drawer';
import { OptionStrip } from '@app/components/design-system/tabs';
import { InventoryHeader } from '@app/components/feature/items/InventoryHeader';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import {
  InventoryGrid,
  ItemSlot,
} from '@app/components/feature/items/ItemSlot';
import { GameSceneFrame } from '@app/components/game-shell';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
import type { ReactNode } from 'react';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { useInventoryBag } from '@app/lib/resources/bag';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import {
  useCultivatorCurrency,
  usePlayerSession,
} from '@app/lib/resources/player';
import type {
  MarketBuyInput,
  MarketPurchaseResult,
} from '@daoyou/contracts/market';
import type {
  MarketAccessState,
  MarketListing,
} from '@daoyou/game-domain/market';
import {
  getMarketNodeSwitchOptions,
  resolveMarketSwitchLayer,
} from '@daoyou/game-rules/world/market';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';

const nodes = getMarketNodeSwitchOptions();
const regions = [...new Set(nodes.map((node) => node.region))];
const layers = [
  { label: '凡市', value: 'common' },
  { label: '珍宝阁', value: 'treasure' },
  { label: '天宝殿', value: 'heaven' },
] as const;
type Snapshot = {
  listings: MarketListing[];
  nextRefresh: number;
  access: MarketAccessState;
  marketFlavor: { title: string; description: string } | null;
};
async function read<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await apiFetch(url, { signal });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? '暂时无法读取');
  return (body.data ?? body) as T;
}
export default function MarketPage() {
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const nodeId = params.get('nodeId') || 'TN_YUE_01';
  const layer = layers.some((item) => item.value === params.get('layer'))
    ? (params.get('layer') as MarketBuyInput['layer'])
    : 'common';
  const owner = usePlayerSession().data?.activeCultivator?.id;
  const currency = useCultivatorCurrency().data?.spiritStones;
  // Changing owner or shelf unmounts the workspace, including stale selections and responses.
  return (
    <MarketWorkspace
      key={`${owner}:${nodeId}:${layer}`}
      owner={owner}
      nodeId={nodeId}
      layer={layer}
      currency={currency}
      onNavigate={(node, nextLayer) =>
        setParams({ nodeId: node, layer: nextLayer }, { state })
      }
    />
  );
}

function MarketWorkspace({
  owner,
  nodeId,
  layer,
  currency,
  onNavigate,
}: {
  owner?: string;
  nodeId: string;
  layer: MarketBuyInput['layer'];
  currency?: number;
  onNavigate(node: string, layer: string): void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const bagQuery = useInventoryBag(!!owner);
  const bag = bagQuery.data;
  const [selected, setSelected] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [shelfError, setShelfError] = useState('');
  const bagError = bagQuery.error;
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [dialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const [now, setNow] = useState(Date.now);
  const busy = useRef(false);
  const attempt = useRef<{ key: string; input: MarketBuyInput } | null>(null);
  const currentNode = nodes.find((node) => node.id === nodeId);
  const listings = snapshot?.listings ?? [];
  const picked = listings.filter(
    (item) => selected.includes(item.id) && item.quantity > 0,
  );
  const total = picked.reduce((sum, item) => sum + item.price, 0);
  const expired = !!snapshot && now >= snapshot.nextRefresh;
  const locked = pending || !snapshot?.access.allowed || expired;
  const insufficient = currency !== undefined && total > currency;
  useEffect(() => {
    const controller = new AbortController();
    void read<Snapshot>(
      `/api/market/${nodeId}?layer=${layer}`,
      controller.signal,
    )
      .then((value) => {
        if (controller.signal.aborted) return;
        setSnapshot(value);
        setSelected((previous) =>
          previous.filter((id) =>
            value.listings.some((item) => item.id === id && item.quantity > 0),
          ),
        );
        setShelfError('');
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setShelfError(reason.message);
      });
    return () => controller.abort();
  }, [nodeId, layer, refresh]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!snapshot) return;
    const timer = setTimeout(
      () => {
        if (!busy.current) setRefresh((value) => value + 1);
      },
      Math.max(5000, snapshot.nextRefresh - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [snapshot, refresh, pending]);
  function toggle(item: MarketListing) {
    if (busy.current || locked || item.quantity <= 0) return;
    setSelected((previous) =>
      previous.includes(item.id)
        ? previous.filter((id) => id !== item.id)
        : [...previous, item.id],
    );
    setNotice('');
  }
  const requiresConfirmation = total > 100000;
  async function buy() {
    if (busy.current || locked || !picked.length || insufficient) return;
    const key = JSON.stringify([picked.map((item) => item.id).sort(), total]);
    if (attempt.current?.key !== key)
      attempt.current = {
        key,
        input: {
          requestId: crypto.randomUUID(),
          layer,
          expectedTotal: total,
          items: picked.map((item) => ({ listingId: item.id, quantity: 1 })),
        },
      };
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const result = await consumeResourceMutation<MarketPurchaseResult>(
        await apiFetch(`/api/market/${nodeId}/buy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(attempt.current.input),
        }),
      );
      const deliveredQuantity = result.deliveries.reduce(
        (sum, item) => sum + (item.quantity ?? 1),
        0,
      );
      setNotice(
        `已购 ${deliveredQuantity} 件物品，请在储物袋或储藏室查看。`,
      );
      setSelected([]);
      attempt.current = null;
      setSnapshot(
        (previous) =>
          previous && {
            ...previous,
            listings: previous.listings.map((item) =>
              result.deliveries.some(
                (delivery) => delivery.listingId === item.id,
              )
                ? { ...item, quantity: 0 }
                : item,
            ),
          },
      );
      setRefresh((value) => value + 1);
    } catch (reason) {
      bagQuery.invalidate();
      const message =
        reason instanceof Error ? reason.message : '成交未确认，请重试';
      if (requiresConfirmation) throw new Error(message, { cause: reason });
      setError(message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  function confirmBuy() {
    if (requiresConfirmation) {
      dialog.openWithPayload(
        <AlertDialog.Surface
          title={'确认购买'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                {'取消'}
              </AlertDialog.Close>
              <DialogSubmit action={buy} onComplete={() => dialog.close()}>
                {'确认购买'}
              </DialogSubmit>
            </DialogActions>
          }
        >
          <p>
            购买坊市中选定的{' '}
            <span className="font-mono font-semibold">{picked.length}</span>{' '}
            项商品。
          </p>
          <dl className="mt-3 space-y-1">
            <div className="flex flex-wrap justify-between gap-2">
              <dt>合计</dt>
              <dd>
                <SpiritStones amount={total} />
              </dd>
            </div>
            {currency !== undefined && (
              <div className="flex flex-wrap justify-between gap-2">
                <dt>购买后剩余</dt>
                <dd>
                  <SpiritStones amount={currency - total} />
                </dd>
              </div>
            )}
          </dl>
        </AlertDialog.Surface>,
      );
    } else void buy();
  }
  function refreshShelf() {
    if (busy.current) return;
    setSelected([]);
    setRefresh((value) => value + 1);
  }
  const renderInventory = (inDrawer = false) => (
    <div className="space-y-3" aria-label="随身物品栏">
      <InventoryHeader
        inDrawer={inDrawer}
        capacity={<> {bag?.used ?? '—'} / 40</>}
        actions={
          <Button disabled={pending} onClick={() => void bagQuery.reload()}>
            刷新
          </Button>
        }
      />
      {bagError ? <ContentState kind="error">{bagError}</ContentState> : null}
      <InventoryItems
        items={bag?.items ?? []}
        slotProps={(item) => ({ disabled: !item })}
      />
    </div>
  );
  const seconds = Math.max(
    0,
    Math.ceil(((snapshot?.nextRefresh ?? now) - now) / 1000),
  );
  return (
    <GameSceneFrame
      variant="workflow"
      description={
        snapshot?.marketFlavor?.description ?? '四方云集，奇货待价。'
      }
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <button
          type="button"
          aria-label="切换坊市"
          aria-haspopup="dialog"
          aria-expanded={marketOpen}
          disabled={pending}
          className="hover:text-crimson focus-visible:outline-crimson flex min-h-10 min-w-0 items-center gap-2 text-base transition-colors disabled:opacity-50"
          onClick={() => setMarketOpen(true)}
        >
          <span>{currentNode?.name ?? '选择坊市'}</span>
          <span aria-hidden="true" className="text-ink-secondary text-xs">
            ▾
          </span>
        </button>
        <div className="flex gap-3">
          {currentNode?.allowedLayers.includes('black') ? (
            <ButtonLink
              disabled={pending}
              href={`/game/black-market?nodeId=${encodeURIComponent(nodeId)}`}
            >
              暗巷黑市 <span aria-hidden="true">↗</span>
            </ButtonLink>
          ) : null}
          <Button className="lg:hidden" onClick={() => setBagOpen(true)}>
            随身物品
          </Button>
        </div>
      </div>
      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4" aria-label="坊市商品">
          <OptionStrip
            label="货架层级"
            options={layers.filter(({ value }) =>
              currentNode?.allowedLayers.includes(value),
            )}
            value={layer}
            disabled={pending}
            onValueChange={(value) => {
              if (!busy.current && layer !== value) onNavigate(nodeId, value);
            }}
          />
          <div className="text-ink-secondary flex items-center justify-between gap-2 text-xs">
            <span>
              {expired ? (
                '货架更新中'
              ) : (
                <>
                  下批货物{' '}
                  <span className="font-mono">
                    {String(Math.floor(seconds / 3600)).padStart(2, '0')}:
                    {String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:
                    {String(seconds % 60).padStart(2, '0')}
                  </span>
                </>
              )}
            </span>
          </div>
          {snapshot && !snapshot.access.allowed ? (
            <p className="text-ink-secondary text-sm">
              {snapshot.access.reason}
            </p>
          ) : null}
          {shelfError ? (
            <ContentState
              kind="error"
              action={
                <Button
                  className="ml-3"
                  disabled={pending}
                  onClick={refreshShelf}
                >
                  重试
                </Button>
              }
            >
              {shelfError}
            </ContentState>
          ) : null}
          {!snapshot && !shelfError ? (
            <p role="status">掌柜正在盘货……</p>
          ) : null}
          <InventoryGrid className="grid-cols-4 gap-2 sm:grid-cols-5">
            {listings.map((item) => (
              <div key={item.id} className="min-w-0">
                <ItemSlot
                  item={{
                    definitionId:
                      'definitionId' in item
                        ? item.definitionId
                        : item.type === 'seed'
                          ? 'seed.v1'
                          : 'material.v1',
                    name: item.name,
                    quantity: item.quantity,
                    instanceData:
                      'definitionId' in item
                        ? item.instanceData
                        : item.type === 'seed'
                          ? { seedPreview: item.details?.seedPreview }
                          : {
                              name: item.name,
                              type: item.type,
                              rank: item.rank,
                              element: item.element ?? null,
                              description: item.description ?? '',
                            },
                  }}
                  className="w-full"
                  quantityLabel="库存"
                  disabled={locked || item.quantity <= 0}
                  selected={selected.includes(item.id) && item.quantity > 0}
                  quickOnTouch
                  badge={
                    item.quantity <= 0
                      ? { text: '已购', tone: 'good' as const }
                      : selected.includes(item.id)
                        ? { text: '已选', tone: 'accent' as const }
                        : undefined
                  }
                  onQuickAction={() => toggle(item)}
                >
                  {(close) => (
                    <div className="space-y-2">
                      {!('definitionId' in item) && item.type === 'seed' ? (
                        <p className="text-ink-secondary">
                          购入后放入物品栏，供灵田播种。
                        </p>
                      ) : null}
                      {item.basePrice && item.basePrice > item.price ? (
                        <p className="text-ink-secondary text-xs">
                          原价{' '}
                          <span className="line-through">
                            <SpiritStones
                              amount={item.basePrice}
                              mode="compact"
                            />
                          </span>
                        </p>
                      ) : null}
                      <p>
                        售价 <SpiritStones amount={item.price} mode="compact" />{' '}
                        ·{' '}
                        {item.quantity > 1
                          ? '整叠价格，本批限购一叠'
                          : '本批限购一件'}
                      </p>
                      <Button
                        disabled={locked || item.quantity <= 0}
                        onClick={() => {
                          toggle(item);
                          close();
                        }}
                      >
                        {item.quantity <= 0
                          ? '本批已购'
                          : selected.includes(item.id)
                            ? '取消选择'
                            : '选择商品'}
                      </Button>
                    </div>
                  )}
                </ItemSlot>
                <p
                  className="mt-1 flex items-center justify-center gap-1 whitespace-nowrap text-xs"
                  aria-label={`售价 ${item.price} 灵石`}
                >
                  <GameIcon value="💰" className="-translate-y-px" />
                  <SpiritStones amount={item.price} mode="compact" />
                </p>
              </div>
            ))}
          </InventoryGrid>
          {snapshot && !listings.length ? (
            <p className="text-ink-secondary text-sm">掌柜正在备货，请稍候。</p>
          ) : null}
          <p className="text-ink-secondary text-xs">选择商品后统一购买。</p>
        </section>
        <section className="hidden min-w-0 lg:block" aria-label="角色物品">
          {renderInventory()}
        </section>
      </div>
      {error ? (
        <p role="alert" className="text-crimson mt-4 text-sm">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 text-sm">
          {notice}
        </p>
      ) : null}
      {picked.length ? (
        <div className="bg-paper border-ink/20 sticky bottom-(--game-bottom-offset) z-20 mt-5 flex flex-wrap items-center justify-between gap-3 border-t py-3 text-sm">
          <span>
            已选 <span className="font-mono">{picked.length}</span> 项 · 合计{' '}
            <strong>
              <SpiritStones amount={total} mode="compact" />
            </strong>
          </span>
          <div className="flex items-center gap-3">
            <Button disabled={pending} onClick={() => setSelected([])}>
              清空选择
            </Button>
            <Button
              disabled={locked || insufficient || currency === undefined}
              onClick={confirmBuy}
            >
              {pending ? '正在成交……' : insufficient ? '灵石不足' : '购买所选'}
            </Button>
          </div>
        </div>
      ) : null}
      <Drawer.Root
        open={marketOpen}
        onOpenChange={(open) => {
          if (!open) (() => setMarketOpen(false))();
        }}
      >
        <Drawer.Surface layout="workspace" title="选择坊市" size="sm">
          <div className="space-y-6">
            {regions.map((region) => (
              <section key={region} aria-label={region}>
                <h3 className="text-ink-secondary mb-2 text-xs">{region}</h3>
                <div className="space-y-1">
                  {nodes
                    .filter((node) => node.region === region)
                    .map((node) => (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={node.id === nodeId}
                        disabled={pending}
                        className={`focus-visible:outline-crimson w-full px-3 py-3 text-left transition-colors ${node.id === nodeId ? 'bg-crimson/8' : 'hover:bg-ink/5'}`}
                        onClick={() => {
                          if (busy.current) return;
                          setMarketOpen(false);
                          if (node.id !== nodeId)
                            onNavigate(
                              node.id,
                              resolveMarketSwitchLayer(node.id, layer),
                            );
                        }}
                      >
                        <span className="flex items-center justify-between gap-2 text-sm">
                          <span>{node.name}</span>
                          {node.id === nodeId ? (
                            <StatusLabel tone="accent">当前</StatusLabel>
                          ) : null}
                        </span>
                        <span className="text-ink-secondary mt-1 block text-xs leading-5">
                          {node.summary}
                        </span>
                      </button>
                    ))}
                </div>
              </section>
            ))}
          </div>
        </Drawer.Surface>
      </Drawer.Root>
      <Drawer.Root
        open={bagOpen}
        onOpenChange={(open) => {
          if (!open) (() => setBagOpen(false))();
        }}
      >
        <Drawer.Surface layout="workspace" title="储物袋" size="sm">
          {renderInventory(true)}
        </Drawer.Surface>
      </Drawer.Root>
      <AlertDialog.Root handle={dialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </GameSceneFrame>
  );
}
