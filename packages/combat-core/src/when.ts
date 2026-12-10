import { passiveSkills } from "./skills.js"
import { evalExpr, skillLevelOf } from './expr.js'
import { queueCapacity, resourceQueue } from './resources.js'
/**
 * 钩子/效果条件匹配。只认标签、状态、技能 id 列表和数值门槛，不认门派。
 */
import type { BattleContext } from "./context.js"
import { SkillTag } from './enums.js'
import type { DamageKind, DamageOrigin, StatusCategory, StatusFlag } from "./enums.js"
import type { ChangedStatuses, EffectWhen, HealingOutcome, SkillDef, SkillId, StatusApplyResult, StatusDef, Unit } from "./types.js"
import { isStanding, resourceOf } from "./units.js"

export type WhenScope = {
  strikeCrit?: boolean
  unprotectedDamage?: number
  attackOutcome?: import('./types.js').AttackOutcome
  strikeDispelCount?: number
  strikeDispelLimit?: number
  strikeOverkill?: number
  strikeDefeated?: boolean
  sample?: import('./types.js').ExprEnv['sample']
  targetGroupValues?: import('./types.js').ExprEnv['targetGroupValues']
  targetGroupMemberValues?: import('./types.js').ExprEnv['targetGroupMemberValues']
  targetGroupIds?: import('./types.js').ExprEnv['targetGroupIds']
  resolvedHits?: number
  resourceOverflow?: number
  statusImproved?: boolean
  healingOutcome?: HealingOutcome
  changedStatuses?: ChangedStatuses
  statusId?: string
  statusKind?: string
  statusHit?: import('./enums.js').StatusHit
  statusResult?: StatusApplyResult
  statusChance?: number
  statusDuration?: number
  removedStatusKind?: string
  removedStatusId?: string
  removedStatusRounds?: number
  removedStatusSkillLevel?: number
  removedStatusCategory?: StatusCategory
  removedStatusDispellable?: boolean
  removedStatusWasSeal?: boolean
  removedStatusFlags?: StatusFlag[]
  statusRemovedByAlly?: boolean
  dotStatusId?: string
  statusRemoveReason?: string
  originalResourceCost?: number
  originalResourceCosts?: import('./types.js').ExprEnv['originalResourceCosts']
  petEntryKind?: 'initial' | 'switch'
  source: Unit
  target?: Unit
  skill?: SkillDef
  skillId?: SkillId
  kind?: DamageKind
  origin?: DamageOrigin
  isPrimary?: boolean
  percentageDamage?: boolean
  retaliationDamage?: boolean
  damage?: number
  hpDamage?: number
  heal?: number
  /** 写入 marks 的前缀，通常是被动技能 id + 钩子下标 */
  markKey?: string
}

function hpRatio(unit: Unit): number {
  return unit.attrs.hp / Math.max(1, unit.attrs.maxHp)
}

function hasId(unit: Unit, ids: string[]): boolean {
  return ids.some((id) => unit.statuses.some((s) => s.id === id))
}

function hasKind(unit: Unit, kinds: string[]): boolean {
  return kinds.some((kind) => unit.statuses.some((s) => s.kind === kind))
}

type StatusContext = { statusDefs: ReadonlyMap<string, StatusDef> };

function hasCategory(ctx: StatusContext, unit: Unit, categories: import("./enums.js").StatusCategory[]): boolean {
  return unit.statuses.some((status) => {
    const category = ctx.statusDefs.get(status.id)?.category
    return category !== undefined && categories.includes(category)
  })
}

function hasDispelClass(ctx: StatusContext, unit: Unit, classes: string[], enemyApplied = false, units: Unit[] = [], categories?: StatusCategory[]): boolean {
  return unit.statuses.some(status => {
    if (enemyApplied && !units.some(other => other.id === status.sourceId && other.side !== unit.side)) return false
    const def = ctx.statusDefs.get(status.id)
    if (categories && (!def?.category || !categories.includes(def.category))) return false
    return def?.dispellable !== false && def?.dispelClass !== undefined && classes.includes(def.dispelClass)
  })
}

export function targetStatusStacks(
  _ctx: StatusContext,
  when: EffectWhen | undefined,
  target: Unit | undefined,
): number {
  const spec = when?.targetStatusStack
  if (!spec || !target) return 0
  return target.statuses
    .filter((status) =>
      (spec.statusId === undefined || status.id === spec.statusId) &&
      (spec.kind === undefined || status.kind === spec.kind),
    )
    .reduce((sum, status) => sum + status.stacks, 0)
}

function markName(scope: WhenScope, round: number, when: EffectWhen): string | undefined {
  const key = when.limitKey ?? scope.markKey;
  if (!key) return undefined
  if (when.oncePerBattle) return `battle:${key}`
  if (when.oncePerRoundTarget) return scope.target ? `round:${round}:${key}:${scope.target.id}` : undefined
  if (when.oncePerRound) return `round:${round}:${key}`
  return undefined
}

function actionTargetMark(when: EffectWhen, scope: WhenScope): string | undefined {
  const key = when.limitKey ?? scope.markKey;
  return key && scope.target ? `action-target:${scope.source.id}:${key}:${scope.target.id}` : undefined;
}

export function matchesWhen(ctx: StatusContext & Pick<BattleContext, 'currentAction'> & Partial<Pick<BattleContext, 'skills' | 'invocations' | 'pendingActionIds' | 'firstStandingPlayerId'>> & { state: Pick<BattleContext['state'], 'round'> & Partial<Pick<BattleContext['state'], 'units' | 'result'>> }, when: EffectWhen | undefined, scope: WhenScope): boolean {
  if (!when) return true
  if (when.currentActionSource !== undefined && (ctx.currentAction?.sourceId === scope.source.id) !== when.currentActionSource) return false
  if (when.targetKind && scope.target?.kind !== when.targetKind) return false
  if (when.statusImproved !== undefined && when.statusImproved !== scope.statusImproved) return false
  if (when.resolvedStatusIds && (!scope.statusId || !when.resolvedStatusIds.includes(scope.statusId))) return false
  if (when.resolvedStatusKinds && (!scope.statusKind || !when.resolvedStatusKinds.includes(scope.statusKind))) return false
  if (when.statusResults && (!scope.statusResult || !when.statusResults.includes(scope.statusResult))) return false
  if (when.resolvedStatusWasSeal !== undefined &&
    Boolean(scope.statusId && ctx.statusDefs.get(scope.statusId)?.isSeal) !== when.resolvedStatusWasSeal) return false
  if (when.statusHit && scope.statusHit !== when.statusHit) return false
  if (when.targetHasNegativeSpellResistance !== undefined) {
    const target = scope.target;
    const resistant = Boolean(target && ctx.skills && passiveSkills(ctx.skills, target).some(passive => {
      const innate = passive.innate;
      return (innate?.negativeSpellResistance ?? 0) > 0 || (innate?.sealHitTakenFactor ?? 1) < 1 ||
        innate?.immuneStatusCategories?.includes('control') ||
        innate?.immuneStatusKinds?.some(kind => [...ctx.statusDefs.values()].some(def => def.kind === kind &&
          (def.category === 'control' || def.sealScope || def.selfRestriction)));
    }));
    if (resistant !== when.targetHasNegativeSpellResistance) return false;
  }
  if (when.petEntryKind && scope.petEntryKind !== when.petEntryKind) return false
  if (when.retaliationDamage !== undefined && Boolean(scope.retaliationDamage) !== when.retaliationDamage) return false
  if (when.rootActionOnly && ctx.invocations?.includes('attack-sequence')) return false
  if (when.invokedSkill !== undefined && when.invokedSkill !== Boolean(ctx.invocations?.length)) return false
  if (when.sameAttackTarget !== undefined && (Boolean(scope.target && scope.source.actionHistory?.lastAttackTargetId === scope.target.id) !== when.sameAttackTarget)) return false
  if (when.previousAttackKind && scope.source.actionHistory?.lastAttackKind !== when.previousAttackKind) return false
  if (when.repeatedIncomingSkill !== undefined) {
    const previous = scope.source.actionHistory?.lastIncomingAttack
    const repeated = Boolean(previous && ctx.currentAction && previous.sourceId === ctx.currentAction.sourceId && previous.skillId === ctx.currentAction.skillId)
    if (repeated !== when.repeatedIncomingSkill) return false
  }
  if (when.excludeSpellRepeat && ctx.currentAction?.spellRepeatFactor !== undefined) return false
  if (when.expression !== undefined) {
    const action = ctx.currentAction
    const ownAction = action?.sourceId === scope.source.id ? action : undefined
    if (!evalExpr(when.expression, {
      actionTargetIds: action?.targetIds, primaryTargetId: action?.primaryTargetId, paidMpCost: action?.paidMpCost,
      paidHpCost: ownAction?.paidHpCost, paidBarrierId: ownAction?.paidBarrierId,
      requestedPrimaryId: ownAction?.requestedPrimaryId,
      initialOwnedStatusKindsByTarget: ownAction?.initialOwnedStatusKindsByTarget,
      actionFacts: ownAction?.marks,
      actionDefeats: ownAction?.defeats, physicalStrikeAttempts: ownAction?.physicalStrikeAttempts,
      strikeCrit: scope.strikeCrit, unprotectedDamage: scope.unprotectedDamage,
      nativeDefeatedIds: action?.beforeSpellRepeat?.defeatedIds, nativeResourceBalances: action?.beforeSpellRepeat?.resourceBalances,
      nativeSpell: ownAction?.beforeSpellRepeat,
      initialSourceAttrs: ownAction?.initialSourceAttrs,
      initialSourceFacts: ownAction?.initialSourceFacts,
      firstStandingPlayerId: ctx.firstStandingPlayerId,
      sample: scope.sample,
      targetGroupValues: scope.targetGroupValues,
      targetGroupMemberValues: scope.targetGroupMemberValues,
      targetGroupIds: scope.targetGroupIds,
      attackOutcome: scope.attackOutcome, strikeDispelCount: scope.strikeDispelCount, strikeDispelLimit: scope.strikeDispelLimit,
      strikeOverkill: scope.strikeOverkill, strikeDefeated: scope.strikeDefeated,
      targetPendingAction: scope.target && ctx.pendingActionIds?.has(scope.target.id),
      targetAlreadyActed: scope.target && ctx.pendingActionIds && !ctx.pendingActionIds.has(scope.target.id),
      resolvedHits: scope.resolvedHits, resourceOverflow: scope.resourceOverflow,
      healingOutcome: scope.healingOutcome, changedStatuses: scope.changedStatuses,
      statusDuration: scope.statusDuration, statusChance: scope.statusChance, removedStatusRounds: scope.removedStatusRounds,
      originalResourceCost: scope.originalResourceCost, originalResourceCosts: scope.originalResourceCosts,
      removedStatusSkillLevel: scope.removedStatusSkillLevel, statusDefs: ctx.statusDefs, skills: ctx.skills,
      allyPetSkillUnused: ownAction?.allyPetSkillUnused ?? false, source: scope.source, target: scope.target,
      damage: scope.damage, hpDamage: scope.hpDamage, heal: scope.heal,
      skillLevel: scope.source.skillLevels[scope.skillId ?? ''] ?? scope.source.level,
      targets: 1, state: { ...ctx.state, units: ctx.state.units ?? [] },
    })) return false
  }
  const units = ctx.state.units ?? []
  if (when.removedStatusKind && scope.removedStatusKind !== when.removedStatusKind) return false
  if (when.removedStatusIds && (!scope.removedStatusId || !when.removedStatusIds.includes(scope.removedStatusId))) return false
  if (when.removedStatusCategory && scope.removedStatusCategory !== when.removedStatusCategory) return false
  if (when.removedStatusDispellable !== undefined && scope.removedStatusDispellable !== when.removedStatusDispellable) return false
  if (when.removedStatusWasSeal !== undefined && scope.removedStatusWasSeal !== when.removedStatusWasSeal) return false
  if (when.removedStatusFlags && !when.removedStatusFlags.some(flag => scope.removedStatusFlags?.includes(flag))) return false
  if (when.excludedRemovedStatusFlags?.some(flag => scope.removedStatusFlags?.includes(flag))) return false
  if (when.statusRemovedByAlly !== undefined && scope.statusRemovedByAlly !== when.statusRemovedByAlly) return false
  if (when.dotStatusIds && (!scope.dotStatusId || !when.dotStatusIds.includes(scope.dotStatusId))) return false
  if (when.statusRemoveReason && scope.statusRemoveReason !== when.statusRemoveReason) return false
  if (scope.statusRemoveReason && when.excludedStatusRemoveReasons?.includes(scope.statusRemoveReason)) return false
  if (when.originalResourceCostMax !== undefined && (scope.originalResourceCost === undefined || scope.originalResourceCost > when.originalResourceCostMax)) return false
  if (when.targetDowned !== undefined && scope.target?.flags.downed !== when.targetDowned) return false
  if (when.targetDead !== undefined && scope.target?.flags.dead !== when.targetDead) return false
  if (when.excludeFoeKinds && (!scope.target || when.excludeFoeKinds.includes(scope.target.kind))) return false
  if (when.targetOwnedStatus && !scope.target?.statuses.some(s => s.kind === when.targetOwnedStatus!.kind && s.sourceId === scope.source.id && (!when.targetOwnedStatus!.appliedThisRound || s.appliedRound === ctx.state.round))) return false
  if (when.enemyStatusCount && units.filter(u => u.side !== scope.source.side && isStanding(u) && u.statuses.some(s => s.kind === when.enemyStatusCount!.kind)).length < when.enemyStatusCount.min) return false
  if (when.oncePerActionTarget) {
    const key = actionTargetMark(when, scope);
    if (!key || !ctx.currentAction || ctx.currentAction.marks?.[key]) return false;
  }
  if (when.pvp !== undefined && units.some(u => u.side !== scope.source.side && u.kind === 'player') !== when.pvp) return false
  if (when.teamUniqueTag && units.filter(u => u.side === scope.source.side && u.kind === 'player' && u.tags.includes(when.teamUniqueTag!)).length !== 1) return false
  if (when.targetEnemy && (!scope.target || scope.target.side === scope.source.side)) return false
  if (when.targetOtherAlly && (!scope.target || scope.target.id === scope.source.id || scope.target.side !== scope.source.side)) return false
  if (when.targetHasStandingPet !== undefined && (!scope.target || units.some(u => u.kind === 'pet' && u.ownerId === scope.target!.id && isStanding(u)) !== when.targetHasStandingPet)) return false
  if (when.sourceHasStandingPet !== undefined && units.some(u => u.kind === 'pet' && u.ownerId === scope.source.id && isStanding(u)) !== when.sourceHasStandingPet) return false
  if (when.sourceKind && scope.source.kind !== when.sourceKind) return false
  if (when.sourceOwnedPetStatusKinds?.length && !units.some(u => u.kind === 'pet' && u.ownerId === scope.source.id && isStanding(u) && when.sourceOwnedPetStatusKinds!.some(kind => hasKind(u, [kind])))) return false
  if (when.targetOwnerStatusKinds?.length) {
    const owner = units.find(u => u.id === scope.target?.ownerId)
    if (scope.target?.kind !== 'pet' || !owner || !when.targetOwnerStatusKinds.some(kind => hasKind(owner, [kind]))) return false
  }
  if (when.targetStatusFromSourceOwnerKinds?.length && (!scope.source.ownerId || !scope.target?.statuses.some(s => s.sourceId === scope.source.ownerId && when.targetStatusFromSourceOwnerKinds!.includes(s.kind)))) return false
  if (when.targetHasSeal !== undefined && (!scope.target || scope.target.statuses.some(s => ctx.statusDefs.get(s.id)?.isSeal) !== when.targetHasSeal)) return false
  if (when.actionSucceeded && (!ctx.currentAction || ctx.currentAction.failed)) return false
  if (when.actionHealedTarget !== undefined && (Boolean(scope.target && ctx.currentAction?.healedTargetIds?.includes(scope.target.id)) !== when.actionHealedTarget)) return false
  if (when.actionDirectPhysicalKill !== undefined &&
      Boolean(scope.target && ctx.currentAction?.defeats?.some(defeat => defeat.targetId === scope.target?.id && defeat.outcome === 'directPhysical')) !== when.actionDirectPhysicalKill) return false
  if (when.actionPhysicalHit !== undefined &&
      Boolean(scope.target && ctx.currentAction?.physicalHitTargets?.includes(scope.target.id)) !== when.actionPhysicalHit) return false
  const previousIdle = ctx.currentAction?.sourceId === scope.source.id ? ctx.currentAction.previousRoundIdle : undefined
  if (when.afterIdleRound && !(previousIdle ?? previousRoundIdle(scope.source, ctx.state.round))) return false
  if (when.sourceBarrierId && !scope.source.barriers.some(barrier => barrier.id === when.sourceBarrierId &&
      barrier.current > 0 && barrier.sourceId === scope.source.id)) return false
  if (when.actionKilledTarget !== undefined && (Boolean(scope.target && ctx.currentAction?.defeats?.some(defeat => defeat.targetId === scope.target?.id && defeat.outcome !== 'zero')) !== when.actionKilledTarget)) return false
  if (when.actionReducedTargetToZero !== undefined && (Boolean(scope.target && ctx.currentAction?.defeats?.some(defeat => defeat.targetId === scope.target?.id)) !== when.actionReducedTargetToZero)) return false
  const initialHpRatio = ctx.currentAction?.initialHpRatio ?? hpRatio(scope.source)
  if (when.sourceInitialHpRatioMin !== undefined && initialHpRatio < when.sourceInitialHpRatioMin) return false
  if (when.sourceInitialHpRatioBelow !== undefined && initialHpRatio >= when.sourceInitialHpRatioBelow) return false
  const skillId = scope.skillId ?? scope.skill?.id ?? ctx.currentAction?.skillId
  const skill = scope.skill
  if (when.singleTargetPhysicalSkill && (!skill?.tags.includes(SkillTag.Physical) || skill.tags.includes(SkillTag.Art) || skill.excludeKillFollowUp ||
      skill.targeting.side !== 'enemy' || skill.targeting.mode === 'fill' || skill.targeting.mode === 'all')) return false
  if (when.excludeSkillTags?.some(tag => skill?.tags.includes(tag))) return false
  if (when.excludePercentageDamage && scope.percentageDamage) return false
  if (when.damageKinds?.length && (!scope.kind || !when.damageKinds.includes(scope.kind))) return false
  const mpRatio = scope.source.attrs.mp / Math.max(1, scope.source.attrs.maxMp)
  if (when.sourceMpRatioBelow !== undefined && mpRatio >= when.sourceMpRatioBelow) return false
  if (when.sourceMpRatioAbove !== undefined && mpRatio <= when.sourceMpRatioAbove) return false
  if (when.sourceHasBarrier !== undefined && scope.source.barriers.some(b => b.current > 0) !== when.sourceHasBarrier) return false
  if (when.targetHasBarrier !== undefined && (!scope.target || scope.target.barriers.some(b => b.current > 0) !== when.targetHasBarrier)) return false
  if (when.sourceStatusCategories && !hasCategory(ctx, scope.source, when.sourceStatusCategories)) return false
  if (when.sourceStatusDispelClasses && !hasDispelClass(ctx, scope.source, when.sourceStatusDispelClasses, when.sourceStatusEnemyApplied, units, when.sourceStatusCategories)) return false
  if (when.sourceSealed !== undefined && (scope.source?.statuses.some(status => ctx.statusDefs.get(status.id)?.isSeal) ?? false) !== when.sourceSealed) return false
  if (when.sourceRemovableControl && !scope.source.statuses.some(s => {
    const def = ctx.statusDefs.get(s.id)
    return def?.category === 'control' && def.dispellable !== false && !def.blocksRevive
  })) return false
  const isPrimary =
    scope.isPrimary ??
    (scope.target !== undefined && scope.target.id === ctx.currentAction?.primaryTargetId)

  if (when.skillIds && (!skillId || !when.skillIds.includes(skillId))) return false
  if (scope.skillId && when.excludeSkillIds?.includes(scope.skillId)) return false
  if (when.skillTags?.length) {
    if (!skill) return false
    if (!when.skillTags.some((tag) => skill.tags.includes(tag))) return false
  }
  if (when.requireKind && when.requireKind !== scope.kind) return false
  if (when.requireStatusIds && !hasId(scope.source, when.requireStatusIds)) return false
  if (when.requireStatusKinds && !hasKind(scope.source, when.requireStatusKinds)) return false
  if (when.requireAbsentStatusIds && hasId(scope.source, when.requireAbsentStatusIds)) return false
  if (when.requireAbsentStatusKinds && hasKind(scope.source, when.requireAbsentStatusKinds)) return false
  if (when.sourceHpRatioBelow !== undefined && hpRatio(scope.source) >= when.sourceHpRatioBelow) return false
  if (when.sourceHpRatioAbove !== undefined && hpRatio(scope.source) <= when.sourceHpRatioAbove) return false
  if (when.sourceTags?.length && !when.sourceTags.every((tag) => scope.source.tags.includes(tag))) return false
  if (when.ownerStatusKinds?.length) {
    const owner = units.find((unit) => unit.id === scope.source.ownerId)
    if (!owner || !when.ownerStatusKinds.some((kind) => hasKind(owner, [kind]))) return false
  }
  if (when.sourceDefending !== undefined && scope.source.flags.defending !== when.sourceDefending) return false
  if (when.sourceStanding !== undefined && isStanding(scope.source) !== when.sourceStanding) return false
  if (when.damageOrigins?.length && (!scope.origin || !when.damageOrigins.includes(scope.origin))) return false
  if (when.sourceResource) {
    const resource = resourceOf(scope.source, when.sourceResource.id)
    if (!resource) return false
    if (when.sourceResource.min !== undefined && resource.current < when.sourceResource.min) return false
    if (when.sourceResource.max !== undefined && resource.current > when.sourceResource.max) return false
  }
  if (when.sourceQueueHasSpace) {
    const queue = ctx.skills && resourceQueue(ctx.skills, scope.source, when.sourceQueueHasSpace);
    if (!queue || queue.items.length >= queueCapacity(queue, {
      source: scope.source, target: scope.target, skillLevel: skillLevelOf(scope.source, scope.skillId ?? ''), targets: 1,
    })) return false;
  }

  const foe = scope.target
  if (when.targetStanding !== undefined && (!foe || isStanding(foe) !== when.targetStanding)) return false
  if (when.targetWithoutDelayedRevival && foe && ctx.skills && passiveSkills(ctx.skills, foe).some(s => s.innate?.delayedRevivalRounds)) return false
  if (when.targetAbsentSkillIds && foe && when.targetAbsentSkillIds.some(id => foe.passives.includes(id) || foe.skills.includes(id))) return false
  if (when.targetSkillIds && (!foe || !when.targetSkillIds.some(id => foe.passives.includes(id) || foe.skills.includes(id)))) return false
  if (when.targetSlot === "primary" && !isPrimary) return false
  if (when.targetSlot === "secondary" && (isPrimary || !scope.target)) return false
  if (when.targetSlot === "normal" && (!scope.target || !ctx.currentAction?.normalTargetIds?.includes(scope.target.id))) return false
  if (when.initialTargetOwnedStatus && (!scope.target || !ctx.currentAction?.initialOwnedStatusKindsByTarget?.[scope.target.id]?.includes(when.initialTargetOwnedStatus))) return false
  if (when.foeKind && foe?.kind !== when.foeKind) return false
  if (when.targetStatusIds && (!foe || !hasId(foe, when.targetStatusIds))) return false
  if (when.targetStatusKinds && (!foe || !hasKind(foe, when.targetStatusKinds))) return false
  if (when.targetAbsentStatusIds && foe && hasId(foe, when.targetAbsentStatusIds)) return false
  if (when.targetAbsentStatusKinds && foe && hasKind(foe, when.targetAbsentStatusKinds)) return false
  if (when.targetStatusCategories && (!foe || !hasCategory(ctx, foe, when.targetStatusCategories))) return false
  if (when.targetStatusDispelClasses && (!foe || !hasDispelClass(ctx, foe, when.targetStatusDispelClasses, when.targetStatusEnemyApplied, units, when.targetStatusCategories))) return false
  if (when.targetAbsentStatusCategories && foe && hasCategory(ctx, foe, when.targetAbsentStatusCategories)) return false
  if (when.targetStatusStack) {
    const stacks = targetStatusStacks(ctx, when, foe)
    if (when.targetStatusStack.min !== undefined && stacks < when.targetStatusStack.min) return false
    if (when.targetStatusStack.max !== undefined && stacks > when.targetStatusStack.max) return false
  }
  if (when.sourceInitialStatusIds && !when.sourceInitialStatusIds.some(id => ctx.currentAction?.initialSourceStatusIds?.includes(id))) return false
  if (when.initialTargetStatusKinds && (!scope.target || !ctx.currentAction?.initialTargetStatuses[scope.target.id]?.some(status => when.initialTargetStatusKinds!.includes(status.kind)))) return false
  if (foe && ctx.currentAction?.initialTargetStatuses[foe.id]?.some(status => when.initialTargetAbsentStatusKinds?.includes(status.kind))) return false
  const primaryId = ctx.currentAction?.primaryTargetId
  const primaryStatuses = primaryId ? ctx.currentAction?.initialTargetStatuses[primaryId] : undefined;
  if (when.primaryTargetStatusIds?.length && !primaryStatuses?.some(status => status.id && when.primaryTargetStatusIds!.includes(status.id))) return false
  if (when.primaryTargetStatusKinds?.length && !primaryStatuses?.some(status => when.primaryTargetStatusKinds!.includes(status.kind))) return false
  if (when.foeTags?.length) {
    if (!foe || !when.foeTags.every((tag) => foe.tags.includes(tag))) return false
  }
  if (when.targetHpRatioBelow !== undefined) {
    if (!foe || hpRatio(foe) >= when.targetHpRatioBelow) return false
  }
  if (when.targetHpRatioAbove !== undefined) {
    if (!foe || hpRatio(foe) <= when.targetHpRatioAbove) return false
  }

  const key = markName(scope, ctx.state.round, when)
  if ((when.oncePerBattle || when.oncePerRound || when.oncePerRoundTarget) && !key) return false;
  if (key && scope.source.marks.includes(key)) return false
  return true
}

/** Consume the limit at the settlement point selected by the caller. */
export function consumeWhen(ctx: BattleContext, when: EffectWhen | undefined, scope: WhenScope): void {
  if (!when) return
  const actionKey = when.oncePerActionTarget && actionTargetMark(when, scope);
  if (actionKey && ctx.currentAction) (ctx.currentAction.marks ??= {})[actionKey] = true;
  const key = markName(scope, ctx.state.round, when)
  if (key && !scope.source.marks.includes(key)) scope.source.marks.push(key)
}

/** Admit an effect before it can synchronously create another effect. */
export function claimWhen(ctx: BattleContext, when: EffectWhen | undefined, scope: WhenScope): boolean {
  if (!matchesWhen(ctx, when, scope)) return false;
  consumeWhen(ctx, when, scope);
  return true;
}

/** A group is one attempt, while target-scoped limits cover each participating target. */
export function claimEffectGroup(ctx: BattleContext, when: EffectWhen | undefined, scope: WhenScope, targets: Unit[]): Unit[] | undefined {
  if (!when) return targets;
  if (!targets.length) return claimWhen(ctx, when, scope) ? targets : undefined;
  const matched = targets.filter(target => matchesWhen(ctx, when, { ...scope, target }));
  if (!matched.length) return undefined;
  for (const target of matched) consumeWhen(ctx, when, { ...scope, target });
  return matched;
}

export function previousRoundIdle(source: Unit, round: number): boolean {
  return round > 1 && (source.combatFacts?.lastDamagingActionRound ?? 0) < round - 1 &&
    source.combatFacts?.lastRestRound !== round - 1
}
