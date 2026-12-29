import { z } from 'zod';
import { enemyPackSchema } from '@daoyou/game-domain/combat/enemies';
import { loadCombatDefinitions, validateCombatContent } from '../../sects/asset-combat.js';
import { loadEnemyCatalog } from './catalog.js';
import definitions from './data/duel-combat.json' with { type: 'json' };
import kits from './data/duel-kits.json' with { type: 'json' };

export const DUEL_DEFINITIONS = loadCombatDefinitions(definitions, 'combat/enemies/data/duel-combat.json', 'duel');
export const DUEL_KITS = validateCombatContent(enemyPackSchema.shape.kits, kits, 'combat/enemies/data/duel-kits.json');
export const DUEL_ARTS = loadEnemyCatalog({
  formatVersion: 1,
  revision: 'duel-arts-v1',
  templates: [],
  kits: DUEL_KITS,
}, DUEL_DEFINITIONS, '单人试招');

export const duelKitIds = z.array(
  z.string().refine(id => DUEL_KITS.some(kit => kit.id === id), '未知试招技能包'),
).min(1);
