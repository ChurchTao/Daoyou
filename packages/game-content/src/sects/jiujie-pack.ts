import { combatStatusShape } from './combat-status-shape.js';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { SkillTag, TargetMode, TargetSide } from '@daoyou/combat-core/enums';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { combatResourceDefinition, configuredEffect, configuredHook, countsAsAttack, resourceQueueDefinition } from './combat-effect-shapes.js';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/jiujie-combat.json' with { type: 'json' };
import { SECT_SKILL_LEARNING, sectSkillLearning } from './skill-learning.js';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
export const jjId = z.string().regex(/^jiujie\.[a-z][a-z0-9_.]*$/);
const expression = z.union([z.number().finite(), z.string().min(1)]);
export const JiujieCombatShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(jjId).min(1),
  resources: z.array(combatResourceDefinition.extend({ id: jjId })).optional(),
  skills: z
    .array(
      z.strictObject({
        id: jjId,
        name: z.string().min(1),
        school: z.literal('jiujie'),
        description: z.string().min(1),
        costMp: expression,
        costHp: expression.optional(),
        barrierAlternativeCost: jjId.optional(),
        failWithoutFallback: z.literal(true).optional(),
        requireFullHpCost: z.literal(true).optional(),
        requireCurrentCosts: z.literal(true).optional(),
        resourceCosts: z.array(z.strictObject({ resourceId: z.string().min(1), amount: expression })).optional(),
        countsAsAttack,
        tags: z.array(z.enum([SkillTag.Physical, SkillTag.Spell, SkillTag.Support, SkillTag.Passive])).min(1),
        targeting: z.strictObject({
          side: z.enum(TargetSide),
          mode: z.enum(TargetMode).optional(),
          count: z.number().int().positive().optional(),
          maxSelected: z.number().int().positive().optional(),
        }),
        effects: z.array(configuredEffect),
        resourceQueues: z.array(resourceQueueDefinition).min(1).optional(),
        hooks: z.array(configuredHook).min(1).optional(),
      }),
    )
    .min(7),
  statuses: z.array(combatStatusShape.extend({ id: jjId, kind: jjId })).min(2),
});
export function loadJiujieCombat(data: unknown, learning = SECT_SKILL_LEARNING) {
  const result = JiujieCombatShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const all = [...pack.skills, ...pack.statuses, ...pack.resources ?? []].map(
      (x) => x.id,
    );
    if (new Set(all).size !== all.length) issue([], '重复 ID');
    const skills = new Set(pack.skills.map(skill => skill.id));
    if (new Set(pack.baseSkillIds).size !== pack.baseSkillIds.length) issue(['baseSkillIds'], '重复技能');
    for (const id of pack.baseSkillIds)
      if (!skills.has(id)) issue(['baseSkillIds', id], '基础技能引用不存在：' + id);
    for (const skill of pack.skills) {
      try {
        sectSkillLearning(skill.id, learning);
      } catch {
        issue(['skills', skill.id], '缺少学习关系');
      }
      if (skill.resourceQueues && !skill.tags.includes(SkillTag.Passive)) issue(['skills', skill.id, 'resourceQueues'], '队列须由被动持有');
      if (!skill.effects.length && (!skill.tags.includes(SkillTag.Passive) || (!skill.resourceQueues && !skill.hooks)))
        issue(['skills', skill.id, 'effects'], '技能缺少实际效果');
    }
    for (const resource of pack.resources ?? [])
      if (resource.current > resource.max) issue(['resources', resource.id], '初始值超过上限');
    validateJiujieReferences(pack, new Set(all), issue);
    validateSectExpressions(pack, issue, learning);
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'content/data/jiujie-combat.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}
export function validateJiujieReferences(
  data: unknown,
  ids: Set<string>,
  issue: (path: (string | number)[], message: string) => void,
  path: (string | number)[] = [],
) {
  if (Array.isArray(data)) {
    data.forEach((v, i) =>
      validateJiujieReferences(v, ids, issue, [...path, i]),
    );
    return;
  }
  if (!data || typeof data !== 'object') return;
  for (const [key, value] of Object.entries(data)) {
    const refs = ['statusId', 'linkedStatusId', 'skillId', 'barrierAlternativeCost'].includes(key)
      ? [value]
      : [
            'statusIds',
            'consumeOwnedStatusIds',
            'excludeOwnedStatusKinds',
            'requireStatusIds',
            'requireAbsentStatusIds',
            'foundationPassives',
            'passives',
          ].includes(key) &&
          Array.isArray(value) &&
          value.every((v) => typeof v === 'string')
        ? value
        : [];
    for (const ref of refs)
      if (
        typeof ref === 'string' &&
        ref.startsWith('jiujie.') &&
        !ids.has(ref)
      )
        issue([...path, key], '引用不存在：' + ref);
    validateJiujieReferences(value, ids, issue, [...path, key]);
  }
}
export function compileJiujieCombat(
  pack: ReturnType<typeof loadJiujieCombat>,
  learning = SECT_SKILL_LEARNING,
) {
  const skills: SectSkillDefV6[] = pack.skills.map(definition => ({
    ...sectSkillLearning(definition.id, learning),
    kind: definition.tags.includes(SkillTag.Passive) ? 'passive' : 'active',
    definition: definition satisfies SkillDef,
  }));
  return {
    skills,
    baseSkills: pack.baseSkillIds.map(id => skills.find(skill => skill.definition.id === id)!),
    statuses: pack.statuses satisfies StatusDef[],
    resources: pack.resources ?? [],
  };
}
export const JIUJIE_COMBAT = compileJiujieCombat(
  loadJiujieCombat(raw),
);
