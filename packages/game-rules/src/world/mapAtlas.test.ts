import {
  getAllMapNodes,
  getMapAreaContent,
} from '@daoyou/game-content/world/map';
import { describe, expect, it } from 'vitest';
import { getAtlasAreaLocations } from './mapAtlas.js';

describe('world atlas location coverage', () => {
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
