import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import {
  getTalismanActionHref,
  getTalismanActionLabel,
  isAttributeResetTalisman,
  isQiRestoreTalisman,
  isSectMeridianResetTalisman,
} from '@app/components/feature/consumables';

import { useCultivatorCondition } from '@app/lib/resources/player';
import { TRADE_RESET_TALISMAN_SCENARIO } from '@daoyou/game-content/social/config';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { isCharacterEdible } from '@daoyou/game-domain/consumables';
import { ConsumableFactsSchema } from '@daoyou/game-domain/inventory';
import {
  BEAST_LURE_SEARCHES,
  beastLureCharges,
} from '@daoyou/game-rules/combat/wild';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import { useState, type ReactNode } from 'react';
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
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const lureCharges = beastLureCharges(useCultivatorCondition().data);
  const definition = itemDefinition(item.definitionId);
  if (item.location !== 'bag') return null;
  if (definition.kind === 'beast_lure') {
    return (
      <>
        <Button
          disabled={pending}
          onClick={() => {
            if (lureCharges > 0) {
              infoDialog.openWithPayload(
                <AlertDialog.Surface
                  title={'引妖香尚有余效'}
                  footer={
                    <DialogActions>
                      <AlertDialog.Close
                        render={<Button variant="secondary" />}
                      >
                        {'取消'}
                      </AlertDialog.Close>
                      <DialogSubmit
                        action={() => onUse(1)}
                        onComplete={() => infoDialog.close()}
                      >
                        {'点燃'}
                      </DialogSubmit>
                    </DialogActions>
                  }
                >
                  {`还剩 ${lureCharges} 次。再次点燃会把次数回到 ${BEAST_LURE_SEARCHES}。`}
                </AlertDialog.Surface>,
              );
              return;
            }
            onUse(1);
          }}
        >
          使用
        </Button>
        <AlertDialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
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
    !isCharacterEdible(consumable);
  const actionHref = beastFood
    ? '/game/beasts'
    : getTalismanActionHref(consumable);
  const directUse =
    !beastFood &&
    (consumable.spec.kind !== 'talisman' ||
      consumable.spec.scenario === TRADE_RESET_TALISMAN_SCENARIO ||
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
        <QuantityInput
          label="服用数量"
          value={quantity}
          onValueChange={setQuantity}
          max={max}
          disabled={pending}
        />
      ) : null}
      {directUse ? (
        <Button
          disabled={
            pending || !Number.isInteger(amount) || amount < 1 || amount > max
          }
          onClick={() => onUse(amount)}
        >
          {isPillOrFruit ? '服用' : '使用'}
        </Button>
      ) : actionHref ? (
        <Button disabled={pending} onClick={() => navigate(actionHref)}>
          {beastFood
            ? '前往喂养灵兽'
            : (getTalismanActionLabel(consumable) ?? '前往使用')}
        </Button>
      ) : null}

      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
