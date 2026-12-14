import { BeastSkillsPackShape, loadBeastPacks } from '@daoyou/game-domain/beasts/authoring';
import { z } from 'zod';
import {
  assetSkillBody,
  compileAssetSkill,
  compileAssetStatuses,
  normalizeAssetCombat,
  validateAssetCombat,
} from '../sects/asset-combat.js';
import { combatStatusShape } from '../sects/combat-status-shape.js';

export const beastSkillEditorShape = BeastSkillsPackShape.extend({
  skills: z.array(BeastSkillsPackShape.shape.skills.element.extend({
    combat: assetSkillBody,
  })).min(1),
  statuses: z.array(combatStatusShape),
});

export function loadBeastCombatPacks(species: unknown, skills: unknown, progression: unknown) {
  const filename = 'skills.json';
  const packs = loadBeastPacks(species, normalizeAssetCombat(skills, filename), progression);
  const definitions = packs.skills.skills.map(({ id, name, combat }, index) =>
    compileAssetSkill(assetSkillBody, combat, { id, name }, `${filename} · skills.${index}.combat [${id}]`));
  const statuses = compileAssetStatuses(packs.skills.statuses, `${filename} · statuses`);
  validateAssetCombat(definitions, statuses, filename, 'beast');
  return { ...packs, definitions, statuses };
}
