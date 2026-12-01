import { useInkUI } from '@app/components/providers/InkUIProvider';
import { InkButton } from '@app/components/ui/InkButton';
import { useInventoryBag } from '@app/lib/resources/bag';
import {
  useCultivatorCondition,
  useCultivatorIdentity,
} from '@app/lib/resources/player';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { CultivatorDisplaySnapshot } from '@daoyou/game-domain/character';
import type { BodyCultivationTrackPath } from '@daoyou/game-domain/condition';
import { isCharacterEdible } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import {
  getBodyTrackKeyFromPath,
  isBodyCultivationTrackPath,
  isLegacyTemperingTrackPath,
} from '@daoyou/game-rules/body-cultivation/progress';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import { useRef, useState } from 'react';
import { ConsumableUseActions } from './ConsumableUseActions';
import { consumeInventoryItem } from './consumeInventoryItem';
import { BagInventoryItems, InventoryItems } from './InventoryItems';

type Item = InventoryView['items'][number];

/** A filtered view of the shared bag; consumption updates the same resource store. */
export function PillQuickbar({
  disabled,
  onPendingChange,
  trainingTrack,
  resources,
  onUsed,
}: {
  trainingTrack?: BodyCultivationTrackPath | 'marrow_wash';
  resources?: CultivatorDisplaySnapshot['resources'];
  onUsed?: () => void;
  disabled: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const bag = useInventoryBag();
  const profile = useCultivatorIdentity();
  const condition = useCultivatorCondition();
  const { pushToast } = useInkUI();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const title = resources ? '随身药果' : trainingTrack ? '丹药' : '随身丹药';
  const PillInventory =
    resources || trainingTrack ? InventoryItems : BagInventoryItems;
  const unavailable = disabled || pending || bag.isRefreshing || !!bag.error;
  const preferred = new Set<string>();
  const pills = (bag.data?.items ?? []).filter((item) => {
    if (
      item.location !== 'bag' ||
      itemDefinition(item.definitionId).kind !== 'consumable'
    )
      return false;
    const { spec } = ConsumableFactsSchema.parse(item.instanceData);
    if (resources) {
      if (!isCharacterEdible({ spec }) || spec.kind === 'talisman')
        return false;
      if (
        spec.operations.some(
          (op) =>
            (op.type === 'restore_resource' &&
              op.value > 0 &&
              resources[op.resource].current < resources[op.resource].max) ||
            (op.type === 'change_gauge' &&
              op.delta < 0 &&
              (condition.data?.gauges.pillToxicity ?? 0) > 0),
        )
      )
        preferred.add(item.id);
      return true;
    }
    return (
      spec.kind === 'pill' &&
      (!trainingTrack ||
        spec.operations.some((operation) => {
          if (operation.type !== 'advance_track' || operation.value <= 0)
            return false;
          const track =
            isBodyCultivationTrackPath(operation.track) ||
            isLegacyTemperingTrackPath(operation.track)
              ? `body.${getBodyTrackKeyFromPath(operation.track)}`
              : operation.track;
          return track === trainingTrack;
        }))
    );
  });

  if (preferred.size)
    pills.sort(
      (a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id)),
    );

  async function consume(item: Item, quantity: number, close?: () => void) {
    if (busy.current || unavailable) return;
    busy.current = true;
    setPending(true);
    onPendingChange?.(true);
    try {
      const result = await consumeInventoryItem(item, quantity);
      close?.();
      pushToast({ message: result.message, tone: 'success' });
      onUsed?.();
    } catch (error) {
      bag.invalidate();
      close?.();
      pushToast({
        message: error instanceof Error ? error.message : '服用失败，请重试。',
        tone: 'danger',
      });
    } finally {
      busy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return (
    <section
      aria-label={title}
      className={
        resources
          ? 'border-ink/15 space-y-2 border-t border-dashed pt-2'
          : 'border-ink/15 space-y-3 border-t pt-4'
      }
    >
      <h2
        className={resources ? 'text-sm font-semibold' : 'text-sm font-medium'}
      >
        {title}
      </h2>
      {bag.error ? (
        <div role="alert" className="text-crimson text-sm">
          {bag.error}{' '}
          <InkButton onClick={() => void bag.reload()}>重试</InkButton>
        </div>
      ) : !bag.data ? (
        <p role="status" className="text-ink-secondary text-sm">
          正在读取……
        </p>
      ) : pills.length ? (
        <div className={resources ? undefined : 'max-w-xl'}>
          <PillInventory
            items={pills}
            compact
            quickTouchHint={!!resources && !unavailable}
            className={
              trainingTrack
                ? 'grid-cols-[repeat(auto-fill,6rem)] gap-2 sm:grid-cols-[repeat(auto-fill,6rem)]'
                : undefined
            }
            slotProps={(item) => ({
              className: trainingTrack
                ? '[&_.line-clamp-2]:text-xs [&_.line-clamp-2]:leading-4'
                : undefined,
              disabled: pending,
              quickOnTouch: !!resources && !unavailable,
              onQuickAction:
                resources && item && !unavailable
                  ? () => void consume(item, 1)
                  : undefined,
              previewOptions: {
                realm: profile.data?.cultivator.realm,
                condition: condition.data ?? undefined,
              },
              children: item
                ? (close) => (
                    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
                      <ConsumableUseActions
                        key={`${item.id}:${item.revision}`}
                        item={item}
                        pending={unavailable}
                        onUse={(quantity) =>
                          void consume(item, quantity, close)
                        }
                      />
                    </div>
                  )
                : undefined,
            })}
          />
        </div>
      ) : (
        <p className="text-ink-secondary py-2 text-sm">
          {resources
            ? '储物袋中没有可服用的丹药或灵果。'
            : trainingTrack
              ? '暂无可用丹药'
              : '暂无丹药'}
        </p>
      )}
    </section>
  );
}
