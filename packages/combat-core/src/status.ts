import { sealRestriction, selfRestriction } from './seal.js';
import { removeStatus } from './status-removal.js';
import { reportStatusResult, type StatusResolutionOptions } from './status-result.js';
export { removeStatus, breakStatusesOnDamage, clearCombatStatuses } from './status-removal.js';
/**
 * 状态机。kind 相同则后覆盖先（端游同类法术规则）；持续回合在 roundEnd 扣，
 * 施加当回合默认不扣，避免「休息 1 回合」当场被清掉。
 */
import { DEFAULT_DAMAGE_TAKEN } from "./constants.js"
import type { BattleContext } from "./context.js"
import {
  CommandPolicy,
  DamageKind,
  DamageOrigin,
  EventType,
  FailReason,
  failDetail,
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
import type { Attrs, Command, CommandQueryMode, ExprEnv, SkillDef, StatusApplyResult, StatusDef, StatusId, StatusInstance, Unit, UnitId } from './types.js';
import type { CommandPolicy as CommandPolicyType } from './enums.js';
import { effectiveAttrs, isStanding } from "./units.js"
import { combatModifiers } from "./modifiers.js"
import { applyDotDamage, applyMpDamage, applyHeal } from "./damage.js"

export function statusDef(ctx: BattleContext, id: StatusId): StatusDef | undefined {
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

export function actionSkipReason(ctx: BattleContext, unit: Unit, skill?: SkillDef): string | undefined {
  let reason: string | undefined
  for (const instance of unit.statuses) {
    const def = statusDef(ctx, instance.id)
    if (def?.sealScope === 'all' && !(skill?.selfCleanse && isCleansableStatus(def))) return 'seal-all'
    if (def?.selfRestriction === 'rest') reason = 'rest'
  }
  return reason
}

export function commandRestrictions(ctx: BattleContext, unit: Unit, type: Command['type'], skill?: SkillDef) {
  let seal: string | undefined;
  let independent: string | undefined;
  let preselect: string | undefined;
  for (const instance of unit.statuses) {
    const def = statusDef(ctx, instance.id);
    if (!def) continue;
    if (!(skill?.selfCleanse && isCleansableStatus(def))) seal ??= sealRestriction(def, type, skill);
    const reason = selfRestriction(def, type, skill);
    independent ??= reason;
    // A cost or rest that may be deferred must not hide a school/command prohibition.
    if (reason === 'command-restricted' || !preselect) preselect = reason;
  }
  return { current: seal ?? independent, preselect };
}

export function commandBlockReason(ctx: BattleContext, unit: Unit, command: Command, mode: CommandQueryMode = 'current'): string | undefined {
  const skill = command.type === 'skill' ? commandSkill(ctx.skills, unit, command.skillId) : undefined;
  return commandRestrictions(ctx, unit, command.type, skill)[mode];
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
  return unit.statuses.some((s) => statusDef(ctx, s.id)?.[key])
}

export function commandPolicyOf(ctx: BattleContext, unit: Unit): {
  policy: CommandPolicyType
  storedTargetId?: UnitId
} {
  for (const inst of unit.statuses) {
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
  options: { storedTargetId?: UnitId; env?: ExprEnv; resolution?: StatusResolutionOptions; refreshEqualPriority?: boolean } = {},
): StatusApplyResult {
  const def = statusDef(ctx, statusId)
  if (!def) {
    ctx.emit({ type: EventType.ActionFailed, unitId: sourceId, reason: failDetail(FailReason.UnknownStatus, statusId) })
    return reportStatusResult(ctx, unit, statusId, sourceId, 'rejected', { ...options.resolution, duration, reason: 'unknown-status' })
  }

  const source = options.env?.source ?? ctx.state.units.find(u => u.id === sourceId)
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
  const baseEnv: ExprEnv = options.env ?? {
    skillLevel: 0,
    targets: 1,
    source: source ?? unit,
    target: unit,
  }
  // 状态面板表达式按施放时有效属性快照；刷新同 kind 时排除旧层，避免自身滚雪球。
  const withoutSameKind = { ...unit, statuses: unit.statuses.filter((status) => status.kind !== def.kind || (def.sourceBound && status.sourceId !== sourceId)) }
  const snapshotTarget = { ...unit, attrs: effectiveAttrs(withoutSameKind) }
  const env: ExprEnv = {
    ...baseEnv,
    state: ctx.state,
    normalTargetIds: ctx.currentAction?.normalTargetIds,
    actionTargetIds: ctx.currentAction?.targetIds,
    target: baseEnv.target?.id === unit.id ? snapshotTarget : baseEnv.target,
    source: baseEnv.source.id === unit.id ? snapshotTarget : baseEnv.source,
  }
  const priority = def.priority === undefined ? undefined : evalExpr(def.priority, env)
  if (priority !== undefined) {
    const existing = unit.statuses.find(s => s.kind === def.kind && (!def.sourceBound || s.sourceId === sourceId))
    const previous = existing && statusDef(ctx, existing.id)
    const previousPriority = existing?.priority ?? (typeof previous?.priority === 'number' ? previous.priority : undefined)
    // The last round-start tick has already fired. Its remaining visual lifetime
    // must not prevent a new effect from being queued for the following round.
    const hasPendingTick = previous?.ticks !== StatusTick.RoundStart ||
      (existing?.remainingRounds ?? 0) > 1 || existing?.appliedRound === ctx.state.round
    const refreshEqual = options.refreshEqualPriority && existing?.appliedRound !== ctx.state.round &&
      existing?.remainingRounds === duration;
    if (existing && hasPendingTick && previousPriority !== undefined &&
      (previousPriority > priority || (previousPriority === priority &&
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
    const ward = unit.statuses.find(status => {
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

  const maxStacks = def.maxStacks && def.maxStacks > 1 ? def.maxStacks : 1
  const existing = maxStacks > 1 ? unit.statuses.find((s) => s.kind === def.kind && (!def.sourceBound || s.sourceId === sourceId)) : undefined
  if (existing) {
    const stacks = Math.min(maxStacks, existing.stacks + 1)
    existing.stacks = stacks
    existing.remainingRounds = duration
    existing.sourceId = sourceId
    existing.appliedRound = ctx.state.round
    existing.appliedSkillLevel = env.skillLevel
    existing.priority = priority
    existing.tickMpPower = tickMpPower
    if (def.healingPerRound !== undefined || def.onTick?.hpCap !== undefined || def.onTick?.mpCap !== undefined || def.onTick?.hpPower !== undefined || def.onTick?.mpPower !== undefined) existing.tickSkillLevel = env.skillLevel
    const healTaken = def.healTaken ?? DEFAULT_DAMAGE_TAKEN
    const healDealt = def.healDealt ?? DEFAULT_DAMAGE_TAKEN
    existing.healTaken = healTaken ** stacks
    existing.healDealt = healDealt ** stacks
    existing.damageTakenPhysical = (def.damageTakenPhysical ?? DEFAULT_DAMAGE_TAKEN) ** stacks
    existing.damageTakenSpell = (def.damageTakenSpell ?? DEFAULT_DAMAGE_TAKEN) ** stacks
    ctx.emit({ type: EventType.StatusApplied, unitId: unit.id, statusId: def.id, duration, ...(def.untilBattleEnd ? { untilBattleEnd: true as const } : {}), ...(def.sourceBound ? { sourceId } : {}) })
    return reportStatusResult(ctx, unit, statusId, sourceId, 'applied', { ...options.resolution, duration })
  }

  // 同类法术：以后一次的持续和效果为准（不可叠层时）。
  for (const inst of unit.statuses.filter((s) => s.kind === def.kind && (!def.sourceBound || s.sourceId === sourceId))) {
    removeStatus(ctx, unit, inst.id, StatusRemoveReason.Replaced, def.sourceBound ? sourceId : undefined)
  }
  unit.statuses.push({
    ...(priority === undefined ? {} : { priority }),
    ...(tickMpPower === undefined ? {} : { tickMpPower }),
    ...(def.snapshotModifiers ? { snapshotModifiers: def.modifiers?.map(m => Object.fromEntries(Object.entries(m).map(([key, value]) => [key, (typeof value === 'string' && key !== 'teamAura') || typeof value === 'number' ? evalExpr(value, { ...env, state: ctx.state }) : structuredClone(value)]))) } : {}),
    id: def.id,
    kind: def.kind,
    remainingRounds: duration,
    sourceId,
    appliedRound: ctx.state.round,
    speedMod: evalExpr(def.speedMod ?? 0, env),
    attrMods,
    storedTargetId: options.storedTargetId,
    appliedSkillLevel: env.skillLevel,
    ...(def.onExpire ? { transitionSkillLevel: env.skillLevel } : {}),
    ...(def.healingPerRound !== undefined || def.onTick?.hpCap !== undefined || def.onTick?.mpCap !== undefined || def.onTick?.hpPower !== undefined || def.onTick?.mpPower !== undefined ? { tickSkillLevel: env.skillLevel } : {}),
    damageTakenPhysical: def.damageTakenPhysical ?? DEFAULT_DAMAGE_TAKEN,
    damageTakenSpell: def.damageTakenSpell ?? DEFAULT_DAMAGE_TAKEN,
    healTaken: def.healTaken ?? DEFAULT_DAMAGE_TAKEN,
    healDealt: def.healDealt ?? DEFAULT_DAMAGE_TAKEN,
    stacks: 1,
  })
  // 达摩护体等改的是真实上限，expire 时要在 removeStatus 里扣回来。
  if (attrMods.maxHp) unit.attrs.maxHp += attrMods.maxHp
  ctx.emit({ type: EventType.StatusApplied, unitId: unit.id, statusId: def.id, duration, ...(def.untilBattleEnd ? { untilBattleEnd: true as const } : {}), ...(def.sourceBound ? { sourceId } : {}) })
  return reportStatusResult(ctx, unit, statusId, sourceId, 'applied', { ...options.resolution, duration })
}

/** 复制当前运行时快照；sourceId 仅改为本次施法者，不参与后续资格判断。 */
export function copyStatusInstance(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  instance: Unit["statuses"][number],
  durationAdd = 0,
): void {
  const def = statusDef(ctx, instance.id)
  if (!def || (def.selfRestriction && source.side !== target.side) || isStatusImmune(ctx, target, def)) {
    reportStatusResult(ctx, target, instance.id, source.id, def ? 'immune' : 'rejected', {
      skillId: ctx.currentAction?.skillId, duration: instance.remainingRounds,
    });
    return;
  }
  for (const current of [...target.statuses].filter((status) => status.kind === instance.kind && (!def.sourceBound || status.sourceId === source.id))) {
    removeStatus(ctx, target, current.id, StatusRemoveReason.Replaced, def.sourceBound ? source.id : undefined)
  }
  const copy = {
    ...structuredClone(instance),
    sourceId: source.id,
    appliedRound: ctx.state.round,
    remainingRounds: Math.max(1, Math.floor(instance.remainingRounds + durationAdd)),
  }
  target.statuses.push(copy)
  if (copy.attrMods.maxHp) target.attrs.maxHp += copy.attrMods.maxHp
  ctx.emit({ type: EventType.StatusApplied, unitId: target.id, statusId: copy.id, duration: copy.remainingRounds, ...(def.untilBattleEnd ? { untilBattleEnd: true as const } : {}), ...(def.sourceBound ? { sourceId: copy.sourceId } : {}) })
  reportStatusResult(ctx, target, copy.id, source.id, 'applied', {
    skillId: ctx.currentAction?.skillId, duration: copy.remainingRounds,
  });
}

export function tickStatuses(ctx: BattleContext): void {
  // 倒地单位也要走持续（锢魂必须在倒地期间仍占回合）。
  for (const unit of [...standingUnits(ctx.state), ...ctx.state.units.filter((u) => u.flags.downed || (u.flags.dead && u.flags.reviveAtRound !== undefined))]) {
    for (const inst of [...unit.statuses]) {
      const def = statusDef(ctx, inst.id)
      if (def?.upkeepMp && inst.appliedRound !== ctx.state.round && isStanding(unit)) {
        const caster = ctx.state.units.find(candidate => candidate.id === inst.sourceId)
        const cost = caster?.id === unit.id ? def.upkeepMp.self : def.upkeepMp.other
        if (!caster || !isStanding(caster) || caster.attrs.mp < cost) {
          removeStatus(ctx, unit, inst.id, StatusRemoveReason.Expired, inst.sourceId)
          continue
        }
        applyMpDamage(ctx, caster, caster, cost)
      }
      if (def?.ticks === StatusTick.RoundEnd && inst.advancedTickRound !== ctx.state.round)
        applyStatusTick(ctx, unit, inst, def)

      if (def?.ticks === StatusTick.RoundEnd && def.healingPerRound !== undefined && isStanding(unit)) {
        const source = ctx.state.units.find(candidate => candidate.id === inst.sourceId) ?? unit
        applyHeal(ctx, source, unit, evalExpr(def.healingPerRound, { state: ctx.state, source, target: unit, skillLevel: inst.tickSkillLevel ?? 0, targets: 1 }), false, false, false, DamageOrigin.Status)
      }

      // 当回合结束过期的状态保留到所有跳伤和回合末钩子结算完成。
      if (def?.expireSameRound) continue
      // Dot 当回合就跳并扣持续；普通状态当回合不扣。
      if (inst.appliedRound === ctx.state.round && (!def?.ticks || def.ticks === StatusTick.RoundStart)) continue
      if (def?.untilBattleEnd) continue
      tickStatusDuration(ctx, unit, inst, def)
    }
  }
}

/** Round-start ticks wait until the next round; their duration still expires at round end. */
export function tickRoundStartStatuses(ctx: BattleContext): void {
  for (const unit of standingUnits(ctx.state)) {
    for (const inst of [...unit.statuses]) {
      const def = statusDef(ctx, inst.id)
      if (def?.ticks === StatusTick.RoundStart && inst.appliedRound < ctx.state.round)
        applyStatusTick(ctx, unit, inst, def)
    }
  }
}

function applyStatusTick(ctx: BattleContext, unit: Unit, inst: StatusInstance, def: StatusDef): void {
  if (def.onTick?.type !== TickKind.Dot || !isStanding(unit)) return
  const source = ctx.state.units.find(candidate => candidate.id === inst.sourceId) ?? unit
  const env: ExprEnv = { state: ctx.state, source, target: unit, skillLevel: inst.tickSkillLevel ?? 0, targets: 1 }
  if (def.onTick.ratioOfMaxHp !== undefined) {
    const amount = Math.max(1, Math.floor(Math.min(unit.attrs.maxHp * def.onTick.ratioOfMaxHp,
      def.onTick.hpCap === undefined ? Infinity : evalExpr(def.onTick.hpCap, env))))
    const hooked = ctx.hooks.emit(HookName.OnDotCalc, { source, target: unit, damage: amount, kind: DamageKind.Fixed, origin: DamageOrigin.Status, dotStatusId: def.id })
    applyDotDamage(ctx, source, unit, Math.max(0, Math.floor(hooked.damage ?? amount)), def.onTick.affectsBarriers ?? false)
  }
  if (def.onTick.hpPower !== undefined) {
    const amount = Math.max(0, Math.floor(evalExpr(def.onTick.hpPower, env)))
    const hooked = ctx.hooks.emit(HookName.OnDotCalc, { source, target: unit, damage: amount, kind: DamageKind.Fixed, origin: DamageOrigin.Status, dotStatusId: def.id })
    applyDotDamage(ctx, source, unit, Math.max(0, Math.floor(hooked.damage ?? amount)), def.onTick.affectsBarriers ?? false)
  }
  if (def.onTick.ratioOfMaxMp) applyMpDamage(ctx, source, unit, Math.floor(Math.min(unit.attrs.maxMp * def.onTick.ratioOfMaxMp,
    def.onTick.mpCap === undefined ? Infinity : evalExpr(def.onTick.mpCap, env))))
  if (def.onTick.mpPower !== undefined)
    applyMpDamage(ctx, source, unit, inst.tickMpPower ?? evalExpr(def.onTick.mpPower, env))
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

export function expireRoundEndStatuses(ctx: BattleContext): void {
  for (const unit of ctx.state.units) {
    for (const inst of [...unit.statuses]) {
      const def = statusDef(ctx, inst.id)
      if (def?.expireSameRound && !def.untilBattleEnd) tickStatusDuration(ctx, unit, inst, def)
    }
  }
}

function tickStatusDuration(ctx: BattleContext, unit: Unit, inst: StatusInstance, def: StatusDef | undefined): void {
  // A preceding tick may have killed the unit and removed its statuses.
  if (!unit.statuses.includes(inst)) return
  const next = inst.remainingRounds - 1
  if (next > 0) { inst.remainingRounds = next; return }
  removeStatus(ctx, unit, inst.id, StatusRemoveReason.Expired, def?.sourceBound ? inst.sourceId : undefined)
  if (def?.onExpire && !unit.flags.downed && !unit.flags.dead) {
    const source = ctx.state.units.find(candidate => candidate.id === inst.sourceId) ?? unit
    applyStatus(ctx, unit, def.onExpire.statusId, def.onExpire.duration, inst.sourceId, {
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

export function isStatusImmune(ctx: BattleContext, unit: Unit, def: StatusDef, source?: Unit): boolean {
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
export function canTransferStatus(ctx: BattleContext, to: Unit, inst: StatusInstance): boolean {
  const def = statusDef(ctx, inst.id);
  return Boolean(def && isStanding(to) && (isCleansableStatus(def) || def.transferable) &&
    !def.blocksRevive && !def.selfRestriction && !def.untilBattleEnd && !def.sourceBound && !def.upkeepMp &&
    !def.physicalGuard?.barrierId && !inst.attrMods.maxHp && !inst.storedTargetId &&
    !to.statuses.some(status => status.id === inst.id || status.kind === inst.kind) &&
    !isStatusImmune(ctx, to, def) &&
    !(def.isSeal && to.statuses.some(status => statusDef(ctx, status.id)?.immuneToSeal)));
}

export function transferStatuses(ctx: BattleContext, from: Unit, to: Unit, instances: readonly StatusInstance[]): void {
  if (from === to || !instances.length ||
    !instances.every(inst => from.statuses.includes(inst) && canTransferStatus(ctx, to, inst)) ||
    new Set(instances.map(inst => inst.kind)).size !== instances.length) return;
  const moved = new Set(instances);
  from.statuses = from.statuses.filter(inst => !moved.has(inst));
  to.statuses.push(...instances);
  for (const inst of instances) {
    ctx.emit({ type: EventType.StatusRemoved, unitId: from.id, statusId: inst.id, reason: 'transferred' });
    ctx.emit({ type: EventType.StatusApplied, unitId: to.id, statusId: inst.id, duration: inst.remainingRounds });
  }
}
