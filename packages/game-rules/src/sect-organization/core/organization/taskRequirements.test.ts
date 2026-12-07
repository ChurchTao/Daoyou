import { BLUEPRINTS } from '@daoyou/game-content/items/equipment';
import { describe, expect, it } from 'vitest';
import {
  SECT_REALM_QUALITY_RULES,
  SectEquipmentDeliveryRequirementSchema,
  assertSectRealmQualityRules,
  generateSectDeliveryRequirement,
} from './taskRequirements.js';

describe('sect task requirement generation', () => {
  it('validates explicit realm quality weights', () => {
    expect(() => assertSectRealmQualityRules()).not.toThrow();
    for (const rule of Object.values(SECT_REALM_QUALITY_RULES))
      expect(
        Object.values(rule.weights).reduce(
          (sum, value) => sum + (value ?? 0),
          0,
        ),
      ).toBe(100);
  });
});

it('generates craftable equipment tiers without quality or rare affix requirements', () => {
  const slots = new Set<string>();
  for (const [realm, realmStage] of [
    ['炼气', '初期'],
    ['渡劫', '圆满'],
  ] as const) {
    for (let index = 0; index < 20; index++) {
      const requirement = generateSectDeliveryRequirement({
        kind: 'equipment',
        realm,
        realmStage,
        seed: String(index),
      });
      if (requirement.kind !== 'equipment') throw new Error('wrong kind');
      expect(SectEquipmentDeliveryRequirementSchema.safeParse(requirement).success)
        .toBe(true);
      expect(
        BLUEPRINTS.some(
          (blueprint) =>
            blueprint.level === requirement.minEquipmentLevel &&
            blueprint.slot === requirement.slot,
        ),
      ).toBe(true);
      expect(requirement.minEquipmentLevel).toBe(10);
      expect(requirement.mustBeUnequipped).toBe(true);
      expect(requirement).not.toHaveProperty('minQuality');
      expect(requirement).not.toHaveProperty('minPerfectAffixCount');
      slots.add(requirement.slot);
    }
  }
  expect(slots.size).toBe(6);
});
