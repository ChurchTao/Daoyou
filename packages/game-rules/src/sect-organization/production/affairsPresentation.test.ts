import { describe, expect, it } from 'vitest';
import { PRODUCTION_SECT_PRESENTATIONS } from './productionRuntime.js';

describe('production sect affairs presentations', () => {
  it('exposes only the gate and formation to foreign visitors', () => {
    for (const presentation of Object.values(PRODUCTION_SECT_PRESENTATIONS)) {
      const visitorHotspots = presentation.map.hotspots
        .filter((hotspot) => hotspot.visitor)
        .map((hotspot) => hotspot.id)
        .sort();

      expect(visitorHotspots).toEqual(['formation', 'gate']);
    }
  });
});
