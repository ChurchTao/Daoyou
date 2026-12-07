import { describe, expect, it } from 'vitest';

import { TALISMAN_SCENARIO_OPTIONS } from '@daoyou/game-domain/consumables';

describe('talisman scenarios', () => {
  it('does not assign the same keyword to multiple scenarios', () => {
    const values = TALISMAN_SCENARIO_OPTIONS.map((option) => option.value);

    expect(new Set(values).size).toBe(values.length);
  });
});
