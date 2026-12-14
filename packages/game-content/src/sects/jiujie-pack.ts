import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/jiujie-combat.json' with { type: 'json' };
import { SECT_SKILL_LEARNING } from './skill-learning.js';

export function loadJiujieCombat(data: unknown, learning = SECT_SKILL_LEARNING) {
  return parseCombatPack(data, 'jiujie', learning);
}

export const compileJiujieCombat = compileCombatPack;
export const JIUJIE_COMBAT = compileCombatPack(loadJiujieCombat(raw));
