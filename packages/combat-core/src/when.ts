import { barriersOf, statusesOf } from './effect-instances.js';
import { knowsSkill, passiveSkills } from "./skills.js"
import { evalExpr, skillLevelOf } from './expr.js'
import { readMemory } from './memory.js';
import { findStatus, matchesStatus } from './status-selection.js';
import { queueCapacity, resourceQueue } from './resources.js'
/**
 * 钩子/效果条件匹配。只认标签、状态、技能 id 列表和数值门槛，不认门派。
 */
import { hasActionDefeat, type BattleContext } from "./context.js"
import { SkillTag } from './enums.js'
import type { DamageKind, DamageOrigin, StatusCategory, StatusFlag } from "./enums.js"
import type { EffectWhen, ExprEnv, SkillDef, SkillId, StatusDef, Unit } from "./types.js"
import { isStanding, resourceBalance, resourceOf } from "./units.js"

export type WhenScope = Partial<ExprEnv> & {
  values?: ExprEnv
  statusId?: string
  statusKind?: string
  statusHit?: import('./enums.js').StatusHit
  removedStatusKind?: string
  removedStatusId?: string
  removedStatusCategory?: StatusCategory
  removedStatusDispellable?: boolean
  removedStatusWasSeal?: boolean
  removedStatusFlags?: StatusFlag[]
  statusRemovedByAlly?: boolean
  dotStatusId?: string
  statusRemoveReason?: string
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
  /** 写入 marks 的前缀，通常是被动技能 id + 钩子下标 */
  markKey?: string
}

function hpRatio(unit: Unit): number {
  return unit.attrs.hp / Math.max(1, unit.attrs.maxHp)
}

type StatusContext = { statusDefs: ReadonlyMap<string, StatusDef> };

export function targetStatusStacks(
  ctx: StatusContext,
  when: EffectWhen | undefined,
  target: Unit | undefined,
): number {
  const spec = when?.targetStatusStack
  if (!spec || !target) return 0
  const match = { statusIds: spec.statusId === undefined ? undefined : [spec.statusId],
    kinds: spec.kind === undefined ? undefined : [spec.kind] };
  return statusesOf(target).reduce((sum, status) => sum + (matchesStatus(ctx, target, status, match) ? status.stacks : 0), 0)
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

export function bindActionExpressionFacts(env: ExprEnv, action: BattleContext['currentAction'], captured = false): void {
  env.actionFacts = action?.marks;
  env.initialSourceAttrs = (captured ? env.initialSourceAttrs : undefined) ?? action?.initialSourceAttrs;
  env.initialSourceFacts = (captured ? env.initialSourceFacts : undefined) ?? action?.initialSourceFacts;
  env.nativeSpell = (captured ? env.nativeSpell : undefined) ?? action?.beforeSpellRepeat;
  env.initialOwnedStatusKindsByTarget = action?.initialOwnedStatusKindsByTarget;
  env.paidBarrierId = action?.paidBarrierId;
  env.requestedPrimaryId = action?.requestedPrimaryId;
  env.primaryTargetId = action?.primaryTargetId;
  env.paidHpCost = action?.paidHpCost;
  env.paidMpCost = action?.paidMpCost;
  env.allyPetSkillUnused = action?.allyPetSkillUnused ?? false;
  env.actionDefeats = action?.defeats;
  env.physicalStrikeAttempts = action?.physicalStrikeAttempts;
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
  if (when.excludeSpellRepeat !== undefined && when.excludeSpellRepeat === (ctx.currentAction?.spellRepeatFactor !== undefined)) return false
  if (when.expression !== undefined) {
    const action = ctx.currentAction
    const ownAction = action?.sourceId === scope.source.id ? action : undefined
    const env: ExprEnv = {
      ...(scope.values ?? scope), source: scope.source, target: scope.target,
      actionTargetIds: action?.targetIds, firstStandingPlayerId: ctx.firstStandingPlayerId,
      targetPendingAction: scope.target && ctx.pendingActionIds?.has(scope.target.id),
      targetAlreadyActed: scope.target && ctx.pendingActionIds && !ctx.pendingActionIds.has(scope.target.id),
      statusDefs: ctx.statusDefs, skills: ctx.skills,
      skillLevel: scope.source.skillLevels[scope.skillId ?? ''] ?? scope.source.level,
      targets: 1, state: { round: ctx.state.round, result: ctx.state.result, units: ctx.state.units ?? [] },
    };
    bindActionExpressionFacts(env, ownAction);
    env.paidMpCost = action?.paidMpCost;
    env.primaryTargetId = action?.primaryTargetId;
    if (!evalExpr(when.expression, env)) return false;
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
  if (when.targetOwnedStatus) {
    const { kind, appliedThisRound } = when.targetOwnedStatus;
    const target = scope.target;
    const match = { kinds: [kind], source: 'caster' as const };
    if (!target || !statusesOf(target).some(status => matchesStatus(ctx, target, status, match, scope.source) &&
      (!appliedThisRound || status.appliedRound === ctx.state.round))) return false;
  }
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
  if (when.targetStatusFromSourceOwnerKinds?.length && (!scope.source.ownerId || !statusesOf(scope.target)?.some(s => s.sourceId === scope.source.ownerId && when.targetStatusFromSourceOwnerKinds!.includes(s.kind)))) return false
  if (when.actionSucceeded && (!ctx.currentAction || ctx.currentAction.failed)) return false
  if (when.actionHealedTarget !== undefined && (Boolean(scope.target && ctx.currentAction?.healedTargetIds?.includes(scope.target.id)) !== when.actionHealedTarget)) return false
  const targetId = scope.target?.id;
  const defeats = ctx.currentAction?.defeats;
  if (when.actionDirectPhysicalKill !== undefined &&
      (targetId !== undefined && hasActionDefeat(defeats, 'directPhysical', targetId)) !== when.actionDirectPhysicalKill) return false
  if (when.actionPhysicalHit !== undefined &&
      Boolean(targetId !== undefined && ctx.currentAction?.impacts[targetId]?.directPhysicalHit) !== when.actionPhysicalHit) return false
  const previousIdle = ctx.currentAction?.sourceId === scope.source.id ? ctx.currentAction.previousRoundIdle : undefined
  if (when.afterIdleRound && !(previousIdle ?? previousRoundIdle(scope.source, ctx.state.round))) return false
  if (when.sourceBarrierId && !barriersOf(scope.source).some(barrier => barrier.id === when.sourceBarrierId &&
      barrier.current > 0 && barrier.sourceId === scope.source.id)) return false
  if (when.actionKilledTarget !== undefined &&
      (targetId !== undefined && hasActionDefeat(defeats, 'defeated', targetId)) !== when.actionKilledTarget) return false
  if (when.actionReducedTargetToZero !== undefined &&
      (targetId !== undefined && hasActionDefeat(defeats, 'zero', targetId)) !== when.actionReducedTargetToZero) return false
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
  if (when.sourceHasBarrier !== undefined && barriersOf(scope.source).some(b => b.current > 0) !== when.sourceHasBarrier) return false
  if (when.targetHasBarrier !== undefined && (!scope.target || barriersOf(scope.target).some(b => b.current > 0) !== when.targetHasBarrier)) return false
  if (when.sourceStatusDispelClasses
    ? !findStatus(ctx, scope.source, { dispelClasses: when.sourceStatusDispelClasses, categories: when.sourceStatusCategories,
      dispellable: true, source: when.sourceStatusEnemyApplied ? 'enemy' : undefined })
    : when.sourceStatusCategories && !findStatus(ctx, scope.source, { categories: when.sourceStatusCategories })) return false;
  if (when.sourceSealed !== undefined && !!findStatus(ctx, scope.source, { includeStatusFlags: ['isSeal'] }) !== when.sourceSealed) return false;
  if (when.sourceRemovableControl && !findStatus(ctx, scope.source,
    { categories: ['control'], dispellable: true, excludeStatusFlags: ['blocksRevive'] })) return false;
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
  if (when.requireStatusIds && !findStatus(ctx, scope.source, { statusIds: when.requireStatusIds })) return false
  if (when.requireStatusKinds && !findStatus(ctx, scope.source, { kinds: when.requireStatusKinds })) return false
  if (when.requireAbsentStatusKinds && findStatus(ctx, scope.source, { kinds: when.requireAbsentStatusKinds })) return false
  if (when.sourceHpRatioBelow !== undefined && hpRatio(scope.source) >= when.sourceHpRatioBelow) return false
  if (when.sourceHpRatioAbove !== undefined && hpRatio(scope.source) <= when.sourceHpRatioAbove) return false
  if (when.sourceTags?.length && !when.sourceTags.every((tag) => scope.source.tags.includes(tag))) return false
  if (when.sourceDefending !== undefined && scope.source.flags.defending !== when.sourceDefending) return false
  if (when.sourceStanding !== undefined && isStanding(scope.source) !== when.sourceStanding) return false
  if (when.damageOrigins?.length && (!scope.origin || !when.damageOrigins.includes(scope.origin))) return false
  if (when.sourceResource) {
    const resource = resourceOf(scope.source, when.sourceResource.id)
    if (!resource) return false
    if (when.sourceResource.min !== undefined && resourceBalance(resource) < when.sourceResource.min) return false
    if (when.sourceResource.max !== undefined && resourceBalance(resource) > when.sourceResource.max) return false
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
  if (when.targetAbsentSkillIds && foe && when.targetAbsentSkillIds.some(id => knowsSkill(foe, id))) return false
  if (when.targetSkillIds && (!foe || !when.targetSkillIds.some(id => knowsSkill(foe, id)))) return false
  if (when.targetSlot === "primary" && !isPrimary) return false
  if (when.targetSlot === "secondary" && (isPrimary || !scope.target)) return false
  if (when.targetSlot === "normal" && (!scope.target || !ctx.currentAction?.normalTargetIds?.includes(scope.target.id))) return false
  if (when.foeKind && foe?.kind !== when.foeKind) return false
  if (when.targetAbsentStatusKinds && findStatus(ctx, foe, { kinds: when.targetAbsentStatusKinds })) return false
  if (when.targetStatusDispelClasses
    ? !findStatus(ctx, foe, { dispelClasses: when.targetStatusDispelClasses, categories: when.targetStatusCategories,
      dispellable: true, source: when.targetStatusEnemyApplied ? 'enemy' : undefined })
    : when.targetStatusCategories && !findStatus(ctx, foe, { categories: when.targetStatusCategories })) return false;
  if (when.targetStatusStack) {
    const stacks = targetStatusStacks(ctx, when, foe)
    if (when.targetStatusStack.min !== undefined && stacks < when.targetStatusStack.min) return false
    if (when.targetStatusStack.max !== undefined && stacks > when.targetStatusStack.max) return false
  }
  if (foe && ctx.currentAction?.initialTargetStatuses[foe.id]?.some(kind => when.initialTargetAbsentStatusKinds?.includes(kind))) return false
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
  if (actionKey && ctx.currentAction) (ctx.currentAction.marks ??= Object.create(null))[actionKey] = true;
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
  return round > 1 && (readMemory(source, 'lastDamagingActionRound') ?? 0) < round - 1 &&
    readMemory(source, 'lastRestRound') !== round - 1
}
