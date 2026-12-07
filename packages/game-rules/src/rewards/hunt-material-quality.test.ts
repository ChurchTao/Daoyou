import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import { DUNGEON_MATERIAL_QUALITY_CHANCE_BY_REALM } from '@daoyou/game-content/rewards/dungeon';
import { describe, expect, it } from 'vitest';
import { HUNT_REALMS } from '../hunts/config.js';
import { HUNT_MATERIAL_QUALITY_CHANCE_BY_REALM } from './hunt-material-quality.js';
import { planHuntReward } from './hunt.js';

describe('讨伐材料综合概率', () => {
  it('各境界讨伐的材料保底和品质分布保持有效', () => {
    for (const realm of HUNT_REALMS) {
      const hunt = HUNT_MATERIAL_QUALITY_CHANCE_BY_REALM[realm];
      const dungeon = DUNGEON_MATERIAL_QUALITY_CHANCE_BY_REALM[realm];
      expect(planHuntReward({ realm }, () => () => 0.5).materialCount).toBe(2);
      expect(Object.values(hunt).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      for (const quality of QUALITY_VALUES) {
        expect(hunt[quality]).toBeGreaterThanOrEqual(0);
        expect(hunt[quality]).toBeLessThanOrEqual(1);
        expect(hunt[quality] > 0).toBe(dungeon[quality] > 0);
      }
      const chances = QUALITY_VALUES.filter((quality) => hunt[quality] > 0).map(
        (quality) => hunt[quality],
      );
      expect(chances[0]).toBeLessThan(0.45);
      for (let index = 1; index < chances.length; index++) {
        expect(chances[index]).toBeLessThan(chances[index - 1]);
        // No sudden cliff between adjacent qualities, including the lowest.
        expect(chances[index] / chances[index - 1]).toBeGreaterThanOrEqual(0.5);
      }
    }
  });
});
