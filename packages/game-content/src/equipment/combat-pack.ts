import { SkillTag } from '@daoyou/combat-core/enums';
import { EquipmentSpecialPackShape, loadEquipmentSpecialPack } from '@daoyou/game-domain/equipment/authoring/special';
import { DAO_RAGE_RESOURCE_ID, type DaoEquipmentArtDefV1 } from '@daoyou/game-domain/equipment';
import { z } from 'zod';
import {
  assetSkillBody,
  compileAssetSkill,
  compileAssetStatuses,
  normalizeAssetCombat,
  validateAssetCombat,
} from '../sects/asset-combat.js';
import { combatStatusShape } from '../sects/combat-status-shape.js';

const artSkillBody = assetSkillBody.omit({ resourceCosts: true });

export const equipmentCombatEditorShape = EquipmentSpecialPackShape.extend({
  arts: z.array(EquipmentSpecialPackShape.shape.arts.element.extend({
    combat: artSkillBody,
    statuses: z.array(combatStatusShape).optional(),
  })).min(1),
});

export function loadEquipmentCombatPack(data: unknown) {
  const filename = 'equipment-special.json';
  const pack = loadEquipmentSpecialPack(normalizeAssetCombat(data, filename));
  const arts = pack.arts.map(({ id, name, description, allowedSlots, rageCost, skillId, combat, statuses }, index): DaoEquipmentArtDefV1 => {
    const path = `${filename} · arts.${index} [${id}]`;
    const skill = compileAssetSkill(artSkillBody, combat, {
      id: skillId, name, resourceCosts: [{ resourceId: DAO_RAGE_RESOURCE_ID, amount: rageCost }],
    }, `${path}.combat`);
    if (!skill.tags.includes(SkillTag.Art)) throw new Error(`${path}.combat.tags · 器诀必须声明 art 标签`);
    const statusDefs = statuses && compileAssetStatuses(statuses.map(status => ({ description, ...status })), `${path}.statuses`);
    return { id, name, description, ...(allowedSlots && { allowedSlots }), rageCost, skill, ...(statusDefs && { statusDefs }) };
  });
  validateAssetCombat(arts.map(art => art.skill), arts.flatMap(art => art.statusDefs ?? []), filename, 'dao_equipment');
  return { ...pack, arts };
}
