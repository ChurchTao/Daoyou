import type {
  DungeonMaterialSelection,
  DungeonOptionCost,
} from '@daoyou/game-domain/dungeon';
import type { InventoryItem } from '@daoyou/game-domain/inventory';
import { describe, expect, it } from 'vitest';
import { consumeDungeonMaterials } from './materialCosts.js';

const material = (
  id: string,
  quantity: number,
  rank = '凡品',
): InventoryItem => ({
  id,
  quantity,
  definitionId: 'material.v1',
  location: 'bag',
  slotIndex: 0,
  revision: 2,
  instanceData: { name: '玄铁', type: 'ore', rank, description: '' },
});
const cost: DungeonOptionCost = {
  type: 'material',
  value: 2,
  required_type: 'ore',
};
const select = (
  itemId: string,
  quantity: number,
  costIndex = 0,
): DungeonMaterialSelection => ({
  costIndex,
  items: [{ itemId, quantity, revision: 2 }],
});

describe('秘境自主选材', () => {
  it('仅扣玩家选择的高品质材料，保留低品质材料', () => {
    const input = [material('low', 5), material('high', 3, '玄品')];
    const result = consumeDungeonMaterials(input, [cost], [select('high', 2)]);
    expect(result.map((i) => [i.id, i.quantity, i.revision])).toEqual([
      ['low', 5, 2],
      ['high', 1, 3],
    ]);
    expect(input[1].quantity).toBe(3);
  });
  it('旧revision拒绝，不替换为同类物品', () => {
    expect(() =>
      consumeDungeonMaterials(
        [{ ...material('a', 5), revision: 3 }, material('b', 5)],
        [cost],
        [select('a', 2)],
      ),
    ).toThrow('已变化');
  });
  it('同一堆叠分配到多个要求时共同核对数量，失败不改输入', () => {
    const input = [material('a', 3)];
    expect(() =>
      consumeDungeonMaterials(
        input,
        [cost, cost],
        [select('a', 2), select('a', 2, 1)],
      ),
    ).toThrow('不足');
    expect(input[0].quantity).toBe(3);
    expect(
      consumeDungeonMaterials(
        [material('a', 4)],
        [cost, cost],
        [select('a', 2), select('a', 2, 1)],
      ),
    ).toEqual([]);
  });
  it('重复要求、重复物品与伪造成本位置拒绝', () => {
    const input = [material('a', 5)];
    expect(() =>
      consumeDungeonMaterials(input, [cost], [select('a', 2), select('a', 2)]),
    ).toThrow('无效');
    expect(() =>
      consumeDungeonMaterials(
        input,
        [cost],
        [
          {
            costIndex: 0,
            items: [...select('a', 1).items, ...select('a', 1).items],
          },
        ],
      ),
    ).toThrow('无效');
    expect(() => consumeDungeonMaterials(input, [], [select('a', 2)])).toThrow(
      '无效',
    );
  });
});
