import { ConsumableUseActions } from '@app/components/feature/items/ConsumableUseActions';
import { consumeInventoryItem } from '@app/components/feature/items/consumeInventoryItem';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import { useInventoryBag } from '@app/lib/resources/bag';
import {
  useCultivatorCondition,
  useCultivatorIdentity,
} from '@app/lib/resources/player';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { isCharacterEdible } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import { useRef, useState } from 'react';

export function ExorcismFoodBar({
  processing,
  onUsed,
}: {
  processing: boolean;
  onUsed: () => Promise<void>;
}) {
  const bag = useInventoryBag();
  const profile = useCultivatorIdentity();
  const condition = useCultivatorCondition();
  const { pushToast } = useInkUI();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const edibleItems = (bag.data?.items ?? []).filter((item) => {
    if (item.definitionId !== 'consumable.v1' || item.location !== 'bag')
      return false;
    const facts = ConsumableFactsSchema.safeParse(item.instanceData);
    return facts.success && isCharacterEdible(facts.data);
  });

  const use = async (
    entry: InventoryView['items'][number],
    quantity: number,
    close: () => void,
  ) => {
    if (busy.current || processing) return;
    busy.current = true;
    setPending(true);
    try {
      await consumeInventoryItem(entry, quantity);
      close();
      pushToast({ message: `已服用${entry.name}。`, tone: 'success' });
    } catch (error) {
      close();
      pushToast({
        message: error instanceof Error ? error.message : '服药结果未确认',
        tone: 'warning',
      });
    } finally {
      // 成败都以服务端为准，不自动重试。
      await Promise.all([bag.reload(), onUsed()]);
      busy.current = false;
      setPending(false);
    }
  };

  return (
    <section aria-label="丹药与灵果" className="space-y-2">
      <div>
        <h3 className="text-sm font-medium">丹药与灵果</h3>
        <p className="text-ink-secondary text-xs leading-5">战斗中不能服药。</p>
      </div>
      {!bag.data ? null : edibleItems.length ? (
        <InventoryItems
          items={edibleItems}
          compact
          className="grid-cols-[repeat(auto-fill,4.5rem)] gap-1.5 sm:grid-cols-[repeat(auto-fill,4.5rem)]"
          slotProps={(item) => ({
            disabled: pending || processing,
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
                      pending={pending || processing}
                      onUse={(quantity) => void use(item, quantity, close)}
                    />
                  </div>
                )
              : undefined,
          })}
        />
      ) : (
        <p className="text-ink-secondary text-xs">
          储物袋里没有可服用的丹药或灵果。
        </p>
      )}
    </section>
  );
}
