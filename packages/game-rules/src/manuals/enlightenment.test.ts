import {
  CHARACTER_MANUALS_V1,
  ENLIGHTENMENT_QUALITIES,
  ENLIGHTENMENT_REALMS,
} from '@daoyou/game-content/manuals';
import { type InventoryItem } from '@daoyou/game-domain/inventory';
import { describe, expect, it } from 'vitest';
import { inventoryStackIdentity } from '../inventory/stack-key.js';
import {
  enlightenmentMaterialProblem,
  prepareEnlightenment,
  previewEnlightenment,
  rollEnlightenment,
} from './enlightenment.js';

const item = (quantity = 4): InventoryItem => ({
  id: 'book',
  location: 'bag',
  slotIndex: 0,
  definitionId: 'material.v1',
  quantity,
  revision: 0,
  stackKey: 'material',
  instanceData: { name: '旧典籍', type: 'gongfa_manual', rank: '玄品' },
});
const ref = { id: 'book', revision: 0, quantity: 4 };

describe('悟道室', () => {
  it('八品494种组合概率归一、每格25%，拆合各境界期望一致', () => {
    let count = 0;
    function visit(
      qs: (typeof ENLIGHTENMENT_QUALITIES)[number][],
      start: number,
    ) {
      if (qs.length) {
        count++;
        const p = previewEnlightenment(qs, 1);
        expect(p.probabilities).toHaveLength(8);
        expect(p.successChance).toBe(qs.length / 4);
        expect(p.probabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(
          p.successChance,
          12,
        );
        for (let r = 0; r < ENLIGHTENMENT_REALMS.length; r++)
          expect(p.probabilities[r]).toBeCloseTo(
            qs.reduce(
              (sum, q) => sum + previewEnlightenment([q], 1).probabilities[r],
              0,
            ),
            12,
          );
        const reversed = previewEnlightenment([...qs].reverse(), 1);
        for (let r = 0; r < ENLIGHTENMENT_REALMS.length; r++)
          expect(reversed.probabilities[r]).toBeCloseTo(p.probabilities[r], 12);
      }
      if (qs.length < 4)
        for (let i = start; i < ENLIGHTENMENT_QUALITIES.length; i++)
          visit([...qs, ENLIGHTENMENT_QUALITIES[i]], i);
    }
    visit([], 0);
    expect(count).toBe(494);
  });
  it('高品加低品不放大高阶绝对产出率，满格必成', () => {
    const single = previewEnlightenment(['天品'], 1);
    const full = previewEnlightenment(['天品', '凡品', '凡品', '凡品'], 1);
    expect(full.successChance).toBe(1);
    expect(full.probabilities[0]).toBeCloseTo(0.75, 12);
    for (let realm = 1; realm < ENLIGHTENMENT_REALMS.length; realm++)
      expect(full.probabilities[realm]).toBeCloseTo(
        single.probabilities[realm],
        12,
      );
    expect(single.probabilities[3]).toBeGreaterThan(single.probabilities[4]);
    expect(single.probabilities[4]).toBeGreaterThan(single.probabilities[5]);
    expect(single.probabilities[5]).toBeGreaterThan(0);
    expect(rollEnlightenment(single, () => 0.99)).toBeNull();
    expect(rollEnlightenment(full, () => 0.999999)).toMatch(/^jade\./);
  });
  it('仙品最低化神、神品最低炼虚，允许预先悟得窗口内更高境界玉简', () => {
    const highBook = (rank: '仙品' | '神品'): InventoryItem => ({
      ...item(),
      instanceData: { name: '高阶典籍', type: 'gongfa_manual', rank },
    });
    expect(enlightenmentMaterialProblem(highBook('仙品'), '元婴')).toBe(
      '需化神境界',
    );
    expect(enlightenmentMaterialProblem(highBook('仙品'), '化神')).toBeNull();
    expect(enlightenmentMaterialProblem(highBook('神品'), '化神')).toBe(
      '需炼虚境界',
    );
    expect(enlightenmentMaterialProblem(highBook('神品'), '炼虚')).toBeNull();
    const xian = prepareEnlightenment([highBook('仙品')], [ref], '化神', 1)
      .preview.probabilities;
    expect(xian[4]).toBeGreaterThan(xian[5]);
    expect(xian[5]).toBeGreaterThan(xian[6]);
    const shen = prepareEnlightenment([highBook('神品')], [ref], '炼虚', 1)
      .preview.probabilities;
    expect(shen[5]).toBeGreaterThan(shen[6]);
    expect(shen[6]).toBeGreaterThan(shen[7]);
  });
  it('命格浮点聚合不多扣一点感悟，拆分不获得取整优惠', () => {
    expect(
      previewEnlightenment(['真品'], 0.6000000000000001).cost.insight,
    ).toBe(3);
    for (const multiplier of [0, 0.6, 0.82, 1, 1.15]) {
      const grouped = previewEnlightenment(['灵品', '玄品', '真品'], multiplier)
        .cost.insight;
      const separate = ['灵品', '玄品', '真品'].reduce(
        (sum, q) =>
          sum +
          previewEnlightenment([q as '灵品' | '玄品' | '真品'], multiplier).cost
            .insight,
        0,
      );
      expect(grouped).toBeLessThanOrEqual(separate);
    }
  });
  it('拒绝空投入、过量、重复引用、过期版本和库存不足', () => {
    expect(() => previewEnlightenment([], 1)).toThrow();
    expect(() => previewEnlightenment(Array(5).fill('凡品'), 1)).toThrow();
    for (const refs of [
      [ref, ref],
      [{ ...ref, revision: 1 }],
      [{ ...ref, quantity: 5 }],
    ])
      expect(() => prepareEnlightenment([item()], refs, '炼气', 1)).toThrow();
    expect(() => prepareEnlightenment([item(3)], [ref], '炼气', 1)).toThrow();
  });
  it('消耗后预检所有可能玉简容量，不能因仅有某个同名堆叠而选择性开奖', () => {
    const jade = CHARACTER_MANUALS_V1[0];
    const definitionId = `jade.${jade.id}`;
    const bag = [
      item(5),
      ...Array.from({ length: 39 }, (_, i): InventoryItem => ({
        ...item(),
        id: `jade${i}`,
        slotIndex: i + 1,
        definitionId,
        instanceData: null,
        stackKey: inventoryStackIdentity(definitionId, null),
        quantity: 1,
      })),
    ];
    expect(() => prepareEnlightenment(bag, [ref], '炼气', 1)).toThrow('空位');
    bag[0].quantity = 4;
    expect(
      prepareEnlightenment(bag, [ref], '炼气', 1).afterMaterials,
    ).toHaveLength(39);
  });
});
