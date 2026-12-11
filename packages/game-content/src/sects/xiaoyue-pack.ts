import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/xiaoyue-combat.json' with { type: 'json' };

export function loadXiaoyueCombatPack(data: unknown) {
  return parseCombatPack(data, 'xiaoyue');
}

export const compileXiaoyueCombatPack = compileCombatPack;
export const XIAOYUE_COMBAT = compileCombatPack(loadXiaoyueCombatPack(raw));
