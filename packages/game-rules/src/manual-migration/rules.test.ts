import { describe, expect, it } from 'vitest';
import { ItemGrantSchema } from '../inventory/index.js';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import {
  buildManualMigrationPolicy,
  drawLegacyManual,
  manualMigrationPlan,
  validateManualSelection,
} from './rules.js';
const policy = buildManualMigrationPolicy({
  s2: 1000,
  s3: 2000,
  distribution: 'existing',
});
const source = { id: 'x', name: '旧功法', quality: '神品', score: 1000 };
describe('旧功法补偿', () => {
  it('仅神品额外赠送一颗可用的50点感悟果，与评分自选奖励独立', () => {
    for (const quality of QUALITY_VALUES) {
      for (const score of [1, 2999, 3000, 3200, 9000]) {
        const plan = manualMigrationPlan({ ...source, quality, score }, policy);
        if (quality !== '神品') {
          expect(plan.bonusGrants).toEqual([]);
          continue;
        }
        expect(plan.bonusGrants).toHaveLength(1);
        const grant = ItemGrantSchema.parse(plan.bonusGrants[0]);
        expect(grant).toMatchObject({
          definitionId: 'consumable.v1',
          quantity: 1,
          instanceData: {
            name: '感悟果',
            type: '灵果',
            quality: '玄品',
            spec: {
              kind: 'spirit_fruit',
              family: 'insight',
              operations: [
                {
                  type: 'gain_progress',
                  target: 'comprehension_insight',
                  value: 50,
                },
              ],
              consumeRules: {
                scene: 'out_of_battle_only',
                quotaCategory: 'none',
              },
            },
          },
        });
      }
    }
  });
  it('分数门槛包含边界，最高档不叠加', () => {
    expect(
      [999, 1000, 1999, 2000, 9000].map(
        (score) => manualMigrationPlan({ ...source, score }, policy).choices,
      ),
    ).toEqual([0, 1, 1, 2, 2]);
  });
  it('所有品质每次必得、产出限于指定境界，重复结果合并', () => {
    for (const quality of QUALITY_VALUES)
      for (const value of [0, 0.5, 0.999999]) {
        const result = drawLegacyManual(
          { ...source, quality },
          policy,
          () => value,
        );
        expect(result.reduce((n, g) => n + g.quantity, 0)).toBe(
          policy.rules[quality].count,
        );
        expect(
          result.every((g) =>
            policy.rules[quality].realms.includes(
              policy.catalog.find((m) => m.definitionId === g.definitionId)!
                .realm,
            ),
          ),
        ).toBe(true);
      }
  });
  it('自选允许同名多本与低境界功法，拒绝超额、伪造、重复条目', () => {
    const grant = { definitionId: policy.catalog[0].definitionId, quantity: 2 };
    expect(validateManualSelection([grant], 2, policy)).toBe(2);
    expect(() => validateManualSelection([grant], 1, policy)).toThrow();
    expect(() =>
      validateManualSelection([{ ...grant, definitionId: 'fake' }], 2, policy),
    ).toThrow();
    expect(() => validateManualSelection([grant, grant], 4, policy)).toThrow();
  });
  it('扩境不扩大旧功法补偿的自选范围', () => {
    expect(policy.catalog.every((manual) => ['炼气', '筑基', '金丹', '元婴'].includes(manual.realm))).toBe(true);
    expect(() => validateManualSelection([
      { definitionId: 'jade.character_manual.lianshen', quantity: 1 },
    ], 1, policy)).toThrow('自选玉简或数量无效');
  });
});
