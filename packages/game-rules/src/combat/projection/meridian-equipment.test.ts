import { readMemory } from '@daoyou/combat-core/memory';
import { describe, expect, it } from 'vitest';
import { ELEMENT_VALUES } from '@daoyou/constants/elements';
import { BAILU_METHOD_ID, BAILU_SKILL_ID, BAILU_V6_DEFINITION } from '@daoyou/game-content/sects/bailu';
import { createEmptySectCombatProgressV6 } from '../../sects/build-state.js';
import { generateForgedEquipment } from '../../equipment/forging.js';
import { projectCharacterToCombatV6 } from './project-character.js';
import { type CharacterCombatInput } from '@daoyou/game-domain/combat';

const input: CharacterCombatInput = {
  cultivator: {
    id: 'a1',
    name: '装配基线',
    realm: '炼气',
    realm_stage: '后期',
    attributes: {
      vitality: 10,
      strength: 20,
      spirit: 30,
      endurance: 40,
      speed: 50,
      willpower: 60,
    },
  },
  equipment: {},
  manuals: {
    version: 1,
    revision: 0,
    learned: [],
    build: {
      slots: [],
    },
  },
  side: 0,
  slot: 0,
  resourcePolicy: 'full',
};
const weaponInput = {
  id: 'meridian-weapon', createdAt: '2026-09-22', seed: 17,
  templateId: 'dao_equipment.standard.weapon.v1', equipmentLevel: 10,
  boosts: { ore: 0, essence: 0, attributes: 0 },
};
const weapon = generateForgedEquipment(weaponInput);
const armor = generateForgedEquipment({ ...weaponInput, id: 'meridian-armor', templateId: 'dao_equipment.standard.armor.v1' });
if (!weapon.ok || !armor.ok) throw new Error('锻造失败');

describe('杀意和杀伐的装备条件投影', () => {
  it('金火风逐件计数，任意混搭两件均可触发杀伐，其余五行不计', () => {
    for (const first of ELEMENT_VALUES) for (const second of ELEMENT_VALUES) {
      const result = projectCharacterToCombatV6({ ...input, equipment: {
        weapon: { ...weapon.instance, element: first }, armor: { ...armor.instance, element: second },
      } });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const count = [first, second].filter(element => ['金', '火', '风'].includes(element)).length;
      expect(readMemory(result.unit, 'metalFireWindEquipmentCount')).toBe(count);
      expect(result.unit.tags?.includes('equipment.weapon_armor.metal_fire_wind')).toBe(count === 2);
    }
  });
});

it('同一人物构筑接入心法事实与道装战意折扣', () => {
  const { id, paths, methods } = BAILU_V6_DEFINITION;
  const sect = createEmptySectCombatProgressV6(id, paths[0].id, {
    ...Object.fromEntries(methods.map(method => [method.id, 80])),
    [BAILU_METHOD_ID.Edict]: 50,
    [BAILU_METHOD_ID.Step]: 30,
  });
  const belt = generateForgedEquipment({ ...weaponInput, id: 'guiyuan-belt',
    templateId: 'dao_equipment.standard.belt.v1', equipmentLevel: 30 });
  if (!belt.ok) throw new Error('锻造失败');
  const result = projectCharacterToCombatV6({ ...input, sect,
    cultivator: { ...input.cultivator, realm: '合体' },
    equipment: { belt: { ...belt.instance, artId: undefined, essenceIds: ['dao_equipment.essence.guiyuan'] } },
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.unit.combatFacts).toMatchObject({ bailu_still_level: 30, bailu_confusion_level: 50 });
  const discounted = result.unit.skillOverrides?.find(skill => skill.id === BAILU_SKILL_ID.Jinsheng);
  expect(discounted?.resourceCosts).toEqual([{ resourceId: 'combat.resource.rage', amount: 104 }]);
  expect(discounted?.originalResourceCosts).toEqual([{ resourceId: 'combat.resource.rage', amount: 130 }]);
  expect(result.unit.skillOverrides?.some(skill => skill.id === BAILU_SKILL_ID.Qingxin)).toBe(false);
});

describe('幽都克敌与阎罗装备投影', () => {
  it('克敌只检查自身武器的水冰土，衣服元素不参与；武器伤害独立于人物总物攻', () => {
    for (const element of ELEMENT_VALUES) {
      const result = projectCharacterToCombatV6({ ...input, equipment: {
        weapon: { ...weapon.instance, element }, armor: { ...armor.instance, element: '水' },
      } });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.unit.tags?.includes('equipment.weapon.water_ice_earth')).toBe(['水', '冰', '土'].includes(element));
      const ownDamage = weapon.instance.baseStats.filter(r => r.attr === 'physicalAtk').reduce((sum, r) => sum + r.value, 0);
      expect(readMemory(result.unit, 'weaponDamage')).toBe(ownDamage);
    }
  });
});
