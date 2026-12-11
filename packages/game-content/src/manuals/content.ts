import data from './data/manual-pack.json' with { type: 'json' };
import { loadManualPack } from '@daoyou/game-domain/manuals/authoring';
import type { CharacterManualDefV1 } from '@daoyou/game-domain/manuals';

export const MANUAL_PACK = loadManualPack(data);
export const CHARACTER_MANUALS_V1: readonly CharacterManualDefV1[] = MANUAL_PACK.manuals;
export function manualPassiveId(manualId: string) {
  return `${manualId}.passive`;
}
export function manualRule(manual: CharacterManualDefV1) {
  return MANUAL_PACK.progressions[manual.progressionId];
}
