import { enemyPackSchema } from '@daoyou/game-domain/combat/enemies';
import { EXORCISM_SKILLS, EXORCISM_STATUS_DEFS } from '../../dungeon/exorcism/skills.js';
import { HUNT_SKILLS, HUNT_STATUSES } from '../../hunts/combat.js';
import { validateCombatContent } from '../../sects/asset-combat.js';
import { statusReferences } from '../../sects/status-references.js';
import { STANDARD_ENEMY_SKILLS, STANDARD_ENEMY_STATUSES } from './abilities.js';
import data from './data/standard-kits.json' with { type: 'json' };

export const STANDARD_ENEMY_KITS = validateCombatContent(enemyPackSchema.shape.kits, data, 'combat/enemies/data/standard-kits.json');
export const CHARGED_SPELL_KIT = STANDARD_ENEMY_KITS.find(kit => kit.id === 'charged-spell')!;

const sharedIds = new Set(
  STANDARD_ENEMY_KITS.flatMap(({ actions }) =>
    (actions ?? []).flatMap(({ skill }) => (skill ? [skill] : [])),
  ),
);
const sharedSkills = [...HUNT_SKILLS, ...EXORCISM_SKILLS].filter(({ id }) => sharedIds.has(id));
const sharedStatuses = statusReferences(sharedSkills);

export const STANDARD_ENEMY_DEFINITIONS = {
  skills: [...STANDARD_ENEMY_SKILLS, ...sharedSkills],
  statuses: [
    ...STANDARD_ENEMY_STATUSES,
    ...[...HUNT_STATUSES, ...EXORCISM_STATUS_DEFS].filter(({ id }) => sharedStatuses.has(id)),
  ],
};
