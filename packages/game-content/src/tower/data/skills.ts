import { loadCombatDefinitions } from '../../sects/asset-combat.js';
import { z } from 'zod';
import normalAdjustments from './normal-skill-adjustments.json' with { type: 'json' };
import skillData from './skills.json' with { type: 'json' };

const definitions = loadCombatDefinitions(skillData, 'tower/data/skills.json', 'tower');
export const TOWER_SKILLS = definitions.skills;
export const TOWER_STATUS_DEFS = definitions.statuses;

const index = z.number().int().nonnegative();
const normalPatch = z.strictObject({
  skillId: z.string().min(1),
  location: z.strictObject({ effect: index, hook: index.optional() }),
  coeff: z.number().nonnegative().optional(),
  power: z.number().nonnegative().optional(),
  factor: z.string().min(1).optional(),
}).refine(patch => [patch.coeff, patch.power, patch.factor].filter(value => value !== undefined).length === 1, '普通层须明确调整一个战斗数值');

const normalDraft = structuredClone(definitions);
for (const patch of z.array(normalPatch).parse(normalAdjustments)) {
  const skill = normalDraft.skills.find(skill => skill.id === patch.skillId);
  const { effect: effectIndex, hook: hookIndex } = patch.location;
  const effects = hookIndex === undefined ? skill?.effects : skill?.hooks?.[hookIndex]?.effects;
  const effect = effects?.[effectIndex];
  if (patch.coeff !== undefined && effect?.type === 'strike' && effect.kind === 'physical') effect.coeff = patch.coeff;
  else if (patch.power !== undefined && effect?.type === 'strike' && effect.kind === 'spell') effect.power = patch.power;
  else if (patch.factor !== undefined && effect?.type === 'modifyStrike') effect.factor = patch.factor;
  else throw new Error(`tower/data/normal-skill-adjustments.json · 技能效果位无效：${patch.skillId}`);
}
export const TOWER_NORMAL_SKILLS = loadCombatDefinitions({
  formatVersion: 1, ...normalDraft,
}, 'tower/data/normal-skill-adjustments.json', 'tower').skills;
