import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/youdu-combat.json' with { type: 'json' };

export function loadYouduCombatPack(data: unknown) {
  return parseCombatPack(data, 'youdu');
}

export const compileYouduCombatPack = compileCombatPack;
export const YOUDU_COMBAT = compileCombatPack(loadYouduCombatPack(raw));
