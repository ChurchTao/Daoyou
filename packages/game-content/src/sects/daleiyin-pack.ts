import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/daleiyin-combat.json' with { type: 'json' };
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadDaleiyinCombat(data: unknown, learning = SECT_SKILL_LEARNING) {
  return compileCombatPack(parseCombatPack(data, 'daleiyin', learning), learning);
}

export const DALEIYIN_COMBAT = loadDaleiyinCombat(raw);
