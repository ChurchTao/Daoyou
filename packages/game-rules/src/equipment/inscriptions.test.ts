import { describe, expect, it } from 'vitest';
import { InventoryEquipmentSchema } from '../inventory/equipment.js';
import { compileDaoEquipmentSpecialLoadoutV1 } from './compiler.js';
import { DAO_FORMATION_INSCRIPTIONS_V1 } from '@daoyou/game-content/equipment/base';
import { generateForgedEquipment } from './forging.js';
import { DAO_EQUIPMENT_SLOTS, type DaoEquipmentInstanceV1, type DaoEquipmentSlot } from '@daoyou/game-domain/equipment';

function equipment(slot: DaoEquipmentSlot, equipmentLevel = 90): DaoEquipmentInstanceV1 {
  const result = generateForgedEquipment({
    id: slot, createdAt: '2026-09-23', seed: 17,
    templateId: `dao_equipment.standard.${slot}.v1`, equipmentLevel,
    boosts: { ore: 0, essence: 0, attributes: 0 },
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return { ...result.instance, essenceIds: [], artId: undefined };
}
function compile(instance: DaoEquipmentInstanceV1) {
  return compileDaoEquipmentSpecialLoadoutV1({ [instance.slot]: instance }, 180);
}

describe('双孔阵纹', () => {
  it('九种阵纹逐部位校验，两个同种不同级的贡献相加且保存重载不重算倍率', () => {
    for (const definition of DAO_FORMATION_INSCRIPTIONS_V1) {
      for (const slot of DAO_EQUIPMENT_SLOTS) {
        const base = equipment(slot);
        const engraved = {
          ...base,
          formationInscriptions: [{ patternId: definition.id, level: 11 }, { patternId: definition.id, level: 2 }],
        } as DaoEquipmentInstanceV1;
        const allowed = definition.allowedSlots.includes(slot);
        expect(InventoryEquipmentSchema.safeParse(engraved).success).toBe(allowed);
        const result = compile(engraved);
        expect(result.ok).toBe(allowed);
        if (!allowed || !result.ok) continue;
        const plain = compile(base);
        if (!plain.ok) throw new Error('空孔装备无效');
        const value = (rolls: typeof plain.projection.panel) => rolls.find(r => r.attr === definition.attr)?.value ?? 0;
        expect(value(result.projection.panel) - value(plain.projection.panel)).toBe(definition.valuePerLevel * 13);
        const reloaded = InventoryEquipmentSchema.parse(JSON.parse(JSON.stringify(engraved))) as DaoEquipmentInstanceV1;
        expect(compile(reloaded)).toEqual(result);
      }
    }
  });

  it('拒绝旧字段、错误孔数、非整级、越界、未知与已移除类型', () => {
    const base = equipment('weapon', 10);
    for (const slots of [
      undefined, null, [], [null], [null, null, null], [undefined, null],
      [false, null], [{ patternId: 'missing', level: 1 }, null],
      [{ patternId: 'dao_inscription.canghai', level: 1 }, null],
      ...[0, -1, 1.5, 4, NaN, Infinity].map(level => [{ patternId: 'dao_inscription.xuanfeng', level }, null]),
    ]) {
      const instance = { ...base, formationInscriptions: slots } as DaoEquipmentInstanceV1;
      expect(InventoryEquipmentSchema.safeParse(instance).success).toBe(false);
      expect(compile(instance).ok).toBe(false);
    }
    const legacy = { ...base, formationInscription: { patternId: 'dao_inscription.xuanfeng', level: 1 } };
    expect(InventoryEquipmentSchema.safeParse(legacy).success).toBe(false);
    expect(compile(legacy).ok).toBe(false);
  });
});
