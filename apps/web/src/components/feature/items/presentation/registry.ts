import { itemDefinition } from '@daoyou/game-rules/inventory';
import type { ItemDefinition } from '@daoyou/game-domain/inventory';
import {
  beastBookAdapter,
  blueprintAdapter,
  manualAdapter,
  materialAdapter,
  refinementAdapter,
  beastLureAdapter,
  rejuvenationAdapter,
  seedAdapter,
} from './basic';
import { consumableAdapter } from './consumable';
import { equipmentAdapter } from './equipment';
import { inscriptionAdapter } from './inscription';
import { formationManualAdapter } from './formationManual';
import { mysteryBagAdapter } from './mysteryBag';
import type { DisplayItem, ItemAdapter } from './types';

const adapters = {
  equipment: equipmentAdapter,
  consumable: consumableAdapter,
  blueprint: blueprintAdapter,
  material: materialAdapter,
  seed: seedAdapter,
  manual_jade: manualAdapter,
  formation_manual: formationManualAdapter,
  inscription: inscriptionAdapter,
  beast_book: beastBookAdapter,
  beast_refinement: refinementAdapter,
  beast_rejuvenation: rejuvenationAdapter,
  beast_lure: beastLureAdapter,
  mystery_bag: mysteryBagAdapter,
} satisfies Record<ItemDefinition['kind'], ItemAdapter>;

export function resolveItemPresentation(item: DisplayItem) {
  const definition = itemDefinition(item.definitionId);
  return adapters[definition.kind](item, definition);
}
