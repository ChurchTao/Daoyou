import { Dialog } from '@app/components/design-system/dialog';
import { consumableFactsOf } from '@daoyou/game-domain/inventory';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import type { RealmType } from '@daoyou/constants/realms';
import type { Consumable } from '@daoyou/game-domain/character';
import { ItemPreview } from '../items/ItemPreview';

interface ConsumableDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  consumable: Consumable;
  viewerRealm?: RealmType;
  viewerCondition?: CultivatorCondition;
}

export function ConsumableDetailModal({
  isOpen,
  onClose,
  consumable,
  viewerRealm,
  viewerCondition,
}: ConsumableDetailModalProps) {
  if (!isOpen) return null;
  return (
    <Dialog.Root
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Surface
        title={<span className="sr-only">{consumable.name}</span>}
      >
        <ItemPreview
          item={{
            name: consumable.name,
            quantity: consumable.quantity,
            definitionId: 'consumable.v1',
            instanceData: consumableFactsOf(consumable),
          }}
          options={{ realm: viewerRealm, condition: viewerCondition }}
        />
      </Dialog.Surface>
    </Dialog.Root>
  );
}
