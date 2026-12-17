import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { CommandPolicy, DamageKind, DamageOrigin, DefeatPolicy, EffectType, SealScope, SkillTag, StatusCategory, StatusTick, TickKind } from '@daoyou/combat-core/enums';
import { z } from 'zod';
import { combatExpression, combatModifier, configuredEffect, resultModifier, revive } from './combat-effect-shapes.js';
import { expressionScope, resultScope } from './combat-expression-schema.js';

const ratio = z.number().min(0).max(1);

export const combatStatusShape = z.strictObject({
  id: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
  school: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  category: z.enum(StatusCategory).optional(),
  resultModifiers: z.array(resultModifier).min(1).optional(),
  expireSameRound: z.boolean().optional(),
  sourceBound: z.boolean().optional(),
  transferToOwnerOnDefeat: z.string().min(1).optional(),
  refreshInPlace: z.strictObject({
    emit: z.boolean().optional(), updateLevel: z.boolean().optional(), preserveAppliedRound: z.boolean().optional(),
  }).optional(),
  maxDuration: z.number().int().positive().optional(),
  roundEndEffects: z.strictObject({ skillId: z.string().min(1), effects: z.array(configuredEffect).min(1).max(24) }).optional(),
  removeLinkedStatuses: z.array(z.string().min(1)).min(1).optional(),
  ticks: z.enum(StatusTick).optional(),
  periodicHeal: expressionScope(z.strictObject({
    power: combatExpression,
    immediateWhen: combatExpression.optional(),
    redirectOnFullWhen: combatExpression.optional(),
    preferGreaterHpDeficit: z.literal(true).optional(),
    origin: z.enum(DamageOrigin).optional(),
  }), { capture: 'targets' }).optional(),
  onTick: z.strictObject({
    type: z.literal(TickKind.Dot),
    ratioOfMaxHp: z.number().positive().max(1).optional(), ratioOfMaxMp: z.number().positive().max(1).optional(),
    hpPower: combatExpression.optional(), mpPower: combatExpression.optional(),
    hpCap: combatExpression.optional(), mpCap: combatExpression.optional(),
    snapshot: z.enum(['hp', 'mp']).optional(), affectsBarriers: z.boolean().optional(),
    preserveScheduleOnRefresh: z.literal(true).optional(),
    damageMechanic: z.strictObject({ mechanicId: z.string().min(1), name: z.string().min(1) }).optional(),
  }).superRefine((tick, ctx) => {
    if ((tick.hpPower !== undefined || tick.ratioOfMaxHp !== undefined) && tick.affectsBarriers === undefined)
      ctx.addIssue({ code: 'custom', path: ['affectsBarriers'], message: '持续扣血必须指定普通护盾是否吸收' });
    if (tick.snapshot && (tick.snapshot === 'hp' ? tick.hpPower : tick.mpPower) === undefined)
      ctx.addIssue({ code: 'custom', path: ['snapshot'], message: '快照必须指定对应的点数表达式' });
  }).optional(),
  onExpire: z.strictObject({ statusId: z.string().min(1), duration: z.number().int().positive() }).optional(),
  consumeBeforeSkills: z.array(z.enum(SkillTag)).min(1).optional(),
  uniqueTargetPerSource: z.boolean().optional(),
  extendable: z.boolean().optional(),
  dispellable: z.boolean().optional(),
  untilBattleEnd: z.boolean().optional(),
  defeatPolicy: z.enum(DefeatPolicy).optional(),
  priority: combatExpression.optional(),
  priorityTie: z.literal('replace').optional(),
  physicalGuard: z.strictObject({
    barrierId: z.string().min(1).optional(), chance: ratio, slowerChance: ratio.optional(),
  }).optional(),
  physicalKillFollowUp: ratio.optional(),
  healTaken: ratio.optional(),
  healTakenPerStack: ratio.optional(),
  healDealt: z.number().nonnegative().optional(),
  damageTakenPhysical: z.number().nonnegative().optional(),
  damageTakenSpell: z.number().nonnegative().optional(),
  damageDealtPhysical: z.number().nonnegative().optional(),
  damageDealtSpell: z.number().nonnegative().optional(),
  immuneToSeal: z.boolean().optional(),
  sealHitTakenFactor: ratio.optional(),
  consumeAfterDamagingAction: z.boolean().optional(),
  blocksRevive: z.boolean().optional(),
  consumeOnSkippedAction: z.boolean().optional(),
  untargetable: z.boolean().optional(),
  revealStealth: z.boolean().optional(),
  commandPolicy: z.enum(CommandPolicy).optional(),
  randomSkillTargets: z.boolean().optional(),
  interceptHostileAction: z.boolean().optional(),
  interceptDamageAndSealsOnly: z.boolean().optional(),
  transferable: z.boolean().optional(),
  redirectTaken: z.strictObject({ keep: ratio, toCaster: ratio, activeHostileOnly: z.boolean().optional() }).optional(),
  damageTakenSnapshot: z.strictObject({ physical: combatExpression.optional(), spell: combatExpression.optional() }).optional(),
  snapshotModifiers: z.boolean().optional(),
  modifiers: z.array(combatModifier).optional(),
  onOwnerDowned: z.strictObject({ consume: z.boolean().optional(), effects: z.array(revive).min(1) }).optional(),
  directStrikeFactor: z.strictObject({
    factor: combatExpression, minTargets: combatExpression.optional(), requireKind: z.enum(DamageKind).optional(),
    incoming: z.boolean().optional(), ownApplicationOnly: z.boolean().optional(), consumeAfterAction: z.boolean().optional(),
  }).optional(),
  afterOwnerDamaged: resultScope('afterOwnerDamaged', z.strictObject({
    skillId: z.string().min(1),
    oncePerRound: z.boolean().optional(),
    when: z.strictObject({ expression: combatExpression.optional(), sourceStanding: z.boolean().optional() }).optional(),
    effects: z.array(z.strictObject({ type: z.literal(EffectType.Heal), power: combatExpression,
      origin: z.enum(DamageOrigin).optional() })).min(1),
  }).optional()),
  keepLongestDuration: z.boolean().optional(),
  speedMod: combatExpression.optional(),
  attrMods: z.partialRecord(z.enum(ATTR_NAMES), combatExpression).optional(),
  attrModsPerStack: z.partialRecord(z.enum(ATTR_NAMES.filter(attr => attr !== 'maxHp')), combatExpression).optional(),
  maxStacks: z.number().int().min(2).optional(),
  consumeToBlockSeal: z.boolean().optional(),
  consumeToBlockOrdinarySealOnly: z.boolean().optional(),
  selfRestriction: z.enum(['rest', 'spells', 'skills', 'defendOnly', 'schoolSkills']).optional(),
  dispelClass: z.string().min(1).optional(),
  isSeal: z.boolean().optional(),
  sealScope: z.enum(SealScope).optional(),
  reduceNewBarrier: z.strictObject({
    percent: z.number().positive().max(100),
    cap: z.number().int().positive().optional(),
    damageKinds: z.array(z.enum(DamageKind)).min(1).optional(),
    excludeHealingAbsorption: z.boolean().optional(),
    consume: z.boolean().optional(),
  }).optional(),
});
