import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgingInputs } from '../forging/rules.js';
import { InventoryEquipmentSchema } from '../inventory/equipment.js';
import type { MaterialFacts } from '@daoyou/game-domain/inventory';
import { compileDaoEquipmentSpecialLoadoutV1 } from './compiler.js';
import { generateDaoEquipmentV2 } from './generator.js';
import { type DaoEquipmentSlot } from '@daoyou/game-domain/equipment';

const input = (slot: DaoEquipmentSlot = 'weapon', equipmentLevel = 90) => ({
  id: slot, createdAt: '2026-09-12', seed: 123,
  templateId: `dao_equipment.standard.${slot}.v1`, equipmentLevel,
  generatorVersion: 'dao_equipment_generator_v2' as const,
});
const material = (rank: MaterialFacts['rank'], quantity = 1, type: MaterialFacts['type'] = 'ore') => ({
  facts: { name: '验收灵材', rank, type }, quantity,
});
afterEach(() => vi.restoreAllMocks());

describe('材料品阶决定白字区间，材料种类保留择优', () => {
  it('数量加权、两阶封顶，拆合堆叠不改变结果', () => {
    expect(forgingInputs(90, 85, [material('玄品', 3)]))
      .toEqual({ baseQuality: 0, boosts: { ore: 3, essence: 0, attributes: 0 } });
    const mixed = forgingInputs(90, 85, [material('玄品', 2), material('地品')]);
    expect(mixed.baseQuality).toBe(1 / 3);
    expect(forgingInputs(90, 85, [material('玄品'), material('玄品'), material('地品')])).toEqual(mixed);
    expect(forgingInputs(90, 85, [material('真品', 3)]).baseQuality).toBe(0.5);
    expect(forgingInputs(90, 85, [material('地品', 3)]).baseQuality).toBe(1);
    expect(forgingInputs(90, 85, [material('神品', 3)]).baseQuality).toBe(1);
    expect(forgingInputs(90, 85, [material('地品', 1, 'aux'), material('地品', 2, 'monster')]))
      .toEqual({ baseQuality: 1, boosts: { ore: 0, essence: 0, attributes: 3 } });
  });
  it('高阶材料不能抵消低于门槛的材料，也不能绕过数量、人物境界和开放限制', () => {
    expect(() => forgingInputs(90, 85, [material('凡品'), material('神品', 2)])).toThrow('品质');
    expect(() => forgingInputs(90, 85, [material('地品', 2)])).toThrow('恰好');
    expect(() => forgingInputs(90, 80, [material('地品', 3)])).toThrow('人物境界');
    expect(forgingInputs(110, 105, [material('神品', 3)])).toMatchObject({
      baseQuality: 1,
    });
    expect(() => forgingInputs(110, 100, [material('神品', 3)])).toThrow(
      '人物境界',
    );
  });
});

it('拒绝旧数值装备、非武器衣服的绿字及超出材料区间的白字', () => {
  const result = generateDaoEquipmentV2(input('head'));
  if (!result.ok) throw new Error('generation failed');
  const { numericVersion: _version, ...old } = result.instance;
  expect(InventoryEquipmentSchema.safeParse(old).success).toBe(false);
  expect(compileDaoEquipmentSpecialLoadoutV1({ head: { ...result.instance, attributeBonuses: [{ attr: 'willpower', value: 20 }] } }, 85).ok).toBe(false);
  const baseStats = result.instance.baseStats.map((s, i) => i === 0 ? { ...s, value: 823 } : s);
  expect(compileDaoEquipmentSpecialLoadoutV1({ head: { ...result.instance, baseStats } }, 85).ok).toBe(false);
});
