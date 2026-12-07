import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import {
  createEmptySectCombatProgressV6,
  createFreshCombatV6MethodLevels,
} from './build-state.js';

describe('combat-v6 Phase 7B build state', () => {
  test('creates a fresh level-one, empty two-path build without mutating levels', () => {
    const levels = createFreshCombatV6MethodLevels('youdu');
    const before = structuredClone(levels);
    const pathId = COMBAT_V6_SECT_DEFINITIONS.youdu.paths[1].id;
    const progress = createEmptySectCombatProgressV6('youdu', pathId, levels);
    expect(progress.activePathId).toBe(pathId);
    expect(progress.meridianDepth).toBe(0);
    expect(progress.meridianLoadouts).toHaveLength(2);
    expect(progress.meridianLoadouts.every((loadout) => loadout.nodeIds.length === 0)).toBe(true);
    expect(levels).toEqual(before);
  });
});
