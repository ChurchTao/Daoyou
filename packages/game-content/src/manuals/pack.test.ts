import { describe, expect, it } from 'vitest';
import { loadManualPack } from '@daoyou/game-domain/manuals/authoring';
import data from './data/manual-pack.json' with { type: 'json' };

describe('manual content pack', () => {
  it('rejects invalid or unresolved manual effects', () => {
    for (const [_, type, valueAt9] of [
      ['advanced damage reduction above 50%', 'dotMitigation', 0.51],
      ['basic damage reduction above 20%', 'mitigation', 0.21],
      ['probability above 100%', 'selfCleanse', 1.01],
      ['unbounded script', 'script', 0.1],
    ] as const) {
      const copy = structuredClone(data);
      copy.manuals[24].mechanism = {
        type,
        condition: 'always',
        valueAt1: 0.01,
        valueAt9,
        ...(type === 'mitigation' ? { kinds: ['physical'] } : {}),
      };
      expect(() => loadManualPack(copy)).toThrow();
    }
  });

  it('allows a growing cleanse probability without allowing arbitrary formulas', () => {
    const copy = structuredClone(data);
    copy.manuals[24].mechanism = {
      type: 'selfCleanse',
      condition: 'always',
      valueAt1: 0.2,
      valueAt9: 0.5,
    };
    expect(() => loadManualPack(copy)).not.toThrow();
    Object.assign(copy.manuals[24].mechanism, { formula: 'self.maxHp' });
    expect(() => loadManualPack(copy)).toThrow();
  });
});
