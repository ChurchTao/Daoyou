import { describe, expect, it } from 'vitest';
import { type Quality } from '@daoyou/constants/qualities';
import type { PillAppearanceGrade } from '@daoyou/game-domain/consumables';
import { alchemyShowcaseSnapshot } from './showcase.js';

function pill(quality: Quality, appearance?: PillAppearanceGrade) {
  return {
    id: 'crafted-item',
    name: '回春丹',
    type: '丹药',
    quality,
    quantity: 3,
    spec: {
      kind: 'pill',
      family: 'healing',
      operations: [
        { type: 'restore_resource', resource: 'hp', mode: 'flat', value: 100 },
      ],
      consumeRules: { scene: 'out_of_battle_only', quotaCategory: 'none' },
      alchemyMeta: {
        source: 'improvised',
        sourceMaterials: [],
        stability: 100,
        toxicityRating: 0,
        tags: [],
        version: 4,
        appearance,
      },
    },
  };
}

describe('alchemy showcase', () => {
  it('skips perfect pills below 天品 even alongside higher non-perfect pills', () => {
    expect(
      alchemyShowcaseSnapshot([pill('神品', 'high'), pill('地品', 'perfect')]),
    ).toBeUndefined();
  });

  it('includes perfect pills at the 天品 threshold', () => {
    expect(alchemyShowcaseSnapshot([pill('天品', 'perfect')])).toBeDefined();
  });

  it('checks every batch and selects the highest-quality perfect output', () => {
    const snapshot = alchemyShowcaseSnapshot([
      pill('神品', 'high'),
      pill('天品', 'perfect'),
      pill('仙品', 'perfect'),
    ]);
    expect(snapshot?.instanceData).toMatchObject({ quality: '仙品' });
  });
});
