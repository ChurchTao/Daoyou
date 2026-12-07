import { describe, expect, it } from 'vitest';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import { REALM_VALUES } from '@daoyou/constants/realms';
import {
  artifactBlueprintCount,
  artifactMigrationPlan,
  artifactMigrationRealm,
} from './rules.js';

describe('旧法宝兑换', () => {
  it('仅神品额外获得50万灵石，不赠送消耗品且不改变境界或评分图纸', () => {
    for (const quality of [...QUALITY_VALUES, null, '无效']) {
      for (const score of [1, 2000, 3000, 3500, 4000]) {
        const plan = artifactMigrationPlan({
          quality,
          score,
          productModel: null,
        });
        expect(plan.realm).toBe('金丹');
        expect(plan.blueprints).toBe(artifactBlueprintCount(score));
        expect(plan.spiritStones).toBe(quality === '神品' ? 500_000 : 0);
        expect(plan.bonusGrants).toEqual([]);
      }
    }
    expect(() =>
      artifactMigrationPlan({ quality: '神品', score: 0, productModel: null }),
    ).toThrow();
  });
  it('保留大境界且最高化神，不继承小阶段', () => {
    expect(
      REALM_VALUES.map(
        (anchorRealm) =>
          artifactMigrationRealm({
            metadata: { anchorRealm, anchorRealmStage: '圆满' },
          }).equipmentLevel,
      ),
    ).toEqual([10, 30, 50, 70, 90, 90, 90, 90, 90]);
    expect(
      artifactMigrationRealm({ metadata: { anchorRealm: '渡劫' } }),
    ).toMatchObject({ anchorRealm: '渡劫', realm: '化神', fallback: false });
  });
  it('评分档包含边界且最高四张', () => {
    expect(
      [1, 1999, 2000, 2999, 3000, 3499, 3500, 3999, 4000, 4380, 999999].map(
        artifactBlueprintCount,
      ),
    ).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4]);
    for (const score of [0, -1, 1.5, NaN, Infinity])
      expect(() => artifactBlueprintCount(score)).toThrow();
  });
});
