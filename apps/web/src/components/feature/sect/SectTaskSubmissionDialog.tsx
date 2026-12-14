import { Button } from '@app/components/design-system/button';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Notice } from '@app/components/design-system/notice';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import { CraftInventoryPanel } from '@app/components/feature/items/CraftInventoryPanel';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import {
  inventoryFilterActive,
  matchesInventoryFilters,
  type InventoryFilter,
} from '@app/components/feature/items/inventoryFilterModel';
import { useInventoryBag } from '@app/lib/resources/bag';
import { useCraftStorage } from '@app/lib/resources/craftStorage';
import { fetchSectSubmissionCandidates } from '@app/lib/sect/sectClient';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type {
  SectSubmissionCandidatesData,
  SectTaskViewData,
} from '@daoyou/contracts/sect';
import { describeSectDeliveryRequirement } from '@daoyou/game-rules/sect-organization';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SectTaskViewAction } from './SectTaskActions';
import { useSectTaskInteraction } from './SectTaskInteractionProvider';

type BagItem = InventoryView['items'][number];
export function SectTaskSubmissionDialog(props: {
  open: boolean;
  task: SectTaskViewData;
  action: SectTaskViewAction;
  onClose(): void;
}) {
  return props.open ? <OpenSubmission key={props.task.id} {...props} /> : null;
}

function OpenSubmission({
  task,
  action,
  onClose,
}: {
  task: SectTaskViewData;
  action: SectTaskViewAction;
  onClose(): void;
}) {
  const bagQuery = useInventoryBag();
  const bag = bagQuery.data;
  const bagUnavailable = !bag || bagQuery.isRefreshing || !!bagQuery.error;
  const [source, setSource] = useState<'bag' | 'storage'>('bag');
  const [filter, setFilter] = useState<InventoryFilter>({
    kind:
      task.requirement?.kind === 'pill'
        ? 'consumable'
        : (task.requirement?.kind ?? 'all'),
  });
  const storage = useCraftStorage(filter, source === 'storage');
  const inventoryView = source === 'bag' ? bag : storage.view;
  const inventoryError = source === 'bag' ? bagQuery.error : storage.error;
  const inventoryLoading =
    source === 'bag' ? bagQuery.isRefreshing : storage.loading;
  const [data, setData] = useState<SectSubmissionCandidatesData>();
  const [selections, setSelections] = useState<
    Array<{ item: BagItem; quantity: string }>
  >([]);
  const [error, setError] = useState('');
  const [bagOpen, setBagOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const { busy, execute } = useSectTaskInteraction();
  const requirement = data?.requirement ?? task.requirement;
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const candidates = await fetchSectSubmissionCandidates(task.definitionId);
      setData(candidates);
      setSelections([]);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '读取失败');
    } finally {
      setLoading(false);
    }
  }, [task.definitionId]);
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
  }, [refresh]);
  if (!requirement) return null;
  const total = selections.reduce((sum, s) => sum + Number(s.quantity), 0);
  function reasonFor(item: BagItem) {
    const candidate = data?.items.find((c) => c.item.id === item.id);
    return candidate?.eligible
      ? ''
      : (candidate?.violations.map((v) => v.message).join('；') ??
          '此物不符合委托类型');
  }
  function choose(item: BagItem) {
    if (
      pending.current ||
      busy ||
      loading ||
      inventoryLoading ||
      !!inventoryError
    )
      return;
    const reason = reasonFor(item);
    if (reason) {
      setError(reason);
      return;
    }
    setError('');
    setSelections((current) => {
      if (current.some((s) => s.item.id === item.id))
        return current.filter((s) => s.item.id !== item.id);
      const selection = { item, quantity: '1' };
      return requirement!.kind === 'material'
        ? [...current, selection]
        : [selection];
    });
  }
  const valid =
    (selections.every((s) => s.item.location === 'storage') ||
      !bagUnavailable) &&
    !loading &&
    total === requirement.quantity &&
    selections.length > 0 &&
    selections.every(
      (s) =>
        (s.item.location === 'storage' ||
          bag!.items.some(
            (item) =>
              item.id === s.item.id && item.revision === s.item.revision,
          )) &&
        Number.isInteger(Number(s.quantity)) &&
        Number(s.quantity) > 0 &&
        Number(s.quantity) <= s.item.quantity,
    );
  async function submit() {
    if (!valid || pending.current || busy) return;
    const items = selections.map((s) => ({
      itemId: s.item.id,
      revision: s.item.revision,
      quantity: Number(s.quantity),
    }));
    const key = JSON.stringify(items);
    if (attempt.current?.key !== key)
      attempt.current = { key, id: crypto.randomUUID() };
    pending.current = true;
    try {
      const result = await execute(
        task,
        action,
        { items },
        undefined,
        attempt.current.id,
      );
      if (result) onClose();
      else {
        bagQuery.invalidate();
        storage.reload();
        await refresh();
      }
    } finally {
      pending.current = false;
    }
  }
  const inventory = (
    <CraftInventoryPanel
      source={source}
      onSource={setSource}
      view={inventoryView}
      loading={inventoryLoading}
      error={inventoryError}
      filter={filter}
      onFilter={(value) => {
        setFilter(value);
        storage.setPage(0);
      }}
      onPage={storage.setPage}
      onReload={() => {
        if (source === 'bag') void bagQuery.reload();
        else storage.reload();
        void refresh();
      }}
    >
      <InventoryItems
        location={source}
        compact={source === 'bag' && inventoryFilterActive(filter)}
        items={
          source === 'bag' && inventoryFilterActive(filter)
            ? (inventoryView?.items ?? []).filter((item) =>
                matchesInventoryFilters(item, filter),
              )
            : (inventoryView?.items ?? [])
        }
        slotProps={(item) => ({
          disabled:
            !item || busy || loading || inventoryLoading || !!inventoryError,
          badge: item && !reasonFor(item) ? { text: '可选' } : undefined,
          selected: !!item && selections.some((s) => s.item.id === item.id),
          onQuickAction:
            item && !reasonFor(item) ? () => choose(item) : undefined,
          children: item
            ? (close) => (
                <div className="space-y-2">
                  {reasonFor(item) ? (
                    <p className="text-sm">{reasonFor(item)}</p>
                  ) : null}
                  <Button
                    disabled={
                      busy ||
                      loading ||
                      inventoryLoading ||
                      !!inventoryError ||
                      !!reasonFor(item)
                    }
                    onClick={() => {
                      choose(item);
                      close();
                    }}
                  >
                    选择／移出
                  </Button>
                </div>
              )
            : undefined,
        })}
      />
    </CraftInventoryPanel>
  );
  return (
    <Dialog.Root
      busy={busy}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!busy && !pending.current) {
              if (bagOpen) setBagOpen(false);
              else onClose();
            }
          })();
      }}
    >
      <Dialog.Surface
        title={`移交 · ${task.presentation.title}`}
        size="full"
        footer={
          <DialogActions>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || loading || !valid}
              loading={busy}
              onClick={() => void submit()}
            >
              确认交付
            </Button>
          </DialogActions>
        }
      >
        <div className="grid min-w-0 gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-4 lg:sticky lg:top-0 lg:self-start">
            <p className="text-sm leading-7">
              {describeSectDeliveryRequirement(requirement)}
            </p>
            {loading ? <p className="text-sm">正在查验物品…</p> : null}
            {error || bagQuery.error ? (
              <Notice tone="warning">{error || bagQuery.error}</Notice>
            ) : null}
            <div className="lg:hidden">
              <Button
                disabled={busy || loading}
                onClick={() => setBagOpen(true)}
              >
                选择物品
              </Button>
            </div>
            {selections.map(({ item, quantity }) => (
              <div key={item.id} className="flex items-center gap-3">
                <div className="w-16 shrink-0">
                  <ItemSlot item={item} className="w-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{item.name}</p>
                  <QuantityInput
                    label="交付数量"
                    max={Math.min(item.quantity, requirement.quantity)}
                    value={quantity}
                    disabled={busy}
                    onValueChange={(value) =>
                      setSelections((current) =>
                        current.map((s) =>
                          s.item.id === item.id ? { ...s, quantity: value } : s,
                        ),
                      )
                    }
                  />
                </div>
                <Button disabled={busy} onClick={() => choose(item)}>
                  移出
                </Button>
              </div>
            ))}
            <p className="text-ink-secondary text-sm">
              已选{' '}
              <span className="font-mono">
                {total} / {requirement.quantity}
              </span>
              ；超出最低要求不会增加奖励。
            </p>
          </div>
          <section className="hidden min-w-0 lg:block" aria-label="选择物品">
            {inventory}
          </section>
        </div>
        <Drawer.Root
          open={bagOpen}
          onOpenChange={(open) => {
            if (!open) (() => setBagOpen(false))();
          }}
        >
          <Drawer.Surface layout="workspace" title="选择物品" size="sm">
            {inventory}
          </Drawer.Surface>
        </Drawer.Root>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
