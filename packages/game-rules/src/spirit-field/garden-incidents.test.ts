import {
  SPIRIT_GARDEN_BEAST_RECOVERY_MS,
  SPIRIT_GARDEN_INCIDENT_CHANCE,
  SPIRIT_GARDEN_INCIDENT_INTERVAL_MS,
  SPIRIT_GARDEN_PEST_RECOVERY_MS,
} from '@daoyou/game-content/spirit-field/config';
import {
  readSpiritGardenSeedSpec,
  type SpiritGardenPlant,
  type SpiritGardenSpeciesId,
  type SpiritGardenState,
} from '@daoyou/game-domain/spirit-field';
import { describe, expect, it } from 'vitest';
import {
  SPIRIT_GARDEN_OFFLINE_CAP_MS,
  archiveSpiritGardenPlant,
  buildSpiritGardenSeed,
  createSpiritGarden,
  getSpiritGardenOutput,
  getSpiritGardenPlantView,
  getSpiritGardenSpecies,
  harvestSpiritGarden,
  matureSpiritGardenPlant,
  parseSpiritGardenState,
  plantSpiritGardenSeed,
  retireSpiritGardenPlant,
  settleSpiritGarden,
} from './garden.js';

const start = 1_000_000;
const hour = 3_600_000;
const day = 24 * hour;

function plantOf(state: SpiritGardenState): SpiritGardenPlant {
  return state.plots[0]!.plant!;
}

function planted(id: string, speciesId: SpiritGardenSpeciesId = 'licorice') {
  const species = getSpiritGardenSpecies(speciesId);
  const initial = plantSpiritGardenSeed(
    createSpiritGarden(),
    0,
    readSpiritGardenSeedSpec(
      buildSpiritGardenSeed(speciesId, species.quality).details,
    )!.plant,
    id,
    '渡劫',
    start,
  );
  return matureSpiritGardenPlant(
    initial,
    0,
    id,
    start + getSpiritGardenPlantView(plantOf(initial), '渡劫').matureMs,
  );
}

function matureAt(state: SpiritGardenState): number {
  return start + getSpiritGardenPlantView(plantOf(state), '渡劫').matureMs;
}

function withPlant(state: SpiritGardenState, changes: Record<string, unknown>) {
  return {
    ...state,
    plots: [
      { index: 0, plant: { ...plantOf(state), ...changes } },
      ...state.plots.slice(1),
    ],
  };
}

function finishLifetime(initial: SpiritGardenState) {
  let state = initial;
  let quantity = 0;
  const seeds = [];
  for (const days of [6, 12, 18, 24, 30]) {
    const now = matureAt(initial) + days * day;
    if (now <= plantOf(state).settledAt) continue;
    const harvested = harvestSpiritGarden(state, now);
    quantity += harvested.products.reduce(
      (sum, product) => sum + product.quantity,
      0,
    );
    seeds.push(...harvested.seeds);
    state = harvested.state;
  }
  return { state, quantity, seeds };
}

describe('deterministic spirit garden incidents', () => {
  it('settles one offline visit exactly like irregular reads, including event timestamps and counters', () => {
    const initial = planted('incident-448');
    const original = structuredClone(initial);
    const end = matureAt(initial) + 10 * day + 47;
    const offline = settleSpiritGarden(initial, end);
    let incremental = initial;
    for (let now = start + 1; now < end; now += 73 * 60_000 + 17)
      incremental = settleSpiritGarden(incremental, now);
    incremental = settleSpiritGarden(incremental, end);

    expect(incremental).toEqual(offline);
    expect(plantOf(offline).incidents).toEqual([
      {
        kind: 'beast',
        productionDay: 2,
        occurredAt: matureAt(initial) + 2 * day,
        seedSpeciesId: null,
      },
      {
        kind: 'mutation',
        productionDay: 6,
        occurredAt: matureAt(initial) + 6 * day + 2 * hour,
        seedSpeciesId: null,
      },
      {
        kind: 'pests',
        productionDay: 7,
        occurredAt: matureAt(initial) + 7 * day + 2 * hour,
        seedSpeciesId: null,
      },
    ]);
    expect(plantOf(offline).productionUsedMs).toBe(7 * day + 2 * hour);
    expect(plantOf(offline).productionClockMs).toBe(7 * day);
    expect(plantOf(offline).storedProductionMs).toBe(
      SPIRIT_GARDEN_OFFLINE_CAP_MS,
    );
    expect(initial).toEqual(original);
  });

  it('draws once at each productive day with the fixed 8% threshold and never rerolls a read', () => {
    expect(SPIRIT_GARDEN_INCIDENT_INTERVAL_MS).toBe(day);
    expect(SPIRIT_GARDEN_INCIDENT_CHANCE).toBe(0.08);
    // Fixed identity draws straddle 8%: 0.0799715177 and 0.0800034204.
    for (const [id, expectedCount] of [
      ['incident-46682', 1],
      ['incident-70597', 0],
    ] as const) {
      const initial = planted(id);
      const boundary = matureAt(initial) + day;
      const before = settleSpiritGarden(initial, boundary - 1);
      expect(plantOf(before).incidents).toEqual([]);
      let state = settleSpiritGarden(before, boundary);
      expect(plantOf(state).incidents).toHaveLength(expectedCount);
      const history = structuredClone(plantOf(state).incidents);
      for (const offset of [0, 1, 2, 15, 100, hour, 6 * hour]) {
        state = settleSpiritGarden(state, boundary + offset);
        expect(plantOf(state).incidents).toEqual(history);
      }
      expect(settleSpiritGarden(initial, boundary + 6 * hour)).toEqual(state);
    }
  });

  it('recovery from pests and beasts consumes lifetime and pauses productive time', () => {
    for (const [id, kind, recoveryMs, expectedMs] of [
      ['incident-13', 'pests', SPIRIT_GARDEN_PEST_RECOVERY_MS, 6 * hour],
      ['incident-3', 'beast', SPIRIT_GARDEN_BEAST_RECOVERY_MS, 2 * hour],
    ] as const) {
      expect(recoveryMs).toBe(expectedMs);
      const initial = planted(id);
      const eventAt = matureAt(initial) + day;
      const happened = settleSpiritGarden(initial, eventAt);
      const original = structuredClone(happened);
      const plant = plantOf(happened);
      expect(plant.incidents).toEqual([
        { kind, productionDay: 1, occurredAt: eventAt, seedSpeciesId: null },
      ]);
      expect(plant.recoveryRemainingMs).toBe(recoveryMs);
      const during = plantOf(
        settleSpiritGarden(happened, eventAt + recoveryMs - 1),
      );
      expect(during.recoveryRemainingMs).toBe(1);
      expect(during.productionUsedMs).toBe(day + recoveryMs - 1);
      expect(during.productionClockMs).toBe(day);
      expect(during.storedProductionMs).toBe(day);
      expect(during.productionMs).toBe(plant.productionMs);
      expect(during.pending).toEqual(plant.pending);
      expect(getSpiritGardenPlantView(during, '渡劫').nextYieldMs).toBe(
        1 + getSpiritGardenOutput(plant).cycleMs - plant.productionMs,
      );
      const after = plantOf(
        settleSpiritGarden(happened, eventAt + recoveryMs + hour),
      );
      expect(after.recoveryRemainingMs).toBe(0);
      expect(after.productionUsedMs).toBe(day + recoveryMs + hour);
      expect(after.productionClockMs).toBe(day + hour);
      expect(after.storedProductionMs).toBe(day + hour);
      expect(after.productionMs).toBe(hour);
      expect(happened).toEqual(original);
    }
  });

  it('retains mutation tenths through millisecond reads and partial-cycle harvests', () => {
    const initial = planted('incident-65');
    const mutationAt = matureAt(initial) + day;
    const mutated = harvestSpiritGarden(initial, mutationAt).state;
    const original = structuredClone(mutated);
    const first = settleSpiritGarden(mutated, mutationAt + 1);
    expect(plantOf(first)).toMatchObject({
      productionMs: 1,
      productionBonusRemainder: 1,
    });
    let split = mutated;
    for (let elapsed = 1; elapsed <= 11; elapsed += 1)
      split = settleSpiritGarden(split, mutationAt + elapsed);
    const once = settleSpiritGarden(mutated, mutationAt + 11);
    expect(split).toEqual(once);
    expect(plantOf(once)).toMatchObject({
      productionMs: 12,
      productionBonusRemainder: 1,
    });

    const cycleMs = getSpiritGardenOutput(plantOf(mutated)).cycleMs;
    const nextYieldMs = Math.ceil((cycleMs * 10 - 121) / 11);
    expect(getSpiritGardenPlantView(plantOf(once), '渡劫').nextYieldMs).toBe(
      nextYieldMs,
    );
    expect(
      plantOf(settleSpiritGarden(once, mutationAt + 11 + nextYieldMs - 1))
        .pending,
    ).toEqual([]);
    const readyAt = mutationAt + Math.ceil((cycleMs * 10) / 11) + 1;
    const ready = settleSpiritGarden(once, readyAt);
    const readyPlant = plantOf(ready);
    const harvested = harvestSpiritGarden(ready, readyAt);
    expect(harvested.products).toHaveLength(1);
    expect(plantOf(harvested.state)).toMatchObject({
      productionMs: readyPlant.productionMs,
      productionBonusRemainder: readyPlant.productionBonusRemainder,
      storedProductionMs: Math.ceil(
        (readyPlant.productionMs * 10 + readyPlant.productionBonusRemainder) /
          11,
      ),
    });
    expect(parseSpiritGardenState(harvested.state)).toEqual(harvested.state);
    expect(mutated).toEqual(original);
  });

  it('only grants one carried seed even after harvesting before a second seed-bearing beast', () => {
    const initial = planted('incident-386');
    const firstAt = matureAt(initial) + 6 * day;
    const first = harvestSpiritGarden(initial, firstAt);
    expect(first.seeds).toEqual([
      { speciesId: 'ginseng_fruit', quality: '仙品', quantity: 1 },
    ]);
    const secondAt = matureAt(initial) + 7 * day + 2 * hour;
    const second = harvestSpiritGarden(first.state, secondAt);
    expect(second.seeds).toEqual([]);
    expect(plantOf(second.state).incidents).toEqual([
      {
        kind: 'beast',
        productionDay: 6,
        occurredAt: firstAt,
        seedSpeciesId: 'ginseng_fruit',
      },
      {
        kind: 'beast',
        productionDay: 7,
        occurredAt: secondAt,
        seedSpeciesId: null,
      },
    ]);
    expect(finishLifetime(second.state).seeds).toEqual([]);
  });

  it('harvests a seed-only collection asset exactly once and blocks retirement until it is claimed', () => {
    const initial = planted('incident-28');
    const eventAt = matureAt(initial) + day;
    const happened = settleSpiritGarden(initial, eventAt);
    const seedOnly = parseSpiritGardenState(
      withPlant(happened, { pending: [] }),
    );
    const archived = archiveSpiritGardenPlant(
      seedOnly,
      0,
      'incident-28',
      eventAt,
    );
    const original = structuredClone(archived);
    expect(() =>
      retireSpiritGardenPlant(archived, 'incident-28', eventAt),
    ).toThrow('先领取');
    const result = harvestSpiritGarden(archived, eventAt + 100 * day);
    expect(result.products).toEqual([]);
    expect(result.seeds).toEqual([
      { speciesId: 'qilin_elixir', quality: '神品', quantity: 1 },
    ]);
    expect(result.state.collection[0]!.pendingSeedSpeciesId).toBeNull();
    expect(() =>
      harvestSpiritGarden(result.state, eventAt + 100 * day),
    ).toThrow('没有可领取');
    expect(
      retireSpiritGardenPlant(result.state, 'incident-28', eventAt + 100 * day)
        .collection,
    ).toEqual([]);
    expect(archived).toEqual(original);
  });

  it('rejects impossible durable incident histories, recovery states and seed ownership', () => {
    const initial = planted('incident-448');
    const valid = settleSpiritGarden(initial, matureAt(initial) + 10 * day);
    const plant = plantOf(valid);
    const incident = (
      kind: string,
      productionDay: number,
      seedSpeciesId: string | null = null,
      occurredAt = start + productionDay * day,
    ) => ({ kind, productionDay, occurredAt, seedSpeciesId });
    const invalid: { name: string; changes: Record<string, unknown> }[] = [
      {
        name: 'three negative incidents',
        changes: {
          incidents: [
            incident('pests', 1),
            incident('beast', 2),
            incident('pests', 3),
          ],
          recoveryRemainingMs: 0,
        },
      },
      {
        name: 'two mutations',
        changes: {
          incidents: [incident('mutation', 1), incident('mutation', 2)],
          recoveryRemainingMs: 0,
        },
      },
      {
        name: 'two carried seeds',
        changes: {
          incidents: [
            incident('beast', 1, 'licorice'),
            incident('beast', 2, 'poria'),
          ],
          recoveryRemainingMs: 0,
        },
      },
      {
        name: 'future production day',
        changes: { incidents: [incident('pests', 8)] },
      },
      {
        name: 'future wall time',
        changes: {
          incidents: [incident('pests', 1, null, plant.settledAt + 1)],
        },
      },
      {
        name: 'duplicate day',
        changes: { incidents: [incident('beast', 1), incident('pests', 1)] },
      },
      {
        name: 'decreasing day',
        changes: { incidents: [incident('beast', 2), incident('pests', 1)] },
      },
      {
        name: 'decreasing wall time',
        changes: {
          incidents: [
            incident('beast', 1, null, start + 3 * day),
            incident('pests', 2),
          ],
        },
      },
      {
        name: 'pest seed',
        changes: {
          incidents: [incident('pests', 1, 'licorice')],
          pendingSeedSpeciesId: 'licorice',
        },
      },
      {
        name: 'unrecorded pending seed',
        changes: { pendingSeedSpeciesId: 'licorice' },
      },
      {
        name: 'excess pest recovery',
        changes: { recoveryRemainingMs: 6 * hour + 1 },
      },
      {
        name: 'excess beast recovery',
        changes: {
          incidents: [incident('beast', 1)],
          recoveryRemainingMs: 2 * hour + 1,
        },
      },
      {
        name: 'mutation recovery',
        changes: {
          incidents: [incident('mutation', 1)],
          recoveryRemainingMs: 1,
        },
      },
      {
        name: 'recovery without incident',
        changes: { incidents: [], recoveryRemainingMs: 1 },
      },
      {
        name: 'fraction without mutation',
        changes: {
          incidents: [incident('pests', 1)],
          productionBonusRemainder: 1,
        },
      },
      { name: 'invalid fraction', changes: { productionBonusRemainder: 10 } },
      {
        name: 'zero production day',
        changes: { incidents: [incident('pests', 0)] },
      },
      {
        name: 'terminal production day',
        changes: { incidents: [incident('pests', 28)] },
      },
      {
        name: 'fractional production day',
        changes: { incidents: [incident('pests', 1.5)] },
      },
      { name: 'unknown kind', changes: { incidents: [incident('rain', 1)] } },
      {
        name: 'unknown seed',
        changes: { incidents: [incident('beast', 1, 'made-up-species')] },
      },
      {
        name: 'extra incident field',
        changes: { incidents: [{ ...incident('pests', 1), quantity: 100 }] },
      },
    ];
    expect(parseSpiritGardenState(valid)).toEqual(valid);
    for (const invalidState of invalid)
      expect(
        () => parseSpiritGardenState(withPlant(valid, invalidState.changes)),
        invalidState.name,
      ).toThrow();
  });
});
