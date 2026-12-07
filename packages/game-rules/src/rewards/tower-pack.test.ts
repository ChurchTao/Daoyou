import { describe, expect, it } from 'vitest';
import { TOWER_ELIGIBLE_REALMS } from '../tower/helpers.js';
import { REWARDS_TOWER_DATA as raw } from '@daoyou/game-content/rewards/tower';
import { planTowerReward, towerRewardPreviews } from './tower.js';
import { loadTowerRewardPack } from './tower-pack.js';

describe('幻境逐层奖励', () => {
  it('关键层保底和额外奖励独立，概率0与1分别不掉和必掉', () => {
    for (const chance of [0, 1]) {
      const data = structuredClone(raw);
      for (const row of data.floors)
        for (const drop of row.drops)
          if (drop.id === 'bonus') drop.chance = chance;
      const pack = loadTowerRewardPack(data);
      expect(planTowerReward(5, 8, '金丹', pack).items).toEqual([
        { definitionId: 'beast.refinement.origin-dew', quantity: 2 },
        ...(chance
          ? [
              {
                definitionId: 'beast.refinement.superior-origin-dew',
                quantity: 1,
              },
            ]
          : []),
      ]);
      const books = planTowerReward(10, 8, '金丹', pack).items;
      expect(books).toHaveLength(chance ? 2 : 1);
      expect(pack.pools.books.entries).toContain(books[0].definitionId);
      if (chance)
        expect(pack.pools.superiorBooks.entries).toContain(
          books[1].definitionId,
        );
      const last = planTowerReward(20, 8, '金丹', pack).items;
      expect(last[0]).toEqual({
        definitionId: 'beast.refinement.superior-origin-dew',
        quantity: 1,
      });
      expect(
        last.some((item) => item.definitionId.startsWith('blueprint.')),
      ).toBe(false);
    }
  });
  it('第20层功法按境界分池，化神及以上混抽高阶', () => {
    for (const realm of TOWER_ELIGIBLE_REALMS) {
      const preview = towerRewardPreviews(realm).find((row) => row.floor === 20)!;
      const manual = preview.drops.find((drop) => drop.id === 'manual')!;
      expect(manual).toMatchObject({
        chance: 0.3,
        quantity: 1,
        random: true,
        realmLimited: true,
      });
      const advanced = realm !== '金丹' && realm !== '元婴';
      expect(manual.definitionIds).toHaveLength(advanced ? 24 : 6);
      const forced = structuredClone(raw);
      const manualDrop = forced.floors[19].drops.find((drop) => drop.id === 'manual')!;
      manualDrop.chance = 1;
      const items = planTowerReward(20, 42, realm, loadTowerRewardPack(forced)).items;
      const jade = items.find((item) => item.definitionId.startsWith('jade.'));
      expect(manual.definitionIds).toContain(jade?.definitionId);
    }
  });
  it('配置修改同时影响展示和结算', () => {
    const data = structuredClone(raw);
    data.floors[0].spiritStonesPerLevel = 9;
    data.floors[4].reputation = 99;
    data.floors[4].drops[0].quantity = 3;
    const pack = loadTowerRewardPack(data);
    expect(planTowerReward(1, 8, '金丹', pack).spiritStones).toBe(
      towerRewardPreviews('金丹', pack)[0].spiritStones,
    );
    expect(towerRewardPreviews('金丹', pack)[4]).toMatchObject({
      reputation: 99,
      drops: [{ quantity: 3 }, { chance: 0.15 }],
    });
    expect(planTowerReward(5, 8, '金丹', pack).items[0].quantity).toBe(3);
  });
  it('拒绝缺层、重复层、无效引用、概率与数量', () => {
    const missing = structuredClone(raw);
    missing.floors.pop();
    expect(() => loadTowerRewardPack(missing)).toThrow();
    const duplicate = structuredClone(raw);
    duplicate.floors[0].floor = 2;
    expect(() => loadTowerRewardPack(duplicate)).toThrow();
    const badPool = structuredClone(raw);
    badPool.pools.books.entries[0] = 'missing';
    expect(() => loadTowerRewardPack(badPool)).toThrow();
    const emptyEligible = structuredClone(raw);
    emptyEligible.pools.blueprints.entries = ['blueprint.weapon.90'];
    expect(() => loadTowerRewardPack(emptyEligible)).toThrow('最低挑战境界');
    const badChance = structuredClone(raw);
    badChance.floors[4].drops[1].chance = 1.1;
    expect(() => loadTowerRewardPack(badChance)).toThrow();
    const badQuantity = structuredClone(raw);
    badQuantity.floors[4].drops[0].quantity = 0;
    expect(() => loadTowerRewardPack(badQuantity)).toThrow();
    expect(() => planTowerReward(0, 8, '金丹')).toThrow();
    expect(() => planTowerReward(21, 8, '金丹')).toThrow();
  });
});
