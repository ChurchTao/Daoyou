import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import { EffectType } from '@daoyou/combat-core/enums';
import type { SkillDef } from '@daoyou/combat-core/types';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { visitCombatRecords } from './status-references.js';
import { z } from 'zod';
import raw from './data/skill-learning.json' with { type: 'json' };
import { SECT_METHODS } from './method-pack.js';
import type { SectDefinitionV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';

export const SectSkillLearningShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  skills: z.record(z.string().regex(/^[a-z]+\.(skill|passive)\.[a-z0-9_.]+$/), z.strictObject({
    sourceMethodId: z.string().min(1),
    unlockMethodLevel: z.number().int().min(0).max(180),
    levelSource: z.literal('lowestMethod').optional(),
    maxEffectiveLevel: z.number().int().positive().max(180).optional(),
  })),
});
export function loadSectSkillLearning(data: unknown) {
  const methods = new Set(Object.values(SECT_METHODS).flatMap(entries => entries.map(m => m.id)));
  const result = SectSkillLearningShape.superRefine((pack, ctx) => {
    for (const [id, rule] of Object.entries(pack.skills)) {
      if (!methods.has(rule.sourceMethodId) || rule.sourceMethodId.split('.')[0] !== id.split('.')[0])
        ctx.addIssue({ code: 'custom', path: ['skills', id, 'sourceMethodId'], message: '必须引用同宗门已有心法' });
    }
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/skill-learning.json', data, result.error.issues));
  return result.data;
}
export const SECT_SKILL_LEARNING = loadSectSkillLearning(raw);
export function sectSkillLearning(id: string, pack = SECT_SKILL_LEARNING) {
  const rule = pack.skills[id];
  if (!rule) throw new Error('content/data/skill-learning.json: skills.' + id + ': 缺少技能归属与解锁配置');
  return rule;
}

export function compileSectSkill(definition: SkillDef, kind: SectSkillDefV6['kind'],
  learning: typeof SECT_SKILL_LEARNING, equipmentRageDiscount?: true): SectSkillDefV6 {
  const resourceRequirements: NonNullable<SectSkillDefV6['resourceRequirements']> = [];
  definition.resourceCosts?.forEach((cost, index) => {
    resourceRequirements.push({ kind: 'scalar', id: cost.resourceId, path: `resourceCosts.${index}.resourceId` });
  });
  visitCombatRecords(definition, (effect, path) => {
    if (effect.type === EffectType.ModifyResourceQueue && typeof effect.queueId === 'string')
      resourceRequirements.push({ kind: 'queue', id: effect.queueId, path: [...path, 'queueId'].join('.') });
    if (effect.type === EffectType.ModifyResource && !effect.affectTarget && typeof effect.resourceId === 'string')
      resourceRequirements.push({ kind: 'scalar', id: effect.resourceId, path: [...path, 'resourceId'].join('.') });
  });
  return {
    ...sectSkillLearning(definition.id, learning),
    kind,
    definition: prepareBattleDefinition(definition),
    ...(equipmentRageDiscount && { equipmentRageDiscount }),
    ...(resourceRequirements.length && { resourceRequirements }),
  };
}

export function validateSectSkillLearningContent(definitions: SectDefinitionV6[]) {
  const ids = new Set(definitions.flatMap(d => [
    ...d.skills, ...d.paths.flatMap(p => [
      ...(p.foundationPassives ?? []), ...(p.grantSkills ?? []),
      ...p.nodes.flatMap(n => [...(n.passives ?? []), ...(n.grantSkills ?? [])]),
    ]),
  ]).map(skill => skill.definition.id));
  for (const id of Object.keys(SECT_SKILL_LEARNING.skills)) {
    if (!ids.has(id)) throw new Error('content/data/skill-learning.json: skills.' + id + ': 引用的技能不存在');
  }
  for (const id of ids) sectSkillLearning(id);
}
