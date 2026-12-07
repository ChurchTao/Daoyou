import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { describe, expect, it } from 'vitest';
import { normalizeBodyCultivationState } from './normalize.js';

function createCondition(): CultivatorCondition {
  return {
    version: 1,
    resources: { hp: { current: 100 }, mp: { current: 100 } },
    gauges: { pillToxicity: 0 },
    tracks: {
      tempering: {
        vitality: { level: 1, progress: 10 },
        spirit: { level: 2, progress: 20 },
        wisdom: { level: 3, progress: 30 },
        speed: { level: 4, progress: 40 },
        willpower: { level: 5, progress: 50 },
      },
      marrowWash: { level: 0, progress: 0 },
    },
    counters: {
      longTermPillUsesByRealm: {},
      cultivationPillUsesByRealm: {},
      longevityPillUsesByRealm: {},
    },
    statuses: [],
    timestamps: {},
  };
}

describe('body cultivation normalization and advancement', () => {
  it('lazily maps legacy tempering tracks into body cultivation tracks', () => {
    const state = normalizeBodyCultivationState(createCondition());

    expect(state.tracks.qi_blood).toEqual({ level: 1, progress: 10 });
    expect(state.tracks.organs).toEqual({ level: 2, progress: 20 });
    expect(state.tracks.primordial_spirit).toEqual({ level: 3, progress: 30 });
    expect(state.tracks.skin).toEqual({ level: 4, progress: 40 });
    expect(state.tracks.sinew_bone).toEqual({ level: 5, progress: 50 });
  });
});
