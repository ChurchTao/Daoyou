import { ConsumableUseActions } from '@app/components/feature/items/ConsumableUseActions';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import type { ConsumableSpec } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import { previewBeastFeeding } from '@daoyou/game-rules/beasts/growth';

type BagItem = InventoryView['items'][number];

function recoveryLimit(
  beast: SummonedBeast,
  spec: ConsumableSpec,
  ownerLevel: number,
) {
  try {
    const { hpRestored, mpRestored, maxQuantity } = previewBeastFeeding(
      beast,
      spec,
      1,
      ownerLevel,
    );
    return hpRestored || mpRestored ? maxQuantity : 0;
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
      !spec.operations.some(
        (operation) =>
          operation.type === 'restore_resource' && operation.value > 0,
      )
    )
      return false;
    limits.set(item.id, recoveryLimit(beast, spec, ownerLevel));
    return true;
  });
  if (!recoveryItems.length)
    return <p className="text-ink-secondary text-sm">储物袋中没有恢复道具。</p>;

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
