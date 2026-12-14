import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/wuxiang-combat.json' with { type: 'json' };

export function loadWuxiangCombatPack(data: unknown) {
  return parseCombatPack(data, 'wuxiang');
}

export const compileWuxiangCombatPack = compileCombatPack;
export const WUXIANG_COMBAT = compileCombatPack(loadWuxiangCombatPack(raw));
