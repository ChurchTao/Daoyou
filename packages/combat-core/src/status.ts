import { appendStatusInstance, barriersOf, removeStatusInstances, statusesOf } from './effect-instances.js';
import { sealRestriction, selfRestriction } from './seal.js';
import { removeStatus, removeStatusInstance } from './status-removal.js';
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
import { commandSkill, skillOf, passiveSkills } from "./skills.js"
import { standingUnits } from "./unit-query.js"
import type { Attrs, BuffDispelSelector, Command, CommandQueryMode, Expr, ExprEnv, SkillDef, StatusApplyResult, StatusChangeEffect, StatusDef, StatusId, StatusInstance, Unit, UnitId } from './types.js';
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
    if (reason === 'blocks-action') turnSkip ??= SkipReason.Rest;
    // A cost or rest that may be deferred must not hide a school/command prohibition.
    if (reason === 'command-restricted' || !preselect) preselect = reason;
  }
  return { current: seal ?? independent, preselect, turnSkip: unit.flags.skipNextAction ? SkipReason.Rest : turnSkip };
}

export function commandBlockReason(ctx: BattleContext, unit: Unit, command: Command, mode: CommandQueryMode | 'turn' = 'current'): string | undefined {
  const skill = command.type === 'skill' ? commandSkill(ctx.skills, unit, command.skillId) : undefined;
  const restriction = commandRestrictions(ctx, unit, command.type, skill);
  return mode === 'turn' ? restriction.turnSkip ?? restriction.current : restriction[mode];
}

/** Release the pending skipped turn and its linked visible status, if specified. */
export function clearActionRest(ctx: BattleContext, unit: Unit, statusId?: StatusId): void {
  unit.flags.skipNextAction = false;
  if (statusId) removeStatus(ctx, unit, statusId, StatusRemoveReason.Consumed);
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
    refreshEqualPriority?: boolean; useRefreshPolicy?: boolean } = {},
): StatusApplyResult {
  const def = statusDef(ctx, statusId)
  if (!def) {
    failAction(ctx, sourceId, failDetail(FailReason.UnknownStatus, statusId))
    return reportStatusResult(ctx, unit, statusId, sourceId, 'rejected', { ...options.resolution, duration, reason: 'unknown-status' })
  }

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
    for (const id of unit.passives) {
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
  const tickMpPower = def.onTick?.snapshot && def.onTick.mpPower !== undefined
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
  const physicalTaken = evalExpr(def.damageTakenSnapshot?.physical ?? def.damageTakenPhysical ?? DEFAULT_DAMAGE_TAKEN, env);
  const spellTaken = evalExpr(def.damageTakenSnapshot?.spell ?? def.damageTakenSpell ?? DEFAULT_DAMAGE_TAKEN, env);
  const finishApplication = () => {
    const result = reportStatusResult(ctx, unit, statusId, sourceId, 'applied', { ...options.resolution, duration });
    if (periodicHeal?.immediate && source) healFromStatus(ctx, def, source, unit, periodicHeal.power);
    return result;
  };
  const existing = maxStacks > 1 ? sameKind[0] : undefined;
  if (existing) {
    const stacks = Math.min(maxStacks, existing.stacks + 1)
    existing.stacks = stacks
    applyStackAttrs(existing.attrMods, stacks)
    if (stackAttrMods) existing.stackAttrMods = stackAttrMods;
    else delete existing.stackAttrMods;
    existing.remainingRounds = duration
    existing.sourceId = sourceId
    existing.appliedRound = ctx.state.round
    existing.appliedSkillLevel = env.skillLevel
    existing.priority = priority
    existing.tickMpPower = tickMpPower
    if (periodicHeal) existing.periodicHeal = periodicHeal
    else delete existing.periodicHeal
    if (def.onTick?.hpCap !== undefined || def.onTick?.mpCap !== undefined || def.onTick?.hpPower !== undefined || def.onTick?.mpPower !== undefined) existing.tickSkillLevel = env.skillLevel
    const healTaken = def.healTaken ?? DEFAULT_DAMAGE_TAKEN
    const healDealt = def.healDealt ?? DEFAULT_DAMAGE_TAKEN
    existing.healTaken = healTaken ** stacks
    existing.healDealt = healDealt ** stacks
    existing.damageTakenPhysical = physicalTaken ** stacks
    existing.damageTakenSpell = spellTaken ** stacks
    emitStatusApplied(ctx, unit, def, duration, sourceId);
    return finishApplication()
  }

  // 同类法术：以后一次的持续和效果为准（不可叠层时）。
  applyStackAttrs(attrMods, 1)
  const advancedTick = def.onTick?.preserveScheduleOnRefresh && sameKind.some(status => status.advancedTickRound === ctx.state.round);
  replaceStatusGroup(ctx, unit, sameKind, groupSourceId);
  attachStatus(ctx, unit, def, {
    ...(priority === undefined ? {} : { priority }),
    ...(def.directStrikeFactor ? { directStrikeFactor: {
      factor: Math.max(0, evalExpr(def.directStrikeFactor.factor, env)),
      minTargets: Math.max(1, Math.floor(evalExpr(def.directStrikeFactor.minTargets ?? 1, env))),
    } } : {}),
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
    damageTakenPhysical: physicalTaken,
    damageTakenSpell: spellTaken,
    healTaken: def.healTaken ?? DEFAULT_DAMAGE_TAKEN,
    healDealt: def.healDealt ?? DEFAULT_DAMAGE_TAKEN,
    stacks: 1,
    ...(advancedTick ? { advancedTickRound: ctx.state.round } : {}),
  });
  if (def.uniqueTargetPerSource) for (const other of ctx.state.units) {
    if (other !== unit) removeStatus(ctx, other, statusId, StatusRemoveReason.Replaced, sourceId);
  }
  return finishApplication()
}

function attachStatus(ctx: BattleContext, owner: Unit, def: StatusDef, instance: StatusInstance): void {
  appendStatusInstance(owner, instance);
  if (instance.attrMods.maxHp) owner.attrs.maxHp += instance.attrMods.maxHp;
  emitStatusApplied(ctx, owner, def, instance.remainingRounds, instance.sourceId);
}

function statusGroup(unit: Unit, kind: string, sourceId?: UnitId): StatusInstance[] {
  return statusesOf(unit).filter(status => status.kind === kind && (sourceId === undefined || status.sourceId === sourceId));
}

function replaceStatusGroup(ctx: BattleContext, unit: Unit, group: readonly StatusInstance[], sourceId?: UnitId): void {
  for (const status of group) removeStatus(ctx, unit, status.id, StatusRemoveReason.Replaced, sourceId);
}

function emitStatusApplied(ctx: BattleContext, owner: Unit, def: StatusDef, duration: number, sourceId: UnitId,
  untilBattleEnd = def.untilBattleEnd): void {
  ctx.emit({ type: EventType.StatusApplied, unitId: owner.id, statusId: def.id, duration,
    ...(untilBattleEnd ? { untilBattleEnd: true } : {}), ...(def.sourceBound ? { sourceId } : {}) });
}

function setStatusStacks(ctx: BattleContext, target: Unit, status: StatusInstance, count: number, reason: RemoveReason): void {
  const stacks = Math.min(Math.floor(count), statusDef(ctx, status.id)?.maxStacks ?? 1);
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
  status.healTaken **= ratio;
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
  if (tick.hpPower !== undefined) dealDamage(Math.max(0, Math.floor(evalExpr(tick.hpPower, env))))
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
  for (const id of unit.passives) {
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

export function isStatusImmune(ctx: BattleReadContext, unit: Unit, def: StatusDef, source?: Unit): boolean {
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
    !isStatusImmune(ctx, to, def) &&
    !(def.isSeal && statusesOf(to).some(status => statusDef(ctx, status.id)?.immuneToSeal)));
}

function transferStatuses(ctx: BattleContext, from: Unit, to: Unit, instances: readonly StatusInstance[]): boolean {
  if (from === to || !instances.length ||
    !instances.every(inst => statusesOf(from).includes(inst) && canTransferStatus(ctx, to, inst)) ||
    new Set(instances.map(inst => inst.kind)).size !== instances.length) return false;
  removeStatusInstances(from, instances);
  for (const inst of instances) appendStatusInstance(to, inst);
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

/** Query the same ordered negative statuses that a dispel or transfer would change. */
export function enemyNegativeStatuses(ctx: Pick<BattleReadContext, 'state' | 'statusDefs'>, target: Unit, transfer = false): StatusInstance[] {
  const entries = statusesOf(target).flatMap(status => {
    const definition = ctx.statusDefs.get(status.id);
    if (!definition || !(isCleansableStatus(definition) || (transfer && definition.transferable)) ||
      definition.blocksRevive || definition.selfRestriction || definition.untilBattleEnd ||
      !ctx.state.units.some(unit => unit.id === status.sourceId && unit.side !== target.side)) return [];
    const priority = isOrdinarySchoolSeal(definition) || (transfer && definition.transferable && definition.isSeal) ? 0 :
      definition.category === StatusCategory.Debuff ? 1 : definition.category === StatusCategory.Dot ? 2 : -1;
    return priority < 0 ? [] : [{ status, priority }];
  });
  return entries.sort((a, b) => a.priority - b.priority || a.status.appliedRound - b.status.appliedRound ||
    a.status.id.localeCompare(b.status.id) || a.status.sourceId.localeCompare(b.status.sourceId)).map(entry => entry.status);
}

export function statusProvidesDefense(definition: StatusDef | undefined, status: StatusInstance): boolean {
  return (status.attrMods.magicDef ?? 0) > 0 || (status.attrMods.physicalDef ?? 0) > 0 ||
    status.damageTakenSpell < 1 || status.damageTakenPhysical < 1 ||
    !!definition?.modifiers?.some(modifier => modifier.damageTakenBonus !== undefined);
}

export function dispelCandidates(definitions: ReadonlyMap<string, StatusDef>, target: Unit,
  effect: Extract<SkillDef['effects'][number], { type: 'dispel' }>, units: readonly Unit[]): StatusInstance[] {
  return statusesOf(target).filter(status => {
    const def = definitions.get(status.id);
    if (effect.enemyAppliedOnly && !units.some(unit => unit.id === status.sourceId && unit.side !== target.side)) return false;
    if (def?.dispellable === false || (effect.schoolOnly && !def?.school)) return false;
    if (effect.requireCategories && (!def?.category || !effect.requireCategories.includes(def.category))) return false;
    if (effect.includeStatusFlags?.length && !effect.includeStatusFlags.some(flag => Boolean(def?.[flag]))) return false;
    if (effect.excludeStatusFlags?.some(flag => Boolean(def?.[flag]))) return false;
    return effect.statusIds?.includes(status.id) === true || effect.kinds?.includes(status.kind) === true ||
      (def?.dispelClass !== undefined && effect.dispelClasses?.includes(def.dispelClass) === true) ||
      (def?.category !== undefined && effect.categories?.includes(def.category) === true);
  });
}

function longestStatusFirst(a: StatusInstance, b: StatusInstance): number {
  return b.remainingRounds - a.remainingRounds || a.appliedRound - b.appliedRound;
}

export function selectDispelTargets(ctx: BattleContext, target: Unit,
  effect: Extract<SkillDef['effects'][number], { type: 'dispel' }>, env: ExprEnv): StatusInstance[] {
  const count = effect.maxCount === undefined ? Infinity : Math.max(0, Math.floor(evalExpr(effect.maxCount, env)));
  const candidates = dispelCandidates(ctx.statusDefs, target, effect, ctx.state.units);
  if (effect.order === 'newest') candidates.reverse().sort((a, b) => b.appliedRound - a.appliedRound);
  else if (effect.order === 'longest') candidates.sort(longestStatusFirst);
  else if (effect.order !== 'application') {
    const priority = effect.categoryPriority ?? [StatusCategory.Control, StatusCategory.Debuff, StatusCategory.Dot, StatusCategory.Buff];
    const rank = (status: StatusInstance) => {
      const category = ctx.statusDefs.get(status.id)?.category;
      return category === undefined ? priority.length : priority.indexOf(category);
    };
    candidates.sort((a, b) => rank(a) - rank(b) || a.appliedRound - b.appliedRound || a.id.localeCompare(b.id));
  }
  const deprioritized = effect.deprioritizeStatusIds;
  if (deprioritized) candidates.sort((a, b) => Number(deprioritized.includes(a.id)) - Number(deprioritized.includes(b.id)));
  if (effect.random) ctx.rng.shuffle(candidates);
  return candidates.slice(0, count);
}

export function ordinaryBuffsForDispel(definitions: ReadonlyMap<string, StatusDef>, target: Unit, selector: BuffDispelSelector): StatusInstance[] {
  const priority = (status: StatusInstance) => Number(!statusProvidesDefense(definitions.get(status.id), status));
  return statusesOf(target).filter(status => {
    const def = definitions.get(status.id);
    return def?.category === StatusCategory.Buff && def.dispellable !== false && !def.blocksRevive &&
      !def.untilBattleEnd && !def.selfRestriction && (!def.dispelClass || !selector.excludedClasses?.includes(def.dispelClass)) &&
      !selector.excludedPrefixes?.some(prefix => def.id.startsWith(prefix) || def.kind.startsWith(prefix)) &&
      (!selector.preserveLinkedBarriers || (!def.physicalGuard?.barrierId && !barriersOf(target).some(barrier =>
        barrier.linkedStatusId === status.id && barrier.sourceId === status.sourceId)));
  }).sort((a, b) => (selector.defensiveFirst ? priority(a) - priority(b) : 0) ||
    longestStatusFirst(a, b));
}

function statusSelectionEnv(ctx: BattleReadContext, source: Unit, target: Unit, skill: SkillDef): ExprEnv {
  return {
    ...envFor(source, skill.id, 1, target), state: ctx.state,
    targetPendingAction: ctx.pendingActionIds?.has(target.id) ?? true,
  };
}

function selfCleanseEffects(ctx: BattleReadContext, source: Unit, skill: SkillDef): StatusChangeEffect[] {
  return skill.effects.filter((effect): effect is StatusChangeEffect => effect.type === EffectType.ChangeStatuses && effect.operation === 'dispel' &&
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
    effects.some(effect => statusChangeCandidates(ctx, source, source, skill, effect).includes(blocking[0])));
}

export function chooseStatusChange(ctx: BattleReadContext, source: Unit, target: Unit, skill: SkillDef,
  effect: StatusChangeEffect): { statuses: StatusInstance[]; afterChanged?: StatusChangeEffect['afterChanged'] } {
  const env = statusSelectionEnv(ctx, source, target, skill);
  if (effect.targetCondition !== undefined && !evalExpr(effect.targetCondition, env)) return { statuses: [] };
  if (effect.operation === 'dispel' && effect.firstMatching) {
    for (const group of effect.firstMatching) {
      if (group.targetCondition !== undefined && !evalExpr(group.targetCondition, env)) continue;
      const selected = new Set<StatusInstance>();
      for (const selector of group.take) {
        const eligible = statusesOf(target).filter(status => {
          const def = ctx.statusDefs.get(status.id);
          if (!def || def.dispellable === false || selected.has(status)) return false;
          if ('category' in selector) return def.category === selector.category && !def.isSeal && !def.sealScope;
          if ('ordinarySeal' in selector) return isOrdinarySchoolSeal(def) && (!selector.sealScope || def.sealScope === selector.sealScope);
          return def.sealScope === selector.sealScope && !def.blocksRevive;
        });
        if ('category' in selector)
          eligible.sort(longestStatusFirst);
        if ('ordinarySeal' in selector) eligible.sort((a, b) => a.appliedRound - b.appliedRound);
        if (eligible[0]) selected.add(eligible[0]);
        if (selected.size >= effect.maxCount) break;
      }
      if (selected.size) return { statuses: [...selected], afterChanged: group.afterChanged ?? effect.afterChanged };
    }
    return { statuses: [] };
  }
  const matchesCategory = (status: StatusInstance) => {
    if (!effect.category && !effect.excludeSeals) return true;
    const definition = ctx.statusDefs.get(status.id);
    return (!effect.category || definition?.category === effect.category) && (!effect.excludeSeals || !definition?.isSeal);
  };
  if (effect.operation === 'dispel') return {
    statuses: enemyNegativeStatuses(ctx, target).filter(matchesCategory).slice(0, effect.maxCount), afterChanged: effect.afterChanged,
  };
  if (source === target) return { statuses: [] };
  const kinds = new Set<string>();
  const result: StatusInstance[] = [];
  for (const status of enemyNegativeStatuses(ctx, target, true)) {
    if (kinds.has(status.kind) || !matchesCategory(status) || !canTransferStatus(ctx, source, status)) continue;
    kinds.add(status.kind);
    result.push(status);
    if (result.length >= effect.maxCount) break;
  }
  return { statuses: result, afterChanged: effect.afterChanged };
}

export function statusChangeCandidates(ctx: BattleReadContext, source: Unit, target: Unit, skill: SkillDef,
  effect: StatusChangeEffect): StatusInstance[] {
  return chooseStatusChange(ctx, source, target, skill, effect).statuses;
}
