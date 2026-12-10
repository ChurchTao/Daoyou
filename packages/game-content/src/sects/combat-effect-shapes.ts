import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { DamageKind, DamageOrigin, EffectType, FormulaFamily, HookAim, HookName, SealScope, SkillTag, StatusCategory, StatusFlag, StatusHit, StatusRemoveReason, UnitKind } from '@daoyou/combat-core/enums';
import type { SkillEffect, SkillHook } from '@daoyou/combat-core/types';
import { z } from 'zod';

export const combatExpression = z.union([z.number().finite(), z.string().min(1).max(2000)]);
export const countsAsAttack = z.literal(false).optional();
const expression = combatExpression;
export const expressionMap = z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), expression);
export const strikeModifier = z.strictObject({
  when: z.strictObject({
    requireKind: z.enum(DamageKind).optional(),
    damageOrigins: z.array(z.enum(DamageOrigin)).min(1).optional(),
    skillIds: z.array(z.string().min(1)).min(1).optional(),
    excludeSkillIds: z.array(z.string().min(1)).min(1).optional(),
    expression: expression.optional(),
    targetOwnedStatus: z.strictObject({ kind: z.string().min(1), appliedThisRound: z.literal(true).optional() }).optional(),
  }).optional(),
  magicAttackAdd: expression.optional(),
  defenseIgnoreAdd: expression.optional(),
  damageResultFactor: expression.optional(),
  hitResourceFactor: z.number().min(0).optional(),
});

export const spellImpact = z.strictObject({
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
  skillTags: z.array(z.enum(SkillTag)).min(1).optional(),
  skillIds: z.array(z.string().min(1)).min(1).optional(),
  sourceKind: z.enum(UnitKind).optional(),
  sourceTags: z.array(z.string().min(1)).min(1).optional(),
  actionSucceeded: z.literal(true).optional(),
  requireStatusIds: z.array(z.string().min(1)).min(1).optional(),
  targetSkillIds: z.array(z.string().min(1)).min(1).optional(),
  expression: expression.optional(),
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
  when: condition.extend({
    requireKind: z.enum(DamageKind).optional(), damageOrigins: z.array(z.enum(DamageOrigin)).min(1).optional(),
  }).optional(),
});
export const passiveMechanics = {
  resultModifiers: z.array(resultModifier.omit({ applierPassive: true })).min(1).optional(),
  ownedPetProtection: roundChance.optional(),
};

export const statusApplication = z.strictObject({
  type: z.literal(EffectType.ApplyStatus),
  roundFactKey: z.string().min(1).optional(),
  statusId: z.string().min(1),
  duration: expression,
  durationBonus: z.strictObject({ branchId: z.string().min(1), chance: expression, amount: expression }).optional(),
  applicationLevel: expression.optional(),
  self: z.boolean().optional(),
  allowDowned: z.literal(true).optional(),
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
  appliedSnapshot: z.strictObject({
    attrMods: z.partialRecord(z.enum(ATTR_NAMES.filter(attr => attr !== 'maxHp')), expression).optional(),
    modifiers: z.array(z.strictObject({ sealResistanceAdd: expression })).min(1).optional(),
    includePhysicalDefenseModifiers: z.literal(true).optional(),
    when: condition.optional(),
  }).optional(),
  skipIfImmune: z.literal(true).optional(),
  delivery: z.literal('attached').optional(),
  refreshEqualPriority: z.boolean().optional(),
  when: condition.optional(),
});

export const factChange = z.strictObject({
  type: z.literal(EffectType.ModifyFact),
  key: z.string().min(1),
  value: expression,
  affectTarget: z.boolean().optional(),
  scope: z.enum(['action', 'targetFromSource']).optional(),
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

export const barrierApplication = z.strictObject({
  type: z.literal(EffectType.ApplyBarrier),
  id: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
  power: expression,
  duration: expression,
  fixedBase: z.boolean().optional(),
  includeBarrierPower: z.boolean().optional(),
  self: z.literal(true).optional(),
  refreshIfNotWeaker: z.literal(true).optional(),
  damageKinds: z.array(z.enum(DamageKind)).min(1).optional(),
  linkedStatusId: z.string().min(1).optional(),
  absorbsHealing: z.literal(true).optional(),
  expireSameRound: z.boolean().optional(),
  targeting: z.strictObject({ side: z.literal('self') }).optional(),
  when: condition.optional(),
});

const linkedBarrier = barrierApplication.omit({ linkedStatusId: true }).extend({ linkToAppliedStatus: z.literal(true) });
export const statusApplicationWithFollowUp = statusApplication.extend({
  afterApplied: z.array(z.union([statusApplication, factChange, directHeal, barrierApplication, linkedBarrier, borrowPassives])).min(1).optional(),
  afterResolved: z.array(z.lazy(() => configuredEffect)).min(1).max(24).optional(),
});

const dispelByCategory = z.strictObject({
  type: z.literal(EffectType.Dispel),
  categories: z.array(z.enum(StatusCategory)).min(1),
  includeStatusFlags: z.array(z.enum(StatusFlag)).min(1).optional(),
  excludeStatusFlags: z.array(z.enum(StatusFlag)).min(1).optional(),
  resolvePerTarget: z.literal(true).optional(),
  order: z.enum(['application', 'newest', 'longest']).optional(),
  deprioritizeStatusIds: z.array(z.string().min(1)).min(1).optional(),
  attributeToCaster: z.literal(false).optional(),
  maxCount: expression.optional(),
  chance: z.union([z.number().min(0).max(1), z.string().min(1).max(2000)]).optional(),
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
const afterStrike = z.array(z.union([damageMp, statusApplicationWithFollowUp])).min(1);

const fixedStrike = z.strictObject({
  type: z.literal(EffectType.FixedHit),
  formula: z.literal(FormulaFamily.Fixed).optional(),
  origin: z.enum(DamageOrigin).optional(),
  completeAfterSourceDown: z.literal(true).optional(),
  cannotKill: z.boolean().optional(),
  when: condition.optional(),
  afterStrike: afterStrike.optional(),
});

export const fixedDamage = z.union([
  fixedStrike.extend({ power: expression, percentageDamage: z.boolean().optional() }),
  fixedStrike.extend({
    targetHpFraction: z.strictObject({
      basis: z.enum(['current', 'max']),
      ratio: z.number().positive().max(1),
      cap: expression.optional(),
    }),
  }),
]);

export const spellDamage = z.strictObject({
  type: z.literal(EffectType.SpellHit),
  power: expression,
  coeff: expression.optional(),
  hits: expression.optional(),
  resultFactor: expression.optional(),
  resultPercent: expression.optional(),
  magicAttackAdd: expression.optional(),
  postSplashPower: expression.optional(),
  critChanceAdd: expression.optional(),
  finalDamageAdd: expression.optional(),
  defenseIgnore: expression.optional(),
  origin: z.enum(DamageOrigin).optional(),
  targeting: z.strictObject({ side: z.literal('enemy'), requireSelectedPrimary: z.literal(true).optional() }).optional(),
  completeAfterSourceDown: z.literal(true).optional(),
  formulaTargets: expression.optional(),
  primaryInGroup: z.literal(true).optional(),
  beforeImpact: spellImpact.optional(),
  when: condition.optional(),
  afterStrike: afterStrike.optional(),
  afterHits: z.array(statusApplicationWithFollowUp).min(1).optional(),
});
export const spellStrikeOverrides = spellDamage.pick({ coeff: true, power: true, resultFactor: true, defenseIgnore: true,
  resultPercent: true, magicAttackAdd: true, critChanceAdd: true, postSplashPower: true, when: true }).partial()
  .extend({ expression: expression.optional(), resultFactorMultiplier: expression.optional() });

const physicalDamage = spellDamage.pick({ power: true, coeff: true, hits: true, resultFactor: true, finalDamageAdd: true, defenseIgnore: true, when: true })
  .extend({ type: z.literal(EffectType.PhysicalHit), checkHit: z.boolean().optional(),
    origin: z.enum(DamageOrigin).optional(), attackAdd: expression.optional(),
    attackFactors: z.array(z.number().finite()).min(1).max(20).optional(),
    lateCritMultiplierAdd: expression.optional(),
    afterStrike: z.lazy(() => attackEffects).optional() });

export const configuredEffects = [fixedDamage, physicalDamage, spellDamage, statusApplication, barrierApplication] as const;

export const resourceChange = z.strictObject({
  type: z.literal(EffectType.ModifyResource),
  resourceId: z.string().min(1),
  amount: expression,
  mode: z.enum(['add', 'set']).optional(),
  affectTarget: z.boolean().optional(),
  when: condition.optional(),
});

const selfTargeting = z.strictObject({ side: z.literal('self') });
const afterStatusChange = z.array(z.union([
  factChange,
  z.strictObject({ type: z.literal(EffectType.SpendHp), power: expression }),
  z.strictObject({ type: z.literal(EffectType.RandomBranch), branchId: z.string().min(1), chance: expression,
    when: condition.optional(), successEffects: z.array(statusApplication).min(1), failureEffects: z.tuple([]) }),
  z.strictObject({ type: z.literal(EffectType.EmitMechanic), mechanicId: z.string().min(1), name: z.string().min(1) }),
  z.strictObject({ type: z.literal(EffectType.Heal), power: expression, includeHealPower: z.boolean().optional(),
    origin: z.enum(DamageOrigin).optional(), targeting: selfTargeting.optional(), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyCooldown), skillId: z.string().min(1),
    amount: expression, timing: z.literal('afterCommand').optional(), when: condition.optional() }),
  resourceChange.extend({ affectTarget: z.boolean().optional(), targeting: selfTargeting.optional() }),
])).min(1);

const statusChange = z.strictObject({
  type: z.literal(EffectType.ChangeStatuses),
  when: condition.optional(),
  maxCount: z.number().int().positive().max(16),
  requireCandidates: z.boolean().optional(),
  targetCondition: expression.optional(),
  afterChanged: afterStatusChange.optional(),
});
export const changeStatuses = z.union([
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
      afterChanged: afterStatusChange.optional(),
    })).min(1).max(16),
  }),
]);

export const revive = z.strictObject({
  type: z.literal(EffectType.Revive),
  hp: expression,
  natural: z.literal(true).optional(),
  chance: z.strictObject({ branchId: z.string().min(1), rate: expression, omitTarget: z.boolean().optional() }).optional(),
  respectHealTaken: z.boolean().optional(),
  afterRevived: z.array(z.union([statusApplicationWithFollowUp, factChange])).min(1).optional(),
  standingHeal: expression.optional(),
  when: condition.optional(),
  afterRecovery: z.array(z.union([changeStatuses, resourceChange, statusApplication, z.strictObject({ type: z.literal(EffectType.SkipNextAction) })])).min(1).optional(),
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

export const resourceGainReaction = z.discriminatedUnion('on', [
  resourceReaction.extend({ on: z.literal('reachedMax') }),
  resourceReaction.extend({ on: z.literal('overflow'), maxUnitsPerRound: z.number().int().positive().optional() }),
]);

const queueChange = z.strictObject({
  type: z.literal(EffectType.ModifyResourceQueue),
  queueId: z.string().min(1),
  when: condition.optional(),
  chance: z.strictObject({ branchId: z.string().min(1), rate: expression }).optional(),
});

export const resourceQueueChange = z.discriminatedUnion('operation', [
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

export const resourceQueueHook = z.strictObject({
  on: z.enum([HookName.OnRoundStart, HookName.OnBeforeDown, HookName.OnStatusRemoved, HookName.OnStatusResolved]),
  aim: z.literal(HookAim.Self),
  targetIsSelf: z.boolean().optional(),
  when: condition.extend({
    resolvedStatusIds: z.array(z.string().min(1)).min(1).optional(),
    statusResults: z.array(z.literal('applied')).min(1).optional(),
    removedStatusKind: z.string().min(1).optional(),
    excludedStatusRemoveReasons: z.array(z.enum(StatusRemoveReason)).min(1).optional(),
  }).optional(),
  effects: z.array(resourceQueueChange).min(1),
});

export const modifyStatusDuration = z.strictObject({
  type: z.literal(EffectType.ModifyStatusDuration),
  kinds: z.array(z.string().min(1)).min(1),
  amount: expression,
  maxRemaining: z.number().int().positive().optional(),
  maxCount: z.number().int().positive().optional(),
  self: z.boolean().optional(),
  when: condition.optional(),
});

export const randomDuration = z.strictObject({
  type: z.literal(EffectType.RandomBranch), branchId: z.string().min(1), chance: expression,
  omitTarget: z.boolean().optional(), when: condition.optional(),
  successEffects: z.array(modifyStatusDuration).min(1), failureEffects: z.tuple([]),
});

const restoreMp = z.strictObject({ type: z.literal(EffectType.RestoreMp), power: expression, when: condition.optional(), self: z.boolean().optional(), targeting: selfTargeting.optional() });
export const configuredHealing = directHeal.extend({
  basePower: expression.optional(),
  fixedBase: z.boolean().optional(),
  recordActionTargets: z.literal(false).optional(),
  targeting: z.union([selfTargeting, z.strictObject({
    side: z.literal('ally'), mode: z.literal('lowestHp'), count: expression,
    recoveryTarget: z.literal('injured'), preferGreaterHpDeficit: z.literal(true).optional(),
  })]).optional(),
  afterHealed: z.array(z.union([directHeal, restoreMp])).min(1).optional(),
  afterHealing: z.strictObject({
    when: condition.extend({ oncePerRound: z.boolean().optional() }).optional(),
    effects: z.array(z.union([restoreMp, factChange, resourceChange, z.strictObject({ type: z.literal(EffectType.ModifyCooldown),
      skillId: z.string().min(1), amount: expression, timing: z.literal('afterCommand').optional() })])).min(1),
  }).optional(),
});

const barrierWithFollowUp = barrierApplication.extend({
  afterAccepted: z.array(z.union([dispelByCategory, statusApplicationWithFollowUp, configuredHealing])).min(1).optional(),
});

const lowestHpSelection = z.strictObject({
  side: z.literal('ally'), mode: z.literal('lowestHp'), count: expression,
  excludeSelf: z.literal(true).optional(), recoveryTarget: z.enum(['healable', 'injured']).optional(),
  preferGreaterHpDeficit: z.literal(true).optional(),
});

export const allSelection = z.strictObject({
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

const effectSequence: z.ZodType<SkillEffect[]> = z.array(z.lazy(() => configuredEffect)).min(1).max(24);

const withTargets = z.strictObject({
  type: z.literal(EffectType.WithTargets),
  select: z.union([lowestHpSelection, allSelection, z.enum(['primary', 'groupPrimary', 'directPhysicalDefeats'])]).optional(),
  perTarget: z.literal(true).optional(),
  excludeInherited: z.literal(true).optional(),
  excludeHitTargets: z.literal(true).optional(),
  additional: z.union([lowestHpSelection, allSelection]).optional(),
  fallback: z.literal('self').optional(),
  snapshots: expressionMap.optional(),
  memberSnapshots: expressionMap.optional(),
  beforeEffects: effectSequence.optional(),
  effects: z.array(z.lazy(() => configuredEffect)).max(24),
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
  beforeDamage: z.array(emitMechanic).min(1).optional(), when: condition.optional(),
});
const removeStatus = z.strictObject({
  type: z.literal(EffectType.RemoveStatus), statusIds: z.array(z.string().min(1)).min(1),
  targeting: selfTargeting.optional(), attributeToCaster: z.literal(false).optional(),
  ownedOnly: z.literal(true).optional(), when: condition.optional(),
});
const damageBarrier = z.strictObject({ type: z.literal(EffectType.DamageBarrier), power: expression, damageKind: z.enum(DamageKind), when: condition.optional() });
const extendBarrier = z.strictObject({ type: z.literal(EffectType.ExtendBarrier), kind: z.string().min(1), amount: expression,
  appliedRoundsAgo: z.number().int().nonnegative().optional(), ownedOnly: z.literal(true).optional(), allUnits: z.literal(true).optional(), when: condition.optional() });
const attackEffect: z.ZodType<SkillEffect> = z.union([configuredHealing, barrierWithFollowUp, z.lazy(() => dispelWithFollowUp), statusApplicationWithFollowUp,
  resourceChange, restoreMp, factChange, emitMechanic, damageBarrier, extendBarrier, physicalDamage, z.lazy(() => stagedSpell), fixedDamage, damageMp,
  z.lazy(() => skipNextAction), z.lazy(() => randomBranch), splashDamage, removeStatus]);
export const attackEffects: z.ZodType<SkillEffect[]> = z.array(z.union([attackEffect, withTargets])).min(1).max(24);

export const stagedSpell = spellDamage.extend({
  beforeAttack: z.array(z.union([emitMechanic, factChange, statusApplicationWithFollowUp])).min(1).max(16).optional(),
  afterStrike: attackEffects.optional(),
  afterAttack: attackEffects.optional(),
  afterAttempt: attackEffects.optional(),
  strikeOverrides: z.array(spellStrikeOverrides).min(1).max(16).optional(),
});

const skipNextAction = z.strictObject({ type: z.literal(EffectType.SkipNextAction), when: condition.optional() });

const sampleCount = z.strictObject({
  type: z.literal(EffectType.SampleCount), trials: z.union([z.number().int().min(0).max(20), z.string().min(1).max(2000)]),
  chance: expression, snapshots: expressionMap.optional(),
  when: condition.optional(),
  effects: z.array(z.union([
    stagedSpell.extend({ expandTargets: z.strictObject({ count: expression, recordActionTargets: z.literal(true).optional() }).optional() }),
    fixedDamage, configuredHealing, statusApplicationWithFollowUp, resourceChange, emitMechanic,
  ])).min(1).max(16),
});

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
  afterDispel: z.array(z.union([effectChoices, fixedDamage, randomBranch, statusApplicationWithFollowUp, emitMechanic, factChange])).min(1).max(16).optional(),
});

export const configuredEffect: z.ZodType<SkillEffect> = z.union([...configuredEffects, statusApplicationWithFollowUp,
  randomBranch, dispelWithFollowUp, revive, changeStatuses, resourceChange, resourceQueueChange, configuredHealing, sampleCount,
  barrierWithFollowUp, withTargets, stagedSpell, emitMechanic, skipNextAction, effectChoices, damageBarrier, extendBarrier,
  advanceStatusTick, factChange, clearFact, damageMp, restoreMp, splashDamage, removeStatus, modifyStatusDuration,
  borrowPassives, releaseBorrowedPassives, sampleEffects,
  z.strictObject({ type: z.literal(EffectType.RestoreHp), power: expression, self: z.literal(true).optional(),
    roundFactKey: z.string().min(1).optional(), when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyAttribute), attr: z.enum(ATTR_NAMES.filter(attr =>
    attr !== 'hp' && attr !== 'mp' && attr !== 'maxHp' && attr !== 'maxMp')), amount: expression, when: condition.optional() }),
  z.strictObject({ type: z.literal(EffectType.ModifyStatusStacks), statusId: z.string().min(1), stacks: expression,
    removeReason: z.enum(StatusRemoveReason).optional(), when: condition.optional() })]);

export const configuredHook: z.ZodType<SkillHook> = z.strictObject({
  on: z.enum([HookName.OnRoundStart, HookName.OnRoundEnd, HookName.OnBeforeDown, HookName.OnDeath, HookName.AfterAction,
    HookName.AfterActionWindow, HookName.BeforeSkillEffects, HookName.AfterStrike, HookName.AfterHit, HookName.AfterHeal,
    HookName.OnHpDamage, HookName.OnStatusResolved, HookName.OnStatusRemoved]),
  order: z.number().int().optional(),
  timing: z.literal('afterCommand').optional(),
  aim: z.enum(HookAim).optional(),
  sourceIsSelf: z.boolean().optional(),
  sourceIsEnemy: z.boolean().optional(),
  sourceIsOwnedPet: z.boolean().optional(),
  targetIsSelf: z.boolean().optional(),
  requireKind: z.enum(DamageKind).optional(),
  followUpCommand: z.literal('skill').optional(),
  effectSkill: z.union([z.literal('eventSkill'), z.strictObject({ skillId: z.string().min(1) })]).optional(),
  effectSource: z.literal('eventSource').optional(),
  useCurrentAction: z.union([z.literal(true), z.literal('unrestricted')]).optional(),
  synchronizeState: z.literal(true).optional(),
  requireSelectableTarget: z.literal(true).optional(),
  when: condition.extend({
    resolvedStatusIds: z.array(z.string().min(1)).min(1).optional(),
    removedStatusIds: z.array(z.string().min(1)).min(1).optional(),
    statusRemoveReason: z.enum(StatusRemoveReason).optional(),
    sourceQueueHasSpace: z.string().min(1).optional(),
    damageOrigins: z.array(z.enum(DamageOrigin)).min(1).optional(),
    targetEnemy: z.boolean().optional(),
  }).optional(),
  effects: z.array(z.union([configuredEffect, factChange, clearFact])).min(1),
}).refine(hook => !hook.synchronizeState || hook.on === HookName.AfterActionWindow || hook.on === HookName.OnRoundStart ||
  hook.on === HookName.OnDeath || hook.on === HookName.OnStatusRemoved || hook.on === HookName.OnStatusResolved ||
  (hook.on === HookName.BeforeSkillEffects && hook.sourceIsOwnedPet), {
  path: ['synchronizeState'], message: '仅能在回合开始、行动窗口结束、倒地、状态判定或移除、自己的灵兽施术时同步状态',
}).refine(hook => hook.timing !== 'afterCommand' || (hook.on !== HookName.OnRoundStart && hook.on !== HookName.OnRoundEnd), {
  path: ['timing'], message: '轮首和轮末没有可承接的指令尾阶段',
});
