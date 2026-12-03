import type { DaoEquipmentSlot } from '../equipment/types.js';

export interface ItemDefinition {
  id: string;
  name: string;
  kind:
    | 'mystery_bag'
    | 'beast_book'
    | 'beast_refinement'
    | 'beast_rejuvenation'
    | 'beast_lure'
    | 'equipment'
    | 'blueprint'
    | 'material'
    | 'manual_jade'
    | 'formation_manual'
    | 'inscription'
    | 'consumable'
    | 'seed';
  stackLimit: number;
  skillId?: string;
  manualId?: string;
  patternId?: string;
  slot?: DaoEquipmentSlot;
  level?: number;
}
