import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/lingxiao-combat.json' with { type: 'json' };

export function loadLingxiaoCombatPack(data: unknown) {
  return parseCombatPack(data, 'lingxiao');
}

export const compileLingxiaoCombatPack = compileCombatPack;
export const LINGXIAO_COMBAT = compileCombatPack(loadLingxiaoCombatPack(raw));
