import { describe, expect, it } from 'vitest';
import { getAtlasLocations } from './mapAtlas.js';
import {
  ATLAS_CATEGORY_IDS,
  matchesAtlasCategories,
  parseAtlasCategories,
} from './mapAtlasCategories.js';

describe('atlas single-purpose locations', () => {
  it('assigns exactly one purpose to every location, with no overlapping gameplay configuration', () => {
    const nodes = getAtlasLocations();
    for (const node of nodes) {
      expect(
        ATLAS_CATEGORY_IDS.filter((category) =>
          matchesAtlasCategories(node, [category]),
        ),
        node.id,
      ).toHaveLength(1);
      expect(matchesAtlasCategories(node, [])).toBe(true);
      const functions =
        'sect_id' in node
          ? [true]
          : [
              !!node.wild_encounter_id,
              !!node.dungeon_config,
              'market_config' in node && !!node.market_config?.enabled,
            ];
      expect(functions.filter(Boolean).length, node.id).toBeLessThanOrEqual(1);
    }
  });

  it('canonicalizes URL filters and safely ignores removed categories', () => {
    expect(parseAtlasCategories('dungeon,wild,wild,city')).toEqual([
      'wild',
      'dungeon',
    ]);
    for (const value of [null, '', 'all', 'unknown', 'city'])
      expect(parseAtlasCategories(value)).toEqual([]);
  });
});
