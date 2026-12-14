import { FormulaFamily, SkillTag, StatusCategory } from '@daoyou/combat-core/enums';
import { z } from 'zod';
import {
  combatExpression, combatModifier, combatTargeting, configuredEffect, configuredHook, countsAsAttack,
  ownedPetProtection, passiveBorrowing, resourceGainReaction, resourceQueueDefinition, resultModifier,
} from './combat-effect-shapes.js';
import { expressionField, resultScope } from './combat-expression-schema.js';

const id = z.string().min(1);
const positiveInteger = z.number().int().positive();
const ratio = z.number().min(0).max(1);
const expression = combatExpression;
const nonnegativeExpression = expressionField(z.union([z.number().nonnegative(), expression.options[1]]));

const resourceCost = z.strictObject({ resourceId: id, amount: nonnegativeExpression });
export const combatSkillShape = z.strictObject({
  id,
  name: id,
  school: id.optional(),
  description: id.optional(),
  countsAsAttack,
  tags: z.array(z.enum(SkillTag)).min(1),
  targeting: combatTargeting,
  costMp: nonnegativeExpression.optional(),
  costHp: nonnegativeExpression.optional(),
  randomHpCost: z.strictObject({
    minPercent: z.number().int().min(0).max(100),
    maxPercent: z.number().int().min(0).max(100),
    basis: z.enum(['current', 'max']),
  }).refine(cost => cost.minPercent <= cost.maxPercent, '费用区间倒置').optional(),
  requireHpRatio: ratio.optional(),
  requireHpAboveRatio: ratio.optional(),
  requireFullHpCost: z.boolean().optional(),
  requirement: expression.optional(),
  requirementReason: id.optional(),
  cooldownRounds: positiveInteger.optional(),
  initialCooldownRounds: z.number().int().nonnegative().optional(),
  ignoreProtection: z.boolean().optional(),
  excludeKillFollowUp: z.boolean().optional(),
  requireCurrentCosts: z.boolean().optional(),
  recoveryStatusId: id.optional(),
  barrierAlternativeCost: id.optional(),
  failWithoutFallback: z.boolean().optional(),
  fallbackWithoutStatus: z.strictObject({ skillId: id, kind: id }).optional(),
  selfCleanse: z.boolean().optional(),
  resourceCosts: z.array(resourceCost).optional(),
  formula: z.enum([FormulaFamily.GuardBreak, FormulaFamily.AttackDifference, FormulaFamily.Judge, FormulaFamily.Fixed]).optional(),
  schoolTerm: z.strictObject({ quad: z.number().optional(), linear: z.number().optional(), intercept: z.number().optional() }).optional(),
  splash: z.strictObject({ perTarget: ratio, floor: ratio }).optional(),
  sealBase: z.number().optional(),
  modifiers: z.array(combatModifier).optional(),
  resultModifiers: z.array(resultModifier).optional(),
  ownedPetProtection,
  passiveBorrowing: passiveBorrowing.optional(),
  resourceQueues: z.array(resourceQueueDefinition).min(1).optional(),
  resourceGainReactions: resultScope('resourceGainReactions', z.array(resourceGainReaction).min(1).optional()),
  hooks: z.array(configuredHook).optional(),
  preparation: z.strictObject({ effects: z.array(configuredEffect).min(1), targetCount: expression }).optional(),
  effects: z.array(configuredEffect),
  resolutionEffects: resultScope('resolutionEffects', z.array(configuredEffect).min(1).optional()),
  successEffects: z.array(configuredEffect).min(1).optional(),
  successCostHp: expression.optional(),
  successCostMp: expression.optional(),
  conflicts: z.array(id).min(1).optional(),
  innate: z.strictObject({
    criticalExtraTakenFactor: z.number().nonnegative().optional(),
    physicalBurst: z.strictObject({
      chance: ratio, factor: z.number().positive(), derivedSkillIds: z.array(id).optional(),
    }).optional(),
    sealHitTakenFactor: z.number().positive().optional(),
    delayedRevivalRounds: positiveInteger.optional(),
    preventDelayedRevival: z.boolean().optional(),
    rejectHpRecovery: z.boolean().optional(),
    rejectBuffs: z.boolean().optional(),
    damageToDelayedRevival: z.number().nonnegative().optional(),
    damageFromDelayedRevival: z.number().nonnegative().optional(),
    immuneStatusCategories: z.array(z.enum(StatusCategory)).optional(),
    immuneStatusKinds: z.array(id).optional(),
    buffDuration: z.strictObject({ factor: z.number().positive(), maxExtra: z.number().int().nonnegative() }).optional(),
    entryStatus: z.strictObject({ statusId: id, minDuration: positiveInteger, maxDuration: positiveInteger })
      .refine(entry => entry.minDuration <= entry.maxDuration, '持续时间下界不得超过上界').optional(),
    revealStealth: z.boolean().optional(),
    mpCostFactor: ratio.optional(),
    spellMpCostFactor: ratio.optional(),
    spellRepeat: z.strictObject({
      chance: ratio, factor: z.number().positive(), guaranteeStatusId: id.optional(),
    }).optional(),
    spellFluctuation: z.strictObject({ min: z.number().positive(), max: z.number().positive() })
      .refine(entry => entry.min <= entry.max, '波动下界不得超过上界').optional(),
    suppressSpellRetaliation: z.boolean().optional(),
    suppressPhysicalRetaliation: z.boolean().optional(),
    ignoreParry: z.boolean().optional(),
  }).optional(),

});

export const sectCombatSkillShape = combatSkillShape.extend({ equipmentRageDiscount: z.literal(true).optional() });
