import { type Quality } from '@daoyou/constants/qualities';
import { BASE_PRICES } from '@daoyou/game-content/materials';
import {
  readSpiritGardenSeedSpec,
  type SpiritGardenBranch,
  type SpiritGardenProduct,
  type SpiritGardenSpecies,
} from '@daoyou/game-domain/spirit-field';
import { describe, expect, it } from 'vitest';
import { calculateSpiritFruitRecycleUnitPrice } from '../alchemy/pillRecyclePrice.js';
import {
  SPIRIT_GARDEN_SPECIES,
  buildSpiritGardenSeed,
  chooseSpiritGardenBranch,
  createSpiritGarden,
  evolveSpiritGardenPlant,
  getSpiritGardenPlantView,
  harvestSpiritGarden,
  matureSpiritGardenPlant,
  plantSpiritGardenSeed,
  settleSpiritGarden,
} from './garden.js';

const hour = 3_600_000;
const day = 24 * hour;
const start = 1_000_000;
const plantId = 'quiet-plant-2';
// Ordinary, keyword-free herb appraisal quotes; no garden-specific price treatment.
const normalHerbPrices: Record<Quality, number> = {
  凡品: 13,
  灵品: 99,
  玄品: 420,
  真品: 1_140,
  地品: 4_752,
  天品: 28_750,
  仙品: 120_000,
  神品: 600_000,
};
function normalPrice(product: Pick<SpiritGardenProduct, 'quality' | 'kind'>) {
  if (product.kind === 'spirit_fruit')
    return calculateSpiritFruitRecycleUnitPrice(product.quality);
  return (
    normalHerbPrices[product.quality] * (product.kind === 'tcdb' ? 2.5 : 1)
  );
}

/** A full crop, including the first yield, pre-branch output and evolution inputs. */
function fullCropReturn(
  species: SpiritGardenSpecies,
  branch: SpiritGardenBranch,
  evolve = false,
  seedPriceRatio = 1,
  mutation = false,
) {
  const id = mutation ? 'incident-65' : plantId;
  let state = plantSpiritGardenSeed(
    createSpiritGarden(),
    0,
    readSpiritGardenSeedSpec(
      buildSpiritGardenSeed(species.id, species.quality).details,
    )!.plant,
    id,
    '渡劫',
    start,
  );
  const view = getSpiritGardenPlantView(state.plots[0]!.plant!, '渡劫');
  const paidAt = start + view.matureMs;
  const branchAt = paidAt + view.branchMs;
  const actions = [
    { at: paidAt, kind: 'mature' },
    { at: branchAt, kind: 'branch' },
    ...Array.from({ length: 32 }, (_, index) => ({
      at: paidAt + (index + 1) * day,
      kind: 'harvest',
    })),
    ...(evolve ? [{ at: branchAt + view.evolveMs, kind: 'evolve' }] : []),
  ].sort((a, b) => a.at - b.at);
  let revenue = 0;
  let investment = BASE_PRICES[species.quality] * seedPriceRatio;
  const products: SpiritGardenProduct[] = [];
  let qi = 0;
  for (const action of actions) {
    if (action.kind === 'mature') {
      qi += view.matureQiCost;
      state = matureSpiritGardenPlant(state, 0, id, action.at);
      continue;
    }
    if (action.kind === 'branch') {
      qi += view.branchQiCost;
      state = chooseSpiritGardenBranch(state, 0, id, branch, action.at);
      continue;
    }
    state = settleSpiritGarden(state, action.at);
    if (state.plots[0]!.plant!.pending.length > 0) {
      const harvested = harvestSpiritGarden(state, action.at);
      products.push(...harvested.products);
      revenue += harvested.products.reduce(
        (sum, product) => sum + product.quantity * normalPrice(product),
        0,
      );
      state = harvested.state;
    }
    if (action.kind === 'evolve') {
      investment +=
        view.evolveCost.spiritStones + normalHerbPrices[species.quality];
      qi += view.evolveCost.qi;
      state = evolveSpiritGardenPlant(state, 0, id, '渡劫', action.at, 0);
    }
  }
  if (mutation)
    expect(state.plots[0]!.plant!.incidents).toContainEqual(
      expect.objectContaining({ kind: 'mutation', productionDay: 1 }),
    );
  else expect(state.plots[0]!.plant!.incidents).toEqual([]);
  expect(
    getSpiritGardenPlantView(state.plots[0]!.plant!, '渡劫').exhausted,
  ).toBe(true);
  return {
    revenue,
    investment,
    net: revenue - investment,
    products,
    qi,
    calendarDays: 28 + view.matureMs / day,
  };
}

describe('spirit garden crop economics at ordinary prices', () => {
  it('keeps every divine direction at 1.2–1.8 million net per day across seed prices and mutation', () => {
    for (const species of SPIRIT_GARDEN_SPECIES.filter(
      (entry) => entry.quality === '神品',
    ))
      for (const branch of ['abundance', 'essence'] as const)
        for (const seedPriceRatio of [0.95 * 0.65, 1, 1.2])
          for (const mutation of [false, true]) {
            const crop = fullCropReturn(
              species,
              branch,
              false,
              seedPriceRatio,
              mutation,
            );
            const dailyNet = (6 * crop.net) / crop.calendarDays;
            expect(dailyNet).toBeGreaterThanOrEqual(1_200_000);
            expect(dailyNet).toBeLessThanOrEqual(1_800_000);
          }
  });
});
