import { ITEM_DEFINITIONS } from '@daoyou/game-content/items';
import { describe, expect, it } from 'vitest';
import { tradeItemBlockReason } from './trade.js';

describe('friend trade items', () => {
  it('accepts bag items across registered kinds without the old auction quality gate', () => {
    for (const definition of ITEM_DEFINITIONS) {
      if (definition.kind === 'consumable') continue;
      expect(
        tradeItemBlockReason({
          definitionId: definition.id,
          location: 'bag',
          instanceData: null,
        }),
      ).toBeNull();
    }
  });
  it('rejects storage, equipped items and unknown definitions', () => {
    const item = {
      definitionId: 'equipment.v6',
      location: 'bag',
      instanceData: null,
    };
    expect(tradeItemBlockReason({ ...item, equipped: true })).toBeTruthy();
    expect(tradeItemBlockReason({ ...item, location: 'storage' })).toBeTruthy();
    expect(
      tradeItemBlockReason({ ...item, definitionId: 'legacy.artifact' }),
    ).toBeTruthy();
  });
  it('allows pills and fruit but keeps scenario talismans out of offers', () => {
    const item = { definitionId: 'consumable.v1', location: 'bag' };
    for (const kind of ['pill', 'spirit_fruit'])
      expect(
        tradeItemBlockReason({ ...item, instanceData: { spec: { kind } } }),
      ).toBeNull();
    expect(
      tradeItemBlockReason({
        ...item,
        instanceData: { spec: { kind: 'talisman' } },
      }),
    ).toBeTruthy();
  });
});
