import { loadCombatDefinitions } from '../../sects/asset-combat.js';
import data from './data/standard-combat.json' with { type: 'json' };

const definitions = loadCombatDefinitions(data, 'combat/enemies/data/standard-combat.json', 'enemy');
export const STANDARD_ENEMY_SKILLS = definitions.skills;
export const STANDARD_ENEMY_STATUSES = definitions.statuses;
