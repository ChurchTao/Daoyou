import {
  readSpiritGardenSeedSpec,
  type SpiritGardenSpeciesId,
} from '@daoyou/game-domain/spirit-field';
import { describe, expect, it } from 'vitest';
import {
  SPIRIT_GARDEN_COLLECTION_LIMIT,
  SpiritGardenStateSchema,
  archiveSpiritGardenPlant,
  buildSpiritGardenSeed,
  chooseSpiritGardenBranch,
  clearSpiritGardenPlot,
  createSpiritGarden,
  evolveSpiritGardenPlant,
  getSpiritGardenMaturedCount,
  getSpiritGardenPlantView,
  getSpiritGardenSpecies,
  harvestSpiritGarden,
  matureSpiritGardenPlant,
  parseSpiritGardenState,
  plantSpiritGardenSeed,
  restoreSpiritGardenPlant,
  retireSpiritGardenPlant,
  settleSpiritGarden,
} from './garden.js';

const start = 1_000_000;
const hour = 3_600_000;
const day = 24 * hour;
const lifetime = 28 * day;
// This identity has no incidents, isolating the baseline cultivation rules.
const plantId = 'quiet-plant-2';
function seed(
  speciesId: Parameters<typeof buildSpiritGardenSeed>[0] = 'licorice',
  quality: Parameters<typeof buildSpiritGardenSeed>[1] = '凡品',
) {
  return readSpiritGardenSeedSpec(
    buildSpiritGardenSeed(speciesId, quality).details,
  )!.plant;
}
function seedling(speciesId: SpiritGardenSpeciesId = 'licorice') {
  const species = getSpiritGardenSpecies(speciesId);
  return plantSpiritGardenSeed(
    createSpiritGarden(),
    0,
    seed(speciesId, species.quality),
    plantId,
    '渡劫',
    start,
  );
}
function planted(speciesId: SpiritGardenSpeciesId = 'licorice') {
  const initial = seedling(speciesId);
  const readyAt =
    start + getSpiritGardenPlantView(initial.plots[0]!.plant!, '渡劫').matureMs;
  return matureSpiritGardenPlant(initial, 0, plantId, readyAt);
}
const matureMs = 5 * 60_000;
const at = (offset: number) => start + matureMs + offset;
const herbCycleMs = 8 * hour;
function branched() {
  return chooseSpiritGardenBranch(planted(), 0, plantId, 'abundance', at(day));
}
function evolutionReady() {
  return settleSpiritGarden(branched(), at(4 * day));
}

describe('long-term spirit garden', () => {
  it('waits for paid maturity without producing, aging past the gate or consuming lifetime', () => {
    const initial = seedling();
    expect(() =>
      matureSpiritGardenPlant(initial, 0, plantId, start + matureMs - 1),
    ).toThrow();
    const waiting = settleSpiritGarden(initial, start + 30 * day);
    expect(waiting.plots[0]!.plant).toMatchObject({
      activeGrowthMs: matureMs,
      firstYieldGranted: false,
      productionUsedMs: 0,
      productionClockMs: 0,
      branch: null,
      pending: [],
    });
    expect(
      getSpiritGardenPlantView(waiting.plots[0]!.plant!, '渡劫').stage,
    ).toBe('seedling');
    expect(getSpiritGardenMaturedCount(waiting)).toBe(0);
    expect(
      getSpiritGardenPlantView(waiting.plots[0]!.plant!, '渡劫').canMature,
    ).toBe(true);
    expect(() => harvestSpiritGarden(waiting, start + 30 * day)).toThrow();
    expect(() =>
      chooseSpiritGardenBranch(
        waiting,
        0,
        plantId,
        'abundance',
        start + 30 * day,
      ),
    ).toThrow();
    expect(initial.plots[0]!.plant!.activeGrowthMs).toBe(0);
  });
  it('grants exactly one first yield on paid maturity and cannot jump to later stages with stockpiled seedling time', () => {
    const paidAt = start + 30 * day;
    const mature = matureSpiritGardenPlant(seedling(), 0, plantId, paidAt);
    expect(mature.plots[0]!.plant).toMatchObject({
      firstYieldGranted: true,
      productionUsedMs: 0,
      productionClockMs: 0,
      pending: [{ quantity: 1 }],
    });
    expect(() => matureSpiritGardenPlant(mature, 0, plantId, paidAt)).toThrow();
    expect(() =>
      chooseSpiritGardenBranch(
        mature,
        0,
        plantId,
        'abundance',
        paidAt + day - 1,
      ),
    ).toThrow();
    const branch = chooseSpiritGardenBranch(
      mature,
      0,
      plantId,
      'abundance',
      paidAt + day,
    );
    expect(branch.plots[0]!.plant!.branchAtProductionMs).toBe(day);
    expect(() =>
      evolveSpiritGardenPlant(branch, 0, plantId, '渡劫', paidAt + 3 * day, 0),
    ).toThrow();
    const evolved = evolveSpiritGardenPlant(
      branch,
      0,
      plantId,
      '渡劫',
      paidAt + 4 * day,
      0,
    );
    expect(evolved.plots[0]!.plant!.evolved).toBe(true);
  });
  it('caps unclaimed production at seven days across repeated visits and resumes after claiming', () => {
    let state = planted();
    for (let days = 1; days <= 21; days += 1)
      state = settleSpiritGarden(state, at(days * day));
    expect(state.plots[0]!.plant).toMatchObject({
      storedProductionMs: 7 * day,
      productionUsedMs: 7 * day,
      productionClockMs: 7 * day,
      pending: [{ quantity: 22 }],
    });
    expect(state).toEqual(settleSpiritGarden(planted(), at(21 * day)));
    expect(
      getSpiritGardenPlantView(state.plots[0]!.plant!, '渡劫').storageFull,
    ).toBe(true);
    const claim = harvestSpiritGarden(state, at(21 * day));
    const resumed = settleSpiritGarden(claim.state, at(21 * day + herbCycleMs));
    expect(resumed.plots[0]!.plant).toMatchObject({
      productionUsedMs: 7 * day + herbCycleMs,
      pending: [{ quantity: 1 }],
    });
  });
  it('evolution rolls use the exact configured probability boundary', () => {
    for (const [speciesId, chance] of [
      ['licorice', 0.9],
      ['spirit_rice', 0.85],
      ['purple_monkey_flower', 0.8],
      ['nine_bend_spirit_ginseng', 0.75],
      ['thousand_year_snow_lotus', 0.7],
      ['gold_thunder_bamboo', 0.6],
      ['enlightenment_tea_tree', 0.5],
    ] as const) {
      const initial = planted(speciesId);
      const view = getSpiritGardenPlantView(initial.plots[0]!.plant!, '渡劫');
      const paidAt = initial.plots[0]!.plant!.settledAt;
      let branch = chooseSpiritGardenBranch(
        initial,
        0,
        plantId,
        'abundance',
        paidAt + view.branchMs,
      );
      const readyAt = paidAt + view.branchMs + view.evolveMs;
      for (let now = paidAt + view.branchMs + day; now < readyAt; now += day)
        if (settleSpiritGarden(branch, now).plots[0]!.plant!.pending.length)
          branch = harvestSpiritGarden(branch, now).state;
      const before = settleSpiritGarden(branch, readyAt);
      const success = evolveSpiritGardenPlant(
        before,
        0,
        plantId,
        '渡劫',
        readyAt,
        chance - Number.EPSILON,
      );
      const failure = evolveSpiritGardenPlant(
        before,
        0,
        plantId,
        '渡劫',
        readyAt,
        chance,
      );
      expect(success.plots[0]!.plant).toMatchObject({
        evolved: true,
        evolutionAttempts: [{ succeeded: true }],
      });
      expect(failure.plots[0]!.plant).toMatchObject({
        evolved: false,
        evolutionAttempts: [{ succeeded: false }],
      });
      expect(failure.plots[0]!.plant!.pending).toEqual(
        before.plots[0]!.plant!.pending,
      );
      expect(failure.plots[0]!.plant!.productionUsedMs).toBe(
        before.plots[0]!.plant!.productionUsedMs,
      );
      expect({
        ...failure.plots[0]!.plant!,
        evolutionAttempts: before.plots[0]!.plant!.evolutionAttempts,
      }).toEqual(before.plots[0]!.plant);
      expect(
        getSpiritGardenPlantView(success.plots[0]!.plant!, '渡劫').canEvolve,
      ).toBe(false);
    }
  });
  it('limits failed evolution to three paid attempts separated by a full effective day', () => {
    const first = evolveSpiritGardenPlant(
      evolutionReady(),
      0,
      plantId,
      '渡劫',
      at(4 * day),
      0.99,
    );
    expect(() =>
      evolveSpiritGardenPlant(first, 0, plantId, '渡劫', at(5 * day - 1), 0.99),
    ).toThrow();
    const second = evolveSpiritGardenPlant(
      first,
      0,
      plantId,
      '渡劫',
      at(5 * day),
      0.99,
    );
    const third = evolveSpiritGardenPlant(
      second,
      0,
      plantId,
      '渡劫',
      at(6 * day),
      0.99,
    );
    expect(third.plots[0]!.plant!.evolutionAttempts).toHaveLength(3);
    expect(third.plots[0]!.plant!.evolved).toBe(false);
    expect(
      getSpiritGardenPlantView(third.plots[0]!.plant!, '渡劫').canEvolve,
    ).toBe(false);
    expect(() =>
      evolveSpiritGardenPlant(third, 0, plantId, '渡劫', at(7 * day), 0),
    ).toThrow();
  });
  it('pauses evolution cooldown while storage is full and while the plant is in collection', () => {
    const fullFailure = evolveSpiritGardenPlant(
      branched(),
      0,
      plantId,
      '渡劫',
      at(7 * day),
      0.99,
    );
    expect(() =>
      evolveSpiritGardenPlant(
        fullFailure,
        0,
        plantId,
        '渡劫',
        at(100 * day),
        0,
      ),
    ).toThrow();
    const claimed = harvestSpiritGarden(fullFailure, at(100 * day)).state;
    expect(() =>
      evolveSpiritGardenPlant(
        claimed,
        0,
        plantId,
        '渡劫',
        at(101 * day - 1),
        0,
      ),
    ).toThrow();
    expect(
      evolveSpiritGardenPlant(claimed, 0, plantId, '渡劫', at(101 * day), 0)
        .plots[0]!.plant!.evolved,
    ).toBe(true);
    const failed = evolveSpiritGardenPlant(
      evolutionReady(),
      0,
      plantId,
      '渡劫',
      at(4 * day),
      0.99,
    );
    const stored = archiveSpiritGardenPlant(failed, 0, plantId, at(4 * day));
    const restored = restoreSpiritGardenPlant(
      stored,
      0,
      plantId,
      '渡劫',
      at(100 * day),
    );
    expect(() =>
      evolveSpiritGardenPlant(
        restored,
        0,
        plantId,
        '渡劫',
        at(101 * day - 1),
        0,
      ),
    ).toThrow();
    expect(
      evolveSpiritGardenPlant(restored, 0, plantId, '渡劫', at(101 * day), 0)
        .plots[0]!.plant!.evolved,
    ).toBe(true);
  });
  it('delivers the final completed round once and retires only after claiming it', () => {
    let state = planted();
    for (const days of [7, 14, 21])
      state = harvestSpiritGarden(state, at(days * day)).state;
    const near = settleSpiritGarden(state, at(lifetime - 1));
    expect(
      getSpiritGardenPlantView(near.plots[0]!.plant!, '渡劫'),
    ).toMatchObject({
      remainingProductionMs: 1,
      remainingHarvestCycles: 1,
      exhausted: false,
    });
    expect(() =>
      retireSpiritGardenPlant(near, plantId, at(lifetime - 1), 0),
    ).toThrow();
    const spent = settleSpiritGarden(near, at(lifetime));
    expect(
      getSpiritGardenPlantView(spent.plots[0]!.plant!, '渡劫'),
    ).toMatchObject({ exhausted: true, canBranch: false, canEvolve: false });
    expect(() =>
      archiveSpiritGardenPlant(spent, 0, plantId, at(lifetime)),
    ).toThrow();
    const claim = harvestSpiritGarden(spent, at(lifetime));
    expect(claim.products[0]!.quantity).toBe(21);
    expect(() =>
      harvestSpiritGarden(claim.state, at(lifetime + day)),
    ).toThrow();
    expect(
      retireSpiritGardenPlant(claim.state, plantId, at(lifetime), 0).plots[0]!
        .plant,
    ).toBeNull();
  });
  it('returns a same-species original-quality seed on exactly the lowest 25% of exhausted-plot clearing draws', () => {
    const evolved = evolveSpiritGardenPlant(
      evolutionReady(),
      0,
      plantId,
      '渡劫',
      at(4 * day),
      0,
    );
    const spent = {
      ...evolved,
      plots: evolved.plots.map((plot) => ({
        ...plot,
        plant: plot.plant
          ? {
              ...plot.plant,
              activeGrowthMs: matureMs + lifetime,
              productionUsedMs: lifetime,
              productionClockMs: lifetime,
              settledAt: at(lifetime),
              productionMs: 0,
              storedProductionMs: 0,
              pending: [],
            }
          : null,
      })),
    };
    expect(parseSpiritGardenState(spent)).toEqual(spent);
    const original = structuredClone(spent);
    for (const roll of [0, 0.25 - Number.EPSILON, 0.25, 1 - Number.EPSILON]) {
      const result = clearSpiritGardenPlot(
        spent,
        0,
        plantId,
        at(lifetime),
        roll,
      );
      expect(result.state.plots[0]!.plant).toBeNull();
      expect(result.state.codex).toEqual(spent.codex);
      expect(result.seed).toEqual(
        roll < 0.25
          ? {
              speciesId: 'licorice',
              quality: '凡品',
              quantity: 1,
            }
          : null,
      );
      expect(() =>
        clearSpiritGardenPlot(result.state, 0, plantId, at(lifetime), 0),
      ).toThrow();
    }
    expect(spent).toEqual(original);
  });
  it('checks occupied slots, stale identities, realm and collection capacity', () => {
    expect(() =>
      plantSpiritGardenSeed(planted(), 0, seed(), 'other', '炼气', start),
    ).toThrow();
    expect(() =>
      plantSpiritGardenSeed(
        createSpiritGarden(),
        0,
        seed('spirit_rice', '灵品'),
        'other',
        '炼气',
        start,
      ),
    ).toThrow();
    expect(() =>
      archiveSpiritGardenPlant(planted(), 0, 'stale', at(day)),
    ).toThrow();
    const full = {
      ...planted(),
      collection: Array.from(
        { length: SPIRIT_GARDEN_COLLECTION_LIMIT },
        (_, i) => ({ ...planted().plots[0]!.plant!, id: `stored-${i}` }),
      ),
    };
    expect(() => archiveSpiritGardenPlant(full, 0, plantId, at(day))).toThrow();
  });
  it('keeps older over-capacity collections readable and lets players move plants back', () => {
    const growing = planted();
    const state = {
      ...createSpiritGarden(),
      collection: Array.from({ length: 24 }, (_, i) => ({
        ...growing.plots[0]!.plant!,
        id: `stored-${i}`,
      })),
    };
    expect(parseSpiritGardenState(state).collection).toHaveLength(24);
    const restored = restoreSpiritGardenPlant(
      state,
      0,
      'stored-0',
      '炼气',
      at(0),
    );
    expect(restored.collection).toHaveLength(23);
    expect(restored.plots[0]!.plant?.id).toBe('stored-0');
    expect(() =>
      archiveSpiritGardenPlant(restored, 0, 'stored-0', at(0)),
    ).toThrow('暂存区已满');
    expect(parseSpiritGardenState(restored).collection).toHaveLength(23);
  });
  it('rejects unknown species, mismatched quality and forged compound-effect budgets in durable state', () => {
    const original = planted().plots[0]!.plant!;
    const valid = planted();
    const invalidSpecies = {
      ...valid,
      plots: [
        { index: 0, plant: { ...original, speciesId: 'made-up-species' } },
        ...valid.plots.slice(1),
      ],
    };
    expect(SpiritGardenStateSchema.safeParse(invalidSpecies).success).toBe(
      false,
    );
    const high = getSpiritGardenSpecies('spirit_rice');
    expect(
      SpiritGardenStateSchema.safeParse({
        ...valid,
        plots: [
          { index: 0, plant: { ...original, speciesId: high.id } },
          ...valid.plots.slice(1),
        ],
      }).success,
    ).toBe(false);
    expect(
      SpiritGardenStateSchema.safeParse({
        ...valid,
        plots: [
          {
            index: 0,
            plant: {
              ...original,
              pending: [
                {
                  speciesId: original.speciesId,
                  name: '虚构复合果',
                  description: '',
                  element: '木',
                  kind: 'spirit_fruit',
                  quality: '凡品',
                  quantity: 1,
                  fruitEffects: [
                    { family: 'healing', share: 1 },
                    { family: 'mana', share: 1 },
                  ],
                },
              ],
            },
          },
          ...valid.plots.slice(1),
        ],
      }).success,
    ).toBe(false);
  });
});
