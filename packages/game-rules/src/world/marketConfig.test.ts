import { describe, expect, it } from 'vitest';

import {
  getMarketConfigByNodeId,
  validateLayerAccess,
} from './marketConfig.js';

describe('marketConfig display helpers', () => {
  it('keeps early equipment stock accessible only through its intended layers', () => {
    const config = getMarketConfigByNodeId('TN_BAIQI_01');
    expect(validateLayerAccess('炼气', 'common', config).allowed).toBe(true);
    expect(validateLayerAccess('炼气', 'treasure', config).allowed).toBe(false);
    expect(validateLayerAccess('筑基', 'treasure', config).allowed).toBe(true);
    expect(validateLayerAccess('元婴', 'heaven', config).allowed).toBe(false);
    expect(validateLayerAccess('筑基', 'black', config).allowed).toBe(false);
  });
});
