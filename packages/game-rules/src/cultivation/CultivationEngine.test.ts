import { describe, expect, it } from 'vitest';
import type { Cultivator } from '@daoyou/game-domain/character';
import { resolveLiveExpCap } from './cultivationUtils.js';
import {
  attemptBreakthrough,
  performCultivation,
} from './CultivationEngine.js';

function createCultivator(): Cultivator {
  return {
    id: 'cultivator-1',
    name: '韩立',
    gender: '男',
    realm: '筑基',
    realm_stage: '初期',
    age: 30,
    lifespan: 180,
    status: 'active',
    attributes: {
      vitality: 40,
      strength: 34,
      spirit: 36,
      endurance: 30,
      speed: 28,
      willpower: 32,
    },
    unallocated_attribute_points: 0,
    spiritual_roots: [{ element: '木', strength: 80, grade: '真灵根' }],
    pre_heaven_fates: [],
    cultivations: [],
    skills: [],
    inventory: {
      artifacts: [],
      consumables: [],
      materials: [],
    },
    equipped: {
      weapon: null,
      armor: null,
      accessory: null,
    },
    spirit_stones: 0,
    cultivation_progress: {
      cultivation_exp: 0,
      exp_cap: 100_000,
      comprehension_insight: 60,
      breakthrough_failures: 0,
      bottleneck_state: false,
      inner_demon: false,
      deviation_risk: 0,
    },
    condition: {
      version: 1,
      resources: {
        hp: { current: 100 },
        mp: { current: 100 },
      },
      gauges: {
        pillToxicity: 0,
      },
      tracks: {
        tempering: {
          vitality: { level: 0, progress: 0 },
          spirit: { level: 0, progress: 0 },
          wisdom: { level: 0, progress: 0 },
          speed: { level: 0, progress: 0 },
          willpower: { level: 0, progress: 0 },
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
    },
  };
}

function withCultivationBoost(cultivator: Cultivator, boostPercent: number) {
  return {
    ...cultivator,
    condition: {
      ...cultivator.condition!,
      statuses: [
        {
          key: 'cultivation_boost' as const,
          stacks: 1,
          source: 'pill' as const,
          duration: { kind: 'until_removed' as const },
          usesRemaining: 1,
          payload: {
            boostPercent,
            retreatExpMultiplier: 1 + boostPercent,
          },
          createdAt: '2026-05-25T12:00:00.000Z',
          updatedAt: '2026-05-25T12:00:00.000Z',
        },
      ],
    },
  } satisfies Cultivator;
}

function withStatus(
  cultivator: Cultivator,
  status: NonNullable<Cultivator['condition']>['statuses'][number],
) {
  return {
    ...cultivator,
    condition: {
      ...cultivator.condition!,
      statuses: [status],
    },
  } satisfies Cultivator;
}

describe('CultivationEngine insight cap', () => {
  it('reports only the insight actually lost on a failed breakthrough', () => {
    const cultivator = createCultivator();
    cultivator.cultivation_progress!.cultivation_exp = 100_000;
    cultivator.cultivation_progress!.comprehension_insight = 3;
    const result = attemptBreakthrough(cultivator, () => 0.99);
    expect(result.summary.success).toBe(false);
    expect(result.summary.insight_change).toBe(-3);
  });
});

describe('CultivationEngine cultivation boost', () => {
  it('applies cultivation boost to retreat exp once and then consumes it', () => {
    const base = performCultivation(createCultivator(), 10, () => 0.5);
    const boosted = performCultivation(
      withCultivationBoost(createCultivator(), 0.5),
      10,
      () => 0.5,
    );

    expect(boosted.summary.exp_gained).toBe(
      Math.floor(base.summary.exp_gained * 1.5),
    );
    expect(boosted.summary.insight_gained).toBe(base.summary.insight_gained);
    expect(
      boosted.cultivator.condition?.statuses.some(
        (status) => status.key === 'cultivation_boost',
      ),
    ).toBe(false);
  });

  it('carries overflow cultivation exp into the next stage after successful breakthrough', () => {
    const cultivator = createCultivator();
    const currentCap = resolveLiveExpCap(
      cultivator.realm,
      cultivator.realm_stage,
    );
    cultivator.cultivation_progress!.cultivation_exp = currentCap + 275;

    const result = attemptBreakthrough(cultivator, () => 0);

    expect(result.summary.success).toBe(true);
    expect(result.cultivator.realm).toBe('筑基');
    expect(result.cultivator.realm_stage).toBe('中期');
    expect(result.cultivator.cultivation_progress?.cultivation_exp).toBe(275);
    expect(result.cultivator.cultivation_progress?.exp_cap).toBe(
      resolveLiveExpCap('筑基', '中期'),
    );
  });

  it('grants natural attribute growth and fixed unallocated points after breakthrough', () => {
    const minor = createCultivator();
    minor.cultivation_progress!.cultivation_exp = 80_000;
    const minorAttributesBefore = { ...minor.attributes };

    const minorResult = attemptBreakthrough(minor, () => 0);

    expect(minorResult.summary.attributeGrowth).toEqual({});
    expect(minorResult.summary.naturalAttributeGrowth).toBe(5);
    expect(minorResult.summary.attributePointReward).toBe(25);
    expect(minorResult.cultivator.unallocated_attribute_points).toBe(25);
    expect(minorResult.cultivator.attributes).toEqual({
      vitality: minorAttributesBefore.vitality + 5,
      strength: minorAttributesBefore.strength + 5,
      spirit: minorAttributesBefore.spirit + 5,
      endurance: minorAttributesBefore.endurance + 5,
      speed: minorAttributesBefore.speed + 5,
      willpower: minorAttributesBefore.willpower + 5,
    });

    const major = createCultivator();
    major.realm_stage = '圆满';
    major.cultivation_progress!.cultivation_exp = 80_000;
    const majorAttributesBefore = { ...major.attributes };

    const majorResult = attemptBreakthrough(major, () => 0);

    expect(majorResult.summary.naturalAttributeGrowth).toBe(5);
    expect(majorResult.summary.attributePointReward).toBe(25);
    expect(majorResult.cultivator.unallocated_attribute_points).toBe(25);
    expect(majorResult.cultivator.attributes).toEqual({
      vitality: majorAttributesBefore.vitality + 5,
      strength: majorAttributesBefore.strength + 5,
      spirit: majorAttributesBefore.spirit + 5,
      endurance: majorAttributesBefore.endurance + 5,
      speed: majorAttributesBefore.speed + 5,
      willpower: majorAttributesBefore.willpower + 5,
    });
  });

  it('uses the canonical 95 percent cap for modifiers and the actual roll', () => {
    const cultivator = createCultivator();
    cultivator.realm = '炼气';
    cultivator.cultivation_progress!.cultivation_exp = 100_000;
    cultivator.cultivation_progress!.comprehension_insight = 100;

    const result = attemptBreakthrough(cultivator, () => 0.96);

    expect(result.summary.modifiers.adjustedBaseChance).toBeGreaterThan(0.95);
    expect(result.summary.modifiers.finalChance).toBe(0.95);
    expect(result.summary.chance).toBe(0.95);
    expect(result.summary.success).toBe(false);
  });

  it('uses protect meridians payload to reduce failed breakthrough exp loss', () => {
    const baseCultivator = createCultivator();
    baseCultivator.cultivation_progress!.cultivation_exp = 80_000;
    const protectedCultivator = withStatus(createCultivator(), {
      key: 'protect_meridians',
      stacks: 1,
      source: 'pill',
      duration: { kind: 'until_removed' },
      usesRemaining: 1,
      payload: { failureExpLossReductionPercent: 0.7 },
      createdAt: '2026-05-25T12:00:00.000Z',
      updatedAt: '2026-05-25T12:00:00.000Z',
    });
    protectedCultivator.cultivation_progress!.cultivation_exp = 80_000;

    const base = attemptBreakthrough(baseCultivator, () => 0.99);
    const protectedResult = attemptBreakthrough(
      protectedCultivator,
      () => 0.99,
    );

    expect(protectedResult.summary.exp_lost).toBe(
      Math.floor((base.summary.exp_lost ?? 0) * 0.3),
    );
  });
});
