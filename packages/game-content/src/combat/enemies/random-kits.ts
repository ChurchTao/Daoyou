import { BEAST_SKILLS } from '../../beasts/content.js';
import { loadCombatDefinitions } from '../../sects/asset-combat.js';
import panelHealing from './data/panel-healing.v1.json' with { type: 'json' };
import randomKits from './data/random-kits.v1.json' with { type: 'json' };
import staggeredOffense from './data/staggered-offense.v1.json' with { type: 'json' };

export const RANDOM_ENEMY_KITS = randomKits;
const sharedPassiveIds = new Set(
  randomKits.flatMap(({ passives }) => passives ?? []),
);
export const RANDOM_ENEMY_PASSIVES = BEAST_SKILLS.filter(({ id }) =>
  sharedPassiveIds.has(id),
);
export const PANEL_HEALING_KITS = panelHealing.kits;
export const PANEL_HEALING_SKILLS = loadCombatDefinitions({
  formatVersion: 1, skills: panelHealing.skills, statuses: [],
}, 'combat/enemies/data/panel-healing.v1.json', 'enemy').skills;
export const STAGGERED_OFFENSE_KITS = staggeredOffense.kits;
export const STAGGERED_OFFENSE_SKILLS = loadCombatDefinitions({
  formatVersion: 1, skills: staggeredOffense.skills, statuses: [],
}, 'combat/enemies/data/staggered-offense.v1.json', 'enemy').skills;
