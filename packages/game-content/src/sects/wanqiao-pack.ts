import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/wanqiao-combat.json' with { type: 'json' };

export function loadWanqiaoCombatPack(data: unknown) {
  return parseCombatPack(data, 'wanqiao');
}

export const compileWanqiaoCombatPack = compileCombatPack;
export const WANQIAO_COMBAT = compileCombatPack(loadWanqiaoCombatPack(raw));
