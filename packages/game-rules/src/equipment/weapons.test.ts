import { SeededRng } from '@daoyou/combat-core/rng';
import { daoEquipmentTemplateOf } from '@daoyou/game-content/equipment/base';
import { DAO_WEAPONS } from '@daoyou/game-content/equipment/weapons';
import type { DaoEquipmentInstanceV1 } from '@daoyou/game-domain/equipment';
import {
  DAO_WEAPON_TYPES,
  daoWeaponTypeOf,
  type DaoWeaponType,
} from '@daoyou/game-domain/equipment';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateForgeWeaponType } from '../forging/rules.js';
import { InventoryEquipmentSchema } from '../inventory/equipment.js';
import { compileDaoEquipmentSpecialLoadoutV1 } from './compiler.js';
import { generateForgedEquipment } from './forging.js';
import { generateDaoEquipmentV2 } from './generator.js';
import { daoEquipmentBaseRange } from './ranges.js';

const input = {
  id: 'weapon-type',
  createdAt: '2026-09-22',
  seed: 17,
  templateId: 'dao_equipment.standard.weapon.v1',
  equipmentLevel: 90,
  boosts: { ore: 0, essence: 0, attributes: 0 },
};
function forge(weaponType: DaoWeaponType, overrides = {}) {
  const result = generateForgedEquipment({
    ...input,
    weaponType,
    ...overrides,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.instance;
}
afterEach(() => vi.restoreAllMocks());

describe('法兵器形', () => {
  it('不同器形使用各自的攻防数值区间', () => {
    for (const weaponType of DAO_WEAPON_TYPES) {
      const template = daoEquipmentTemplateOf(input.templateId)!;
      const random = vi.spyOn(SeededRng.prototype, 'next');
      for (const [equipmentLevel, baseQuality] of [
        [10, 0],
        [90, 1 / 3],
        [170, 1],
      ])
        for (const upper of [false, true]) {
          random.mockReturnValue(upper ? 0.999999999 : 0);
          const equipment = forge(weaponType, {
            equipmentLevel,
            baseQuality,
            boosts: { ore: 5, essence: 0, attributes: 0 },
          });
          expect(equipment.weaponType).toBe(weaponType);
          expect(InventoryEquipmentSchema.parse(equipment)).toEqual(equipment);
          expect(
            compileDaoEquipmentSpecialLoadoutV1({ weapon: equipment }, 180).ok,
          ).toBe(true);
          for (const rule of template.baseStats) {
            const original = daoEquipmentBaseRange(
              rule,
              equipmentLevel,
              baseQuality,
            );
            const factor =
              rule.attr === 'physicalAtk' || rule.attr === 'magicAtk'
                ? DAO_WEAPONS[weaponType][rule.attr]
                : 1;
            expect(
              equipment.baseStats.find((stat) => stat.attr === rule.attr)!
                .value,
            ).toBe(Math.round((upper ? original.max : original.min) * factor));
          }
        }
    }
  });

  it('旧武器统一按剑解析而不改名字或数值；非武器没有器形', () => {
    const generated = generateDaoEquipmentV2({
      ...input,
      generatorVersion: 'dao_equipment_generator_v2',
    });
    if (!generated.ok) throw new Error('生成失败');
    for (const generatorVersion of [
      'dao_equipment_generator_v1',
      'dao_equipment_generator_v2',
      'dao_equipment_generator_v3',
      'dao_equipment_generator_v4',
    ] as const) {
      const old = {
        ...generated.instance,
        essenceIds: [],
        artId: undefined,
        generatorVersion,
        ...(generatorVersion === 'dao_equipment_generator_v3' ||
        generatorVersion === 'dao_equipment_generator_v4'
          ? { name: '旧日长戟', element: '金' as const }
          : {}),
      };
      const before = JSON.stringify(old);
      expect(daoWeaponTypeOf(InventoryEquipmentSchema.parse(old))).toBe(
        'sword',
      );
      expect(compileDaoEquipmentSpecialLoadoutV1({ weapon: old }, 180).ok).toBe(
        true,
      );
      expect(JSON.stringify(old)).toBe(before);
    }
    expect(daoWeaponTypeOf({ slot: 'head' })).toBeUndefined();
  });

  it('拒绝缺失、非法、错部位的器形及伪装成旧版本的偏向武器', () => {
    const equipment = forge('axe');
    for (const invalid of [
      { ...equipment, weaponType: undefined },
      { ...equipment, weaponType: 'unknown' },
      { ...equipment, weaponType: null },
      { ...equipment, weaponType: 'constructor' },
      { ...equipment, slot: 'head' },
      { ...equipment, generatorVersion: 'dao_equipment_generator_v4' },
    ]) {
      expect(InventoryEquipmentSchema.safeParse(invalid).success).toBe(false);
      expect(
        compileDaoEquipmentSpecialLoadoutV1(
          { weapon: invalid as DaoEquipmentInstanceV1 },
          180,
        ).ok,
      ).toBe(false);
    }
    expect(
      generateForgedEquipment({
        ...input,
        weaponType: 'unknown' as DaoWeaponType,
      }).ok,
    ).toBe(false);
    expect(
      generateForgedEquipment({
        ...input,
        weaponType: null as unknown as DaoWeaponType,
      }).ok,
    ).toBe(false);
    expect(
      generateForgedEquipment({
        ...input,
        templateId: 'dao_equipment.standard.head.v1',
        weaponType: 'sword',
      }).ok,
    ).toBe(false);
    const tooHigh = {
      ...equipment,
      baseStats: equipment.baseStats.map((s) => ({
        ...s,
        value: s.value + 10000,
      })),
    };
    expect(
      compileDaoEquipmentSpecialLoadoutV1({ weapon: tooHigh }, 180).ok,
    ).toBe(false);
    expect(() => validateForgeWeaponType('weapon')).toThrow('必须指定');
    expect(() => validateForgeWeaponType('armor', 'sword')).toThrow('只有法兵');
    expect(() => validateForgeWeaponType('weapon', 'fan')).not.toThrow();
    expect(() => validateForgeWeaponType('armor')).not.toThrow();
  });
});
