import { describe, expect, it } from 'vitest';
import {
  projectCharacterDisplay,
  rebaseCharacterResources,
} from '../character/display.js';
import type {
  ConditionStatusInstance,
  ConditionStatusKey,
  CultivatorCondition,
} from '@daoyou/game-domain/condition';
import {
  getNextConditionStatusExpiryMs,
  projectNaturalRecoveryResources,
} from './index.js';

const BASELINE_AT = '2026-01-01T00:00:00.000Z';

function createStatus(key: ConditionStatusKey): ConditionStatusInstance {
  return {
    key,
    stacks: 1,
    source: 'battle',
    duration: { kind: 'until_removed' },
    createdAt: BASELINE_AT,
    updatedAt: BASELINE_AT,
  };
}

function createCondition(
  overrides: {
    hp?: { current: number; max?: number };
    mp?: { current: number; max?: number };
    pillToxicity?: number;
    statuses?: ConditionStatusInstance[];
    lastRecoveryAt?: string;
  } = {},
): CultivatorCondition {
  return {
    version: 1,
    resources: {
      hp: overrides.hp ?? { current: 100, max: 1_000 },
      mp: overrides.mp ?? { current: 100, max: 1_000 },
    },
    gauges: {
      pillToxicity: overrides.pillToxicity ?? 0,
    },
    tracks: {
      bodyCultivation: {
        version: 1,
        realm: 'mortal_body',
        tracks: {
          skin: { level: 0, progress: 0 },
          sinew_bone: { level: 0, progress: 0 },
          organs: { level: 0, progress: 0 },
          qi_blood: { level: 0, progress: 0 },
          primordial_spirit: { level: 0, progress: 0 },
        },
        milestones: {},
      },
      tempering: {
        vitality: { level: 0, progress: 0 },
        spirit: { level: 0, progress: 0 },
        wisdom: { level: 0, progress: 0 },
        speed: { level: 0, progress: 0 },
        willpower: { level: 0, progress: 0 },
      },
      marrowWash: {
        version: 1,
        level: 0,
        progress: 0,
        realm: 0,
        breakthroughs: 0,
      },
    },
    counters: {
      longTermPillUsesByRealm: {},
      cultivationPillUsesByRealm: {},
      longevityPillUsesByRealm: {},
      bodyCultivationPillUses: 0,
    },
    statuses: overrides.statuses ?? [],
    timestamps: {
      lastRecoveryAt:
        overrides.lastRecoveryAt === undefined
          ? BASELINE_AT
          : overrides.lastRecoveryAt,
    },
  };
}

function project(
  conditionInput: CultivatorCondition,
  options: {
    now?: string;
    maxHp?: number;
    maxMp?: number;
    toxicityPenaltyMultiplier?: number;
    naturalRecoveryMultiplier?: number;
  } = {},
) {
  return projectNaturalRecoveryResources({
    conditionInput,
    maxHp: options.maxHp ?? 1_000,
    maxMp: options.maxMp ?? 1_000,
    toxicityPenaltyMultiplier: options.toxicityPenaltyMultiplier,
    naturalRecoveryMultiplier: options.naturalRecoveryMultiplier,
    now: new Date(options.now ?? '2026-01-01T01:00:00.000Z'),
  });
}

describe('projectNaturalRecoveryResources', () => {
  it('applies pill toxicity and fate toxicity multipliers', () => {
    const result = project(createCondition({ pillToxicity: 60 }), {
      toxicityPenaltyMultiplier: 1.5,
    });

    expect(result.recoveryFactor).toBe(0.5);
    expect(result.resources.hp.current).toBe(240);
    expect(result.resources.mp.current).toBe(290);
  });

  it('settles old recovery before raising limits and starts a new recovery baseline', () => {
    const condition = createCondition({
      hp: { current: 100, max: 1_000 },
      mp: { current: 500, max: 1_000 },
    });
    const attrs = projectCharacterDisplay(
      {
        name: 'test',
        realm: '炼气',
        realm_stage: '初期',
        attributes: {
          vitality: 10,
          strength: 10,
          spirit: 10,
          endurance: 10,
          speed: 10,
          willpower: 10,
        },
      },
      null,
    );
    const now = new Date('2026-01-02T00:00:00.000Z');
    const next = rebaseCharacterResources(
      condition,
      { attrs, maxHp: 1_200, maxMp: 1_200, recoveryPaused: false },
      now,
      { toxicityPenaltyMultiplier: 1, naturalRecoveryMultiplier: 1 },
    );
    expect(next.resources).toEqual({
      hp: { current: 1_000, max: 1_200 },
      mp: { current: 1_000, max: 1_200 },
    });
    expect(next.timestamps.lastRecoveryAt).toBe(now.toISOString());
    expect(
      project(next, { maxHp: 1_200, maxMp: 1_200, now: now.toISOString() })
        .resources,
    ).toEqual(next.resources);
    expect(condition.resources.hp.current).toBe(100);
  });

  it('clamps resources when the runtime max decreases', () => {
    const result = project(
      createCondition({
        hp: { current: 900, max: 1_000 },
        mp: { current: -20, max: 1_000 },
      }),
      {
        maxHp: 800,
        maxMp: 800,
        now: BASELINE_AT,
      },
    );

    expect(result.resources.hp).toEqual({ current: 800, max: 800 });
    expect(result.resources.mp).toEqual({ current: 0, max: 800 });
  });

  it('projects repeatedly from the same baseline without compounding drift', () => {
    const condition = createCondition();
    const afterOneHour = project(condition);
    const afterTwoHours = project(condition, {
      now: '2026-01-01T02:00:00.000Z',
    });
    const repeatedAfterTwoHours = project(condition, {
      now: '2026-01-01T02:00:00.000Z',
    });

    expect(afterOneHour.resources.hp.current).toBe(380);
    expect(afterTwoHours.resources.hp.current).toBe(660);
    expect(afterTwoHours.resources.mp.current).toBe(860);
    expect(repeatedAfterTwoHours).toEqual(afterTwoHours);
  });
});

describe('getNextConditionStatusExpiryMs', () => {
  it('returns the nearest future active status expiry', () => {
    const condition = createCondition({
      statuses: [
        {
          ...createStatus('minor_wound'),
          duration: {
            kind: 'time',
            expiresAt: '2026-01-01T00:30:00.000Z',
          },
        },
        {
          ...createStatus('weakness'),
          duration: {
            kind: 'time',
            expiresAt: '2026-01-01T00:10:00.000Z',
          },
        },
      ],
    });

    expect(
      getNextConditionStatusExpiryMs(
        condition,
        new Date('2026-01-01T00:05:00.000Z'),
      ),
    ).toBe(Date.parse('2026-01-01T00:10:00.000Z'));
  });

  it('ignores expired, invalid, consumed, and permanent statuses', () => {
    const condition = createCondition({
      statuses: [
        {
          ...createStatus('minor_wound'),
          duration: {
            kind: 'time',
            expiresAt: '2025-12-31T23:59:00.000Z',
          },
        },
        {
          ...createStatus('major_wound'),
          duration: { kind: 'time', expiresAt: 'invalid-date' },
        },
        {
          ...createStatus('weakness'),
          usesRemaining: 0,
          duration: {
            kind: 'time',
            expiresAt: '2026-01-01T00:10:00.000Z',
          },
        },
        createStatus('near_death'),
      ],
    });

    expect(
      getNextConditionStatusExpiryMs(condition, new Date(BASELINE_AT)),
    ).toBeNull();
  });
});
