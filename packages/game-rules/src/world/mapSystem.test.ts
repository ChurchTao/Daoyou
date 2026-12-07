import { PRODUCTION_SECT_IDS } from '../sect-organization/production/productionRuntime.js';
import { describe, expect, it } from 'vitest';
import { getAllMapNodes, getAllSectLandmarks } from '@daoyou/game-content/world/map';
import { canChallengeDungeonRealm } from './dungeon.js';

describe('resolveDungeonMapConfig', () => {
  it('allows dungeon challenges only up to the player realm', () => {
    expect(canChallengeDungeonRealm('筑基', '炼气')).toBe(true);
    expect(canChallengeDungeonRealm('筑基', '筑基')).toBe(true);
    expect(canChallengeDungeonRealm('筑基', '金丹')).toBe(false);
  });

  it('connects every production sect to one valid world-map landmark', () => {
    const landmarks = getAllSectLandmarks();
    const mainNodeIds = new Set(getAllMapNodes().map((node) => node.id));
    expect(landmarks).toHaveLength(PRODUCTION_SECT_IDS.length);
    expect(new Set(landmarks.map((landmark) => landmark.id)).size).toBe(
      landmarks.length,
    );
    expect([...landmarks.map((landmark) => landmark.sect_id)].sort()).toEqual(
      [...PRODUCTION_SECT_IDS].sort(),
    );
    expect(
      landmarks.every((landmark) => mainNodeIds.has(landmark.parent_id)),
    ).toBe(true);
  });
});
