import { applyBlackMarketBeliefPatch } from './belief.js';

const belief = {
  confidence: 'medium' as const,
  beliefSummary: '货主仍相信自己的原判断。',
  clueInterpretations: [
    { observationId: 'surface-a', interpretation: '原有解释' },
  ],
};

describe('black market belief patch', () => {
  it('moves confidence by one level and clamps at the bounds', () => {
    expect(
      applyBlackMarketBeliefPatch({
        belief,
        patch: {
          confidenceDelta: 1,
          interpretationUpdates: [],
        },
        relevantObservationIds: new Set(),
        negativeChangeAllowed: false,
        summaryChangeAllowed: true,
      }).belief.confidence,
    ).toBe('high');

    expect(
      applyBlackMarketBeliefPatch({
        belief: { ...belief, confidence: 'high' },
        patch: {
          confidenceDelta: 1,
          interpretationUpdates: [],
        },
        relevantObservationIds: new Set(),
        negativeChangeAllowed: false,
        summaryChangeAllowed: true,
      }).belief.confidence,
    ).toBe('high');
  });

  it('drops unsupported negative confidence changes', () => {
    const result = applyBlackMarketBeliefPatch({
      belief,
      patch: {
        confidenceDelta: -1,
        beliefSummary: '货主已经动摇。',
        interpretationUpdates: [],
      },
      relevantObservationIds: new Set(),
      negativeChangeAllowed: false,
      summaryChangeAllowed: false,
    });

    expect(result).toEqual({ belief, changed: false });
  });
});
