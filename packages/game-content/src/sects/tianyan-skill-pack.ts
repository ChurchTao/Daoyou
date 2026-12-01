import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { SkillTag } from '@daoyou/combat-core/enums';
import { type SkillDef } from '@daoyou/combat-core/types';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/tianyan-skills.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';
import {
  TIANYAN_FOUNDATION,
  validateTianyanReferences,
} from './tianyan-foundation.js';
import { compileTianyanReactions } from './tianyan-reactions.js';
import {
  tyEffect,
  tyElement,
  tyExpr,
  tyId,
  tyModifier,
  tyTarget,
} from './tianyan-shapes.js';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
const skill = z.strictObject({
  id: tyId,
  name: z.string().min(1),
  description: z.string().min(1),
  school: z.literal('tianyan'),
  costMp: tyExpr,
  cooldownRounds: z.number().int().nonnegative().optional(),
  requirement: tyExpr.optional(),
  tags: z.array(z.enum(SkillTag)),
  formula: z.literal('spell').optional(),
  sealBase: z.number().optional(),
  targeting: tyTarget,
  effects: z.array(tyEffect),
  successEffects: z.array(tyEffect).optional(),
  modifiers: z.array(tyModifier).optional(),
});
export const TianyanSkillsShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  openingMarkPassive: z.strictObject({
    id: tyId,
    name: z.string().min(1),
    description: z.string().min(1),
  }),
  baseSkillIds: z.array(tyId).length(7),
  elemental: z.array(z.strictObject({ element: tyElement, skill })).length(5),
  skills: z.array(skill),
});
export function loadTianyanSkills(data: unknown) {
  const result = TianyanSkillsShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (new Set(pack.elemental.map((e) => e.element)).size !== 5)
      issue(['elemental'], '五行必须各出现一次');
    const ids = [
      ...pack.elemental.map((e) => e.skill.id),
      ...pack.skills.map((s) => s.id),
    ];
    const allIds = [...ids, pack.openingMarkPassive.id];
    if (new Set(allIds).size !== allIds.length) issue(['skills'], '重复 ID');
    pack.elemental.forEach((e) => {
      if (
        TIANYAN_FOUNDATION.elements.find((m) => m.element === e.element)
          ?.skillId !== e.skill.id
      )
        issue(['elemental', e.element], '技能映射错误');
    });
    for (const id of allIds) {
      try {
        sectSkillLearning(id);
      } catch {
        issue(['skills', id], '缺少学习关系');
      }
    }
    if (
      new Set(pack.baseSkillIds).size !== 7 ||
      pack.baseSkillIds.some((id) => !ids.includes(id))
    )
      issue(['baseSkillIds'], '基础技能引用不存在或重复');
    validateTianyanReferences(
      pack,
      new Set(TIANYAN_FOUNDATION.statuses.map((s) => s.id)),
      issue,
    );
    validateSectExpressions(pack, issue);
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'content/data/tianyan-skills.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}
export function compileTianyanSkills(
  pack: ReturnType<typeof loadTianyanSkills>,
) {
  const elemental: SkillDef[] = pack.elemental.map(({ element, skill }) => {
    const reactions = compileTianyanReactions(element);
    return {
      ...structuredClone(skill),
      modifiers: [...(skill.modifiers ?? []), ...reactions.modifiers],
      effects: [...skill.effects, ...reactions.effects],
      successEffects: [
        ...reactions.successEffects,
        {
          type: 'applyStatus',
          statusId: TIANYAN_FOUNDATION.elements.find(e => e.element === element)!.markId,
          duration: 1,
          targeting: { side: 'self' },
        },
      ],
    };
  });
  const skills: SectSkillDefV6[] = [...elemental, ...pack.skills].map(
    (definition) => ({
      ...sectSkillLearning(definition.id),
      kind: 'active',
      definition,
    }),
  );
  const skill = (id: string) => {
    const found = skills.find((s) => s.definition.id === id);
    if (!found) throw new Error('未知天衍技能：' + id);
    return found;
  };
  const openingMark: SectSkillDefV6 = {
    ...sectSkillLearning(pack.openingMarkPassive.id),
    kind: 'passive',
    definition: {
      ...pack.openingMarkPassive,
      school: 'tianyan',
      tags: ['passive'],
      targeting: { side: 'self' },
      effects: [],
      innate: {
        entryStatus: {
          randomStatusIds: TIANYAN_FOUNDATION.elements.map((e) => e.markId),
          duration: 1,
        },
      },
    },
  };
  return { skills, skill, baseSkills: [...pack.baseSkillIds.map(skill), openingMark] };
}
export const TIANYAN_SKILLS = compileTianyanSkills(loadTianyanSkills(raw));
