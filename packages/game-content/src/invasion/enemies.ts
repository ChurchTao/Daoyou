import { loadCombatDefinitions } from '../sects/asset-combat.js';
import { loadEnemyCatalog } from '../combat/enemies/catalog.js';
import panelTraits from '../combat/enemies/data/panel-traits.v1.json' with { type: 'json' };
import training from '../combat/enemies/data/training.json' with { type: 'json' };
import {
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '../combat/enemies/kits.js';
import {
  PANEL_HEALING_KITS,
  PANEL_HEALING_SKILLS,
  RANDOM_ENEMY_KITS,
  RANDOM_ENEMY_PASSIVES,
  STAGGERED_OFFENSE_KITS,
  STAGGERED_OFFENSE_SKILLS,
} from '../combat/enemies/random-kits.js';
import combat from './data/enemy-combat.json' with { type: 'json' };
import enemies from './data/enemies.json' with { type: 'json' };
import roster from './data/roster.json' with { type: 'json' };
import roundPressure from './data/round-pressure.json' with { type: 'json' };
import { loadInvasionRoster } from './roster.js';

const pressure = loadCombatDefinitions(roundPressure, 'invasion/data/round-pressure.json', 'invasion');
const enemyCombat = loadCombatDefinitions(combat, 'invasion/data/enemy-combat.json', 'invasion');
const catalog = loadEnemyCatalog(
  {
    ...training,
    ...enemies,
    statTraits: { ...training.statTraits, ...panelTraits },
    kits: [
      ...STANDARD_ENEMY_KITS,
      ...enemies.kits,
      ...RANDOM_ENEMY_KITS,
      ...PANEL_HEALING_KITS,
      ...STAGGERED_OFFENSE_KITS,
    ],
  },
  {
    skills: [
      ...STANDARD_ENEMY_DEFINITIONS.skills,
      ...pressure.skills,
      ...enemyCombat.skills,
      ...RANDOM_ENEMY_PASSIVES,
      ...PANEL_HEALING_SKILLS,
      ...STAGGERED_OFFENSE_SKILLS,
    ],
    statuses: [...STANDARD_ENEMY_DEFINITIONS.statuses, ...pressure.statuses, ...enemyCombat.statuses],
  },
  'invasion/data/enemies.json',
);

export const INVASION_ENEMY_CONTENT = {
  catalog,
  roster: loadInvasionRoster(catalog, roster),
};
