import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/guanghan-combat.json' with { type: 'json' };
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadGuanghanCombat(data: unknown, learning = SECT_SKILL_LEARNING) {
  return compileCombatPack(parseCombatPack(data, 'guanghan', learning), learning);
}

export const GUANGHAN_COMBAT = loadGuanghanCombat(raw);
