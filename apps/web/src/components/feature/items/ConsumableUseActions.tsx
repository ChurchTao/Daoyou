import {
  getTalismanActionHref,
  getTalismanActionLabel,
  isAttributeResetTalisman,
  isQiRestoreTalisman,
  isSectMeridianResetTalisman,
} from '@app/components/feature/consumables';
import { useInkUI } from '@app/components/providers/useInkUI';
import { InkButton } from '@app/components/ui/InkButton';
import { InkQuantityInput } from '@app/components/ui/InkQuantityInput';
import { useCultivatorCondition } from '@app/lib/resources/player';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import {
  BEAST_LURE_SEARCHES,
  beastLureCharges,
} from '@daoyou/game-rules/combat/wild';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import { useState } from 'react';
import { useNavigate } from 'react-router';

/** Bag and in-scene use share quantity controls and consumable eligibility. */
export function ConsumableUseActions({
  item,
  pending,
  maxQuantity = 99,
  onUse,
}: {
  item: InventoryView['items'][number];
  pending: boolean;
  maxQuantity?: number;
  onUse: (quantity: number) => void;
}) {
  const [quantity, setQuantity] = useState('1');
  const navigate = useNavigate();
  const { openDialog } = useInkUI();
  const lureCharges = beastLureCharges(useCultivatorCondition().data);
  const definition = itemDefinition(item.definitionId);
  if (item.location !== 'bag') return null;
  if (definition.kind === 'beast_lure') {
    return (
      <InkButton
        disabled={pending}
        onClick={() => {
          if (lureCharges > 0) {
            openDialog({
              title: '引妖香尚有余效',
              content: `还剩 ${lureCharges} 次。再次点燃会把次数回到 ${BEAST_LURE_SEARCHES}。`,
              confirmLabel: '点燃',
              cancelLabel: '留下',
              onConfirm: () => onUse(1),
            });
            return;
          }
          onUse(1);
        }}
      >
        使用
      </InkButton>
    );
  }
  if (definition.kind !== 'consumable') return null;
  const consumable = {
    ...ConsumableFactsSchema.parse(item.instanceData),
    id: item.id,
    quantity: item.quantity,
  };
  const beastFood =
    consumable.spec.kind !== 'talisman' &&
    consumable.spec.operations.some(
      (operation) => operation.type === 'gain_beast_cultivation',
    );
  const actionHref = beastFood
    ? '/game/beasts'
    : getTalismanActionHref(consumable);
  const directUse =
    !beastFood &&
    (consumable.spec.kind !== 'talisman' ||
      isQiRestoreTalisman(consumable) ||
      isAttributeResetTalisman(consumable) ||
      isSectMeridianResetTalisman(consumable));
  const isPillOrFruit =
    consumable.spec.kind === 'pill' || consumable.spec.kind === 'spirit_fruit';
  const max = Math.min(item.quantity, maxQuantity, 99);
  const showQuantity = directUse && isPillOrFruit && max > 1;
  const amount = showQuantity ? Number(quantity) : 1;
  return (
    <>
      {showQuantity ? (
        <InkQuantityInput
          label="服用数量"
          value={quantity}
          onChange={setQuantity}
          max={max}
          disabled={pending}
        />
      ) : null}
      {directUse ? (
        <InkButton
          disabled={
            pending || !Number.isInteger(amount) || amount < 1 || amount > max
          }
          onClick={() => onUse(amount)}
        >
          {isPillOrFruit ? '服用' : '使用'}
        </InkButton>
      ) : actionHref ? (
        <InkButton disabled={pending} onClick={() => navigate(actionHref)}>
          {beastFood
            ? '前往喂养灵兽'
            : (getTalismanActionLabel(consumable) ?? '前往使用')}
        </InkButton>
      ) : null}
    </>
  );
}
