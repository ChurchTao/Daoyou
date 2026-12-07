import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { describe, expect, it } from 'vitest';
import {
  applyAttributePointAllocation,
  getBreakthroughAttributeGrowthReward,
  getRealmStageNaturalAttributeValue,
  getRealmStageUnallocatedAttributeBudget,
  readAttributePointBudget,
  totalAttributePoints,
} from './attributes.js';

describe('attribute plans', () => {
  const empty = {
    vitality: 0,
    strength: 0,
    spirit: 0,
    endurance: 0,
    speed: 0,
    willpower: 0,
  };

  it('keeps points earned after saving free when switching back and forth', () => {
    const saved = { ...empty, strength: 20 };
    const original = applyAttributePointAllocation(saved, 25, 15)!;
    expect(original.unallocated).toBe(5);
    const reward = getBreakthroughAttributeGrowthReward(
      { realm: '炼气', stage: '初期' },
      { realm: '炼气', stage: '中期' },
    );
    const natural = 15 + reward.naturalPerAttribute;
    const total = 25 + reward.attributePointReward + 3;
    const newer = { ...empty, vitality: total };
    const current = applyAttributePointAllocation(newer, total, natural)!;
    expect(current.unallocated).toBe(0);
    const firstBudget = readAttributePointBudget(
      current.attributes,
      current.unallocated,
      natural,
    )!;
    const switched = applyAttributePointAllocation(
      saved,
      firstBudget.total,
      natural,
    )!;
    expect(switched.attributes.strength).toBe(40);
    expect(switched.unallocated).toBe(33);
    const secondBudget = readAttributePointBudget(
      switched.attributes,
      switched.unallocated,
      natural,
    )!;
    expect(secondBudget).toEqual({ allocated: saved, total: 53 });
    expect(
      applyAttributePointAllocation(
        firstBudget.allocated,
        secondBudget.total,
        natural,
      ),
    ).toEqual(current);
  });

  it('handles zero and exact budgets and rejects corrupt or unaffordable allocations', () => {
    expect(applyAttributePointAllocation(empty, 0, 15)?.unallocated).toBe(0);
    const spent = {
      ...empty,
      spirit: 5,
      endurance: 20,
      attribute_model_version: 2,
    };
    expect(totalAttributePoints(spent)).toBe(25);
    const exact = applyAttributePointAllocation(spent, 25, 15)!;
    expect(exact).toEqual({
      attributes: {
        vitality: 15,
        strength: 15,
        spirit: 20,
        endurance: 35,
        speed: 15,
        willpower: 15,
      },
      unallocated: 0,
    });
    expect(applyAttributePointAllocation(spent, 24, 15)).toBeNull();
    expect(
      applyAttributePointAllocation({ ...empty, strength: -1 }, 25, 15),
    ).toBeNull();
    expect(
      applyAttributePointAllocation({ ...empty, strength: 0.5 }, 25, 15),
    ).toBeNull();
    expect(
      readAttributePointBudget({ ...exact.attributes, speed: 14 }, 1, 15),
    ).toBeNull();
    expect(readAttributePointBudget(exact.attributes, -1, 15)).toBeNull();
    expect(
      applyAttributePointAllocation(
        { ...empty, strength: 2_147_483_647 },
        2_147_483_647,
        15,
      ),
    ).toBeNull();
  });
});

describe('realmProgression', () => {
  it('conserves the level budget across all 36 stages and 35 breakthroughs', () => {
    const stages = REALM_VALUES.flatMap((realm) =>
      REALM_STAGE_VALUES.map((stage) => ({ realm, stage })),
    );
    let natural = 15;
    let free = 25;
    stages.forEach((current, index) => {
      if (index > 0) {
        const reward = getBreakthroughAttributeGrowthReward(
          stages[index - 1],
          current,
        );
        expect(reward).toEqual({
          naturalPerAttribute: 5,
          attributePointReward: 25,
        });
        natural += reward.naturalPerAttribute;
        free += reward.attributePointReward;
      }
      expect(getRealmStageLevel(current.realm, current.stage)).toBe(
        (index + 1) * 5,
      );
      expect(
        getRealmStageNaturalAttributeValue(current.realm, current.stage),
      ).toBe(natural);
      expect(
        getRealmStageUnallocatedAttributeBudget(current.realm, current.stage),
      ).toBe(free);
    });
    expect({ natural, free }).toEqual({ natural: 190, free: 900 });
  });
});
