import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { DamageKind, DamageOrigin, EffectType, FormulaFamily, HookAim, HookName, SealScope, SkillTag, StatusCategory, StatusFlag, StatusHit, StatusRemoveReason, TargetMode, TargetSide, UnitKind } from '@daoyou/combat-core/enums';
import type { ResourceGainReaction, SkillEffect, SkillHook } from '@daoyou/combat-core/types';
import { z } from 'zod';
import { expressionChildScopes, expressionField, expressionScope, resultScope } from './combat-expression-schema.js';

export const combatExpression = expressionField(z.union([z.number().finite(), z.string().min(1).max(2000)]));
export const countsAsAttack = z.literal(false).optional();
const expression = combatExpression;
const id = z.string().min(1);
const ratio = z.number().min(0).max(1);
const positiveInteger = z.number().int().positive();
const effectSequence: z.ZodType<SkillEffect[]> = z.array(z.lazy(() => configuredEffect)).min(1).max(24);
export const combatTargeting = z.strictObject({
  side: z.enum(TargetSide),
  mode: z.enum(TargetMode).optional(),
  count: expression.optional(),
  maxSelected: positiveInteger.optional(),
  includeDowned: z.boolean().optional(),
  includeDead: z.boolean().optional(),
  onlyDowned: z.boolean().optional(),
  requireRevivable: z.boolean().optional(),
  recoveryTarget: z.enum(['healable', 'injured', 'reviveNow', 'injuredOrReviveNow']).optional(),
  requireSelectedPrimary: z.boolean().optional(),
  requireKind: z.enum(UnitKind).optional(),
  requireKinds: z.array(z.enum(UnitKind)).min(1).optional(),
  requireOwnedPet: z.boolean().optional(),
  excludeSelf: z.boolean().optional(),
  excludeFillStatusKinds: z.array(id).optional(),
  excludeStatusKinds: z.array(id).optional(),
  excludeOwnedStatusKinds: z.array(id).optional(),
  excludeSealed: z.boolean().optional(),
  fillWithoutStatusKind: id.optional(),
  fillPriority: z.enum(['speed', 'recoverableHp', 'playerThenRecoverableHp']).optional(),
  includeUntargetable: z.boolean().optional(),
  requireStatusKinds: z.array(id).optional(),
  requireStatusIds: z.array(id).optional(),
  order: z.literal('lineup').optional(),
  preferInjured: z.boolean().optional(),
  preferGreaterHpDeficit: z.boolean().optional(),
  randomFill: z.boolean().optional(),
  rankBy: expression.optional(),
  extraCount: expression.optional(),
  extraChance: expression.optional(),
  extraWhenAffordable: z.boolean().optional(),
});

const expressionMap = z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), expression);
const spellImpact = z.strictObject({
  primaryOnly: z.literal(true).optional(),
  consumeOwnedStatusIds: z.array(z.string().min(1)).min(1).optional(),
  dispel: z.strictObject({
    maxCount: expression,
    excludedClasses: z.array(z.string().min(1)).optional(),
    excludedPrefixes: z.array(z.string().min(1)).optional(),
    preserveLinkedBarriers: z.boolean().optional(),
    defensiveFirst: z.boolean().optional(),
    defensiveResultAdd: expression.optional(),
    resultFactorCeil: z.number().positive().optional(),
  }).optional(),
});
const condition = z.strictObject({
  currentActionSource: z.boolean().optional(),
  invokedSkill: z.boolean().optional(),
  targetKind: z.enum(UnitKind).optional(),
  targetEnemy: z.boolean().optional(),
  targetOtherAlly: z.boolean().optional(),
  skillTags: z.array(z.enum(SkillTag)).min(1).optional(),
  skillIds: z.array(z.string().min(1)).min(1).optional(),
  sourceKind: z.enum(UnitKind).optional(),
  sourceTags: z.array(z.string().min(1)).min(1).optional(),
  actionSucceeded: z.literal(true).optional(),
  requireStatusIds: z.array(z.string().min(1)).min(1).optional(),
  targetSkillIds: z.array(z.string().min(1)).min(1).optional(),
  expression: expression.optional(),
  rootActionOnly: z.boolean().optional(),
  sameAttackTarget: z.boolean().optional(),
  previousAttackKind: z.enum(DamageKind).optional(),
  repeatedIncomingSkill: z.boolean().optional(),
  targetSlot: z.enum(['primary', 'secondary', 'all', 'normal']).optional(),
  sourceStanding: z.boolean().optional(),
  requireAbsentStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  targetStanding: z.boolean().optional(),
  targetHpRatioBelow: z.number().min(0).max(1).optional(),
  targetAbsentStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  initialTargetAbsentStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  statusImproved: z.boolean().optional(),
  oncePerRound: z.boolean().optional(),
  limitKey: z.string().min(1).optional(),
  excludeSpellRepeat: z.literal(true).optional(),
  statusResults: z.array(z.enum(['applied', 'miss', 'immune', 'rejected', 'intercepted'])).min(1).optional(),
  resolvedStatusWasSeal: z.boolean().optional(),
  excludePercentageDamage: z.literal(true).optional(),
  damageKinds: z.array(z.enum(DamageKind)).min(1).optional(),
  damageOrigins: z.array(z.enum(DamageOrigin)).min(1).optional(),
  requireKind: z.enum(DamageKind).optional(),
  foeKind: z.enum(UnitKind).optional(),
  sourceHpRatioBelow: ratio.optional(),
  sourceHpRatioAbove: ratio.optional(),
  sourceMpRatioBelow: ratio.optional(),
  sourceMpRatioAbove: ratio.optional(),
  sourceDefending: z.boolean().optional(),
  sourceHasBarrier: z.boolean().optional(),
  targetHasBarrier: z.boolean().optional(),
  sourceRemovableControl: z.boolean().optional(),
  sourceStatusCategories: z.array(z.enum(StatusCategory)).min(1).optional(),
  sourceStatusDispelClasses: z.array(id).min(1).optional(),
  sourceStatusEnemyApplied: z.boolean().optional(),
  targetStatusCategories: z.array(z.enum(StatusCategory)).min(1).optional(),
  targetStatusDispelClasses: z.array(id).min(1).optional(),
  targetStatusEnemyApplied: z.boolean().optional(),
  targetStatusStack: z.strictObject({
    statusId: id.optional(), kind: id.optional(), min: z.number().int().nonnegative().optional(), max: z.number().int().nonnegative().optional(),
  }).refine(stack => (stack.statusId || stack.kind) && (stack.min ?? 0) <= (stack.max ?? Infinity), '状态层数条件无效').optional(),
  targetHpRatioAbove: ratio.optional(),
  targetAbsentSkillIds: z.array(id).optional(),
  targetWithoutDelayedRevival: z.boolean().optional(),
  actionReducedTargetToZero: z.boolean().optional(),
  sourceInitialHpRatioBelow: ratio.optional(),
  excludeFoeKinds: z.array(z.enum(UnitKind)).optional(),
  sourceBarrierId: id.optional(),
  sourceSealed: z.boolean().optional(),
  sourceHasStandingPet: z.boolean().optional(),
  requireStatusKinds: z.array(id).optional(),
  excludeSkillIds: z.array(id).optional(),
  excludeSkillTags: z.array(z.enum(SkillTag)).optional(),
  targetDowned: z.boolean().optional(),
  targetDead: z.boolean().optional(),
  actionHealedTarget: z.boolean().optional(),
  targetOwnedStatus: z.strictObject({ kind: id, appliedThisRound: z.boolean().optional() }).optional(),
  teamUniqueTag: id.optional(),
  actionPhysicalHit: z.boolean().optional(),
  actionDirectPhysicalKill: z.boolean().optional(),
  afterIdleRound: z.boolean().optional(),
  singleTargetPhysicalSkill: z.boolean().optional(),
  oncePerBattle: z.boolean().optional(),
  oncePerRoundTarget: z.boolean().optional(),
  oncePerActionTarget: z.boolean().optional(),
  resolvedStatusIds: z.array(id).min(1).optional(),
  removedStatusIds: z.array(id).min(1).optional(),
  resolvedStatusKinds: z.array(id).optional(),
  removedStatusKind: id.optional(),
  removedStatusCategory: z.enum(StatusCategory).optional(),
  removedStatusDispellable: z.boolean().optional(),
  removedStatusWasSeal: z.boolean().optional(),
  excludedRemovedStatusFlags: z.array(z.enum(StatusFlag)).min(1).optional(),
  statusRemovedByAlly: z.boolean().optional(),
  statusRemoveReason: z.enum(StatusRemoveReason).optional(),
  excludedStatusRemoveReasons: z.array(z.enum(StatusRemoveReason)).min(1).optional(),
  sourceQueueHasSpace: id.optional(),
});
export const combatCondition = condition;

const roundChance = z.strictObject({
  chance: expression, branchId: z.string().min(1), roundFactKey: z.string().min(1),
});
export const resultModifier = z.strictObject({
  phase: z.enum(['strike', 'strikeBase', 'heal']), holder: z.enum(['source', 'target', 'sourceOwner']), order: z.number().int().optional(),
  applierPassive: z.string().min(1).optional(),
  factor: expression,
  holderWhen: condition.optional(),
  actionRoll: roundChance.optional(),
  when: condition.optional(),
});
export const ownedPetProtection = roundChance.optional();

export const combatModifier = z.strictObject({
  when: condition.optional(),
  statusDurationAdd: z.strictObject({ statusId: id, amount: expression }).optional(),
  resourceGain: z.strictObject({ resourceId: id, amount: expression }).optional(),
  lowHpBarrierId: id.optional(),
  physicalAttackFactors: z.array(z.number().nonnegative()).min(1).max(20).optional(),
  secondaryResultFactorAdd: ratio.optional(),
  physicalGuardChanceAdd: ratio.optional(),
  physicalGuardCounterAdd: ratio.optional(),
  divineRevivalChanceTakenAdd: z.number().min(-1).max(1).optional(),
  hitResourceFactor: z.number().nonnegative().optional(),
  damageResultFactor: expression.optional(),
  damageAdd: expression.optional(),
  damagePenaltyFactor: ratio.optional(),
  defenseIgnoreAdd: expression.optional(),
  critChanceAdd: expression.optional(),
  physicalFuryChanceAdd: expression.optional(),
  damageTakenBonus: expression.optional(),
  barrierPowerAdd: expression.optional(),
  physicalAttackAdd: expression.optional(),
  recoverySkipChance: expression.optional(),
  sealResistanceAdd: expression.optional(),
  magicAttackAdd: expression.optional(),
  allDamageTakenBonus: expression.optional(),
  barrierDrainBonus: expression.optional(),
  physicalDefenseAdd: expression.optional(),
  sealChanceAdd: expression.optional(),
  targetCountAdd: expression.optional(),
  sealHitAdd: expression.optional(),
  sealChanceFactor: expression.optional(),
  sealChanceCeilAdd: expression.optional(),
  damageBonus: expression.optional(),
  hitAdd: expression.optional(),
  magicDefenseAdd: expression.optional(),
  sealChanceCeilTakenAdd: expression.optional(),
  teamAura: id.optional(),
  ownedPetAura: z.boolean().optional(),
  ignoreProtection: z.boolean().optional(),
  bypassNegativeSpellResistance: z.boolean().optional(),
  sealAlwaysHit: z.boolean().optional(),
  bypassImmunity: z.strictObject({ statusKinds: z.array(id), passiveIds: z.array(id) }).optional(),
});

export const passiveMechanics = {
  resultModifiers: z.array(resultModifier.omit({ applierPassive: true })).min(1).optional(),
  ownedPetProtection: roundChance.optional(),
};

const statusApplication = z.strictObject({
  type: z.literal(EffectType.ApplyStatus),
  roundFactKey: z.string().min(1).optional(),
  statusId: z.string().min(1),
  duration: expression,
  durationBonus: z.strictObject({ branchId: z.string().min(1), chance: expression, amount: expression }).optional(),
  applicationLevel: expressionScope(expression.optional(), { beforeRefresh: true }),
  self: z.boolean().optional(),
  allowDowned: z.boolean().optional(),
  hit: z.enum(StatusHit).optional(),
  sealBase: expression.optional(),
  sealBaseAdd: expression.optional(),
  chanceFactor: expression.optional(),
  forceSeal: expression.optional(),
  sealLevelFallback: expression.optional(),
  checkImmunityBeforeRoll: z.literal(true).optional(),
  origin: z.enum(DamageOrigin).optional(),
  statusSkill: z.strictObject({
    id: z.string().min(1), name: z.string().min(1), tags: z.array(z.enum(SkillTag)).min(1),
    sealBase: z.number().optional(), sealChanceCeil: z.number().min(0).max(1).optional(),
  }).optional(),
  appliedSnapshot: expressionScope(z.strictObject({
    attrMods: z.partialRecord(z.enum(ATTR_NAMES.filter(attr => attr !== 'maxHp')), expression).optional(),
    modifiers: z.array(z.strictObject({ sealResistanceAdd: expression })).min(1).optional(),
    includePhysicalDefenseModifiers: z.literal(true).optional(),
    when: condition.optional(),
  }).optional(), { beforeRefresh: true }),
  skipIfImmune: z.literal(true).optional(),
  delivery: z.literal('attached').optional(),
  refreshEqualPriority: z.boolean().optional(),
  when: condition.optional(),
});

const factChange = z.strictObject({
  type: z.literal(EffectType.ModifyFact),
  key: z.string().min(1),
  value: expression,
  affectTarget: z.boolean().optional(),
  scope: z.enum(['action', 'targetFromSource']).optional(),
  valueType: z.enum(['number', 'integer', 'flag']).optional(),
  lifetime: z.union([z.enum(['battle', 'action']), positiveInteger]).optional(),
  when: condition.optional(),
});

const clearFact = factChange.omit({ value: true }).extend({ mode: z.literal('clear') });

export const passiveBorrowing = z.strictObject({
  candidates: z.array(z.strictObject({
    skillId: z.string().min(1), equivalents: z.array(z.string().min(1)).min(1).optional(),
  })).min(1).max(32),
  requiresAny: z.array(z.string().min(1)).min(1),
  maxCount: z.number().int().positive().max(16),
  factKey: z.string().min(1),
  eventNames: z.strictObject({ grantPrefix: z.string(), releasePrefix: z.string() }),
}).refine(({ candidates }) => {
  const ids = candidates.flatMap(({ skillId, equivalents }) => [skillId, ...equivalents ?? []]);
  return new Set(ids).size === ids.length;
}, {
  path: ['candidates'], message: '被动借用池内的技能和同族技能不能重复',
});

const borrowPassives = z.strictObject({
  type: z.literal(EffectType.BorrowPassives), poolSkillId: z.string().min(1), mode: z.enum(['each', 'one']),
  branchId: z.string().min(1), chance: expression, donor: z.literal('groupFirst').optional(), when: condition.optional(),
});
const releaseBorrowedPassives = z.strictObject({
  type: z.literal(EffectType.ReleaseBorrowedPassives), poolSkillId: z.string().min(1),
  mode: z.literal('randomOne').optional(), when: condition.optional(),
});

const directHeal = z.strictObject({
  type: z.literal(EffectType.Heal), power: expression, includeHealPower: z.boolean().optional(),
  origin: z.enum(DamageOrigin).optional(), when: condition.optional(),
});

const barrierApplication = z.strictObject({
  type: z.literal(EffectType.ApplyBarrier),
  id: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
  power: expression,
  duration: expression,
  fixedBase: z.boolean().optional(),
  untilBattleEnd: z.boolean().optional(),
  stack: z.boolean().optional(),
  maxPower: expression.optional(),
  decayPerRound: ratio.optional(),
  includeBarrierPower: z.boolean().optional(),
  self: z.literal(true).optional(),
  refreshIfNotWeaker: z.literal(true).optional(),
  damageKinds: z.array(z.enum(DamageKind)).min(1).optional(),
  linkedStatusId: z.string().min(1).optional(),
  absorbsHealing: z.literal(true).optional(),
  expireSameRound: z.boolean().optional(),
  targeting: combatTargeting.optional(),
  breakStatus: z.strictObject({ id, duration: positiveInteger }).optional(),
  when: condition.optional(),
});

const linkedBarrier = barrierApplication.omit({ linkedStatusId: true }).extend({ linkToAppliedStatus: z.literal(true) });
const statusApplicationWithFollowUp = statusApplication.extend({
  afterApplied: resultScope('afterApplied', z.array(z.union([linkedBarrier, z.lazy(() => configuredEffect)])).min(1).max(24).optional()),
  afterResolved: effectSequence.optional(),
});

const dispelByCategory = z.strictObject({
  type: z.literal(EffectType.Dispel),
  categories: z.array(z.enum(StatusCategory)).min(1).optional(),
  kinds: z.array(z.string().min(1)).min(1).optional(),
  requireCategories: z.array(z.enum(StatusCategory)).min(1).optional(),
  dispelClasses: z.array(id).min(1).optional(),
  enemyAppliedOnly: z.boolean().optional(),
  includeStatusFlags: z.array(z.enum(StatusFlag)).min(1).optional(),
  excludeStatusFlags: z.array(z.enum(StatusFlag)).min(1).optional(),
  resolvePerTarget: z.literal(true).optional(),
  order: z.enum(['application', 'newest', 'longest']).optional(),
  deprioritizeStatusIds: z.array(z.string().min(1)).min(1).optional(),
  attributeToCaster: z.literal(false).optional(),
  maxCount: expression.optional(),
  chance: expressionField(z.union([z.number().min(0).max(1), z.string().min(1).max(2000)])).optional(),
  chanceByClass: z.record(z.string().min(1), expression).optional(),
  chanceBranch: z.union([
    z.strictObject({ branchId: z.string().min(1), omitTarget: z.boolean().optional() }),
    z.strictObject({ branchIdPrefix: z.string().min(1), omitTarget: z.boolean().optional() }),
  ]).optional(),
  when: condition.optional(),
});

const damageMp = z.strictObject({
  type: z.literal(EffectType.DamageMp),
  power: expression,
  when: condition.optional(),
});
const strikePhases = {
  beforeAttack: effectSequence.optional(),
  afterStrike: resultScope('afterStrike', effectSequence.optional()),
  afterHits: resultScope('afterHits', effectSequence.optional()),
  afterAttack: resultScope('afterAttack', effectSequence.optional()),
  afterAttempt: resultScope('afterAttempt', effectSequence.optional()),
};
const fixedStrike = z.strictObject({
  type: z.literal(EffectType.Strike),
  kind: z.literal(DamageKind.Fixed),
  formula: z.literal(FormulaFamily.Fixed).optional(),
  origin: z.enum(DamageOrigin).optional(),
  completeAfterSourceDown: z.literal(true).optional(),
  cannotKill: z.boolean().optional(),
  when: condition.optional(),
  ...strikePhases,
});

const fixedDamage = z.union([
  fixedStrike.extend({ power: expression, percentageDamage: z.boolean().optional() }),
  fixedStrike.extend({
    targetHpFraction: z.strictObject({
      basis: z.enum(['current', 'max']),
      ratio: z.number().positive().max(1),
      cap: expression.optional(),
    }),
  }),
]);

const spellDamage = z.strictObject({
  type: z.literal(EffectType.Strike),
  kind: z.literal(DamageKind.Spell),
  power: expression.optional(),
  coeff: expression.optional(),
  hits: expression.optional(),
  resultFactor: expression.optional(),
  resultFactors: z.array(z.number().nonnegative()).min(1).max(20).optional(),
  resultPercent: expression.optional(),
  magicAttackAdd: expression.optional(),
  postSplashPower: expression.optional(),
  critChanceAdd: expression.optional(),
  finalDamageAdd: expression.optional(),
  defenseIgnore: expression.optional(),
  origin: z.enum(DamageOrigin).optional(),
  targeting: combatTargeting.optional(),
  expandTargets: z.strictObject({ count: expression, recordActionTargets: z.boolean().optional() }).optional(),
  completeAfterSourceDown: z.literal(true).optional(),
  formulaTargets: expression.optional(),
  primaryInGroup: z.literal(true).optional(),
  beforeImpact: spellImpact.optional(),
  when: condition.optional(),
  ...strikePhases,
});
const spellStrikeOverrides = spellDamage.pick({ coeff: true, power: true, resultFactor: true, defenseIgnore: true,
  resultPercent: true, magicAttackAdd: true, critChanceAdd: true, postSplashPower: true, when: true }).partial()
  .extend({ expression: expression.optional(), resultFactorMultiplier: expression.optional() });

const physicalDamage = spellDamage.pick({ power: true, coeff: true, hits: true, resultFactor: true, finalDamageAdd: true, defenseIgnore: true, when: true })
  .extend({ type: z.literal(EffectType.Strike), kind: z.literal(DamageKind.Physical), checkHit: z.boolean().optional(),
    origin: z.enum(DamageOrigin).optional(), attackAdd: expression.optional(),
    critMultiplier: z.number().positive().optional(),
    defendFactor: z.number().nonnegative().optional(),
    defenseSubtract: expression.optional(),
    healInstead: z.boolean().optional(),
    mpDamageRatio: z.number().nonnegative().optional(),
    power: expression.optional(),
    coeff: z.union([expression, z.array(z.number()).min(1).max(20)]).optional(),
    targetResultFactors: z.array(ratio).min(1).max(20).optional(),
    resultFactors: z.array(z.number().nonnegative()).min(1).max(20).optional(),
    attackFactors: z.array(z.number().finite()).min(1).max(20).optional(),
    lateCritMultiplierAdd: expression.optional(),
    ...strikePhases });

const resourceChange = z.strictObject({
  type: z.literal(EffectType.ModifyResource),
  resourceId: z.string().min(1),
  amount: expression,
  mode: z.enum(['add', 'set']).optional(),
  affectTarget: z.boolean().optional(),
  targeting: combatTargeting.optional(),
  when: condition.optional(),
});

const selfTargeting = z.strictObject({ side: z.literal('self') });

const statusChange = z.strictObject({
  type: z.literal(EffectType.ChangeStatuses),
  when: condition.optional(),
  maxCount: z.number().int().positive().max(16),
  requireCandidates: z.boolean().optional(),
  targetCondition: expression.optional(),
  afterChanged: resultScope('afterChanged', effectSequence.optional()),
});
const changeStatuses = z.union([
  statusChange.extend({ operation: z.enum(['dispel', 'transferToSource']),
    category: z.enum(StatusCategory).optional(), excludeSeals: z.boolean().optional() }),
  statusChange.extend({ operation: z.literal('dispel'),
    selfCleanseWhen: expression.optional(),
    firstMatching: z.array(z.strictObject({
      targetCondition: expression.optional(),
      take: z.array(z.union([
        z.strictObject({ category: z.enum(StatusCategory) }), z.strictObject({ sealScope: z.enum(SealScope) }),
        z.strictObject({ ordinarySeal: z.literal(true), sealScope: z.enum(SealScope).optional() }),
      ])).min(1).max(16),
      afterChanged: resultScope('afterChanged', effectSequence.optional()),
    })).min(1).max(16),
  }),
]);

export const revive = z.strictObject({
  type: z.literal(EffectType.Revive),
  hp: expression.optional(),
  hpRatio: expression.optional(),
  natural: z.literal(true).optional(),
  chance: z.strictObject({ branchId: z.string().min(1), rate: expression, omitTarget: z.boolean().optional() }).optional(),
  respectHealTaken: z.boolean().optional(),
  afterRevived: effectSequence.optional(),
  standingHeal: expression.optional(),
  when: condition.optional(),
  afterRecovery: effectSequence.optional(),
}).refine(effect => (effect.hp === undefined) !== (effect.hpRatio === undefined), {
  path: ['hp'], message: '复活须声明气血值或气血比例',
});

const resourceReaction = z.strictObject({
  resourceId: z.string().min(1),
  when: condition.optional(),
  effects: z.array(z.union([
    statusApplication,
    z.strictObject({ type: z.literal(EffectType.RestoreHp), power: expression }),
    z.strictObject({ type: z.literal(EffectType.EmitMechanic), mechanicId: z.string().min(1), name: z.string().min(1), omitTarget: z.boolean().optional() }),
  ])).min(1),
});

export const resourceGainReaction: z.ZodType<ResourceGainReaction> = z.discriminatedUnion('on', [
  resourceReaction.extend({ on: z.literal('reachedMax') }),
  resourceReaction.extend({ on: z.literal('overflow'), maxUnitsPerRound: z.number().int().positive().optional() }),
]);

const queueChange = z.strictObject({
  type: z.literal(EffectType.ModifyResourceQueue),
  queueId: z.string().min(1),
  when: condition.optional(),
  chance: z.strictObject({ branchId: z.string().min(1), rate: expression }).optional(),
});

const resourceQueueChange = z.discriminatedUnion('operation', [
  queueChange.extend({ operation: z.enum(['resize', 'dropOldest']) }),
  queueChange.extend({ operation: z.literal('append'), resourceId: z.string().min(1), overflow: z.literal('ejectOldest').optional() }),
  queueChange.extend({ operation: z.literal('consumeColor'), resourceId: z.string().min(1) }),
]);

export const resourceQueueDefinition = z.strictObject({
  id: z.string().min(1),
  resourceIds: z.array(z.string().min(1)).min(1).max(16),
  capacity: expression,
  onEject: z.array(z.strictObject({
    resourceId: z.string().min(1),
    target: z.enum(['firstUnselected', 'primary']),
    effects: z.array(z.union([
      z.strictObject({ type: z.literal(EffectType.EmitMechanic), mechanicId: z.string().min(1), name: z.string().min(1) }),
      spellDamage,
    ])).min(1),
  })).optional(),
});

export const combatResourceDefinition = z.strictObject({
  id: z.string().min(1), name: z.string().min(1),
  current: z.number().int().nonnegative(), max: z.number().int().positive(),
});

const modifyStatusDuration = z.strictObject({
  type: z.literal(EffectType.ModifyStatusDuration),
  kinds: z.array(z.string().min(1)).min(1),
  amount: expression,
  maxRemaining: z.number().int().positive().optional(),
  maxCount: z.number().int().positive().optional(),
  self: z.boolean().optional(),
  when: condition.optional(),
});

const restoreMp = z.strictObject({ type: z.literal(EffectType.RestoreMp), power: expression, when: condition.optional(), self: z.boolean().optional(), targeting: selfTargeting.optional() });
const configuredHealing = directHeal.extend({
  basePower: expression.optional(),
  fixedBase: z.boolean().optional(),
  self: z.boolean().optional(),
  recordActionTargets: z.boolean().optional(),
  targeting: combatTargeting.optional(),
  afterHealed: resultScope('afterHealed', effectSequence.optional()),
  afterHealing: resultScope('afterHealing', z.strictObject({
    when: condition.optional(),
    effects: effectSequence,
  }).optional()),
});

const barrierWithFollowUp = barrierApplication.extend({
  afterAccepted: effectSequence.optional(),
});

const lowestHpSelection = z.strictObject({
  side: z.literal('ally'), mode: z.literal('lowestHp'), count: expression,
  excludeSelf: z.literal(true).optional(), recoveryTarget: z.enum(['healable', 'injured']).optional(),
  preferGreaterHpDeficit: z.literal(true).optional(),
});

const allSelection = z.strictObject({
  side: z.enum(['ally', 'enemy']), mode: z.literal('all'), count: expression.optional(), rankBy: expression.optional(),
  order: z.literal('lineup').optional(),
  requireKind: z.enum(UnitKind).optional(),
  requireOwnedPet: z.literal(true).optional(),
  includeUntargetable: z.literal(true).optional(),
  requireStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  excludeStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  excludeOwnedStatusKinds: z.array(z.string().min(1)).min(1).optional(),
  excludeSealed: z.literal(true).optional(),
});

const withTargets = z.strictObject({
  type: z.literal(EffectType.WithTargets),
  select: z.union([lowestHpSelection, allSelection, z.enum(['primary', 'groupPrimary', 'directPhysicalDefeats'])]).optional(),
  perTarget: z.literal(true).optional(),
  excludeInherited: z.literal(true).optional(),
  excludeHitTargets: z.literal(true).optional(),
  additional: z.union([lowestHpSelection, allSelection]).optional(),
  fallback: z.literal('self').optional(),
  snapshots: expressionMap.optional(),
  memberSnapshots: expressionScope(expressionMap.optional(), { capture: 'targetMembers' }),
  beforeEffects: expressionScope(effectSequence.optional(), { capture: 'targets' }),
  effects: expressionScope(z.array(z.lazy(() => configuredEffect)).max(24), { capture: 'targets' }),
  when: condition.optional(),
}).refine(effect => effect.effects.length > 0 || effect.beforeEffects !== undefined, {
  path: ['effects'], message: '目标组至少须有一个结算阶段',
});

const advanceStatusTick = z.strictObject({
  type: z.literal(EffectType.AdvanceStatusTick), kind: z.string().min(1), ownedOnly: z.literal(true).optional(),
  afterAdvanced: effectSequence.optional(), when: condition.optional(),
});

const emitMechanic = z.strictObject({
  type: z.literal(EffectType.EmitMechanic), mechanicId: z.string().min(1), name: z.string().min(1),
  nameValues: expressionMap.optional(), omitTarget: z.boolean().optional(), when: condition.optional(),
}).refine(effect => !effect.nameValues || [...effect.name.matchAll(/\{([a-z][a-zA-Z0-9_]*)\}/g)]
  .every(([, name]) => Object.hasOwn(effect.nameValues!, name)), { path: ['nameValues'], message: '缺少战报占位符的数值' });

const splashDamage = z.strictObject({
  type: z.literal(EffectType.SplashDamage), kind: z.enum(DamageKind), power: expression,
  beforeDamage: effectSequence.optional(), when: condition.optional(),
});
const removeStatus = z.strictObject({
  type: z.literal(EffectType.RemoveStatus), statusIds: z.array(z.string().min(1)).min(1),
  targeting: selfTargeting.optional(), attributeToCaster: z.literal(false).optional(),
  ownedOnly: z.literal(true).optional(), when: condition.optional(),
});
const damageBarrier = z.strictObject({ type: z.literal(EffectType.DamageBarrier), power: expression, damageKind: z.enum(DamageKind), when: condition.optional() });
const extendBarrier = z.strictObject({ type: z.literal(EffectType.ExtendBarrier), kind: z.string().min(1), amount: expression,
  appliedRoundsAgo: z.number().int().nonnegative().optional(), ownedOnly: z.literal(true).optional(), allUnits: z.literal(true).optional(), when: condition.optional() });
const stagedSpell = spellDamage.extend({
  strikeOverrides: z.array(spellStrikeOverrides).min(1).max(16).optional(),
});

const skipNextAction = z.strictObject({ type: z.literal(EffectType.SkipNextAction), when: condition.optional() });

const sampleCount = expressionChildScopes(z.strictObject({
  type: z.literal(EffectType.SampleCount), trials: expressionField(z.union([z.number().int().min(0).max(20), z.string().min(1).max(2000)])),
  chance: expression, snapshots: expressionMap.optional(),
  when: condition.optional(),
  effects: effectSequence,
}), { snapshots: { capture: 'sampleSnapshot' }, effects: { capture: 'sample' } });

const randomBranch: z.ZodType<Extract<SkillEffect, { type: 'randomBranch' }>> = z.strictObject({
  type: z.literal(EffectType.RandomBranch), branchId: z.string().min(1), chance: expression,
  roundFactKey: z.string().min(1).optional(),
  omitTarget: z.boolean().optional(), when: condition.optional(),
  successEffects: effectSequence, failureEffects: z.array(z.lazy(() => configuredEffect)).max(24),
});

const effectChoices = z.strictObject({
  type: z.literal(EffectType.ChooseEffects),
  when: condition.optional(),
  choices: z.array(z.strictObject({ when: condition.optional(), effects: effectSequence })).min(1).max(16),
});

const sampleEffects = z.strictObject({
  type: z.literal(EffectType.SampleEffects), perTarget: z.literal(true).optional(),
  choices: z.array(effectSequence).min(1).max(24), when: condition.optional(),
});

const dispelWithFollowUp: z.ZodType<Extract<SkillEffect, { type: 'dispel' }>> = dispelByCategory.extend({
  afterDispel: resultScope('afterDispel', effectSequence.optional()),
}).refine(effect => effect.kinds !== undefined || effect.categories !== undefined || effect.dispelClasses !== undefined, {
  path: ['categories'], message: '驱散须声明状态类别或类型',
});

const modifyCooldown = z.strictObject({
  type: z.literal(EffectType.ModifyCooldown), skillId: id, amount: expression,
  timing: z.literal('afterCommand').optional(), when: condition.optional(),
});

export const configuredEffect: z.ZodType<SkillEffect> = z.union([fixedDamage, physicalDamage, stagedSpell, statusApplicationWithFollowUp,
  randomBranch, dispelWithFollowUp, revive, changeStatuses, resourceChange, resourceQueueChange, configuredHealing, sampleCount,
  barrierWithFollowUp, withTargets, emitMechanic, skipNextAction, effectChoices, damageBarrier, extendBarrier,
  advanceStatusTick, factChange, clearFact, damageMp, restoreMp, splashDamage, removeStatus, modifyStatusDuration,
  borrowPassives, releaseBorrowedPassives, sampleEffects, modifyCooldown,
  z.strictObject({ type: z.literal(EffectType.SpendHp), power: expression, when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.LoseHp), power: expression, when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.SurviveFatal), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.InvokeSkill), skillId: id, when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.InvokeAttackSkills), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyChance), factor: expression.optional(), add: expression.optional(), when: condition.optional() }),
  z.strictObject({ type: z.enum([EffectType.ModifyHeal, EffectType.ModifyBarrier, EffectType.ModifyDefenseIgnore]),
    factor: expression.optional(), add: expression.optional(), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyStrike), factor: expression.optional(),
    add: expression.optional(), finalAdd: expression.optional(), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.RestoreHp), power: expression, self: z.literal(true).optional(),
    roundFactKey: z.string().min(1).optional(), maxGainPerAction: expression.optional(),
    gainCounter: id.optional(), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyAttribute), attr: z.enum(ATTR_NAMES.filter(attr =>
    attr !== 'hp' && attr !== 'mp' && attr !== 'maxHp' && attr !== 'maxMp')), amount: expression, when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyStatusStacks), statusId: z.string().min(1), stacks: expression,
    removeReason: z.enum(StatusRemoveReason).optional(), when: condition.optional() })]);

export const configuredHook: z.ZodType<SkillHook> = expressionScope(z.strictObject({
  on: z.enum(HookName),
  chance: expressionField(z.union([ratio, z.string().min(1).max(2000)])).optional(),
  targeting: combatTargeting.optional(),
  limitConsumption: z.enum(['onAttempt', 'onSuccess']).optional(),
  order: z.number().int().optional(),
  timing: z.literal('afterCommand').optional(),
  aim: z.enum(HookAim).optional(),
  sourceIsSelf: z.boolean().optional(),
  sourceIsEnemy: z.boolean().optional(),
  sourceIsOwnedPet: z.boolean().optional(),
  targetIsSelf: z.boolean().optional(),
  divineRevival: z.boolean().optional(),
  retaliation: z.boolean().optional(),
  parry: z.boolean().optional(),
  requireKind: z.enum(DamageKind).optional(),
  followUpCommand: z.enum(['attack', 'skill', 'invokedSkill']).optional(),
  effectSkill: z.union([z.literal('eventSkill'), z.strictObject({ skillId: z.string().min(1) })]).optional(),
  effectSource: z.literal('eventSource').optional(),
  useCurrentAction: z.union([z.literal(true), z.literal('unrestricted')]).optional(),
  synchronizeState: z.literal(true).optional(),
  requireSelectableTarget: z.literal(true).optional(),
  when: condition.optional(),
  effects: z.array(configuredEffect).min(1),
}).refine(hook => !hook.synchronizeState || hook.on === HookName.AfterActionWindow || hook.on === HookName.OnRoundStart ||
  hook.on === HookName.OnDeath || hook.on === HookName.OnStatusRemoved || hook.on === HookName.OnStatusResolved ||
  (hook.on === HookName.BeforeSkillEffects && hook.sourceIsOwnedPet), {
  path: ['synchronizeState'], message: '仅能在回合开始、行动窗口结束、倒地、状态判定或移除、自己的灵兽施术时同步状态',
}).refine(hook => hook.timing !== 'afterCommand' || (hook.on !== HookName.OnRoundStart && hook.on !== HookName.OnRoundEnd), {
  path: ['timing'], message: '轮首和轮末没有可承接的指令尾阶段',
}).refine(hook => {
  const topLevelCasts = hook.effects.filter(effect => effect.type === EffectType.InvokeSkill).length;
  return hook.followUpCommand === 'invokedSkill' ? topLevelCasts === 1 : topLevelCasts === 0;
}, {
  path: ['effects'], message: '追加施法须声明 invokedSkill 并指定一个顶层 invokeSkill 效果',
}), { hook: true });
