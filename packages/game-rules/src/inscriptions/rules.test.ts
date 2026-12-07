import { describe, expect, it } from 'vitest';
import { generateForgedEquipment } from '../equipment/forging.js';
import { type InventoryItem } from '@daoyou/game-domain/inventory';
import { InventoryEquipmentSchema } from '../inventory/equipment.js';
import { inventoryStackIdentity } from '../inventory/stack-key.js';
import { inscriptionItemId } from '@daoyou/game-content/items/inscriptions';
import type { MaterialFacts } from '@daoyou/game-domain/inventory';
import {
  inscriptionMaterialTenths,
  inscriptionStrengthenCost,
  prepareInscriptionDraw,
  prepareInscriptionEquipment,
  prepareInscriptionRemoval,
  prepareInscriptionSockets,
  prepareInscriptionStrengthen,
  previewInscriptionDraw,
} from './rules.js';

const xuanfeng = 'dao_inscription.xuanfeng';
function glyph(
  level = 1,
  quantity = 1,
  pattern = xuanfeng,
  slot = 0,
): InventoryItem {
  const definitionId = inscriptionItemId(pattern, level);
  return {
    id: `glyph-${slot}`,
    definitionId,
    quantity,
    revision: 0,
    instanceData: null,
    location: 'bag',
    slotIndex: slot,
    stackKey: inventoryStackIdentity(definitionId, null),
  };
}
function material(
  type: MaterialFacts['type'] = 'ore',
  quantity = 4,
  rank: MaterialFacts['rank'] = '凡品',
  slot = 0,
): InventoryItem {
  return {
    id: `material-${slot}`,
    definitionId: 'material.v1',
    quantity,
    revision: 0,
    location: 'bag',
    slotIndex: slot,
    stackKey: 'material-test',
    instanceData: {
      name: '绘阵材料',
      type,
      rank,
      element: null,
      description: '',
    },
  };
}
const ref = (item: InventoryItem, quantity = 1) => ({
  id: item.id,
  revision: item.revision,
  quantity,
});
function equipment(
  level = 30,
  slot: 'weapon' | 'belt' = 'weapon',
): InventoryItem {
  const generated = generateForgedEquipment({
    id: 'equipment',
    createdAt: '2026-09-23',
    seed: 21,
    templateId: `dao_equipment.standard.${slot}.v1`,
    equipmentLevel: level,
    boosts: { ore: 0, essence: 0, attributes: 0 },
  });
  if (!generated.ok) throw new Error('生成失败');
  return {
    id: 'equipment',
    definitionId: 'equipment.v6',
    quantity: 1,
    location: 'equipped',
    slotIndex: null,
    instanceData: generated.instance,
    revision: 0,
    stackKey: null,
  };
}

describe('阵纹物品与绘制', () => {
  it('四类材料保留十分位，拒绝灵草与典籍，不因分堆变化', () => {
    expect(
      ['ore', 'monster', 'aux', 'tcdb'].map((type) =>
        inscriptionMaterialTenths(
          material(type as MaterialFacts['type']).instanceData as MaterialFacts,
        ),
      ),
    ).toEqual([100, 120, 150, 250]);
    for (const type of ['herb', 'gongfa_manual', 'skill_manual'] as const)
      expect(() =>
        prepareInscriptionDraw([material(type)], [ref(material(type), 4)]),
      ).toThrow('仅可投入');
    const a = material('monster', 10);
    const b = material('monster', 5, '凡品', 1);
    expect(prepareInscriptionDraw([a], [ref(a, 10)]).preview.totalTenths).toBe(
      1200,
    );
    expect(
      prepareInscriptionDraw([a, b], [ref(a, 5), ref(b, 5)]).preview
        .totalTenths,
    ).toBe(1200);
  });
  it('按材料总份数贪心分配，保留尾数并按总投入收取灵气', () => {
    expect(previewInscriptionDraw(1120)).toEqual({
      totalTenths: 1120,
      remainderTenths: 0,
      outputs: [
        { level: 4, quantity: 1 },
        { level: 1, quantity: 1 },
      ],
      cost: { qi: 1, spiritStones: 11 },
    });
    expect(previewInscriptionDraw(180).outputs).toEqual([
      { level: 2, quantity: 1 },
      { level: 1, quantity: 1 },
    ]);
    expect(previewInscriptionDraw(180).remainderTenths).toBe(20);
    expect(previewInscriptionDraw(40).cost.qi).toBe(1);
    expect(previewInscriptionDraw(500000).cost.qi).toBe(5);
    expect(previewInscriptionDraw(40 * 3 ** 7 + 40 * 3 ** 6)).toMatchObject({
      outputs: [
        { level: 8, quantity: 1 },
        { level: 7, quantity: 1 },
      ],
      remainderTenths: 0,
    });
    for (const value of [0, 39, 39.9, NaN, Infinity])
      expect(() => previewInscriptionDraw(value)).toThrow();
  });
  it('校验材料数量、位置、版本和四格限制，不修改输入', () => {
    const item = material();
    const frozen = JSON.stringify(item);
    expect(
      prepareInscriptionDraw([item], [ref(item, 4)]).afterMaterials,
    ).toEqual([]);
    expect(JSON.stringify(item)).toBe(frozen);
    for (const quantity of [0, -1, 1.5, 5])
      expect(() =>
        prepareInscriptionDraw([item], [ref(item, quantity)]),
      ).toThrow();
    expect(() =>
      prepareInscriptionDraw([item], [{ ...ref(item, 4), revision: 1 }]),
    ).toThrow('已变化');
    const stored = { ...item, location: 'storage' as const, slotIndex: null };
    expect(
      prepareInscriptionDraw([stored], [ref(stored, 4)]).afterMaterials,
    ).toEqual([]);
    expect(() =>
      prepareInscriptionDraw([item], [ref(item, 2), ref(item, 2)]),
    ).toThrow('重复');
    expect(() =>
      prepareInscriptionDraw([item], Array(5).fill(ref(item))),
    ).toThrow('四种');
  });
});

describe('合成与烙印', () => {
  it('同堆叠或跨堆叠两两合成，只收灵石，不改变类型', () => {
    const a = glyph(3, 2);
    const plan = prepareInscriptionStrengthen([a], [ref(a, 2)]);
    expect(plan.afterMaterials).toEqual([]);
    expect(plan.grant).toEqual({
      definitionId: inscriptionItemId(xuanfeng, 4),
      quantity: 1,
    });
    expect(plan.cost).toEqual({ spiritStones: 32, qi: 0 });
    const batch = glyph(3, 8, xuanfeng, 4);
    const repeated = prepareInscriptionStrengthen([batch], [ref(batch, 8)]);
    expect(repeated.grant.quantity).toBe(4);
    expect(repeated.afterMaterials).toEqual([]);
    expect(repeated.cost).toEqual({ spiritStones: 128, qi: 0 });
    expect(() =>
      prepareInscriptionStrengthen([batch], [ref(batch, 3)]),
    ).toThrow('两枚');
    expect(() =>
      prepareInscriptionStrengthen([glyph(3, 40, xuanfeng, 5)], [
        ref(glyph(3, 40, xuanfeng, 5), 32),
      ]),
    ).toThrow('15次');
    const b = glyph(3, 1, xuanfeng, 1);
    expect(
      prepareInscriptionStrengthen([a, b], [ref(a), ref(b)]).afterMaterials[0]
        .quantity,
    ).toBe(1);
    const wrong = glyph(2, 1, xuanfeng, 2);
    expect(() =>
      prepareInscriptionStrengthen([a, wrong], [ref(a), ref(wrong)]),
    ).toThrow('同种同级');
    const other = glyph(3, 1, 'dao_inscription.lingyao', 3);
    expect(() =>
      prepareInscriptionStrengthen([a, other], [ref(a), ref(other)]),
    ).toThrow('同种同级');
    const raised = prepareInscriptionStrengthen(
      [glyph(11, 2)],
      [ref(glyph(11, 2), 2)],
    );
    expect(raised.grant.definitionId).toBe(inscriptionItemId(xuanfeng, 12));
    expect(raised.cost.spiritStones).toBe(8_192);
    expect(inscriptionStrengthenCost(19).spiritStones).toBe(1_048_576);
    expect(() =>
      prepareInscriptionStrengthen([glyph(19, 2)], [ref(glyph(19, 2), 2)]),
    ).toThrow('1至19');
    expect(inscriptionStrengthenCost(11).spiritStones).toBe(4096);
  });
  it('双孔可同种；替换须确认并返还旧阵纹，输入保持不变', () => {
    const eq = equipment();
    const g = glyph(2, 2);
    const frozen = JSON.stringify(eq);
    const first = prepareInscriptionEquipment(
      [eq, g],
      ref(eq),
      0,
      ref(g),
      'engrave',
      false,
    );
    expect(JSON.stringify(eq)).toBe(frozen);
    const changed = first.after.find((i) => i.id === eq.id)!;
    const remaining = first.after.find((i) => i.id === g.id)!;
    expect(changed.revision).toBe(1);
    expect(() =>
      prepareInscriptionEquipment(
        first.after,
        ref(changed),
        0,
        ref(remaining),
        'engrave',
        false,
      ),
    ).toThrow('确认替换');
    const second = prepareInscriptionEquipment(
      first.after,
      ref(changed),
      1,
      ref(remaining),
      'engrave',
      false,
    );
    expect(second.after).toHaveLength(1);
    expect(
      InventoryEquipmentSchema.parse(second.after[0].instanceData)
        .formationInscriptions,
    ).toEqual([
      { patternId: xuanfeng, level: 2 },
      { patternId: xuanfeng, level: 2 },
    ]);
    const replaced = prepareInscriptionEquipment(
      first.after,
      ref(changed),
      0,
      ref(remaining),
      'engrave',
      true,
    );
    expect(replaced.after).toHaveLength(1);
    expect(replaced.grants).toEqual([
      { definitionId: inscriptionItemId(xuanfeng, 2), quantity: 1 },
    ]);
    expect(
      InventoryEquipmentSchema.parse(replaced.after[0].instanceData)
        .formationInscriptions,
    ).toEqual([{ patternId: xuanfeng, level: 2 }, null]);
    const lingyao = glyph(1, 1, 'dao_inscription.lingyao', 4);
    const swapped = prepareInscriptionEquipment(
      [changed, lingyao],
      ref(changed),
      0,
      ref(lingyao),
      'engrave',
      true,
    );
    expect(swapped.grants).toEqual([
      { definitionId: inscriptionItemId(xuanfeng, 2), quantity: 1 },
    ]);
    expect(swapped.after.find((item) => item.id === lingyao.id)).toBeUndefined();
    expect(
      InventoryEquipmentSchema.parse(
        swapped.after.find((item) => item.id === eq.id)!.instanceData,
      ).formationInscriptions,
    ).toEqual([{ patternId: 'dao_inscription.lingyao', level: 1 }, null]);
  });
  it('取下清空孔位并返还阵纹，空孔与重复孔位会被拒绝', () => {
    const eq = equipment();
    const frozen = JSON.stringify([eq, glyph(2, 1)]);
    const first = prepareInscriptionEquipment(
      [eq, glyph(2, 1)],
      ref(eq),
      0,
      ref(glyph(2, 1)),
      'engrave',
      false,
    );
    expect(JSON.stringify([eq, glyph(2, 1)])).toBe(frozen);
    const changed = first.after.find((item) => item.id === eq.id)!;
    const removed = prepareInscriptionRemoval(first.after, ref(changed), 0);
    expect(removed.cost).toEqual({ qi: 0, spiritStones: 0 });
    expect(removed.equipped).toBe(true);
    expect(removed.grants).toEqual([
      { definitionId: inscriptionItemId(xuanfeng, 2), quantity: 1 },
    ]);
    expect(
      InventoryEquipmentSchema.parse(removed.after[0].instanceData)
        .formationInscriptions,
    ).toEqual([null, null]);
    expect(removed.after).toHaveLength(1);
    expect(() => prepareInscriptionRemoval(removed.after, ref(removed.after[0]), 0)).toThrow(
      '没有阵纹',
    );
    const both = prepareInscriptionSockets(
      [equipment(), glyph(1, 2)],
      ref(equipment()),
      [
        {
          socket: 0,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
        {
          socket: 1,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
      ],
    );
    const engraved = both.after.find((item) => item.id === 'equipment')!;
    const taken = prepareInscriptionSockets(both.after, ref(engraved), [
      { socket: 0, action: 'remove' },
      { socket: 1, action: 'remove' },
    ]);
    expect(taken.grants).toEqual([
      { definitionId: inscriptionItemId(xuanfeng, 1), quantity: 2 },
    ]);
    expect(taken.cost).toEqual({ qi: 0, spiritStones: 0 });
    expect(
      InventoryEquipmentSchema.parse(taken.after[0].instanceData)
        .formationInscriptions,
    ).toEqual([null, null]);
    expect(() =>
      prepareInscriptionSockets(both.after, ref(engraved), [
        { socket: 0, action: 'remove' },
        { socket: 0, action: 'remove' },
      ]),
    ).toThrow('同一孔位');
  });
  it('孔内合成消耗一枚，保留另一孔，检查部位与装备上限', () => {
    const eq = equipment(10);
    const g = glyph(2, 2);
    const first = prepareInscriptionEquipment(
      [eq, g],
      ref(eq),
      1,
      ref(g),
      'engrave',
      false,
    );
    const changed = first.after.find((i) => i.id === eq.id)!;
    const remaining = first.after.find((i) => i.id === g.id)!;
    const upgraded = prepareInscriptionEquipment(
      first.after,
      ref(changed),
      1,
      ref(remaining),
      'strengthen_socket',
      false,
    );
    expect(upgraded.cost).toEqual({ qi: 0, spiritStones: 16 });
    const both = prepareInscriptionSockets(
      [equipment(), glyph(1, 2)],
      ref(equipment()),
      [
        {
          socket: 0,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
        {
          socket: 1,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
      ],
    );
    expect(
      InventoryEquipmentSchema.parse(
        both.after.find((item) => item.id === 'equipment')!.instanceData,
      ).formationInscriptions.map((slot) => slot?.level),
    ).toEqual([1, 1]);
    expect(both.after.find((item) => item.id === 'glyph-0')).toBeUndefined();
    expect(both.cost).toEqual({ qi: 0, spiritStones: 0 });
    expect(() =>
      prepareInscriptionSockets([equipment(), glyph(1, 2)], ref(equipment()), [
        {
          socket: 0,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
        {
          socket: 0,
          inscription: ref(glyph(1, 2)),
          action: 'engrave',
          replace: false,
        },
      ]),
    ).toThrow('同一孔位');
    expect(
      InventoryEquipmentSchema.parse(upgraded.after[0].instanceData)
        .formationInscriptions,
    ).toEqual([null, { patternId: xuanfeng, level: 3 }]);
    const cap = upgraded.after[0];
    const more = glyph(3);
    expect(() =>
      prepareInscriptionEquipment(
        [cap, more],
        ref(cap),
        1,
        ref(more),
        'strengthen_socket',
        false,
      ),
    ).toThrow('上限');
    expect(() =>
      prepareInscriptionEquipment(
        [equipment(30, 'belt'), g],
        ref(eq),
        0,
        ref(g),
        'engrave',
        false,
      ),
    ).toThrow('部位');
    expect(() =>
      prepareInscriptionEquipment(
        [eq, g],
        ref(eq),
        2,
        ref(g),
        'engrave',
        false,
      ),
    ).toThrow('孔位');
    expect(() =>
      prepareInscriptionEquipment(
        [eq, g],
        { ...ref(eq), revision: 1 },
        0,
        ref(g),
        'engrave',
        false,
      ),
    ).toThrow('已变化');
  });
});
