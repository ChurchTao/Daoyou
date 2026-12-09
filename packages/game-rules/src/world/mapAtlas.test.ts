import {
  getAllMapNodes,
  getMapAreaContent,
  getSectLandmarkBySectId,
} from '@daoyou/game-content/world/map';
import { describe, expect, it } from 'vitest';
import {
  getAtlasAreaLocations,
  getAtlasRegion,
  TIANNAN_ANCHORS,
} from './mapAtlas.js';

describe('world atlas location coverage', () => {
  it('opens 大雷音宗 in the Tiannan atlas under the Taiyue Mountains', () => {
    const landmark = getSectLandmarkBySectId('daleiyin')!;
    expect(getAtlasRegion(landmark)?.id).toBe('tiannan');
    expect(getAtlasAreaLocations('TN_YUE_01')).toContainEqual(landmark);
    expect(getAtlasAreaLocations('DJ_SOUTH_01')).not.toContainEqual(landmark);
    expect(TIANNAN_ANCHORS[landmark.id]).toBeDefined();
  });

  it('resolves authored places, interactions and anchors inside their area', () => {
    for (const area of getAllMapNodes()) {
      const content = getMapAreaContent(area.id);
      if (!content) continue;
      const locationIds = new Set(
        [area, ...getAtlasAreaLocations(area.id)].map(({ id }) => id),
      );
      for (const place of content.places) {
        expect(locationIds.has(place.id)).toBe(false);
        locationIds.add(place.id);
        if (place.scene) {
          const interactions = [
            ...place.scene.npcs,
            ...(place.scene.facilities ?? []),
          ];
          expect(new Set(interactions.map(({ id }) => id)).size).toBe(
            interactions.length,
          );
        }
      }
      for (const [id, [x, y]] of Object.entries(
        content.artwork?.anchors ?? {},
      )) {
        expect(locationIds.has(id), id).toBe(true);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(1);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(1);
      }
    }
  });
});
