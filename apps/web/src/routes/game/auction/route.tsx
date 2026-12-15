import { AuctionBuyOrderActions } from '@app/components/auction/AuctionBuyOrderActions';
import { AuctionBuyOrders } from '@app/components/auction/AuctionBuyOrders';
import { AuctionCatalog } from '@app/components/auction/AuctionCatalog';
import { AuctionCatalogSearch } from '@app/components/auction/AuctionCatalogSearch';
import { AuctionListingActions } from '@app/components/auction/AuctionListingActions';
import { AuctionListings } from '@app/components/auction/AuctionListings';
import { AuctionMyBuyOrders } from '@app/components/auction/AuctionMyBuyOrders';
import { AuctionSellInventory } from '@app/components/auction/AuctionSellInventory';
import { AuctionSupplyDialog } from '@app/components/auction/AuctionSupplyDialog';
import { useAuctionResults } from '@app/components/auction/useAuctionResults';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Notice } from '@app/components/design-system/notice';
import { Pagination } from '@app/components/design-system/pagination';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { GameLoadingState, GameSceneFrame } from '@app/components/game-shell';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import {
  useCultivatorCurrency,
  useCultivatorIdentity,
} from '@app/lib/resources/player';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import {
  type AuctionBuyOrderView,
  type AuctionListingView,
} from '@daoyou/contracts/auction';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import {
  AUCTION_BUY_ORDER_ITEM_TYPES,
  AUCTION_ITEM_TYPES,
  AUCTION_MAX_TRANSACTION_TOTAL,
  type AuctionItemType,
} from '@daoyou/game-domain/auction';
import { EQUIPMENT_SLOT_NAMES } from '@daoyou/game-domain/equipment';
import { MATERIAL_TYPE_NAMES } from '@daoyou/game-domain/inventory';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  auctionPurchaseQuantityLimit,
  calculateAuctionSettlement,
} from '@daoyou/game-rules/auction';
import { canDeployBeast } from '@daoyou/game-rules/beasts/projection';
import {
  hasReachedLateQiRefining,
  LATE_QI_AUCTION_DENIED,
} from '@daoyou/game-rules/progression/realm-access';
import type { ReactNode } from 'react';
import { Activity, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

type ItemTypeFilter = AuctionItemType | 'all';
type AuctionView = 'purchase' | 'sell' | 'orders' | 'my-orders';
type ListingsPayload = {
  listings: AuctionListingView[];
  pagination: { page: number; total: number; totalPages: number };
  slots?: { used: number; limit: number; items: number; beasts: number };
};
type BuyOrdersPayload = {
  orders: AuctionBuyOrderView[];
  pagination: ListingsPayload['pagination'];
};
const VIEW_TABS = [
  { label: '购买', value: 'purchase' },
  { label: '出售', value: 'sell' },
  { label: '收购', value: 'orders' },
  { label: '我的收购', value: 'my-orders' },
];
const HIGH_VALUE_PURCHASE_CONFIRM_THRESHOLD = 100_000;

function getCategoryOptions(type: ItemTypeFilter) {
  if (type === 'beast')
    return BEAST_SPECIES.map((s) => ({ value: s.id, label: s.name }));
  const names =
    type === 'material'
      ? MATERIAL_TYPE_NAMES
      : type === 'equipment' || type === 'blueprint'
        ? EQUIPMENT_SLOT_NAMES
        : type === 'consumable'
          ? { pill: '丹药', spirit_fruit: '灵果' }
          : {};
  return Object.entries(names).map(([value, label]) => ({ value, label }));
}

function auctionView(params: URLSearchParams): AuctionView {
  const view = params.get('view');
  if (view === 'sell' || view === 'purchase' || view === 'my-orders')
    return view;
  if (view === 'orders' || params.get('assetType') === 'buy')
    return params.get('tab') === 'my' ? 'my-orders' : 'orders';
  return params.get('tab') === 'my' ? 'sell' : 'purchase';
}

export default function AuctionPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = auctionView(searchParams);
  const selling = view === 'sell';
  const orders = view === 'orders';
  const myOrders = view === 'my-orders';
  const [visitedMyOrders, setVisitedMyOrders] = useState(myOrders);
  if (myOrders && !visitedMyOrders) setVisitedMyOrders(true);
  const oldBeastTab = searchParams.get('assetType') === 'beast';
  const source =
    searchParams.get('source') === 'beast' ||
    oldBeastTab ||
    (selling && searchParams.get('itemType') === 'beast')
      ? 'beast'
      : 'item';
  const availableTypes: readonly AuctionItemType[] = orders
    ? AUCTION_BUY_ORDER_ITEM_TYPES
    : AUCTION_ITEM_TYPES;
  const rawType = oldBeastTab ? 'beast' : searchParams.get('itemType');
  const itemType: ItemTypeFilter =
    !selling && availableTypes.includes(rawType as AuctionItemType)
      ? (rawType as AuctionItemType)
      : 'all';
  const categoryOptions = getCategoryOptions(itemType);
  const itemCategory = categoryOptions.some(
    (option) => option.value === searchParams.get('itemCategory'),
  )
    ? searchParams.get('itemCategory')!
    : 'all';
  const supportsQuality = orders
    ? ['material', 'seed'].includes(itemType)
    : ['material', 'seed', 'consumable'].includes(itemType);
  const rawQuality = searchParams.get('itemQuality');
  const itemQuality =
    supportsQuality &&
    QUALITY_VALUES.includes(rawQuality as (typeof QUALITY_VALUES)[number])
      ? rawQuality!
      : 'all';
  const rawSort = searchParams.get('sortBy');
  const sortBy =
    selling || rawSort === 'latest'
      ? 'latest'
      : orders || rawSort === 'price_desc'
        ? 'price_desc'
        : rawSort === 'price_asc'
          ? 'price_asc'
          : 'latest';
  const rawPage = Number(searchParams.get('page'));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const searchValue = searchParams.get('itemName') ?? '';
  const profile = useCultivatorIdentity();
  const currency = useCultivatorCurrency();
  const identity = profile.data?.cultivator;
  const ownerLevel = identity
    ? getRealmStageLevel(identity.realm, identity.realm_stage)
    : 0;
  const auctionOpen = identity
    ? hasReachedLateQiRefining(identity.realm, identity.realm_stage)
    : false;
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();
  const [refresh, setRefresh] = useState(0);
  const viewQueries = useRef<Partial<Record<AuctionView, string>>>({});
  const [wantSameSource, setWantSameSource] =
    useState<AuctionListingView | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pending = useRef(false);
  const buyAttempt = useRef<{ key: string; id: string }>(undefined);
  const [supply, setSupply] = useState<{
    order: AuctionBuyOrderView;
    focusTrigger: () => void;
  } | null>(null);
  const [dialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const [now, setNow] = useState(() => Date.now());

  // Consecutive controls can navigate before the router has committed the previous query.
  const latestQuery = useRef(searchParams);
  useLayoutEffect(() => {
    latestQuery.current = searchParams;
  }, [searchParams]);

  function navigateQuery(next: URLSearchParams, replace = false) {
    next.delete('searchMode');
    next.delete('sellerName');
    latestQuery.current = next;
    setSearchParams(next, { replace });
  }
  function updateQuery(
    updates: Record<string, string | null>,
    options: { keepPage?: boolean; replace?: boolean } = {},
  ) {
    const next = new URLSearchParams(latestQuery.current);
    if (auctionView(next) !== view) return;
    for (const [key, value] of Object.entries(updates)) {
      if (
        !value ||
        (value === 'all' &&
          ['itemType', 'itemCategory', 'itemQuality'].includes(key))
      )
        next.delete(key);
      else next.set(key, value);
    }
    if (!options.keepPage) next.delete('page');
    navigateQuery(next, options.replace);
  }

  function switchView(nextView: AuctionView) {
    if (nextView === view) return;
    viewQueries.current[view] = latestQuery.current.toString();
    const next = new URLSearchParams(viewQueries.current[nextView]);
    next.set('view', nextView);
    navigateQuery(next);
  }
  const params = new URLSearchParams({
    scope: selling ? 'mine' : 'all',
    page: String(page),
    limit: '24',
    sortBy,
  });
  if (!selling) {
    if (itemType !== 'all') params.set('itemType', itemType);
    if (itemCategory !== 'all') params.set('itemCategory', itemCategory);
    if (itemQuality !== 'all') params.set('itemQuality', itemQuality);
    if (searchValue.trim()) params.set('itemName', searchValue.trim());
  }
  const list = useAuctionResults<ListingsPayload>(
    auctionOpen && (view === 'purchase' || selling)
      ? `/api/auction/listings?${params}`
      : null,
    identity?.id,
    refresh,
  );
  const buy = useAuctionResults<BuyOrdersPayload>(
    auctionOpen && orders ? `/api/auction/buy-orders?${params}` : null,
    identity?.id,
    refresh,
  );
  const data = list?.data;
  const buyData = buy?.data;
  const result = orders ? buy : list;
  const pagination = result?.data?.pagination;
  useEffect(() => {
    if (!pagination || page <= Math.max(1, pagination.totalPages)) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('page', String(Math.max(1, pagination.totalPages)));
        return next;
      },
      { replace: true },
    );
  }, [pagination, page, setSearchParams]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  async function executeBuy(listing: AuctionListingView, quantity: number) {
    if (pending.current) return false;
    pending.current = true;
    const key = JSON.stringify([listing.id, quantity]);
    if (buyAttempt.current?.key !== key)
      buyAttempt.current = { key, id: crypto.randomUUID() };
    setPendingId(listing.id);
    try {
      const response = await mutate<{ message: string }>(
        apiFetch('/api/auction/buy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listingId: listing.id,
            quantity,
            requestId: buyAttempt.current.id,
          }),
        }),
      );
      buyAttempt.current = undefined;
      addToast({ title: response.message, type: 'success' });
      return true;
    } finally {
      pending.current = false;
      setPendingId(null);
      setRefresh((value) => value + 1);
    }
  }

  async function handleBuy(listing: AuctionListingView, quantity: number) {
    if (pending.current) return false;
    if (!identity || !currency.data) {
      addToast({ title: '角色信息读取中，请稍后重试', type: 'warning' });
      return false;
    }
    const maxQuantity =
      listing.itemType === 'beast'
        ? 1
        : auctionPurchaseQuantityLimit({
            definitionId: listing.item.definitionId,
            remainingQuantity: listing.remainingQuantity,
            unitPrice: listing.price,
          });
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity)
      return false;
    const total = calculateAuctionSettlement(
      listing.price,
      quantity,
    ).grossAmount;
    if (
      total > AUCTION_MAX_TRANSACTION_TOTAL ||
      total > currency.data.spiritStones
    ) {
      addToast({
        title:
          total > AUCTION_MAX_TRANSACTION_TOTAL
            ? '超过单次交易总额上限'
            : '囊中羞涩，灵石不足',
        type: 'warning',
      });
      return false;
    }
    if (listing.sellerId === identity.id) return false;
    if (
      listing.itemType === 'beast' ||
      quantity > 1 ||
      total > HIGH_VALUE_PURCHASE_CONFIRM_THRESHOLD
    ) {
      dialog.openWithPayload(
        <AlertDialog.Surface
          title={'确认购入'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                {'取消'}
              </AlertDialog.Close>
              <DialogSubmit
                action={() => executeBuy(listing, quantity)}
                onComplete={() => dialog.close()}
              >
                {'确认购入'}
              </DialogSubmit>
            </DialogActions>
          }
        >
          {
            <div className="space-y-3">
              <p>
                购入「{listing.itemName}」
                <span className="font-mono">{quantity}</span>
                {listing.itemType === 'beast' ? '只' : '件'}。
              </p>
              <p>
                单价 <SpiritStones amount={listing.price} />
              </p>
              <p className="dark:text-wood text-amber-800">
                合计 <SpiritStones amount={total} className="font-semibold" />
              </p>
              {listing.itemType === 'beast' &&
                !canDeployBeast(listing.beast, ownerLevel) && (
                  <p className="text-crimson">
                    当前境界或灵兽寿元不满足出战条件，领取后暂不能出战。
                  </p>
                )}
              <p className="text-ink-secondary">
                {listing.itemType === 'beast'
                  ? '通过邮件领入灵兽袋，袋满时保留附件。可在灵兽袋设置首发。'
                  : '购入后通过邮件领取。'}
              </p>
            </div>
          }
        </AlertDialog.Surface>,
      );
      return true;
    }
    try {
      return await executeBuy(listing, quantity);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '购买失败',
        type: 'danger',
      });
      return false;
    }
  }
  async function handleCancel(listing: AuctionListingView) {
    if (pending.current) return false;
    pending.current = true;
    setPendingId(listing.id);
    try {
      const response = await mutate<{ message: string }>(
        apiFetch(`/api/auction/${listing.id}`, { method: 'DELETE' }),
      );
      addToast({ title: response.message, type: 'success' });
      return true;
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '下架失败',
        type: 'danger',
      });
      return false;
    } finally {
      pending.current = false;
      setPendingId(null);
      setRefresh((value) => value + 1);
    }
  }
  if (!identity?.id) {
    return (
      <GameSceneFrame variant="workflow">
        {profile.loading ? (
          <GameLoadingState message="正在确认境界……" variant="inline" />
        ) : (
          <ContentState kind="error">
            {profile.error || '角色信息读取失败'}
          </ContentState>
        )}
      </GameSceneFrame>
    );
  }

  if (!auctionOpen) {
    return (
      <GameSceneFrame variant="workflow">
        <Notice>{LATE_QI_AUCTION_DENIED}</Notice>
      </GameSceneFrame>
    );
  }

  const refreshShelf = () => setRefresh((value) => value + 1);
  const listings = (
    <AuctionListings
      listings={data?.listings ?? []}
      ownerId={selling ? undefined : identity.id}
      actions={(listing, close) => (
        <AuctionListingActions
          listing={listing}
          ownerId={identity.id}
          ownerLevel={ownerLevel}
          now={now}
          pendingId={pendingId}
          onBuy={handleBuy}
          onCancel={handleCancel}
          onWantSame={(listing) => {
            setWantSameSource(listing);
            switchView('my-orders');
          }}
          close={close}
        />
      )}
    />
  );
  const ownerId = identity.id;
  const buyOrders = (
    <AuctionBuyOrders
      orders={buyData?.orders ?? []}
      now={now}
      actions={(order, close, focusTrigger) => (
        <AuctionBuyOrderActions
          order={order}
          onSupply={() => {
            close();
            setSupply({ order, focusTrigger });
          }}
        />
      )}
    />
  );
  let content;
  if (!result)
    content = <GameLoadingState message="正在读取货架……" variant="inline" />;
  else if (result.error)
    content = (
      <ContentState
        kind="error"
        action={<Button onClick={refreshShelf}>重试</Button>}
      >
        {result.error}
      </ContentState>
    );
  else if (!pagination?.total)
    content = (
      <ContentState kind={selling ? 'empty' : 'no-results'}>
        {selling
          ? '摊位暂无在售货品。'
          : orders
            ? '当前没有符合条件的收购单。'
            : '当前没有符合条件的货品。'}
      </ContentState>
    );
  else content = orders ? buyOrders : listings;
  return (
    <GameSceneFrame variant="workflow">
      <Tabs.Root
        className="contents"
        value={view}
        onValueChange={(value) => switchView(value as AuctionView)}
      >
        <div className="flex min-w-0 items-center justify-between gap-1 sm:gap-4">
          <TabStrip label="坊市货架" options={VIEW_TABS} />
          {(view === 'purchase' || orders) && (
            <AuctionCatalogSearch
              key={view}
              value={searchValue}
              onSearch={(itemName) =>
                updateQuery({ view, itemName }, { replace: true })
              }
              onRefresh={refreshShelf}
            />
          )}
        </div>
        {!myOrders && (
          <Tabs.Panel value={view}>
            {selling ? (
              <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                <section aria-label="我的摊位" className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">我的摊位</h2>
                    {data?.slots && (
                      <span className="text-ink-secondary text-sm">
                        寄售位{' '}
                        <span className="font-mono">
                          {data.slots.used}/{data.slots.limit}
                        </span>
                      </span>
                    )}
                    <Button variant="secondary" onClick={refreshShelf}>
                      刷新摊位
                    </Button>
                  </div>
                  <VerticalScroll
                    label="我的摊位"
                    viewportClassName="max-h-[45dvh] md:max-h-[55dvh]"
                    contentClassName="pr-2"
                  >
                    {content}
                  </VerticalScroll>
                </section>
                <div className="border-ink/15 min-w-0 border-t pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-4">
                  <AuctionSellInventory
                    ownerId={identity.id}
                    source={source}
                    onSourceChange={(value) =>
                      updateQuery({
                        view: 'sell',
                        source: value,
                        assetType: null,
                        itemType: null,
                      })
                    }
                    full={!!data?.slots && data.slots.used >= data.slots.limit}
                    onListed={refreshShelf}
                  />
                </div>
              </div>
            ) : (
              !myOrders && (
                <AuctionCatalog
                  key={view}
                  orders={orders}
                  type={itemType}
                  category={itemCategory}
                  categories={categoryOptions}
                  quality={itemQuality}
                  supportsQuality={supportsQuality}
                  sort={sortBy}
                  total={pagination?.total}
                  onQuery={(updates) => updateQuery({ view, ...updates })}
                >
                  {content}
                  {pagination && pagination.totalPages > 1 && (
                    <Pagination.Root>
                      <Pagination.Previous
                        disabled={page <= 1}
                        onClick={() =>
                          updateQuery(
                            { page: String(page - 1) },
                            { keepPage: true },
                          )
                        }
                      />
                      <Pagination.Count>
                        {page} / {pagination.totalPages}
                      </Pagination.Count>
                      <Pagination.Next
                        disabled={page >= pagination.totalPages}
                        onClick={() =>
                          updateQuery(
                            { page: String(page + 1) },
                            { keepPage: true },
                          )
                        }
                      />
                    </Pagination.Root>
                  )}
                </AuctionCatalog>
              )
            )}
          </Tabs.Panel>
        )}
        <Tabs.Panel value="my-orders" keepMounted>
          {visitedMyOrders && (
            <Activity mode={myOrders ? 'visible' : 'hidden'}>
              <AuctionMyBuyOrders
                key={identity.id}
                ownerId={identity.id}
                now={now}
                listingSource={wantSameSource ?? undefined}
                onClearSource={() => setWantSameSource(null)}
              />
            </Activity>
          )}
        </Tabs.Panel>
      </Tabs.Root>
      {orders && supply && (
        <AuctionSupplyDialog
          key={supply.order.id}
          order={supply.order}
          ownerId={ownerId}
          onClose={() => {
            setSupply(null);
            requestAnimationFrame(supply.focusTrigger);
          }}
          onComplete={() => {
            setSupply(null);
            refreshShelf();
          }}
        />
      )}
      <AlertDialog.Root
        handle={dialog}
        onOpenChange={(open, event) => {
          if (!open && pending.current) event.cancel();
        }}
      >
        {({ payload }) => payload}
      </AlertDialog.Root>
    </GameSceneFrame>
  );
}
