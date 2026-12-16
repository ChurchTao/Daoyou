import { storeMemory } from './memory.js';
import { transferControlBarriers } from './barriers.js';
import { appendStatusInstance, removeStatusInstances, statusesOf } from './effect-instances.js';
import { sealRestriction, selfRestriction } from './seal.js';
import { removeStatus, removeStatusInstance } from './status-removal.js';
import { statusCandidates, statusSelectionEnv } from './status-selection.js';
import { reportStatusResult, type StatusResolutionOptions } from './status-result.js';
import { healFromStatus, rememberPeriodicHealGroup, snapshotPeriodicHeal } from './periodic-healing.js';
export { removeStatus, breakStatusesOnDamage, clearCombatStatuses } from './status-removal.js';
/**
 * 状态机。kind 相同则后覆盖先（端游同类法术规则）；持续回合在 roundEnd 扣，
 * 施加当回合默认不扣，避免「休息 1 回合」当场被清掉。
 */
import { DEFAULT_DAMAGE_TAKEN } from "./constants.js"
import { failAction, type BattleContext, type BattleReadContext } from "./context.js"
import {
  CommandPolicy,
  DamageKind,
  DamageOrigin,
  EffectType,
  EventType,
  FailReason,
  failDetail,
  SkipReason,
  StatusCategory,
  StatusFlag,
  StatusRemoveReason,
  StatusTick,
  TickKind,
  HookName,
} from "./enums.js"
import { evalExpr, skillLevelOf } from "./expr.js"
import { passiveIds, commandSkill, skillOf, passiveSkills } from "./skills.js"
import { standingUnits } from "./unit-query.js"
import type { Attrs, Command, CommandQueryMode, Expr, ExprEnv, SkillDef, SkillEffect, StatusApplyResult, StatusChangeEffect, StatusDef, StatusId, StatusInstance, Unit, UnitId } from './types.js';
import type { CommandPolicy as CommandPolicyType, StatusRemoveReason as RemoveReason } from './enums.js';
import { effectiveAttrs, isStanding } from "./units.js"
import { combatModifiers } from "./modifiers.js"
import { applyDotDamage } from "./damage.js"
import { changeResource } from './resources.js';

export function statusDef(ctx: Pick<BattleReadContext, 'statusDefs'>, id: StatusId): StatusDef | undefined {
  return ctx.statusDefs.get(id)
}

export function isCleansableStatus(def: StatusDef | undefined): boolean {
  return def?.dispellable !== false &&
    (def?.category === StatusCategory.Control || def?.category === StatusCategory.Debuff || def?.category === StatusCategory.Dot);
}

export function isOrdinarySchoolSeal(def: StatusDef | undefined): boolean {
  return Boolean(def?.isSeal && def.school && def.dispellable !== false &&
    !def.blocksRevive && !def.selfRestriction);
}

export function commandRestrictions(ctx: BattleContext, unit: Unit, type: Command['type'], skill?: SkillDef) {
  let seal: string | undefined;
  let independent: string | undefined;
  let preselect: string | undefined;
  let turnSkip: 'seal-all' | typeof SkipReason.Rest | undefined;
  const selfCleanse = skill && skillCanSelfCleanse(ctx, unit, skill);
  for (const instance of statusesOf(unit)) {
    const def = statusDef(ctx, instance.id);
    if (!def) continue;
    if (!(selfCleanse && isCleansableStatus(def))) {
      const blocked = sealRestriction(def, type, skill);
      seal ??= blocked;
      if (blocked === 'seal-all') turnSkip = blocked;
    }
    const reason = selfRestriction(def, type, skill);
    independent ??= reason;
    if (reason === 'rest') turnSkip ??= SkipReason.Rest;
    // Rest and school restrictions also apply to deferred player commands.
    if (reason === 'rest' || (reason === 'command-restricted' && preselect !== 'rest') || !preselect) preselect = reason;
  }
  return { current: seal ?? independent, preselect, turnSkip };
}

export function commandBlockReason(ctx: BattleContext, unit: Unit, command: Command, mode: CommandQueryMode | 'turn' = 'current'): string | undefined {
  const skill = command.type === 'skill' ? commandSkill(ctx.skills, unit, command.skillId) : undefined;
  const restriction = commandRestrictions(ctx, unit, command.type, skill);
  return mode === 'turn' ? restriction.turnSkip ?? restriction.current : restriction[mode];
}

export function hasStatusFlag(
  ctx: BattleContext,
  unit: Unit,
  key:
    | typeof StatusFlag.BlocksRevive
    | typeof StatusFlag.ActFirst
    | typeof StatusFlag.Untargetable
    | typeof StatusFlag.RevealStealth
    | typeof StatusFlag.PersistWhenDowned,
): boolean {
  return statusesOf(unit).some((s) => statusDef(ctx, s.id)?.[key])
}

export function commandPolicyOf(ctx: BattleContext, unit: Unit): {
  policy: CommandPolicyType
  storedTargetId?: UnitId
} {
  for (const inst of statusesOf(unit)) {
    const def = statusDef(ctx, inst.id)
    if (def?.commandPolicy && def.commandPolicy !== CommandPolicy.None) {
      return { policy: def.commandPolicy, storedTargetId: inst.storedTargetId }
    }
  }
  return { policy: CommandPolicy.None }
}

export function applyStatus(
  ctx: BattleContext,
  unit: Unit,
  statusId: StatusId,
  duration: number,
  sourceId: UnitId,
  options: { storedTargetId?: UnitId; env?: ExprEnv; applicationLevel?: Expr; resolution?: StatusResolutionOptions;
    refreshEqualPriority?: boolean; useRefreshPolicy?: boolean; stacks?: number; stackLimit?: number } = {},
): StatusApplyResult {
  const def = statusDef(ctx, statusId)
  if (!def) {
    failAction(ctx, sourceId, failDetail(FailReason.UnknownStatus, statusId))
    return reportStatusResult(ctx, unit, statusId, sourceId, 'rejected', { ...options.resolution, duration, reason: 'unknown-status' })
  }

  if (def.refreshInPlace && blocksIncomingSeal(ctx, unit, def))
    return reportStatusResult(ctx, unit, statusId, sourceId, 'immune', { ...options.resolution, duration });
  const source = options.env?.source ?? ctx.state.units.find(u => u.id === sourceId)
  const maxDuration = def.maxDuration ?? Infinity;
  if (options.useRefreshPolicy && def.refreshInPlace) {
    const existing = statusesOf(unit).find(status => status.id === statusId && status.sourceId === sourceId);
    if (existing) {
      duration = Math.min(duration, maxDuration);
      existing.remainingRounds = duration;
      if (!def.refreshInPlace.preserveAppliedRound) existing.appliedRound = ctx.state.round;
      if (def.refreshInPlace.updateLevel) {
        const env = options.env ?? { source: source ?? unit, target: unit, skillLevel: 0, targets: 1 };
        existing.appliedSkillLevel = options.applicationLevel === undefined ? env.skillLevel : evalExpr(options.applicationLevel, env);
      }
      if (def.refreshInPlace.emit !== false) emitStatusApplied(ctx, unit, def, duration, sourceId, false);
      return 'applied';
    }
  }
  if ((def.selfRestriction && source && source.side !== unit.side) || isStatusImmune(ctx, unit, def, source))
    return reportStatusResult(ctx, unit, statusId, sourceId, 'immune', { ...options.resolution, duration })
  // Only ordinary classified buffs may be extended; entry and special effects opt out.
  if (def.category === StatusCategory.Buff && def.extendable !== false && !def.untargetable &&
      !def.blocksRevive && !def.ticks && !def.sealScope && !def.selfRestriction && !def.actFirst) {
    for (const id of passiveIds(unit)) {
      const extension = skillOf(ctx.skills, unit, id)?.innate?.buffDuration
      if (extension) { duration += Math.min(extension.maxExtra, Math.floor(duration * (extension.factor - 1))); break }
    }
  }
  duration = Math.min(duration, maxDuration);
  const baseEnv: ExprEnv = options.env ?? {
    skillLevel: 0,
    targets: 1,
    source: source ?? unit,
    target: unit,
  }
  // 状态面板表达式按施放时有效属性快照；刷新同 kind 时排除旧层，避免自身滚雪球。
  const groupSourceId = def.sourceBound ? sourceId : undefined;
  const sameKind = statusGroup(unit, def.kind, groupSourceId);
  const snapshotTarget = { ...unit, attrs: effectiveAttrs(unit, statusesOf(unit).filter(status => !sameKind.includes(status))) }
  const env: ExprEnv = {
    ...baseEnv,
    skillLevel: options.applicationLevel === undefined ? baseEnv.skillLevel :
      evalExpr(options.applicationLevel, { ...baseEnv, targetBeforeRefresh: snapshotTarget.attrs }),
    state: ctx.state,
    normalTargetIds: ctx.currentAction?.normalTargetIds,
    actionTargetIds: ctx.currentAction?.targetIds,
    target: baseEnv.target?.id === unit.id ? snapshotTarget : baseEnv.target,
    source: baseEnv.source.id === unit.id ? snapshotTarget : baseEnv.source,
  }
  const periodicHeal = snapshotPeriodicHeal(ctx, def, source ?? unit, env)
  const priority = def.priority === undefined ? undefined : evalExpr(def.priority, env)
  if (priority !== undefined) {
    const existing = sameKind[0];
    const previous = existing && statusDef(ctx, existing.id)
    const previousPriority = existing?.priority ?? (typeof previous?.priority === 'number' ? previous.priority : undefined)
    // The last round-start tick has already fired. Its remaining visual lifetime
    // must not prevent a new effect from being queued for the following round.
    const hasPendingTick = previous?.ticks !== StatusTick.RoundStart ||
      (existing?.remainingRounds ?? 0) > 1 || existing?.appliedRound === ctx.state.round
    const refreshEqual = options.refreshEqualPriority && existing?.appliedRound !== ctx.state.round &&
      existing?.remainingRounds === duration;
    if (existing && hasPendingTick && previousPriority !== undefined &&
      (previousPriority > priority || (previousPriority === priority && def.priorityTie !== 'replace' &&
        (previous?.untilBattleEnd || (!def.untilBattleEnd && existing.remainingRounds >= duration && !refreshEqual))))) {
      if (def.keepLongestDuration && duration > existing.remainingRounds) {
        existing.remainingRounds = duration
        return reportStatusResult(ctx, unit, existing.id, sourceId, 'applied', { ...options.resolution, duration })
      }
      return reportStatusResult(ctx, unit, statusId, sourceId, 'rejected', { ...options.resolution, duration, reason: 'priority' })
    }
    if (def.keepLongestDuration && existing) duration = Math.max(duration, existing.remainingRounds)
  }
  if (def.isSeal && source && source.side !== unit.side) {
    const ward = statusesOf(unit).find(status => {
      const guard = statusDef(ctx, status.id);
      return guard?.consumeToBlockSeal &&
        (!guard.consumeToBlockOrdinarySealOnly || isOrdinarySchoolSeal(def));
    })
    if (ward) {
      removeStatus(ctx, unit, ward.id, StatusRemoveReason.Consumed, ward.sourceId)
      return reportStatusResult(ctx, unit, statusId, sourceId, 'intercepted', { ...options.resolution, duration, reason: ward.id })
    }
  }
  const tickHpPower = def.onTick?.snapshot === 'hp' && def.onTick.hpPower !== undefined
    ? evalExpr(def.onTick.hpPower, env) : undefined
  const tickMpPower = def.onTick?.snapshot === 'mp' && def.onTick.mpPower !== undefined
    ? evalExpr(def.onTick.mpPower, env) : undefined

  const attrMods: Partial<Attrs> = {}
  for (const [key, expr] of Object.entries(def.attrMods ?? {}) as Array<[keyof Attrs, string | number]>) {
    attrMods[key] = evalExpr(expr, env)
  }
  const stackAttrMods = def.attrModsPerStack && Object.fromEntries(Object.entries(def.attrModsPerStack)
    .map(([key, expr]) => [key, evalExpr(expr, env)]));
  const stackAttrs = Object.entries(stackAttrMods ?? {}) as [Exclude<keyof Attrs, 'maxHp'>, number][];
  const applyStackAttrs = (mods: Partial<Attrs>, stacks: number) => {
    for (const [key, amount] of stackAttrs) mods[key] = (attrMods[key] ?? 0) + stacks * amount;
  };

  const maxStacks = def.maxStacks && def.maxStacks > 1 ? def.maxStacks : 1
  const stackLimit = Math.max(1, Math.min(maxStacks, Math.floor(options.stackLimit ?? maxStacks)));
  const addedStacks = Math.max(1, Math.min(stackLimit, Math.floor(options.stacks ?? 1)));
  const reportStacks = options.stacks !== undefined || options.stackLimit !== undefined;
  const physicalTaken = evalExpr(def.damageTakenSnapshot?.physical ?? def.damageTakenPhysical ?? DEFAULT_DAMAGE_TAKEN, env);
  const spellTaken = evalExpr(def.damageTakenSnapshot?.spell ?? def.damageTakenSpell ?? DEFAULT_DAMAGE_TAKEN, env);
  const finishApplication = () => {
    const result = reportStatusResult(ctx, unit, statusId, sourceId, 'applied', { ...options.resolution, duration });
    if (periodicHeal?.immediate && source) healFromStatus(ctx, def, source, unit, periodicHeal.power);
    return result;
  };
  const existing = maxStacks > 1 ? sameKind[0] : undefined;
  if (existing) {
    const stacks = Math.min(maxStacks, Math.max(existing.stacks, Math.min(stackLimit, existing.stacks + addedStacks)));
    existing.stacks = stacks
    applyStackAttrs(existing.attrMods, stacks)
    if (stackAttrMods) existing.stackAttrMods = stackAttrMods;
    else delete existing.stackAttrMods;
    existing.remainingRounds = duration
    existing.sourceId = sourceId
    existing.appliedRound = ctx.state.round
    existing.appliedSkillLevel = env.skillLevel
    existing.priority = priority
    existing.tickHpPower = tickHpPower
    existing.tickMpPower = tickMpPower
    if (periodicHeal) existing.periodicHeal = periodicHeal
    else delete existing.periodicHeal
    if (def.onTick?.hpCap !== undefined || def.onTick?.mpCap !== undefined || def.onTick?.hpPower !== undefined || def.onTick?.mpPower !== undefined) existing.tickSkillLevel = env.skillLevel
    const healDealt = def.healDealt ?? DEFAULT_DAMAGE_TAKEN
    existing.healTaken = statusHealTaken(def, stacks)
    existing.healDealt = healDealt ** stacks
    existing.damageTakenPhysical = physicalTaken ** stacks
    existing.damageTakenSpell = spellTaken ** stacks
    emitStatusApplied(ctx, unit, def, duration, sourceId, def.untilBattleEnd, reportStacks ? stacks : undefined);
    return finishApplication()
  }

  // 同类法术：以后一次的持续和效果为准（不可叠层时）。
  applyStackAttrs(attrMods, addedStacks)
  const advancedTick = def.onTick?.preserveScheduleOnRefresh && sameKind.some(status => status.advancedTickRound === ctx.state.round);
  replaceStatusGroup(ctx, unit, sameKind, groupSourceId);
  attachStatus(ctx, unit, def, {
    ...(priority === undefined ? {} : { priority }),
    ...(def.directStrikeFactor ? { directStrikeFactor: {
      factor: Math.max(0, evalExpr(def.directStrikeFactor.factor, env)),
      minTargets: Math.max(1, Math.floor(evalExpr(def.directStrikeFactor.minTargets ?? 1, env))),
    } } : {}),
    ...(tickHpPower === undefined ? {} : { tickHpPower }),
    ...(tickMpPower === undefined ? {} : { tickMpPower }),
    ...(periodicHeal ? { periodicHeal } : {}),
    ...(def.snapshotModifiers ? { snapshotModifiers: def.modifiers?.map(m => Object.fromEntries(Object.entries(m).map(([key, value]) => [key, (typeof value === 'string' && key !== 'teamAura') || typeof value === 'number' ? evalExpr(value, { ...env, state: ctx.state }) : structuredClone(value)]))) } : {}),
    id: def.id,
    kind: def.kind,
    remainingRounds: duration,
    sourceId,
    appliedRound: ctx.state.round,
    speedMod: evalExpr(def.speedMod ?? 0, env),
    attrMods,
    ...(stackAttrMods ? { stackAttrMods } : {}),
    storedTargetId: options.storedTargetId,
    appliedSkillLevel: env.skillLevel,
    ...(def.onExpire ? { transitionSkillLevel: env.skillLevel } : {}),
    ...(def.onTick?.hpCap !== undefined || def.onTick?.mpCap !== undefined || def.onTick?.hpPower !== undefined || def.onTick?.mpPower !== undefined ? { tickSkillLevel: env.skillLevel } : {}),
    damageTakenPhysical: physicalTaken ** addedStacks,
    damageTakenSpell: spellTaken ** addedStacks,
    healTaken: statusHealTaken(def, addedStacks),
    healDealt: (def.healDealt ?? DEFAULT_DAMAGE_TAKEN) ** addedStacks,
    stacks: addedStacks,
    ...(advancedTick ? { advancedTickRound: ctx.state.round } : {}),
  }, reportStacks ? addedStacks : undefined);
  if (def.uniqueTargetPerSource) for (const other of ctx.state.units) {
    if (other !== unit) removeStatus(ctx, other, statusId, StatusRemoveReason.Replaced, sourceId);
  }
  return finishApplication()
}

function statusHealTaken(def: StatusDef, stacks: number): number {
  return def.healTakenPerStack === undefined ? (def.healTaken ?? DEFAULT_DAMAGE_TAKEN) ** stacks
    : Math.max(0, 1 - def.healTakenPerStack * stacks);
}

function attachStatus(ctx: BattleContext, owner: Unit, def: StatusDef, instance: StatusInstance, reportedStacks?: number): void {
  appendStatusInstance(owner, instance);
  if (instance.attrMods.maxHp) owner.attrs.maxHp += instance.attrMods.maxHp;
  emitStatusApplied(ctx, owner, def, instance.remainingRounds, instance.sourceId, def.untilBattleEnd, reportedStacks);
}

function statusGroup(unit: Unit, kind: string, sourceId?: UnitId): StatusInstance[] {
  return statusesOf(unit).filter(status => status.kind === kind && (sourceId === undefined || status.sourceId === sourceId));
}

function replaceStatusGroup(ctx: BattleContext, unit: Unit, group: readonly StatusInstance[], sourceId?: UnitId): void {
  for (const status of group) removeStatus(ctx, unit, status.id, StatusRemoveReason.Replaced, sourceId);
}

function emitStatusApplied(ctx: BattleContext, owner: Unit, def: StatusDef, duration: number, sourceId: UnitId,
  untilBattleEnd = def.untilBattleEnd, stacks = 1): void {
  ctx.emit({ type: EventType.StatusApplied, unitId: owner.id, statusId: def.id, duration,
    ...(stacks > 1 ? { stacks } : {}),
    ...(untilBattleEnd ? { untilBattleEnd: true } : {}), ...(def.sourceBound ? { sourceId } : {}) });
}

function setStatusStacks(ctx: BattleContext, target: Unit, status: StatusInstance, count: number, reason: RemoveReason): void {
  const def = statusDef(ctx, status.id);
  const stacks = Math.min(Math.floor(count), def?.maxStacks ?? 1);
  if (stacks <= 0) {
    removeStatusInstance(ctx, target, status, reason);
    return;
  }
  if (stacks === status.stacks) return;
  for (const [attr, amount] of Object.entries(status.stackAttrMods ?? {}) as [keyof Attrs, number][]) {
    status.attrMods[attr] = (status.attrMods[attr] ?? 0) + (stacks - status.stacks) * amount;
  }
  const ratio = stacks / status.stacks;
  status.damageTakenPhysical **= ratio;
  status.damageTakenSpell **= ratio;
  status.healTaken = def?.healTakenPerStack === undefined ? status.healTaken ** ratio : statusHealTaken(def, stacks);
  status.healDealt **= ratio;
  status.stacks = stacks;
}

/** 复制当前运行时快照；sourceId 仅改为本次施法者，不参与后续资格判断。 */
function copyStatusInstance(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  instance: StatusInstance,
  durationAdd = 0,
): StatusInstance | undefined {
  const def = statusDef(ctx, instance.id)
  if (!def || (def.selfRestriction && source.side !== target.side) || isStatusImmune(ctx, target, def)) {
    reportStatusResult(ctx, target, instance.id, source.id, def ? 'immune' : 'rejected', {
      skillId: ctx.currentAction?.skillId, duration: instance.remainingRounds,
    });
    return;
  }
  const groupSourceId = def.sourceBound ? source.id : undefined;
  replaceStatusGroup(ctx, target, statusGroup(target, instance.kind, groupSourceId), groupSourceId);
  const copy = {
    ...structuredClone(instance),
    sourceId: source.id,
    appliedRound: ctx.state.round,
    remainingRounds: Math.max(1, Math.floor(instance.remainingRounds + durationAdd)),
  }
  if (copy.periodicHeal) {
    copy.periodicHeal = { ...copy.periodicHeal, immediate: false };
    if (copy.periodicHeal.redirectOnFull)
      rememberPeriodicHealGroup(source, copy.kind, ctx.state.round, [target.id]);
  }
  attachStatus(ctx, target, def, copy);
  reportStatusResult(ctx, target, copy.id, source.id, 'applied', {
    skillId: ctx.currentAction?.skillId, duration: copy.remainingRounds,
  });
  return copy;
}

export function advanceStatusClock(ctx: BattleContext, phase: StatusTick | 'afterRoundEnd'): void {
  const { round, units } = ctx.state;
  const early = phase === StatusTick.RoundEnd;
  const late = phase === 'afterRoundEnd';
  const standing = late ? units : standingUnits(ctx.state);
  // Ordinary countdowns also run on downed units, after the standing roster.
  const owners = early ? [...standing, ...units.filter(unit => unit.flags.downed ||
    (unit.flags.dead && unit.flags.reviveAtRound !== undefined))] : standing;
  for (const unit of owners) {
    for (const inst of [...statusesOf(unit)]) {
      const def = statusDef(ctx, inst.id)
      // Rest covers the entire following rounds, including their final hooks.
      if (def?.selfRestriction === 'rest') {
        if (late && inst.appliedRound < round) {
          storeMemory(unit, 'lastRestRound', round, round, 2);
          tickStatusDuration(ctx, unit, inst, def);
        }
        continue;
      }
      if (early && def?.upkeepMp && inst.appliedRound !== round && isStanding(unit)) {
        const caster = units.find(candidate => candidate.id === inst.sourceId)
        const cost = caster?.id === unit.id ? def.upkeepMp.self : def.upkeepMp.other
        if (!caster || !isStanding(caster) || caster.attrs.mp < cost) {
          removeStatus(ctx, unit, inst.id, StatusRemoveReason.Expired, inst.sourceId)
          continue
        }
        changeResource(ctx, caster, caster, { kind: 'mp', operation: 'drain', amount: cost });
      }
      if (def?.ticks === phase && (early ? inst.advancedTickRound !== round : inst.appliedRound < round))
        applyStatusTick(ctx, unit, inst, def)

      if (phase === StatusTick.RoundStart || def?.untilBattleEnd) continue;
      if (inst.periodicHeal && isStanding(unit)) {
        // The periodic pulse owns final removal at its position in the round-end hooks.
        if (!early || !(inst.appliedRound < round && inst.remainingRounds > 1)) continue;
      } else if (late !== Boolean(def?.expireSameRound) ||
        (early && inst.appliedRound === round && def?.ticks !== StatusTick.RoundEnd)) {
        continue;
      }
      tickStatusDuration(ctx, unit, inst, def)
    }
  }
}

function applyStatusTick(ctx: BattleContext, unit: Unit, inst: StatusInstance, def: StatusDef): void {
  const tick = def.onTick
  if (tick?.type !== TickKind.Dot || !isStanding(unit)) return
  const source = ctx.state.units.find(candidate => candidate.id === inst.sourceId) ?? unit
  const env: ExprEnv = { state: ctx.state, source, target: unit, skillLevel: inst.tickSkillLevel ?? 0, targets: 1 }
  const dealDamage = (amount: number) => {
    const hooked = ctx.hooks.emit(HookName.OnDotCalc, { source, target: unit, damage: amount, kind: DamageKind.Fixed, origin: DamageOrigin.Status, dotStatusId: def.id })
    const damage = hooked.damage ?? amount
    if (damage > 0 && tick.damageMechanic)
      ctx.emit({ type: EventType.MechanicTriggered, ...tick.damageMechanic, sourceId: source.id, targetId: unit.id })
    applyDotDamage(ctx, source, unit, Math.max(0, Math.floor(damage)), tick.affectsBarriers ?? false)
  }
  if (tick.ratioOfMaxHp !== undefined) dealDamage(Math.max(1, Math.floor(Math.min(unit.attrs.maxHp * tick.ratioOfMaxHp,
    tick.hpCap === undefined ? Infinity : evalExpr(tick.hpCap, env)))))
  if (tick.hpPower !== undefined) dealDamage(Math.max(0, Math.floor(inst.tickHpPower ?? evalExpr(tick.hpPower, env))))
  if (tick.ratioOfMaxMp) changeResource(ctx, source, unit, {
    kind: 'mp', operation: 'drain', amount: Math.min(unit.attrs.maxMp * tick.ratioOfMaxMp,
      tick.mpCap === undefined ? Infinity : evalExpr(tick.mpCap, env)),
  });
  if (tick.mpPower !== undefined)
    changeResource(ctx, source, unit, { kind: 'mp', operation: 'drain', amount: inst.tickMpPower ?? evalExpr(tick.mpPower, env) });
}

/** Advance this round's pending DOT settlement while leaving its expiry on the normal clock. */
export function advanceRoundEndDot(ctx: BattleContext, unit: Unit, inst: StatusInstance): boolean {
  const def = statusDef(ctx, inst.id)
  if (!isStanding(unit) || def?.ticks !== StatusTick.RoundEnd || def.onTick?.type !== TickKind.Dot ||
      inst.remainingRounds <= 0 || inst.advancedTickRound === ctx.state.round) return false
  inst.advancedTickRound = ctx.state.round
  applyStatusTick(ctx, unit, inst, def)
  return true
}

function tickStatusDuration(ctx: BattleContext, unit: Unit, inst: StatusInstance, def: StatusDef | undefined): void {
  // A preceding tick may have killed the unit and removed its statuses.
  if (!statusesOf(unit).includes(inst)) return
  const remaining = inst.remainingRounds - 1;
  if (remaining > 0) { inst.remainingRounds = remaining; return }
  removeStatus(ctx, unit, inst.id, StatusRemoveReason.Expired, def?.sourceBound ? inst.sourceId : undefined);
  const next = def?.onExpire;
  if (next && !unit.flags.downed && !unit.flags.dead) {
    const source = ctx.state.units.find(candidate => candidate.id === inst.sourceId) ?? unit
    applyStatus(ctx, unit, next.statusId, next.duration, inst.sourceId, {
      storedTargetId: inst.storedTargetId,
      env: { skillLevel: inst.transitionSkillLevel ?? 0, targets: 1, source, target: unit },
    })
  }
}

export function envFor(unit: Unit, skillId: string, targets = 1, target?: Unit): ExprEnv {
  return {
    skillLevel: skillLevelOf(unit, skillId),
    targets,
    source: unit,
    target,
  }
}

/** Initial deployment effects run once per battle; marks survive recall and restore. */
export function applyEntryStatuses(ctx: BattleContext, unit: Unit): void {
  if (unit.flags.benched || unit.flags.dead || unit.flags.escaped) return
  if (unit.kind === 'pet' && !unit.marks.includes('battle:deployed')) unit.marks.push('battle:deployed')
  for (const id of passiveIds(unit)) {
    const entry = skillOf(ctx.skills, unit, id)?.innate?.entryStatus
    const mark = `battle:entry:${id}`
    if (!entry || unit.marks.includes(mark)) continue
    if ('randomStatusIds' in entry) {
      const pool = entry.randomStatusIds
      if (!pool.length) continue
      const statusId = pool[Math.floor(ctx.rng.next() * pool.length)]
      applyStatus(ctx, unit, statusId, entry.duration, unit.id)
    } else {
      const duration = entry.minDuration + Math.floor(ctx.rng.next() * (entry.maxDuration - entry.minDuration + 1))
      applyStatus(ctx, unit, entry.statusId, duration, unit.id)
    }
    unit.marks.push(mark)
  }
}

/** A seal backed by the recipient's HP must leave them alive and cannot overlap a full seal. */
export function canReserveStatusHp(ctx: BattleReadContext, target: Unit, effect: Extract<SkillEffect, { type: 'applyStatus' }>): boolean {
  if (!effect.afterApplied?.some(item => item.type === EffectType.ApplyBarrier && item.reserveHp)) return true;
  return target.attrs.hp > 1 && !statusesOf(target).some(status => {
    const definition = ctx.statusDefs.get(status.id);
    return definition?.immuneToSeal || definition?.sealScope === 'all';
  });
}

function blocksIncomingSeal(ctx: BattleReadContext, unit: Unit, def: StatusDef): boolean {
  return Boolean(def.isSeal || def.sealScope) && statusesOf(unit).some(status => statusDef(ctx, status.id)?.immuneToSeal);
}

export function isStatusImmune(ctx: BattleReadContext, unit: Unit, def: StatusDef, source?: Unit): boolean {
  if (blocksIncomingSeal(ctx, unit, def)) return true;
  if ((unit.flags.statusImmunityThroughRound?.[def.kind] ?? -1) >= ctx.state.round) return true
  const passives = passiveSkills(ctx.skills, unit)
  if (def.category === StatusCategory.Buff && passives.some(s => s.innate?.rejectBuffs)) return true
  return !def.blocksRevive && def.dispellable !== false && passives.some(s => {
    if (source && combatModifiers(ctx, source).some(m => m.bypassImmunity?.statusKinds.includes(def.kind) && m.bypassImmunity.passiveIds.includes(s.id))) return false
    const innate = s.innate
    const immuneCategories = innate?.immuneStatusCategories
    return innate?.immuneStatusKinds?.includes(def.kind) ||
      Boolean(def.category && immuneCategories?.includes(def.category)) ||
      Boolean(def.isSeal && immuneCategories?.includes(StatusCategory.Control))
  })
}

/** Move ordinary status instances without reapplying them or running removal hooks. */
export function canTransferStatus(ctx: BattleReadContext, to: Unit, inst: StatusInstance): boolean {
  const def = statusDef(ctx, inst.id);
  return Boolean(def && isStanding(to) && (isCleansableStatus(def) || def.transferable) &&
    !def.blocksRevive && !def.selfRestriction && !def.untilBattleEnd && !def.sourceBound && !def.upkeepMp &&
    !def.physicalGuard?.barrierId && !inst.attrMods.maxHp && !inst.storedTargetId &&
    !statusesOf(to).some(status => status.id === inst.id || status.kind === inst.kind) &&
    !isStatusImmune(ctx, to, def));
}

function transferStatuses(ctx: BattleContext, from: Unit, to: Unit, instances: readonly StatusInstance[]): boolean {
  if (from === to || !instances.length ||
    !instances.every(inst => statusesOf(from).includes(inst) && canTransferStatus(ctx, to, inst)) ||
    new Set(instances.map(inst => inst.kind)).size !== instances.length) return false;
  removeStatusInstances(from, instances);
  for (const inst of instances) {
    appendStatusInstance(to, inst);
    transferControlBarriers(ctx, from, to, inst.id, inst.sourceId);
  }
  for (const inst of instances) {
    ctx.emit({ type: EventType.StatusRemoved, unitId: from.id, statusId: inst.id, reason: 'transferred' });
    ctx.emit({ type: EventType.StatusApplied, unitId: to.id, statusId: inst.id, duration: inst.remainingRounds });
  }
  return true;
}

type StatusMutation =
  | { operation: 'remove'; reason: RemoveReason; source?: Unit; matchReplacement?: boolean;
      succeeds?: (status: StatusInstance) => boolean; immunityRounds?: number }
  | { operation: 'copy'; source: Unit; durationAdd: number }
  | { operation: 'transfer'; to: Unit }
  | { operation: 'update'; stacks: number; removeReason: RemoveReason }
  | { operation: 'update'; duration: (status: StatusInstance) => number };

/** Run a mutation over the requested instances in selection order and report actual changes. */
export function changeStatusInstances(
  ctx: BattleContext, owner: Unit, selected: readonly StatusInstance[], change: StatusMutation,
): readonly StatusInstance[] {
  if (change.operation === 'transfer') return transferStatuses(ctx, owner, change.to, selected) ? selected : [];
  const changed: StatusInstance[] = [];
  for (const status of selected) {
    if (statusDef(ctx, status.id)?.selfRestriction === 'rest') continue;
    if (change.operation === 'copy') {
      const copy = copyStatusInstance(ctx, change.source, owner, status, change.durationAdd);
      if (copy) changed.push(copy);
    } else if (change.operation === 'update') {
      if ('stacks' in change) {
        const previous = status.stacks;
        setStatusStacks(ctx, owner, status, change.stacks, change.removeReason);
        if (previous !== status.stacks || !statusesOf(owner).includes(status)) changed.push(status);
      } else {
        const previous = status.remainingRounds;
        status.remainingRounds = change.duration(status);
        if (status.remainingRounds <= 0) removeStatus(ctx, owner, status.id, StatusRemoveReason.Consumed, status.sourceId);
        if (previous !== status.remainingRounds) changed.push(status);
      }
    } else {
      const present = statusesOf(owner).includes(status);
      if ((!present && !change.matchReplacement) || (change.succeeds && !change.succeeds(status))) continue;
      if (change.matchReplacement) removeStatus(ctx, owner, status.id, change.reason, status.sourceId, change.source);
      else removeStatusInstance(ctx, owner, status, change.reason, change.source);
      if (present && !statusesOf(owner).includes(status)) changed.push(status);
      if (change.immunityRounds !== undefined)
        (owner.flags.statusImmunityThroughRound ??= {})[status.kind] = ctx.state.round + change.immunityRounds;
    }
  }
  return changed;
}

function selfCleanseEffects(ctx: BattleReadContext, source: Unit, skill: SkillDef): StatusChangeEffect[] {
  return skill.effects.filter((effect): effect is StatusChangeEffect => effect.type === EffectType.ChangeStatuses &&
    effect.selfCleanseWhen !== undefined && !!evalExpr(effect.selfCleanseWhen, statusSelectionEnv(ctx, source, source, skill)));
}

export function skillCanSelfCleanse(ctx: BattleContext, source: Unit, skill: SkillDef): boolean {
  return !!skill.selfCleanse || selfCleanseEffects(ctx, source, skill).length > 0;
}

export function allowsSelfCleanseTarget(ctx: BattleReadContext, source: Unit, target: Unit, skill: SkillDef): boolean {
  const effects = selfCleanseEffects(ctx, source, skill);
  if (!effects.length) return true;
  const blocking = statusesOf(source).filter(status => {
    const definition = ctx.statusDefs.get(status.id);
    return definition && sealRestriction(definition, 'skill', skill);
  });
  return !blocking.length || (target === source && blocking.length === 1 &&
    effects.some(effect => statusCandidates(ctx, source, effect.selection, { source, skill }).includes(blocking[0])));
}
