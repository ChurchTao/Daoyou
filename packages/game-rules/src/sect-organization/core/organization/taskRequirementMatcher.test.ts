import { describe, expect, it } from 'vitest';
import {
  matchSectDeliveryRequirement,
  matchSectMaterialDeliverySelection,
  projectSectPillTraits,
} from './taskRequirementMatcher.js';
import type { SectMaterialSubmissionFacts } from '@daoyou/game-domain/sects/tasks';

describe('sect delivery requirement matcher', () => {
  it('accepts a compound pill when its secondary effect satisfies the requested family trait', () => {
    const traits = projectSectPillTraits({
      operations: [
        {
          type: 'add_status',
          status: 'cultivation_boost',
          usesRemaining: 1,
        },
        {
          type: 'restore_resource',
          resource: 'mp',
          mode: 'percent',
          value: 1,
        },
      ],
    });
    const result = matchSectDeliveryRequirement(
      {
        kind: 'pill',
        quantity: 1,
        minQuality: '真品',
        family: 'mana',
        trait: 'restore_mp',
        appearance: { mode: 'at_least', grade: 'low' },
      },
      {
        kind: 'pill',
        id: 'compound-pill',
        name: '青藤养元丹',
        quality: '地品',
        quantity: 1,
        family: 'cultivation',
        appearance: 'middle',
        traits,
      },
    );

    expect(result).toEqual({ eligible: true, violations: [] });
    expect(traits).toEqual(['gain_cultivation', 'restore_mp']);
  });

  it('rejects duplicate, mismatched, insufficient and incorrect-total material selections', () => {
    const requirement = {
      kind: 'material' as const,
      quantity: 3,
      minQuality: '玄品' as const,
      materialType: 'ore' as const,
    };
    const item: SectMaterialSubmissionFacts = {
      kind: 'material',
      id: 'material-1',
      name: '凡铁',
      quality: '灵品',
      quantity: 1,
      materialType: 'herb',
    };
    const codes = matchSectMaterialDeliverySelection(requirement, [
      { item, quantity: 2 },
      { item, quantity: 1 },
    ]).violations.map((violation) => violation.code);

    expect(codes).toEqual(
      expect.arrayContaining([
        'quantity_too_high',
        'quality_too_low',
        'wrong_material_type',
        'duplicate_item',
        'total_mismatch',
      ]),
    );
  });
});
