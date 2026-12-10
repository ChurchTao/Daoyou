import { ContentState } from '@app/components/design-system/content-state';
import { ConsumableUseActions } from '@app/components/feature/items/ConsumableUseActions';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { isBeastRecoveryEffect, type ConsumableSpec } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import { previewBeastFeeding } from '@daoyou/game-rules/beasts/growth';

type BagItem = InventoryView['items'][number];

function feedingLimit(
  beast: SummonedBeast,
  spec: ConsumableSpec,
  ownerLevel: number,
) {
  try {
    const { maxQuantity } = previewBeastFeeding(
      beast,
      spec,
      1,
      ownerLevel,
    );
    return maxQuantity;
  } catch {
    return 0;
  }
}

export default function BeastQuickRecoveryItems({
  items,
  beast,
  ownerLevel,
  disabled,
  onFeed,
}: {
  items: readonly BagItem[];
  beast: SummonedBeast;
  ownerLevel: number;
  disabled: boolean;
  onFeed: (item: BagItem, quantity: number, close: () => void) => void;
}) {
  const limits = new Map<string, number>();
  const recoveryItems = items.filter((item) => {
    if (
      item.definitionId !== 'consumable.v1' ||
      item.location !== 'bag' ||
      item.quantity <= 0
    )
      return false;
    const parsed = ConsumableFactsSchema.safeParse(item.instanceData);
    if (!parsed.success) return false;
    const { spec } = parsed.data;
    if (
      spec.kind === 'talisman' ||
      !spec.operations.some(isBeastRecoveryEffect)
    )
      return false;
    limits.set(item.id, feedingLimit(beast, spec, ownerLevel));
    return true;
  });
  if (!recoveryItems.length)
    return (
      <ContentState kind="empty">储物袋中没有恢复或延寿的药果。</ContentState>
    );

  return (
    <InventoryItems
      items={recoveryItems}
      compact
      slotProps={(item) => ({
        previewOptions: { beastFeeding: true },
        children: item
          ? (close) => (
              <div className="flex flex-wrap items-center gap-1 text-sm">
                <ConsumableUseActions
                  key={`${item.id}:${item.revision}:${beast.id}`}
                  item={item}
                  maxQuantity={limits.get(item.id) ?? 0}
                  pending={disabled}
                  onUse={(quantity) => onFeed(item, quantity, close)}
                />
              </div>
            )
          : undefined,
      })}
    />
  );
}
