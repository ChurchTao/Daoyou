import { describe, expect, it } from 'vitest';
import {
  calculateAlchemyAnalysisQiCost,
  calculateAlchemyCraftQiCost,
} from './alchemyCost.js';

describe('alchemy qi payments', () => {
  it('upfront and completion payments sum to the exact qi cost', () => {
    for (const [total, upfront, remaining] of [
      [1, 1, 0],
      [2, 1, 1],
      [7, 3, 4],
      [10, 3, 7],
      [33, 10, 23],
      [85, 26, 59],
    ] as const) {
      expect(calculateAlchemyAnalysisQiCost(total)).toBe(upfront);
      expect(calculateAlchemyCraftQiCost(total, upfront)).toBe(remaining);
      expect(upfront + remaining).toBe(total);
    }
  });
});
