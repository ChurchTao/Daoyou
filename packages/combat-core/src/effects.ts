/**
 * 效果原语派发。新增效果 = 注册一个 handler，不要在 applyEffect 里继续堆 if。
 */
import { combatModifiers, modifierValue, sealHitTakenFactor } from './modifiers.js';
import { DEFAULT_HITS } from "./constants.js"
import type { BattleContext } from "./context.js"
import { applyBarrier } from "./barriers.js"
import { applyDamage, applyHeal, applyHpRestore, applyMpDamage, applyRevive, applyReviveWithOwnedPetHpCost, applyWound, changeWound, resolveStrike } from "./damage.js"
import { DamageKind, DamageOrigin, EffectType, EventType, FailReason, FormulaFamily, StatusCategory, StatusHit, StatusRemoveReason } from "./enums.js"
import { evalExpr } from "./expr.js"
import { atLeast, floorAtLeast } from "./math.js"
import { applyStatus, copyStatusInstance, envFor, isStatusImmune } from './status.js';
import { interceptHostileAction } from './action-guard.js';
import { reportStatusResult } from './status-result.js';
import { removeStatus } from './status-removal.js';
import { resolveSkillTargets } from "./targeting.js"
import type { ExprEnv, SkillDef, SkillEffect, StatusApplyResult, Unit } from "./types.js"
import { effectiveAttrs, healTakenFactor, isStanding, resourceOf } from "./units.js"
import { matchesWhen, targetStatusStacks } from "./when.js"

type EffectHandler<T extends SkillEffect = SkillEffect> = (
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: T,
  targets: Unit[],
  env: ExprEnv,
) => void

const handlers: { [K in SkillEffect["type"]]?: EffectHandler<Extract<SkillEffect, { type: K }>> } = {
  [EffectType.Rule]: (ctx, source, skill, effect, targets) => {
    ctx.rules.applyRuleEffect?.(ctx, effect.rule, source, skill, targets);
  },
  [EffectType.InvokeSkill]: (ctx, source, _skill, effect, targets) => {
    ctx.invokeSkill?.(source, effect.skillId, targets);
  },
  [EffectType.InvokeAttackSkills]: (ctx, source, skill, _effect, targets) => {
    ctx.invokeAttackSkills(source, skill, targets)
  },
  [EffectType.Repeat]: (ctx, source, skill, effect, targets, env) => {
    const count = effect.min + Math.floor(ctx.rng.next() * (effect.max - effect.min + 1))
    for (let i = 0; i < count && isStanding(source) && !ctx.state.result; i++) {
      applyBranchEffects(ctx, source, skill, effect.effects, targets, env, true)
    }
  },
  [EffectType.ModifyFact]: (ctx, source, _skill, effect, _targets, env) => {
    (source.combatFacts ??= {})[effect.key] = evalExpr(effect.value, { ...env, state: ctx.state })
  },
  [EffectType.ModifyStatusDuration]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) {
      const statuses = target.statuses.filter(status => {
        const def = ctx.statusDefs.get(status.id)
        return (!effect.ownedOnly || status.sourceId === source.id) &&
          (effect.kinds?.includes(status.kind) || (def?.dispellable !== false && def?.category && effect.categories?.includes(def.category)))
      })
      if (effect.random) for (let i = statuses.length - 1; i > 0; i--) {
        const j = Math.floor(ctx.rng.next() * (i + 1));
        [statuses[i], statuses[j]] = [statuses[j], statuses[i]]
      }
      for (const status of statuses.slice(0, effect.maxCount)) {
        status.remainingRounds = Math.min(effect.maxRemaining ?? Infinity,
          status.remainingRounds + Math.floor(evalExpr(effect.amount, { ...env, target, state: ctx.state })))
        if (status.remainingRounds <= 0) removeStatus(ctx, target, status.id, StatusRemoveReason.Consumed, status.sourceId)
      }
    }
  },
  [EffectType.ModifyCooldown]: (ctx, source, _skill, effect, _targets, env) => {
    const ready = source.cooldowns?.[effect.skillId]
    if (ready !== undefined && ready > ctx.state.round) source.cooldowns![effect.skillId] = Math.max(ctx.state.round, ready + Math.floor(evalExpr(effect.amount, { ...env, state: ctx.state })))
  },
  [EffectType.LoseHp]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) applyDamage(ctx, source, target, Math.max(0, Math.floor(evalExpr(effect.power, { ...env, target }))), DamageKind.Fixed, true, DamageOrigin.Status)
  },
  [EffectType.RandomBranch]: handleRandomBranch,
  [EffectType.SurviveFatal]: (ctx, source, skill, _effect, targets) => {
    for (const target of targets) {
      if (target.attrs.hp !== 0 || target.flags.dead || target.flags.downed) continue;
      target.attrs.hp = 1;
      ctx.emit({ type: EventType.MechanicTriggered, mechanicId: skill.id, name: skill.name,
        sourceId: source.id, targetId: target.id });
    }
  },
  [EffectType.SkipNextAction]: (_ctx, source) => {
    source.flags.skipNextAction = true
  },
  [EffectType.ApplyStatus]: handleApplyStatus,
  [EffectType.RemoveStatus]: handleRemoveStatus,
  [EffectType.CopyStatus]: handleCopyStatus,
  [EffectType.EmitMechanic]: (ctx, source, _skill, effect, targets) => {
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: effect.mechanicId, name: effect.name, sourceId: source.id, targetId: targets[0]?.id })
  },
  [EffectType.Dispel]: handleDispel,
  [EffectType.Heal]: (ctx, source, _skill, effect, targets, env) => {
    for (const t of effect.self ? [source] : targets) {
      const valid = applyHeal(ctx, source, t, evalExpr(effect.power, { ...env, target: t }), effect.healMaxHp, effect.fixedBase, effect.includeHealPower)
      const action = ctx.currentAction
      if (valid && action?.sourceId === source.id && ctx.suppressHooks === 0 && !ctx.invokingAttackSkills) {
        const healed = action.healedTargetIds ??= []
        if (!healed.includes(t.id)) healed.push(t.id)
      }
    }
  },
  [EffectType.RestoreHp]: handleRestoreHp,
  [EffectType.RestoreMp]: handleRestoreMp,
  [EffectType.Revive]: handleRevive,
  [EffectType.DamageMp]: (ctx, source, _skill, effect, targets, env) => {
    const power = evalExpr(effect.power, env)
    for (const t of targets) applyMpDamage(ctx, source, t, power)
  },
  [EffectType.Wound]: (ctx, source, _skill, effect, targets, env) => {
    const power = evalExpr(effect.power, env)
    for (const t of targets) applyWound(ctx, source, t, power)
  },
  [EffectType.RemoveWound]: (ctx, source, _skill, effect, targets, env) => {
    for (const t of targets) {
      const base = Math.max(0, evalExpr(effect.power, { ...env, target: t }))
      const hooked = ctx.hooks.emit("onWoundCalc", { source, target: t, wound: base, skillId: ctx.currentAction?.skillId })
      changeWound(ctx, source, t, -Math.max(0, Math.floor(hooked.wound ?? base)))
    }
  },
  [EffectType.ApplyBarrier]: (ctx, source, skill, effect, targets, env) => {
    for (const target of targets) {
      const modifiers = combatModifiers(ctx, source, { skill, skillId: skill.id, target });
      const durationAdd = modifiers.reduce((sum, modifier) => sum +
        (modifier.statusDurationAdd?.statusId === effect.breakStatus?.id
          ? evalExpr(modifier.statusDurationAdd?.amount, { ...env, target }) : 0), 0);
      applyBarrier(ctx, source, target, {
        id: effect.id,
        kind: effect.kind,
        name: effect.name,
        amount: ctx.hooks.emit("onBarrierCalc", {
          origin: ctx.suppressHooks > 0 ? DamageOrigin.HookDerived : DamageOrigin.ActionDirect,
          source,
          target,
          barrier: evalExpr(effect.power, { ...env, target }) + modifierValue(modifiers, 'barrierPowerAdd', source, target, skill, ctx),
          skillId: ctx.currentAction?.skillId,
        }).barrier ?? 0,
        duration: evalExpr(effect.duration, { ...env, target }),
        untilBattleEnd: effect.untilBattleEnd,
        stack: effect.stack,
        maxAmount: effect.maxPower === undefined ? undefined : evalExpr(effect.maxPower, { ...env, target }),
        decayPerRound: effect.decayPerRound,
        expireSameRound: effect.expireSameRound,
        breakStatus: effect.breakStatus && { ...effect.breakStatus, duration: effect.breakStatus.duration + durationAdd, skillLevel: env.skillLevel },
      })
    }
  },
  [EffectType.PhysicalHit]: handleHit,
  [EffectType.SpellHit]: handleHit,
  [EffectType.FixedHit]: handleHit,
  [EffectType.ModifyStrike]: () => undefined,
  [EffectType.ModifyDefenseIgnore]: () => undefined,
  [EffectType.ModifyHeal]: () => undefined,
  [EffectType.ModifyBarrier]: () => undefined,
  [EffectType.ModifyWound]: () => undefined,
  [EffectType.SetCrit]: () => undefined,
  [EffectType.ModifyResource]: handleModifyResource,
  [EffectType.ModifyChance]: () => undefined,
  [EffectType.ClearSkipNextAction]: (_ctx, source) => {
    source.flags.skipNextAction = false
  },
}

function handleRandomBranch(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RandomBranch }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  const chance = Math.min(1, Math.max(0, evalExpr(effect.chance, env)))
  const success = ctx.rng.chance(chance)
  ctx.emit({
    type: EventType.ChanceResolved,
    branchId: effect.branchId,
    sourceId: source.id,
    targetId: targets[0]?.id,
    chance,
    success,
  })
  const branch = success ? effect.successEffects : effect.failureEffects
  applyBranchEffects(ctx, source, skill, branch, targets, env)
}

function applyBranchEffects(ctx: BattleContext, source: Unit, skill: SkillDef, branch: SkillEffect[], targets: Unit[], env: ExprEnv, stopOnDeath = false): void {
  for (const child of branch) {
    if (stopOnDeath && (!isStanding(source) || ctx.state.result)) break;
    const resolved = child.targeting
      ? resolveSkillTargets(ctx, source, { ...skill, targeting: child.targeting }, targets.map((target) => target.id))
      : targets
    const matched = child.when
      ? resolved.filter((target) => matchesWhen(ctx, child.when, { source, target, skill, skillId: skill.id }))
      : resolved
    if (resolved.length > 0 && matched.length === 0) continue
    const childEnv = {
      ...env,
      target: matched[0] ?? env.target,
      targetStatusStacks: targetStatusStacks(ctx, child.when, matched[0] ?? env.target),
    }
    applyEffect(ctx, source, skill, child, matched, childEnv)
  }
}

function handleRestoreHp(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RestoreHp }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  let power = atLeast(0, Math.floor(evalExpr(effect.power, env)))
  const action = ctx.currentAction
  const gainKey = `${source.id}:${skill.id}`
  if (effect.maxGainPerAction !== undefined && action) {
    const cap = atLeast(0, Math.floor(evalExpr(effect.maxGainPerAction, env)))
    power = Math.min(power, Math.max(0, cap - (action.hpRestoreGains[gainKey] ?? 0)))
  }
  let totalRestored = 0;
  for (const target of targets) {
    const roundKey = `hpRestoreRound:${ctx.state.round}:${source.id}:${skill.id}:${target.id}`
    const roundCap = effect.maxGainPerRound === undefined ? undefined
      : atLeast(0, Math.floor(evalExpr(effect.maxGainPerRound, { ...env, target })))
    const targetPower = roundCap === undefined ? power
      : Math.min(power, Math.max(0, roundCap - (source.combatFacts?.[roundKey] ?? 0)))
    const restored = applyHpRestore(ctx, source, target, targetPower, {
      revive: effect.revive,
      allowFatal: effect.allowFatal,
      clearStatuses: effect.clearStatuses,
    })
    totalRestored += restored;
    if (roundCap !== undefined && restored > 0)
      (source.combatFacts ??= {})[roundKey] = (source.combatFacts?.[roundKey] ?? 0) + restored
    if (action && restored > 0) {
      action.hpRestoreGains[gainKey] = (action.hpRestoreGains[gainKey] ?? 0) + restored
    }
  }
  if (effect.gainCounter && totalRestored > 0) {
    const facts = source.combatFacts ??= {};
    facts[effect.gainCounter] = (facts[effect.gainCounter] ?? 0) + 1;
  }
}

export function applyEffect(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: SkillEffect,
  targets: Unit[],
  env: ExprEnv,
): void {
  // 休息、给自己上状态、驱散可以没有敌方目标。
  env = { ...env, state: ctx.state, skills: ctx.skills, statusDefs: ctx.statusDefs, actionTargetIds: ctx.currentAction?.targetIds, allyPetSkillUnused: ctx.currentAction?.sourceId === source.id ? ctx.currentAction.allyPetSkillUnused : false, normalTargetIds: ctx.currentAction?.normalTargetIds, killedTargetIds: ctx.currentAction?.killedTargetIds }
  const hostile = effect.type === EffectType.DamageMp || effect.type === EffectType.Wound ||
    effect.type === EffectType.Dispel || (effect.type === EffectType.RemoveStatus && !effect.ownedOnly);
  if (hostile && targets.length) {
    targets = targets.filter(target => !interceptHostileAction(ctx, source, target, skill.id));
    if (!targets.length) return;
  }
  if (
    effect.type !== EffectType.Rule &&
    effect.type !== EffectType.SkipNextAction &&
    effect.type !== EffectType.RandomBranch &&
    effect.type !== EffectType.Repeat &&
    effect.type !== EffectType.InvokeAttackSkills &&
    effect.type !== EffectType.ApplyStatus &&
    effect.type !== EffectType.RemoveStatus &&
    effect.type !== EffectType.CopyStatus &&
    effect.type !== EffectType.EmitMechanic &&
    effect.type !== EffectType.Dispel &&
    effect.type !== EffectType.ModifyStrike &&
    effect.type !== EffectType.ModifyDefenseIgnore &&
    effect.type !== EffectType.ModifyHeal &&
    effect.type !== EffectType.SetCrit &&
    effect.type !== EffectType.ModifyResource &&
    effect.type !== EffectType.ModifyFact &&
    effect.type !== EffectType.ModifyChance &&
    effect.type !== EffectType.ClearSkipNextAction
  ) {
    if (targets.length === 0) {
      ctx.emit({ type: EventType.ActionFailed, unitId: source.id, reason: FailReason.NoTarget })
      return
    }
  }
  const handler = handlers[effect.type] as EffectHandler
  handler(ctx, source, skill, effect, targets, env)
}

function matchingStatuses(unit: Unit, spec: { statusIds?: string[]; kinds?: string[] }): Unit["statuses"] {
  return unit.statuses
    .filter((status) => spec.statusIds?.includes(status.id) || spec.kinds?.includes(status.kind))
    .sort((a, b) => a.appliedRound - b.appliedRound || a.id.localeCompare(b.id))
}

function handleRemoveStatus(
  ctx: BattleContext,
  source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RemoveStatus }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const target of targets) {
    const max = effect.maxCount === undefined ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(evalExpr(effect.maxCount, { ...env, target })))
    for (const status of matchingStatuses(target, effect).filter(s => !effect.ownedOnly || s.sourceId === source.id).slice(0, max)) {
      removeStatus(ctx, target, status.id, StatusRemoveReason.Consumed, status.sourceId, source)
    }
  }
}

function handleCopyStatus(
  ctx: BattleContext,
  source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.CopyStatus }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  const primaryId = ctx.currentAction?.primaryTargetId
  const primary = primaryId ? ctx.state.units.find((unit) => unit.id === primaryId) : undefined
  if (!primary) return
  const max = effect.maxCount === undefined ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(evalExpr(effect.maxCount, env)))
  const statuses = matchingStatuses(primary, effect).slice(0, max)
  const durationAdd = Math.floor(evalExpr(effect.durationAdd ?? 0, env))
  for (const target of targets) {
    if (target.id === primary.id) continue
    for (const status of statuses) copyStatusInstance(ctx, source, target, status, durationAdd)
  }
}

function handleModifyResource(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.ModifyResource }>,
  _targets: Unit[],
  env: ExprEnv,
): void {
  const recipient = effect.affectTarget ? _targets[0] : source
  if (!recipient) return
  const resource = resourceOf(recipient, effect.resourceId)
  if (!resource) return
  const before = resource.current
  const bonuses = effect.mode !== 'set' && recipient.id === source.id
    ? combatModifiers(ctx, source, { skill, skillId: skill.id, target: env.target })
      .filter(modifier => modifier.resourceGain?.resourceId === resource.id)
    : []
  let value = Math.floor(evalExpr(effect.amount, env) + bonuses.reduce((sum, modifier) =>
    sum + evalExpr(modifier.resourceGain?.amount, env), 0))
  const action = ctx.currentAction
  const gainKey = `${recipient.id}:${resource.id}`
  if (effect.mode !== "set" && value > 0 && effect.maxGainPerAction !== undefined && action) {
    const cap = Math.max(0, Math.floor(evalExpr(effect.maxGainPerAction, env)))
    value = Math.min(value, Math.max(0, cap - (action.resourceGains[gainKey] ?? 0)))
  }
  const next = effect.mode === "set" ? value : before + value
  resource.current = Math.min(resource.max ?? Number.MAX_SAFE_INTEGER, Math.max(0, next))
  if (resource.current === before) return
  if (effect.mode !== "set" && resource.current > before && action) {
    action.resourceGains[gainKey] = (action.resourceGains[gainKey] ?? 0) + resource.current - before
  }
  ctx.emit({
    type: EventType.ResourceChanged,
    sourceId: source.id,
    unitId: recipient.id,
    resourceId: resource.id,
    before,
    after: resource.current,
  })
}

function handleApplyStatus(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.ApplyStatus }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const target of effect.self ? [source] : targets)
    resolveStatusEffect(ctx, source, target, skill, effect, env)
}

/** Resolve one targeted status through the ordinary guard, hit and immunity pipeline. */
export function resolveStatusEffect(
  ctx: BattleContext,
  source: Unit,
  t: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.ApplyStatus }>,
  env: ExprEnv,
  { forceSeal = false, checkImmunityBeforeRoll = false, origin = DamageOrigin.ActionDirect }: {
    forceSeal?: boolean;
    checkImmunityBeforeRoll?: boolean;
    origin?: import('./enums.js').DamageOrigin;
  } = {},
): StatusApplyResult {
  const duration = floorAtLeast(1, evalExpr(effect.duration, env))
  const resolution = { skillId: skill.id, hit: effect.hit ?? StatusHit.Always, duration };
  if ((t.flags.downed || t.flags.dead) && !(effect.allowDowned || (effect.targeting?.includeDowned ?? skill.targeting.includeDowned))) {
    return reportStatusResult(ctx, t, effect.statusId, source.id, 'rejected', { ...resolution, reason: 'invalid-target' });
  }
  const modifiers = combatModifiers(ctx, source, { target: t, skill, skillId: skill.id })
  const durationAdd = modifiers.reduce((sum, m) => sum + (m.statusDurationAdd?.statusId === effect.statusId ? evalExpr(m.statusDurationAdd.amount, { ...env, target: t, state: ctx.state }) : 0), 0)
  resolution.duration = Math.max(1, Math.floor(duration + durationAdd));
  const def = ctx.statusDefs.get(effect.statusId)
  if (def && def.category !== StatusCategory.Buff && interceptHostileAction(ctx, source, t, skill.id, origin, undefined,
      Boolean(def.isSeal || effect.hit === StatusHit.Seal))) {
    return reportStatusResult(ctx, t, effect.statusId, source.id, 'intercepted', resolution);
  }
  const actionSkill = ctx.currentAction?.sourceId === source.id ? (source.skillOverrides[ctx.currentAction.skillId] ?? ctx.skills.get(ctx.currentAction.skillId)) : undefined
  // Resist hostile negative spell statuses, never damage or self-imposed costs/rest.
  if (source.side !== t.side && def?.category && def.category !== StatusCategory.Buff &&
      ((actionSkill ?? skill).tags.includes('spell') || (actionSkill ?? skill).tags.includes('seal')) &&
      !modifiers.some(modifier => modifier.bypassNegativeSpellResistance)) {
    const resistance = Math.min(0.25, t.passives.reduce((sum, id) => sum + ((t.skillOverrides[id] ?? ctx.skills.get(id))?.innate?.negativeSpellResistance ?? 0), 0))
    if (resistance > 0 && ctx.rng.chance(resistance)) {
      ctx.emit({ type: EventType.Miss, sourceId: source.id, targetId: t.id, kind: StatusHit.Seal })
      return reportStatusResult(ctx, t, effect.statusId, source.id, 'immune', { ...resolution, reason: 'negative-spell-resistance' });
    }
  }
  const hit = effect.hit ?? StatusHit.Always
  let chance: number | undefined;
  if (hit === StatusHit.Seal) {
    const targetModifiers = combatModifiers(ctx, t, { target: source, skill, skillId: skill.id })
    const additiveChance = modifierValue(modifiers, 'sealChanceAdd', source, t, skill, ctx) - modifierValue(targetModifiers, 'sealResistanceAdd', t, source, skill, ctx)
    const ceiling = Math.min(1, Math.max(0, (skill.sealChanceCeil ?? ctx.rules.formulas.sealChanceCeil ?? 1) + modifierValue(modifiers, 'sealChanceCeilAdd', source, t, skill, ctx) + modifierValue(targetModifiers, 'sealChanceCeilTakenAdd', t, source, skill, ctx)));
    const sourceAttrs = effectiveAttrs(source);
    sourceAttrs.sealHit += modifierValue(modifiers, 'sealHitAdd', source, t, skill, ctx);
    const baseChance = ctx.rules.formulas.sealHitChance({ ...source, attrs: sourceAttrs }, { ...t, attrs: effectiveAttrs(t) }, env.skillLevel, skill.sealBase, additiveChance, ceiling)
    const sourceFactor = modifiers.reduce((factor, m) => factor * evalExpr(m.sealChanceFactor ?? 1, env), 1)
    const targetFactor = sealHitTakenFactor(ctx, t, modifiers.flatMap(m => m.ignoreSealStatusKinds ?? []))
    chance = Math.min(ceiling, Math.max(0, baseChance * sourceFactor * targetFactor)) * Math.min(1, Math.max(0, evalExpr(effect.chanceFactor ?? 1, { ...env, target: t })));
    const forced = forceSeal || modifiers.some(modifier => modifier.sealAlwaysHit);
    if (forced) chance = 1;
    const immune = t.statuses.some(status => ctx.statusDefs.get(status.id)?.immuneToSeal) ||
      Boolean(def && checkImmunityBeforeRoll && isStatusImmune(ctx, t, def, source));
    if (immune || (!forced && !ctx.rng.chance(chance))) {
      ctx.emit({ type: EventType.Miss, sourceId: source.id, targetId: t.id, kind: StatusHit.Seal })
      return reportStatusResult(ctx, t, effect.statusId, source.id, immune ? 'immune' : 'miss', { ...resolution, chance });
    }
  }
  return applyStatus(ctx, t, effect.statusId, Math.max(1, Math.floor(duration + durationAdd)), source.id, {
    storedTargetId: effect.storeTarget ? (t.id === source.id ? env.target?.id : t.id) : undefined,
    env: { ...env, target: t },
    resolution: { ...resolution, chance },
  })
}

function handleDispel(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.Dispel }>,
  targets: Unit[],
): void {
  const dest = targets.length ? targets : [source]
  for (const t of dest) {
    const priority = effect.categoryPriority ?? [StatusCategory.Control, StatusCategory.Debuff, StatusCategory.Dot, StatusCategory.Buff]
    const maxCount = effect.maxCount === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.floor(evalExpr(effect.maxCount, { skillLevel: 0, targets: 1, source, target: t })))
    const candidates = t.statuses
      .filter((status) => {
        const def = ctx.statusDefs.get(status.id)
        if (effect.enemyAppliedOnly && !ctx.state.units.some(unit => unit.id === status.sourceId && unit.side !== t.side)) return false
        if (def?.dispellable === false) return false
        if (effect.requireCategories && (!def?.category || !effect.requireCategories.includes(def.category))) return false
        if (effect.schoolOnly && !def?.school) return false
        if (effect.includeStatusFlags?.length && !effect.includeStatusFlags.some((flag) => Boolean(def?.[flag]))) return false
        if (effect.excludeStatusFlags?.some((flag) => Boolean(def?.[flag]))) return false
        return effect.statusIds?.includes(status.id) === true ||
          effect.kinds?.includes(status.kind) === true ||
          (def?.dispelClass !== undefined && effect.dispelClasses?.includes(def.dispelClass) === true) ||
          (def?.category !== undefined && effect.categories?.includes(def.category) === true)
      })
      .sort((a, b) => {
        const aCategory = ctx.statusDefs.get(a.id)?.category
        const bCategory = ctx.statusDefs.get(b.id)?.category
        const aPriority = aCategory === undefined ? priority.length : priority.indexOf(aCategory)
        const bPriority = bCategory === undefined ? priority.length : priority.indexOf(bCategory)
        return aPriority - bPriority || a.appliedRound - b.appliedRound || a.id.localeCompare(b.id)
      })

    if (effect.random) {
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(ctx.rng.next() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
    }
    for (const status of candidates.slice(0, maxCount)) {
      const cls = ctx.statusDefs.get(status.id)?.dispelClass;
      const chance = (cls ? effect.chanceByClass?.[cls] : undefined) ?? effect.chance;
      if (chance !== undefined) {
        const success = ctx.rng.chance(chance);
        ctx.emit({ type: EventType.ChanceResolved, branchId: `${skill.id}.dispel.${status.id}`, sourceId: source.id, targetId: t.id, chance, success });
        if (!success) continue;
      }
      removeStatus(ctx, t, status.id, StatusRemoveReason.Dispel, status.sourceId, source)
      if (effect.preventReapplyThisRound || effect.immunityRounds) (t.flags.statusImmunityThroughRound ??= {})[status.kind] = ctx.state.round + (effect.immunityRounds ?? 0)
    }
  }
}

function handleRestoreMp(
  ctx: BattleContext,
  _source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RestoreMp }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const t of targets) {
    const power = atLeast(0, Math.floor(evalExpr(effect.power, { ...env, target: t })))
    const next = Math.min(t.attrs.maxMp, t.attrs.mp + power)
    const gained = next - t.attrs.mp
    t.attrs.mp = next
    if (gained > 0) {
      ctx.emit({ type: EventType.MpRestore, unitId: t.id, amount: gained, mpAfter: t.attrs.mp })
    }
  }
}

function handleRevive(
  ctx: BattleContext,
  source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.Revive }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const t of targets) {
    const hp =
      effect.hpRatio !== undefined
        ? t.attrs.maxHp * evalExpr(effect.hpRatio, { ...env, target: t })
        : evalExpr(effect.hp, { ...env, target: t })
    const restore = effect.respectHealTaken ? Math.floor(hp) * healTakenFactor(t) : hp
    if (effect.ownedPetHpCostRatio !== undefined)
      applyReviveWithOwnedPetHpCost(ctx, source, t, restore, evalExpr(effect.ownedPetHpCostRatio, { ...env, target: t }))
    else applyRevive(ctx, source, t, restore)
  }
}

function handleHit(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.PhysicalHit | typeof EffectType.SpellHit | typeof EffectType.FixedHit }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  const hitModifiers = combatModifiers(ctx, source, { skill, skillId: skill.id });
  const physical = effect.type === EffectType.PhysicalHit ? effect : undefined
  const spell = effect.type === EffectType.SpellHit ? effect : undefined
  const attackFactors = physical && (hitModifiers.find(mod => mod.physicalAttackFactors)?.physicalAttackFactors ?? physical.attackFactors)
  const countEnv = { ...env, state: ctx.state }
  const hits = attackFactors?.length ?? floorAtLeast(1, evalExpr(effect.hits ?? DEFAULT_HITS, countEnv) + (effect.type === EffectType.PhysicalHit ? modifierValue(hitModifiers, 'physicalHitsAdd', source, targets[0], skill) : 0))
  const coeffSpec = effect.coeff
  const coeffs: number[] = Array.isArray(coeffSpec)
    ? coeffSpec
    : Array.from({ length: hits }, () => coeffSpec ?? 1)
  const formula = effect.formula ?? skill.formula
  const trueDamage = effect.type === EffectType.FixedHit ? true : effect.trueDamage
  const fixed = effect.type === EffectType.FixedHit || trueDamage === true || formula === FormulaFamily.Fixed || formula === FormulaFamily.Judge
  const kind = fixed
    ? DamageKind.Fixed
    : effect.type === EffectType.PhysicalHit
      ? DamageKind.Physical
      : DamageKind.Spell
  for (const [targetIndex, t] of targets.entries()) {
    if (effect.when?.targetSlot === "primary" && ctx.currentAction?.primaryTargetId !== t.id) continue
    const secondaryBonus = targetIndex > 0 ? modifierValue(hitModifiers, 'secondaryResultFactorAdd', source, t, skill, ctx) : 0
    const targetFactor = Math.min(1, (physical?.targetResultFactors?.[targetIndex] ?? 1) + secondaryBonus)
    const makeStrike = (i: number) => ({
        percentageDamage: effect.type === EffectType.FixedHit ? effect.percentageDamage : undefined,
        source,
        target: t,
        kind,
        coeff: coeffs[i] ?? coeffs[coeffs.length - 1] ?? 1,
        resultFactor: (effect.resultFactors?.[i] ?? 1) * (physical?.resultFactor ?? (spell?.resultFactor === undefined ? 1 : evalExpr(spell.resultFactor, { ...env, target: t }))) * targetFactor,
        finalDamageAdd: evalExpr(physical?.finalDamageAdd, { ...env, target: t }),
        resultAddBeforeMitigation: evalExpr(spell?.finalDamageAdd, { ...env, target: t }),
        attackFactor: attackFactors?.[i],
        attackAdd: physical?.attackAdd === undefined ? undefined : evalExpr(physical.attackAdd, { ...env, target: t }),
        checkHit: physical?.checkHit,
        critMultiplier: effect.type === EffectType.PhysicalHit ? effect.critMultiplier : undefined,
        healInstead: effect.type === EffectType.PhysicalHit ? effect.healInstead : undefined,
        mpDamageRatio: effect.type === EffectType.PhysicalHit ? effect.mpDamageRatio : undefined,
        defenseSubtract: effect.type === EffectType.PhysicalHit ? evalExpr(effect.defenseSubtract, { ...env, target: t }) : undefined,
        defendFactor: effect.type === EffectType.PhysicalHit ? effect.defendFactor : undefined,
        power: evalExpr(effect.power, { ...env, target: t }),
        trueDamage,
        defenseIgnore:
          effect.type === EffectType.PhysicalHit || effect.type === EffectType.SpellHit
            ? evalExpr(effect.defenseIgnore ?? 0, env)
            : 0,
        cannotKill: effect.cannotKill,
        formula,
        skillLevel: env.skillLevel,
        targetCount: env.targets,
        schoolTerm: skill.schoolTerm,
        splash: skill.splash,
        skillId: skill.id,
        isPrimary: ctx.currentAction?.primaryTargetId === t.id,
        origin: effect.type === EffectType.FixedHit ? effect.origin : undefined,
        segmentIndex: i,
    })
    const direct = kind === DamageKind.Physical && !physical?.healInstead && !ctx.suppressHooks &&
      !ctx.invokingAttackSkills && !ctx.invokedSkillDepth && ctx.currentAction?.sourceId === source.id &&
      ctx.currentAction.primaryTargetId === t.id
    if (direct && source.statuses.some(status => ctx.statusDefs.get(status.id)?.physicalKillFollowUp))
      (ctx.currentAction!.physicalSegments ??= []).push(...Array.from({ length: hits }, (_, i) => makeStrike(i)))
    for (let i = 0; i < hits; i++) {
      if (!isStanding(source) || !isStanding(t) || ctx.state.result) break
      resolveStrike(ctx, makeStrike(i))
    }
  }
}

export function makeEnv(source: Unit, skill: SkillDef, targets: Unit[]): ExprEnv {
  return envFor(source, skill.id, targets.length, targets[0])
}
