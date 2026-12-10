import { EffectType, SkillTag, TargetMode, TargetSide, UnitKind } from '@daoyou/combat-core/enums';
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { countsAsAttack, combatExpression, configuredEffect } from './combat-effect-shapes.js';
import { combatStatusShape } from './combat-status-shape.js';
import raw from './data/daleiyin-combat.json' with { type: 'json' };
import { SECT_SKILL_LEARNING, sectSkillLearning } from './skill-learning.js';

const id = z.string().regex(/^daleiyin\.[a-z][a-z0-9_.]*$/);
const targeting = z.strictObject({
  side: z.enum(TargetSide),
  mode: z.enum(TargetMode).optional(),
  count: combatExpression.optional(),
  maxSelected: z.number().int().positive().optional(),
  includeDowned: z.boolean().optional(),
  onlyDowned: z.boolean().optional(),
  requireRevivable: z.boolean().optional(),
  recoveryTarget: z.enum(['injured', 'reviveNow', 'injuredOrReviveNow']).optional(),
  requireSelectedPrimary: z.boolean().optional(),
  requireKind: z.enum(UnitKind).optional(),
  excludeSelf: z.boolean().optional(),
  excludeFillStatusKinds: z.array(id).optional(),
  fillPriority: z.enum(['speed', 'recoverableHp', 'playerThenRecoverableHp']).optional(),
});
const skill = z.strictObject({
  id,
  name: z.string().min(1),
  school: z.literal('daleiyin'),
  description: z.string().min(1),
  countsAsAttack,
  tags: z.array(z.enum(SkillTag)).min(1),
  targeting,
  costMp: combatExpression.optional(),
  cooldownRounds: z.number().int().positive().optional(),
  failWithoutFallback: z.boolean().optional(),
  resourceCosts: z.array(z.strictObject({
    resourceId: z.literal('combat.resource.rage'),
    amount: combatExpression,
  })).optional(),
  effects: z.array(configuredEffect).min(1),
});
const ratio = z.number().min(0).max(1);
const status = combatStatusShape.extend({
  id,
  kind: id,
  school: z.literal('daleiyin').optional(),
  redirectTaken: z.strictObject({ keep: ratio, toCaster: ratio, activeHostileOnly: z.boolean().optional() }).optional(),
});
export const DaleiyinCombatShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  baseSkillIds: z.array(id).min(1),
  skills: z.array(skill).min(1),
  statuses: z.array(status).min(1),
});

export function loadDaleiyinCombat(data: unknown, learning = SECT_SKILL_LEARNING) {
  const validated = DaleiyinCombatShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const skillIds = new Set(pack.skills.map(entry => entry.id));
    const statusIds = new Set(pack.statuses.map(entry => entry.id));
    if (statusIds.size !== pack.statuses.length || skillIds.size !== pack.skills.length) issue([], '重复 ID');
    pack.statuses.forEach((status, index) => {
      if (status.afterOwnerDamaged && !skillIds.has(status.afterOwnerDamaged.skillId))
        issue(['statuses', index, 'afterOwnerDamaged', 'skillId'], '技能引用不存在');
    });
    pack.baseSkillIds.forEach((skillId, index) => {
      if (!skillIds.has(skillId) || pack.baseSkillIds.indexOf(skillId) !== index)
        issue(['baseSkillIds', index], '技能引用不存在或重复：' + skillId);
    });
    pack.skills.forEach((entry, index) => {
      try { sectSkillLearning(entry.id, learning); }
      catch { issue(['skills', index, 'id'], '缺少技能学习关系'); }
      entry.effects.forEach((effect, effectIndex) => {
        const path = ['skills', index, 'effects', effectIndex];
        if (effect.type === EffectType.ApplyStatus && !statusIds.has(effect.statusId)) issue(path, '状态引用不存在：' + effect.statusId);
        if (effect.type === EffectType.SpellHit) for (const statusId of effect.beforeImpact?.consumeOwnedStatusIds ?? [])
          if (!statusIds.has(statusId)) issue(path, '状态引用不存在：' + statusId);
        if (effect.type === EffectType.Revive) for (const next of [...(effect.afterRevived ?? []), ...(effect.afterRecovery ?? [])])
          if (next.type === EffectType.ApplyStatus && !statusIds.has(next.statusId)) issue(path, '状态引用不存在：' + next.statusId);
        if (effect.type === EffectType.ChangeStatuses) for (const next of effect.afterChanged ?? []) {
          if (next.type === EffectType.ModifyCooldown && !skillIds.has(next.skillId)) issue(path, '技能引用不存在：' + next.skillId);
          if (next.type === EffectType.RandomBranch) for (const child of next.successEffects)
            if (child.type === EffectType.ApplyStatus && !statusIds.has(child.statusId)) issue(path, '状态引用不存在：' + child.statusId);
        }
        if ('afterStrike' in effect) effect.afterStrike?.forEach((next, childIndex) => {
          if (next.type === EffectType.ApplyStatus && !statusIds.has(next.statusId))
            issue([...path, 'afterStrike', childIndex], '状态引用不存在：' + next.statusId);
        });
      });
    });
    validateSectExpressions(pack, issue, learning, statusIds);
  }).safeParse(data);

  if (!validated.success)
    throw new Error(formatContentPackErrors('content/data/daleiyin-combat.json', data, validated.error.issues));

  const pack = validated.data;
  const skills = new Map(pack.skills.map(definition => [definition.id, {
    ...sectSkillLearning(definition.id, learning),
    kind: 'active',
    definition: definition satisfies SkillDef,
  } satisfies SectSkillDefV6]));

  return {
    baseSkills: pack.baseSkillIds.map(skillId => skills.get(skillId)!),
    skill(skillId: string): SectSkillDefV6 {
      const definition = skills.get(skillId);
      if (!definition) throw new Error('大雷音宗技能引用不存在：' + skillId);
      return definition;
    },
    statuses: pack.statuses satisfies StatusDef[],
  };
}

export const DALEIYIN_COMBAT = loadDaleiyinCombat(raw);
