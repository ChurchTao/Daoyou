import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  Dialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Pagination } from '@app/components/design-system/pagination';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { Toolbar } from '@app/components/design-system/toolbar';
import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import { ConsumableUseActions } from '@app/components/feature/items/ConsumableUseActions';
import { consumeInventoryItem } from '@app/components/feature/items/consumeInventoryItem';
import {
  defaultInventoryFilter,
  inventoryFilterActive,
  matchesInventoryFilters,
  type InventoryFilter,
} from '@app/components/feature/items/inventoryFilterModel';
import { InventoryFilters } from '@app/components/feature/items/InventoryFilters';
import { BagInventoryItems } from '@app/components/feature/items/InventoryItems';
import { EquipmentLockIcon } from '@app/components/feature/items/EquipmentLockIcon';
import { GameSceneFrame } from '@app/components/game-shell/GameSceneFrame';

import { apiFetch } from '@app/lib/api/fetch';
import { useInventoryBag } from '@app/lib/resources/bag';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type {
  InventoryAction,
  InventoryView,
} from '@daoyou/contracts/inventory';
import { daoFormationInscriptionOf } from '@daoyou/game-content/equipment/base';
import { findMysteryBag } from '@daoyou/game-content/items/mystery-bags';
import type {
  DaoEquipmentInstanceV1,
  DaoEquipmentSlot,
} from '@daoyou/game-domain/equipment';
import { EQUIPMENT_SLOT_NAMES } from '@daoyou/game-domain/equipment';
import {
  BAG_CAPACITY,
  type InventorySort,
} from '@daoyou/game-domain/inventory';
import { getRealmStageLevel as combatCharacterLevel } from '@daoyou/game-domain/progression';
import {
  canSwapEquipmentInscriptions,
  itemDefinition,
  sortInventoryItems,
} from '@daoyou/game-rules/inventory';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { EquipmentComparisonPreview } from './EquipmentComparisonPreview';
import { EquipmentAction, EquipmentRack } from './EquipmentRack';
import { MysteryBagLotteryDialog } from './MysteryBagLotteryDialog';

const endpoint = '/api/combat-v6/inventory';
type Item = InventoryView['items'][number];
type BagAction =
  | Exclude<InventoryAction, { action: 'learn' | 'open_mystery_bag' }>
  | { action: 'use'; id: string; revision: number; quantity?: number };

function inventoryActionMessage(action: BagAction) {
  if (action.action === 'set_lock')
    return action.isLocked ? '道装已锁定。' : '道装已解锁。';
  if (action.action === 'discard_many')
    return `已丢弃 ${action.items.length} 件物品。`;
  if (action.action === 'discard') return '物品已丢弃。';
  if (action.action === 'transfer_many')
    return `已将 ${action.items.length} 件物品${action.location === 'bag' ? '取入储物袋' : '存入洞府储藏室'}。`;
  if (action.action === 'equip')
    return action.equipped ? '已穿戴道装。' : '已卸下道装。';
  if (action.action === 'transfer')
    return action.location === 'bag'
      ? '物品已取入储物袋。'
      : '物品已存入洞府储藏室。';
  if (action.action === 'sort') return '已整理随身物品。';
  return '物品已更新。';
}
function inscriptionSummary(equipment: DaoEquipmentInstanceV1) {
  return equipment.formationInscriptions
    .map((pattern) =>
      pattern
        ? `${daoFormationInscriptionOf(pattern.patternId)!.name} ${pattern.level}级`
        : '空孔',
    )
    .join(' / ');
}

export default function InventoryV6() {
  const identity = useCultivatorIdentity();
  const character = identity.data?.cultivator;
  const level = character
    ? combatCharacterLevel(character.realm, character.realm_stage)
    : undefined;
  const [params, setParams] = useSearchParams();
  const route = useLocation();
  const focusedItemId = params.get('item');
  const location =
    params.get('location') === 'bag'
      ? 'bag'
      : params.get('location') === 'storage' ||
          route.pathname === '/game/cave/storage/new'
        ? 'storage'
        : 'bag';
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<InventoryFilter>(defaultInventoryFilter);
  const [sort, setSort] = useState<InventorySort>();
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [storage, setData] = useState<InventoryView>();
  const bagQuery = useInventoryBag();
  const bag = bagQuery.data;
  const data = location === 'bag' ? bag : storage;
  const [readFailed, setReadFailed] = useState(false);
  const [slotFilter, setSlotFilter] = useState<DaoEquipmentSlot>();
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const [mysteryBag, setMysteryBag] = useState<{
    bag: NonNullable<ReturnType<typeof findMysteryBag>>;
    itemId: string;
    cultivatorId: string;
  }>();
  const { add: addToast } = Toast.useToastManager();
  const [refreshingStorageLock, setRefreshingStorageLock] = useState(false);
  const [pending, setPending] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const busy = useRef(false);
  const reader = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reader.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (location === 'bag') return;
    const controller = new AbortController();
    reader.current = controller;
    const query = new URLSearchParams({
      location,
      page: String(page),
      kind: filter.kind,
    });
    if (sort) query.set('sort', sort);
    if (filter.kind === 'material') {
      if (filter.minRank) query.set('minRank', filter.minRank);
      if (filter.maxRank) query.set('maxRank', filter.maxRank);
      if (filter.materialType) query.set('materialType', filter.materialType);
      if (filter.element) query.set('element', filter.element);
    }
    void combatV6Request<InventoryView>(`${endpoint}?${query}`, {
      signal: controller.signal,
    })
      .then((view) => {
        if (!controller.signal.aborted) {
          setRefreshingStorageLock(false);
          setReadFailed(false);
          setData(view);
          setPage(view.page);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setRefreshingStorageLock(false);
          setData(undefined);
          setReadFailed(true);
          addToast({
            title: e.message,
            type: 'danger',
            actionProps: {
              children: '重新读取',
              onClick: () => setRefresh((v) => v + 1),
            },
          });
        }
      });
    return () => controller.abort();
  }, [location, page, filter, sort, refresh, addToast]);
  async function act(action: BagAction) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    reader.current?.abort();
    try {
      let message = inventoryActionMessage(action);
      let inscriptionsSwapped = false;
      if (action.action === 'study_formation') {
        const result = await consumeResourceMutation<{ name: string }>(
          await apiFetch(endpoint, mutationBody(action)),
        );
        message = `已学会${result.name}。`;
      } else if (action.action === 'equip' && action.swapInscriptionsWith) {
        const result = await consumeResourceMutation<{
          inscriptionsSwapped?: boolean;
        }>(await apiFetch(endpoint, mutationBody(action)));
        inscriptionsSwapped = result.inscriptionsSwapped === true;
      } else if (action.action === 'use') {
        const result = await consumeInventoryItem(
          action,
          action.quantity,
          character?.id
            ? { cultivatorId: character.id, profileVersion: identity.version }
            : undefined,
        );
        message = result.message;
      } else
        await consumeResourceMutation(
          await apiFetch(endpoint, mutationBody(action)),
        );
      if (!mounted.current) return;
      addToast({
        title: message,
        type: 'success',
      });
      if (inscriptionsSwapped)
        addToast({ title: '原装备的阵纹已移至新装备。', type: 'success' });
      setSelectedIds(new Set());
    } catch (e) {
      bagQuery.invalidate();
      if (action.action === 'discard' || action.action === 'discard_many') {
        throw new Error(
          `${e instanceof Error ? e.message : '丢弃未完成'}，请重新核对物品状态。`,
          { cause: e },
        );
      }
      if (mounted.current)
        addToast({
          title: `${e instanceof Error ? e.message : '操作未完成'}；请重新核对物品状态后操作。`,
          type: 'danger',
        });
    } finally {
      busy.current = false;
      if (mounted.current) {
        // Keep the preview mounted until the updated storage row arrives.
        if (location === 'storage' && action.action === 'set_lock') {
          setRefreshingStorageLock(true);
        } else {
          setData(undefined);
        }
        setPending(false);
        setRefresh((v) => v + 1);
      }
    }
  }
  const filtered = inventoryFilterActive(filter) || !!slotFilter;
  const equipped = bag?.equippedItems ?? [];
  const unavailable =
    pending ||
    !data ||
    bagQuery.isRefreshing ||
    !!bagQuery.error ||
    (location === 'storage' && refreshingStorageLock);
  function organizeNote() {
    if (pending) return '处理中';
    if (bagQuery.error) return '请先刷新';
    if (!data || bagQuery.isRefreshing) return '正在读取';
    if (filtered && sort) return '先清除筛选和排序';
    if (filtered) return '先清除筛选';
    if (sort) return '先清除排序';
  }
  const organizeReason = location === 'bag' ? organizeNote() : undefined;
  const visibleData = data ?? (location === 'bag' ? bag : undefined);
  function matches(item: Item) {
    return (
      matchesInventoryFilters(item, filter) &&
      (!slotFilter ||
        (itemDefinition(item.definitionId).kind === 'equipment' &&
          (item.instanceData as DaoEquipmentInstanceV1).slot === slotFilter))
    );
  }
  const filteredItems = visibleData
    ? location === 'bag' && filtered
      ? visibleData.items.filter(matches)
      : visibleData.items
    : [];
  const visibleItems =
    location === 'bag' && sort
      ? sortInventoryItems(filteredItems, sort)
      : filteredItems;
  const selectedItems = visibleItems.filter((item) => selectedIds.has(item.id));
  function clearSelection() {
    setSelectedIds(new Set());
  }
  function showLocation(location: 'bag' | 'storage') {
    const next = new URLSearchParams(params);
    next.set('location', location);
    setParams(next);
    setPage(0);
    setData(undefined);
  }
  function toggleSelection(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function confirmDiscard(selection: Item[]) {
    const items = selection.filter((item) => !item.isLocked);
    const skipped = selection.length - items.length;
    if (!items.length || pending) return;
    const only = items.length === 1 ? items[0] : undefined;
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={'丢弃物品'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={() =>
                only
                  ? act({
                      action: 'discard',
                      id: only.id,
                      revision: only.revision,
                    })
                  : act({
                      action: 'discard_many',
                      items: items.map(({ id, revision }) => ({
                        id,
                        revision,
                      })),
                    })
              }
              onComplete={() => confirmationDialog.close()}
            >
              {'确认丢弃'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {only ? (
          <p>
            将移除「{only.name}」
            {only.quantity > 1 ? (
              <>
                {' '}
                <span className="font-mono font-semibold tracking-tight">
                  ×{only.quantity}
                </span>
              </>
            ) : null}
            。
          </p>
        ) : (
          <p>
            将移除选定的{' '}
            <span className="font-mono font-semibold tracking-tight">
              {items.length}
            </span>{' '}
            件物品。
          </p>
        )}
        {skipped > 0 && (
          <p>已跳过 <span className="font-mono">{skipped}</span> 件锁定道装。</p>
        )}
        <p className="text-crimson mt-2">丢弃后无法找回。</p>
      </AlertDialog.Surface>,
    );
  }
  function confirmInscriptionSwap(
    entry: Item,
    previous: Item,
    action: Extract<BagAction, { action: 'equip' }>,
  ) {
    const current = previous.instanceData as DaoEquipmentInstanceV1;
    const incoming = entry.instanceData as DaoEquipmentInstanceV1;
    const hasIncoming = incoming.formationInscriptions.some(Boolean);
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title="换装时一并转移阵纹？"
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              取消
            </AlertDialog.Close>
            <Button
              onClick={() => {
                confirmationDialog.close();
                void act(action);
              }}
            >
              仅换装备
            </Button>
            <DialogSubmit
              action={() =>
                act({
                  ...action,
                  swapInscriptionsWith: {
                    id: previous.id,
                    revision: previous.revision,
                  },
                })
              }
              onComplete={() => confirmationDialog.close()}
            >
              {hasIncoming ? '换装并互换阵纹' : '换装并转移阵纹'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        <div className="space-y-2">
          <p>
            当前「{previous.name}」<br />
            {inscriptionSummary(current)}
          </p>
          <p>
            换上「{entry.name}」<br />
            {inscriptionSummary(incoming)}
          </p>
          <p className="text-crimson">
            {hasIncoming
              ? '两件装备将互换全部阵纹，孔位和等级不变。'
              : '阵纹将按原孔位移至新装备，旧装备将清空阵纹。'}
          </p>
        </div>
      </AlertDialog.Surface>,
    );
  }
  function renderLock(item: Item) {
    return (
      <Button
        variant="icon"
        className={`min-h-11 min-w-11 shrink-0 flex-col p-0 text-xs leading-4 tracking-normal ${item.isLocked ? 'text-crimson' : 'text-ink-secondary'}`}
        disabled={unavailable}
        aria-label={item.isLocked ? '解锁道装' : '锁定道装'}
        title={item.isLocked ? '解锁道装' : '锁定后不可丢弃、回收、寄售或交易'}
        onClick={() =>
          void act({
            action: 'set_lock',
            id: item.id,
            revision: item.revision,
            isLocked: !item.isLocked,
          })
        }
      >
        <span className="text-[28px]">
          <EquipmentLockIcon locked={!!item.isLocked} />
        </span>
        {item.isLocked ? '已锁定' : '未锁定'}
      </Button>
    );
  }
  function renderActions(entry: Item, close: () => void) {
    return (
      <ItemActions
        key={`${entry.id}:${entry.revision}`}
        item={entry}
        pending={unavailable}
        equipped={equipped}
        level={level}
        act={async (action) => {
          if (action.action === 'equip' && action.equipped) {
            const previous = equipped.find((item) =>
              canSwapEquipmentInscriptions(
                item.instanceData as DaoEquipmentInstanceV1,
                entry.instanceData as DaoEquipmentInstanceV1,
              ),
            );
            if (previous) {
              close();
              confirmInscriptionSwap(entry, previous, action);
              return;
            }
          }
          await act(action);
          close();
        }}
        onDiscard={() => {
          close();
          confirmDiscard([entry]);
        }}
        onOpenMysteryBag={() => {
          const definition = findMysteryBag(entry.definitionId);
          const cultivatorId = character?.id;
          if (!definition || !cultivatorId) return;
          close();
          setMysteryBag({ bag: definition, itemId: entry.id, cultivatorId });
        }}
      />
    );
  }
  return (
    <>
      <GameSceneFrame variant="workflow">
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)] lg:gap-6">
          <EquipmentRack
            items={equipped}
            gender={character?.gender}
            level={level}
            pending={unavailable}
            renderLock={renderLock}
            onUnequip={(item) =>
              act({
                action: 'equip',
                id: item.id,
                revision: item.revision,
                equipped: false,
              })
            }
            onSlot={(slot) => {
              if (location !== 'bag') {
                showLocation('bag');
              }
              setPage(0);
              setFilter({ kind: 'equipment' });
              setSlotFilter(slot);
              clearSelection();
            }}
          />
          <div data-guide="inventory.items" className="space-y-2">
            <div
              data-guide="inventory.bag"
              className="border-ink/15 space-y-1 border-b pb-2"
            >
              <div className="flex items-center justify-between gap-2">
                <OptionStrip
                  label="物品位置"
                  value={location}
                  options={[
                    { value: 'bag', label: '随身物品' },
                    { value: 'storage', label: '洞府储藏室' },
                  ]}
                  disabled={pending}
                  onValueChange={(next) => {
                    clearSelection();
                    showLocation(next);
                    setSlotFilter(undefined);
                  }}
                />
                <span
                  className="text-ink-secondary shrink-0 font-mono text-xs"
                  aria-live="polite"
                >
                  {selecting
                    ? `已选 ${selectedItems.length}`
                    : location === 'bag'
                      ? `${visibleData?.used ?? '—'} / ${BAG_CAPACITY} 格`
                      : `${data?.total ?? '—'} 件`}
                </span>
              </div>

              {selecting ? (
                <Toolbar.Root aria-label="批量处理物品">
                  <Toolbar.Button
                    render={<Button />}
                    disabled={unavailable || !visibleItems.length}
                    onClick={() =>
                      setSelectedIds(
                        selectedItems.length === visibleItems.length
                          ? new Set()
                          : new Set(visibleItems.map((item) => item.id)),
                      )
                    }
                  >
                    {visibleItems.length > 0 &&
                    selectedItems.length === visibleItems.length
                      ? '取消全选'
                      : '全选本页'}
                  </Toolbar.Button>
                  <Toolbar.Button
                    render={<Button variant="primary" />}
                    disabled={unavailable || !selectedItems.length}
                    onClick={() =>
                      void act({
                        action: 'transfer_many',
                        items: selectedItems.map(({ id, revision }) => ({
                          id,
                          revision,
                        })),
                        location: location === 'bag' ? 'storage' : 'bag',
                      })
                    }
                  >
                    {location === 'bag' ? '存入' : '取出'}
                  </Toolbar.Button>
                  <Toolbar.Button
                    render={<Button />}
                    disabled={
                      unavailable || !selectedItems.some((item) => !item.isLocked)
                    }
                    onClick={() => confirmDiscard(selectedItems)}
                  >
                    丢弃
                  </Toolbar.Button>
                  <Toolbar.Button
                    className="ml-auto"
                    render={<Button variant="secondary" />}
                    onClick={() => {
                      clearSelection();
                      setSelecting(false);
                    }}
                  >
                    完成
                  </Toolbar.Button>
                </Toolbar.Root>
              ) : (
                <Toolbar.Root
                  aria-label="物品操作"
                  className="gap-x-1 sm:gap-x-3"
                >
                  <InventoryFilters
                    trigger={
                      <Toolbar.Button
                        render={<Dialog.Trigger render={<Button />} />}
                      >
                        {inventoryFilterActive(filter) || sort
                          ? '筛选已启用'
                          : '筛选'}
                      </Toolbar.Button>
                    }
                    value={filter}
                    sort={sort}
                    onSortChange={setSort}
                    onChange={(value) => {
                      clearSelection();
                      setFilter(value);
                      setPage(0);
                      if (location === 'storage') setData(undefined);
                      setSlotFilter(undefined);
                    }}
                  />
                  {slotFilter && (
                    <Toolbar.Button
                      render={<Button variant="secondary" />}
                      aria-label={`清除${EQUIPMENT_SLOT_NAMES[slotFilter]}筛选`}
                      onClick={() => {
                        clearSelection();
                        setSlotFilter(undefined);
                        setFilter(defaultInventoryFilter);
                      }}
                    >
                      {EQUIPMENT_SLOT_NAMES[slotFilter]} ×
                    </Toolbar.Button>
                  )}
                  <Toolbar.Button
                    render={<Button />}
                    disabled={unavailable}
                    onClick={() => {
                      clearSelection();
                      setSelecting(true);
                    }}
                  >
                    多选
                  </Toolbar.Button>
                  <Toolbar.Button
                    className="ml-auto"
                    render={<Button variant="secondary" />}
                    disabled={pending}
                    onClick={() => {
                      clearSelection();
                      void bagQuery.reload();
                      setData(undefined);
                      setRefresh((value) => value + 1);
                    }}
                  >
                    刷新
                  </Toolbar.Button>
                  {location === 'bag' && (
                    <Toolbar.Button
                      render={<Button variant="secondary" />}
                      disabled={unavailable || filtered || !!sort}
                      aria-description={organizeReason}
                      onClick={() =>
                        void act({
                          action: 'sort',
                          items: (data?.items ?? []).map(
                            ({ id, revision }) => ({
                              id,
                              revision,
                            }),
                          ),
                        })
                      }
                    >
                      整理
                    </Toolbar.Button>
                  )}
                </Toolbar.Root>
              )}
              {!selecting && !unavailable && organizeReason && (
                <p className="text-ink-secondary text-right text-xs">
                  整理物品需{organizeReason}
                </p>
              )}
            </div>
            {bagQuery.error ? (
              <ContentState kind="error">{bagQuery.error}</ContentState>
            ) : null}
            {location === 'storage' && readFailed ? (
              <ContentState
                kind="error"
                action={
                  <Button onClick={() => setRefresh((value) => value + 1)}>
                    重新读取
                  </Button>
                }
              >
                仓库读取失败。
              </ContentState>
            ) : null}
            {!visibleData ? (
              readFailed ? null : (
                <p className="text-ink-secondary text-sm">正在查看物品……</p>
              )
            ) : (
              <BagInventoryItems
                items={visibleItems}
                location={location}
                compact={location === 'bag' && (filtered || !!sort)}
                quickTouchHint={selecting}
                slotProps={(entry) => ({
                  disabled: unavailable || (filtered && !entry),
                  selected: !!entry && selectedIds.has(entry.id),
                  badge:
                    entry && selectedIds.has(entry.id)
                      ? { text: '已选', tone: 'accent' as const }
                      : entry && entry.id === focusedItemId
                        ? { text: '已定位', tone: 'accent' as const }
                        : entry?.equipped
                          ? { text: '穿', tone: 'good' as const }
                          : undefined,
                  onQuickAction:
                    selecting && entry
                      ? () => toggleSelection(entry.id)
                      : undefined,
                  quickOnTouch: selecting,
                  headerAction:
                    entry && !selecting && entry.definitionId === 'equipment.v6'
                      ? renderLock(entry)
                      : undefined,
                  renderItemPreview:
                    entry &&
                    !selecting &&
                    location === 'bag' &&
                    !entry.equipped &&
                    itemDefinition(entry.definitionId).kind === 'equipment'
                      ? (close) => (
                          <EquipmentComparisonPreview
                            key={`${character?.id}:${entry.id}`}
                            item={entry}
                            equipped={equipped}
                            level={level}
                            pending={unavailable}
                            headerAction={renderLock(entry)}
                            actions={renderActions(entry, close)}
                          />
                        )
                      : undefined,
                  children:
                    entry && !selecting
                      ? (close) => renderActions(entry, close)
                      : undefined,
                })}
              />
            )}
            {visibleData &&
            visibleItems.length === 0 &&
            !(location === 'storage' ? readFailed : bagQuery.error) &&
            (location === 'storage' || filtered || !!sort) ? (
              <ContentState kind={filtered ? 'no-results' : 'empty'}>
                {filtered ? '暂无符合筛选条件的物品' : '暂无物品'}
              </ContentState>
            ) : null}
            {location === 'storage' && data ? (
              <Pagination.Root>
                <Pagination.Previous
                  disabled={!data.page || pending}
                  onClick={() => {
                    clearSelection();
                    setPage(data.page - 1);
                    setData(undefined);
                  }}
                />
                <Pagination.Count>
                  {data.page + 1} / {Math.max(1, Math.ceil(data.total / 40))}
                </Pagination.Count>
                <Pagination.Next
                  disabled={(data.page + 1) * 40 >= data.total || pending}
                  onClick={() => {
                    clearSelection();
                    setPage(data.page + 1);
                    setData(undefined);
                  }}
                />
              </Pagination.Root>
            ) : null}
          </div>
        </div>
      </GameSceneFrame>
      <AlertDialog.Root handle={confirmationDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
      {mysteryBag && mysteryBag.cultivatorId === character?.id ? (
        <MysteryBagLotteryDialog
          key={mysteryBag.itemId}
          bag={mysteryBag.bag}
          itemId={mysteryBag.itemId}
          onClose={() => setMysteryBag(undefined)}
        />
      ) : null}
    </>
  );
}

function ItemActions({
  item,
  pending,
  act,
  onDiscard,
  onOpenMysteryBag,
  equipped,
  level,
}: {
  item: Item;
  pending: boolean;
  act: (action: BagAction) => Promise<void>;
  onDiscard: () => void;
  onOpenMysteryBag: () => void;
  equipped: Item[];
  level?: number;
}) {
  const definition = itemDefinition(item.definitionId);
  const ref = { id: item.id, revision: item.revision };
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
      <ConsumableUseActions
        item={item}
        pending={pending}
        onUse={(quantity) => void act({ action: 'use', ...ref, quantity })}
      />
      {item.location === 'bag' && definition.kind === 'formation_manual' ? (
        <Button
          variant="primary"
          disabled={pending || item.formationLearned}
          onClick={() =>
            void act({
              action: 'study_formation',
              ...ref,
              requestId: crypto.randomUUID(),
            })
          }
        >
          {item.formationLearned ? '已学会' : '消耗 1 本研习'}
        </Button>
      ) : null}
      {item.location === 'bag' && definition.kind === 'mystery_bag' ? (
        <Button variant="primary" disabled={pending} onClick={onOpenMysteryBag}>
          打开
        </Button>
      ) : null}
      {item.location === 'bag' && definition.kind === 'equipment' ? (
        <EquipmentAction
          item={item}
          equipped={equipped}
          level={level}
          pending={pending}
          onEquip={() =>
            void act({
              action: 'equip',
              ...ref,
              equipped: !item.equipped,
            })
          }
        />
      ) : null}
      <Button
        disabled={pending || item.equipped}
        onClick={() =>
          void act({
            action: 'transfer',
            ...ref,
            location: item.location === 'bag' ? 'storage' : 'bag',
          })
        }
      >
        {item.location === 'bag' ? '存入' : '取出'}
      </Button>
      {!item.isLocked && (
        <Button disabled={pending || item.equipped} onClick={onDiscard}>
          丢弃
        </Button>
      )}
    </div>
  );
}
