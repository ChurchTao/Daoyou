import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/bailu-combat.json' with { type: 'json' };

export function loadBailuCombatPack(data: unknown) {
  return parseCombatPack(data, 'bailu');
}

export const compileBailuCombatPack = compileCombatPack;
export const BAILU_COMBAT = compileCombatPack(loadBailuCombatPack(raw));
