import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { EffectType, SkillTag, StatusCategory, TargetMode, TargetSide } from '@daoyou/combat-core/enums';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/jiujie-combat.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
export const jjId = z.string().regex(/^jiujie\.[a-z][a-z0-9_.]*$/);
const expression = z.union([z.number().finite(), z.string().min(1)]);
export const JiujieCombatShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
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
        tags: z.array(z.enum([SkillTag.Physical, SkillTag.Spell, SkillTag.Support])).min(1),
        targeting: z.strictObject({
          side: z.enum(TargetSide),
          mode: z.enum(TargetMode).optional(),
          count: z.number().int().positive().optional(),
          maxSelected: z.number().int().positive().optional(),
        }),
        effects: z.array(z.strictObject({
          type: z.literal(EffectType.Rule),
          rule: jjId,
          dealsDirectDamage: z.literal(true).optional(),
        })).length(1),
      }),
    )
    .length(7),
  statuses: z.array(z.strictObject({
    id: jjId,
    kind: jjId,
    name: z.string().min(1),
    description: z.string().min(1),
    category: z.enum(StatusCategory),
    sourceBound: z.literal(true).optional(),
    dispellable: z.literal(true),
    extendable: z.literal(false).optional(),
    expireSameRound: z.literal(true).optional(),
  })).length(2),
});
export function loadJiujieCombat(data: unknown) {
  const result = JiujieCombatShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const all = [...pack.skills, ...pack.statuses].map(
      (x) => x.id,
    );
    if (new Set(all).size !== all.length) issue([], '重复 ID');
    for (const skill of pack.skills) {
      try {
        sectSkillLearning(skill.id);
      } catch {
        issue(['skills', skill.id], '缺少学习关系');
      }
    }
    validateJiujieReferences(pack, new Set(all), issue);
    validateSectExpressions(pack, issue);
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
    const refs = ['statusId', 'skillId', 'barrierAlternativeCost'].includes(key)
      ? [value]
      : [
            'statusIds',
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
) {
  const skills: SectSkillDefV6[] = pack.skills.map(definition => ({
    ...sectSkillLearning(definition.id),
    kind: 'active',
    definition: definition satisfies SkillDef,
  }));
  return {
    skills,
    statuses: pack.statuses satisfies StatusDef[],
  };
}
export const JIUJIE_COMBAT = compileJiujieCombat(
  loadJiujieCombat(raw),
);
