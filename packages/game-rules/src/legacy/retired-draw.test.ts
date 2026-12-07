import { isTalismanScenario } from '@daoyou/game-domain/consumables';
import { seedFactsOf } from '@daoyou/game-domain/inventory';
import { describe, expect, it } from 'vitest';
import { ItemGrantSchema } from '../inventory/index.js';
import { RewardItemSchema } from '../rewards/items.js';
import { buildSpiritGardenSeed } from '../spirit-field/garden.js';
import { assertCurrentRewardItem } from './retired-draw.js';
import { legacySeedMaterial } from './seed-fixtures.js';

describe('retired draw production boundary', () => {
  it('retires friend mail and targeted auction talismans from new rewards', () => {
    for (const scenario of ['friend_mail_send', 'auction_private_listing']) {
      expect(isTalismanScenario(scenario)).toBe(false);
      expect(() =>
        assertCurrentRewardItem({ spec: { kind: 'talisman', scenario } }),
      ).toThrow('旧交易符箓已停止发放');
    }
  });
  it('allows catalog seeds and rejects old seed production while preserving original facts', () => {
    const seed = buildSpiritGardenSeed('licorice', '凡品');
    const oldSeed = legacySeedMaterial();
    for (const value of [seed, seedFactsOf(seed)])
      expect(() => assertCurrentRewardItem(value)).not.toThrow();
    for (const value of [oldSeed, seedFactsOf(oldSeed), { type: 'seed' }]) {
      const before = structuredClone(value);
      expect(() => assertCurrentRewardItem(value)).toThrow(
        '旧版灵种已停止发放',
      );
      expect(value).toEqual(before);
    }
    const legacyGrant = {
      definitionId: 'seed.v1',
      quantity: 1,
      instanceData: seedFactsOf(oldSeed),
    };
    expect(ItemGrantSchema.safeParse(legacyGrant).success).toBe(true);
    expect(RewardItemSchema.safeParse(legacyGrant).success).toBe(false);
    expect(
      RewardItemSchema.safeParse({
        ...legacyGrant,
        instanceData: seedFactsOf(seed),
      }).success,
    ).toBe(true);
  });
});
