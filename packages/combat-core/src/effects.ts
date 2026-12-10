/**
 * 效果原语派发。新增效果 = 注册一个 handler，不要在 applyEffect 里继续堆 if。
 */
import { combatModifiers, modifierValue, sealHitTakenFactor } from './modifiers.js';
import { DEFAULT_HITS } from "./constants.js"
import { failAction, runReaction, type BattleContext } from "./context.js"
import { absorbBarriers, applyBarrier } from "./barriers.js"
import { applyDotDamage, applyHeal, applyHpRestore, applyMpDamage, applyRevive, applySplashDamage, canRevive, changeWound, resolveStrike, spendNonlethalHp } from "./damage.js"
import { DamageKind, DamageOrigin, EffectType, EventType, FailReason, FormulaFamily, StatusCategory, StatusHit, StatusRemoveReason, UnitKind } from "./enums.js"
import { captureTargetGroup, evalExpr, fixedHitPower, healingBase, resolveSpellStrike, sampleCountEnv, sampleCountParameters, skillLevelOf } from "./expr.js"
import { atLeast, floorAtLeast } from "./math.js"
import { advanceRoundEndDot, applyStatus, chooseStatusChange, copyStatusInstance, dispelCandidates, envFor, isOrdinarySchoolSeal, isStatusImmune, setStatusStacks, transferStatuses } from './status.js';
import { interceptHostileAction } from './action-guard.js';
import { reportStatusResult } from './status-result.js';
import { removeStatus } from './status-removal.js';
import { expandTargetSelection, poolFor, resolveSkillTargets } from "./targeting.js"
import { passiveSkills, skillOf } from './skills.js';
import { borrowPassives, releaseBorrowedPassives } from './passive-borrowing.js';
import { updateResourceQueue, writeResource } from './resources.js';
import { resolveChance, spendRoundFact } from './chance.js';
import type { ExprEnv, SkillDef, SkillEffect, StatusApplyResult, StatusInstance, Unit } from "./types.js"
import { effectiveAttrs, healTakenFactor, isStanding, resourceOf } from "./units.js"
import { claimEffectGroup, claimWhen, consumeWhen, matchesWhen, targetStatusStacks, type WhenScope } from "./when.js"

type EffectHandler<T extends SkillEffect = SkillEffect> = (
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: T,
  targets: Unit[],
  env: ExprEnv,
) => void

const handlers: { [K in SkillEffect["type"]]?: EffectHandler<Extract<SkillEffect, { type: K }>> } = {
  [EffectType.InvokeSkill]: (ctx, source, _skill, effect, targets) => {
    ctx.invokeSkill?.(source, effect.skillId, targets);
  },
  [EffectType.InvokeAttackSkills]: (ctx, source, skill, _effect, targets) => {
    ctx.invokeAttackSkills(source, skill, targets)
  },
  [EffectType.Repeat]: (ctx, source, skill, effect, targets, env) => {
    const count = effect.min + Math.floor(ctx.rng.next() * (effect.max - effect.min + 1))
    for (let i = 0; i < count && isStanding(source) && !ctx.state.result; i++) {
      executeEffects(ctx, source, skill, effect.effects, targets, env, { kind: 'nested', stopOnDeath: true })
    }
  },
  [EffectType.WithTargets]: (ctx, source, skill, effect, targets, env) => {
    const targetIds = targets.map(target => target.id);
    const select = (targeting: SkillDef['targeting'], excludeIds?: string[]) => resolveSkillTargets(ctx, source,
      { ...skill, targeting, effects: [] }, targetIds, undefined, undefined, env, excludeIds);
    const primary = env.primaryTarget ?? targets[0];
    const excluded = [
      ...(effect.excludeInherited ? targetIds : []),
      ...(effect.excludeHitTargets ? env.attackOutcome?.hitTargetIds ?? [] : []),
    ];
    const selected = effect.select === 'primary' ? (primary ? [primary] : []) :
      effect.select === 'groupPrimary' ? targets.slice(0, 1) :
      effect.select === 'directPhysicalDefeats' ? (ctx.currentAction?.sourceId === source.id ? ctx.currentAction.directPhysicalKills ?? [] : [])
        .flatMap(id => ctx.state.units.find(unit => unit.id === id) ?? []) :
      effect.select ? select(effect.select, excluded) : targets.slice();
    if (selected.length && effect.additional) selected.push(...select(effect.additional, selected.map(target => target.id)));
    const recipients = selected.length ? selected : effect.fallback === 'self' ? [source] : [];
    const group = captureTargetGroup(effect, env, recipients);
    if (effect.beforeEffects)
      executeEffects(ctx, source, skill, effect.beforeEffects, targets, { ...group, target: env.target, targets: env.targets });
    if (effect.perTarget) {
      for (const target of recipients) executeEffects(ctx, source, skill, effect.effects, [target], { ...group, target, targets: 1 });
    } else if (recipients.length) executeEffects(ctx, source, skill, effect.effects, recipients, group);
  },
  [EffectType.ChooseEffects]: (ctx, source, skill, effect, targets, env) => {
    const choice = selectEffectBranch(ctx, source, skill, effect, targets[0], env);
    if (!choice) return;
    consumeWhen(ctx, choice.when, effectScope(source, skill, targets[0], env));
    executeEffects(ctx, source, skill, choice.effects, targets, env);
  },
  [EffectType.SampleCount]: (ctx, source, skill, effect, targets, env) => {
    const { total, chance } = sampleCountParameters(effect, env)
    let successes = 0
    for (let i = 0; i < total; i++) if (ctx.rng.chance(chance)) successes++
    executeEffects(ctx, source, skill, effect.effects, targets, sampleCountEnv(effect, env, successes, total))
  },
  [EffectType.SampleEffects]: (ctx, source, skill, effect, targets, env) => {
    if (!effect.choices.length) return;
    const groups = effect.perTarget ? targets.map(target => [target]) : [targets];
    for (const members of groups) {
      const selected = effect.choices[Math.floor(ctx.rng.next() * effect.choices.length)];
      executeEffects(ctx, source, skill, selected, members, {
        ...env, target: members[0] ?? env.target, targets: effect.perTarget ? members.length : env.targets,
      });
    }
  },
  [EffectType.ModifyFact]: (ctx, source, _skill, effect, targets, env) => {
    if (effect.scope === 'action') {
      const action = ctx.currentAction;
      if (action?.sourceId !== source.id) return;
      if (effect.mode === 'clear') delete action.marks?.[effect.key];
      else (action.marks ??= {})[effect.key] = evalExpr(effect.value, env);
      return;
    }
    const scopedTarget = effect.scope === 'targetFromSource';
    const owner = scopedTarget || effect.affectTarget ? targets[0] : source;
    if (!owner) return;
    const key = scopedTarget ? `${effect.key}:${source.id}` : effect.key;
    if (effect.mode === 'clear') delete owner.combatFacts?.[key];
    else (owner.combatFacts ??= {})[key] = evalExpr(effect.value, { ...env, state: ctx.state });
  },
  [EffectType.BorrowPassives]: (ctx, source, _skill, effect, targets, env) => {
    const donor = effect.donor === 'groupFirst'
      ? ctx.state.units.find(unit => unit.id === env.targetGroupIds?.[0])
      : targets[0];
    if (donor) borrowPassives(ctx, source, donor, effect, env);
  },
  [EffectType.ReleaseBorrowedPassives]: (ctx, source, _skill, effect) => {
    releaseBorrowedPassives(ctx, source, effect);
  },
  [EffectType.ModifyAttribute]: (_ctx, _source, _skill, effect, targets, env) => {
    for (const target of targets)
      target.attrs[effect.attr] += evalExpr(effect.amount, { ...env, target });
  },
  [EffectType.ModifyStatusStacks]: (ctx, _source, _skill, effect, targets, env) => {
    for (const target of targets) {
      const status = target.statuses.find(entry => entry.id === effect.statusId);
      if (!status) continue;
      setStatusStacks(ctx, target, status, evalExpr(effect.stacks, { ...env, target }), effect.removeReason ?? StatusRemoveReason.Consumed);
    }
  },
  [EffectType.AdvanceStatusTick]: (ctx, source, skill, effect, targets, env) => {
    for (const target of targets) {
      const status = target.statuses.find(status => status.kind === effect.kind && (!effect.ownedOnly || status.sourceId === source.id));
      if (status && advanceRoundEndDot(ctx, target, status) && effect.afterAdvanced)
        executeEffects(ctx, source, skill, effect.afterAdvanced, [target], { ...env, target });
    }
  },
  [EffectType.ModifyStatusDuration]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of effect.self ? [source] : targets) {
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
    const settle = () => {
      const ready = source.cooldowns?.[effect.skillId];
      if (ready !== undefined && ready > ctx.state.round) source.cooldowns![effect.skillId] = Math.max(ctx.state.round, ready + Math.floor(evalExpr(effect.amount, { ...env, state: ctx.state })));
    };
    if (effect.timing === 'afterCommand' && ctx.afterCommand) ctx.afterCommand.push(settle);
    else settle();
  },
  [EffectType.SpendHp]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) spendNonlethalHp(ctx, target, evalExpr(effect.power, { ...env, source, target }));
  },
  [EffectType.LoseHp]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) applyDotDamage(ctx, source, target, Math.max(0, Math.floor(evalExpr(effect.power, { ...env, target }))), false)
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
  [EffectType.ChangeStatuses]: handleChangeStatuses,
  [EffectType.EmitMechanic]: (ctx, source, _skill, effect, targets, env) => {
    const { nameValues } = effect;
    const name = nameValues ? effect.name.replace(/\{([a-z][a-zA-Z0-9_]*)\}/g, (placeholder, key: string) =>
      Object.hasOwn(nameValues, key) ? String(evalExpr(nameValues[key], env)) : placeholder) : effect.name
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: effect.mechanicId, name, sourceId: source.id, targetId: effect.omitTarget ? undefined : targets[0]?.id })
  },
  [EffectType.Dispel]: handleDispel,
  [EffectType.Heal]: handleHeal,
  [EffectType.RestoreHp]: handleRestoreHp,
  [EffectType.RestoreMp]: handleRestoreMp,
  [EffectType.Revive]: handleRevive,
  [EffectType.DamageMp]: (ctx, source, _skill, effect, targets, env) => {
    const power = evalExpr(effect.power, env)
    for (const t of targets) applyMpDamage(ctx, source, t, power)
  },
  [EffectType.SplashDamage]: (ctx, source, skill, effect, targets, env) => {
    for (const target of targets) {
      if (ctx.state.result) break;
      if (!isStanding(target)) continue;
      const targetEnv = { ...env, target };
      const power = Math.floor(evalExpr(effect.power, targetEnv));
      if (power <= 0) continue;
      if (effect.beforeDamage) executeEffects(ctx, source, skill, effect.beforeDamage, [target], targetEnv);
      applySplashDamage(ctx, source, target, power, effect.kind);
    }
  },
  [EffectType.Wound]: (ctx, source, _skill, effect, targets, env) => {
    const power = evalExpr(effect.power, env)
    for (const t of targets) changeWound(ctx, source, t, power)
  },
  [EffectType.RemoveWound]: (ctx, source, _skill, effect, targets, env) => {
    for (const t of targets) {
      const base = Math.max(0, evalExpr(effect.power, { ...env, target: t }))
      const hooked = ctx.hooks.emit("onWoundCalc", { source, target: t, wound: base, skillId: ctx.currentAction?.skillId })
      changeWound(ctx, source, t, -Math.max(0, Math.floor(hooked.wound ?? base)))
    }
  },
  [EffectType.ApplyBarrier]: (ctx, source, skill, effect, targets, env) => {
    for (const target of effect.self ? [source] : targets) {
      const linkedStatusId = effect.linkToAppliedStatus ? env.appliedStatusId : effect.linkedStatusId;
      if (effect.linkToAppliedStatus && !target.statuses.some(status => status.id === linkedStatusId && status.sourceId === source.id)) continue;
      const modifiers = effect.fixedBase ? [] : combatModifiers(ctx, source, { skill, skillId: skill.id, target });
      const durationAdd = modifiers.reduce((sum, modifier) => sum +
        (modifier.statusDurationAdd?.statusId === effect.breakStatus?.id
          ? evalExpr(modifier.statusDurationAdd?.amount, { ...env, target }) : 0), 0);
      const base = evalExpr(effect.power, { ...env, target });
      const existing = effect.refreshIfNotWeaker && target.barriers.find(barrier => barrier.kind === effect.kind);
      const amount = effect.fixedBase ? base : ctx.hooks.emit("onBarrierCalc", {
        origin: ctx.suppressHooks > 0 ? DamageOrigin.HookDerived : DamageOrigin.ActionDirect,
        source,
        target,
        barrier: base + (effect.includeBarrierPower === false ? 0 : modifierValue(modifiers, 'barrierPowerAdd', source, target, skill, ctx)),
        skillId: ctx.currentAction?.skillId,
      }).barrier ?? 0;
      if (existing && existing.current > amount) continue;
      applyBarrier(ctx, source, target, {
        id: effect.id,
        kind: effect.kind,
        linkedStatusId,
        absorbsHealing: effect.absorbsHealing,
        damageKinds: effect.damageKinds,
        name: effect.name,
        amount,
        duration: evalExpr(effect.duration, { ...env, target }),
        untilBattleEnd: effect.untilBattleEnd,
        stack: effect.stack,
        maxAmount: effect.maxPower === undefined ? undefined : evalExpr(effect.maxPower, { ...env, target }),
        decayPerRound: effect.decayPerRound,
        expireSameRound: effect.expireSameRound,
        breakStatus: effect.breakStatus && { ...effect.breakStatus, duration: effect.breakStatus.duration + durationAdd, skillLevel: env.skillLevel },
      })
      if (amount > 0 && effect.afterAccepted) executeEffects(ctx, source, skill, effect.afterAccepted, [target], { ...env, target });
    }
  },
  [EffectType.DamageBarrier]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets)
      absorbBarriers(ctx, target, Math.floor(evalExpr(effect.power, { ...env, target })), 1, 0, source, true, effect.damageKind);
  },
  [EffectType.ExtendBarrier]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of effect.allUnits ? ctx.state.units : targets) {
      const amount = Math.max(0, Math.floor(evalExpr(effect.amount, { ...env, target })));
      for (const barrier of target.barriers) {
        if (barrier.kind !== effect.kind || (effect.ownedOnly && barrier.sourceId !== source.id) ||
          (effect.appliedRoundsAgo !== undefined && barrier.appliedRound !== ctx.state.round - effect.appliedRoundsAgo)) continue;
        barrier.remainingRounds += amount;
      }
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
  [EffectType.ModifyResourceQueue]: (ctx, source, skill, effect, targets, env) => {
    const reaction = updateResourceQueue(ctx, source, effect, env);
    if (!reaction) return;
    runReaction(ctx, reaction, source.id, () => {
      const eligible = poolFor(ctx, source, skill);
      const selected = reaction.target === 'firstUnselected' ? eligible.find(target => !targets.includes(target)) : targets[0];
      for (const response of reaction.effects) {
        if (response.type === EffectType.EmitMechanic || (selected && eligible.includes(selected) && !ctx.state.result))
          executeEffects(ctx, source, skill, [response], selected ? [selected] : [], { ...env, target: selected, targets: 1 });
      }
    });
  },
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
  const success = resolveChance(ctx, effect.branchId, source, evalExpr(effect.chance, env), effect.omitTarget ? undefined : targets[0]);
  const branch = success ? effect.successEffects : effect.failureEffects
  executeEffects(ctx, source, skill, branch, targets, env)
}

function effectScope(source: Unit, skill: SkillDef, target: Unit | undefined, env: ExprEnv): WhenScope {
  return { source, target, skill, skillId: skill.id, markKey: `${skill.id}:effect`, hpDamage: env.hpDamage, heal: env.heal,
    strikeCrit: env.strikeCrit, unprotectedDamage: env.unprotectedDamage, changedStatuses: env.changedStatuses,
    statusImproved: env.statusImproved, statusResult: env.statusResult, statusDuration: env.statusDuration, sample: env.sample, targetGroupValues: env.targetGroupValues,
    targetGroupMemberValues: env.targetGroupMemberValues,
    targetGroupIds: env.targetGroupIds, resolvedHits: env.resolvedHits, resourceOverflow: env.resourceOverflow, attackOutcome: env.attackOutcome,
    strikeDispelCount: env.strikeDispelCount, strikeDispelLimit: env.strikeDispelLimit,
    strikeOverkill: env.strikeOverkill, strikeDefeated: env.strikeDefeated };
}

export function selectEffectBranch(ctx: Parameters<typeof matchesWhen>[0], source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'chooseEffects' }>, target: Unit | undefined, env: ExprEnv) {
  return effect.choices.find(choice => matchesWhen(ctx, choice.when, effectScope(source, skill, target, env)));
}

type EffectExecution =
  | { kind: 'nested'; stopOnDeath?: boolean }
  | { kind: 'action'; targetIds: string[]; settling?: boolean }
  | {
      kind: 'reaction';
      scope: WhenScope;
      when?: SkillEffect['when'];
      perTarget: boolean;
      onFirstEffect: () => void;
      apply: (effect: SkillEffect, targets: Unit[], env: ExprEnv) => void;
    };

const terminalEffects = new Set<SkillEffect['type']>([
  EffectType.ModifyResource, EffectType.ModifyResourceQueue, EffectType.ModifyFact,
  EffectType.Heal, EffectType.RestoreHp, EffectType.RestoreMp, EffectType.RemoveWound,
  EffectType.ApplyBarrier, EffectType.EmitMechanic,
]);

function canSettleAfterBattle(effect: SkillEffect, settling = false): boolean {
  return terminalEffects.has(effect.type) ||
    (effect.type === EffectType.ApplyStatus && !!effect.allowDowned) ||
    (settling && (
      ((effect.type === EffectType.ApplyStatus || effect.type === EffectType.ModifyStatusDuration) && !!effect.self) ||
      (effect.type === EffectType.RandomBranch && effect.failureEffects.length === 0 &&
        effect.successEffects.every(child => child.type === EffectType.ModifyStatusDuration && child.self))
    ));
}

function needsHookTarget(effect: SkillEffect): boolean {
  return (
    effect.type !== EffectType.SkipNextAction &&
    effect.type !== EffectType.ApplyStatus &&
    effect.type !== EffectType.Dispel &&
    effect.type !== EffectType.ModifyStrike &&
    effect.type !== EffectType.ModifyDefenseIgnore &&
    effect.type !== EffectType.ModifyHeal &&
    effect.type !== EffectType.ModifyBarrier &&
    effect.type !== EffectType.ModifyWound &&
    effect.type !== EffectType.SetCrit &&
    effect.type !== EffectType.ModifyResource &&
    effect.type !== EffectType.ModifyResourceQueue &&
    effect.type !== EffectType.ModifyFact &&
    effect.type !== EffectType.ModifyChance &&
    effect.type !== EffectType.ClearSkipNextAction
  )
}

/** One list executor for casts, continuations, and reactions. */
export function executeEffects(
  ctx: BattleContext, source: Unit, skill: SkillDef, effects: readonly SkillEffect[],
  targets: Unit[], env: ExprEnv, execution: EffectExecution = { kind: 'nested' },
): void {
  let applied = false;
  for (const [index, effect] of effects.entries()) {
    if (execution.kind === 'nested' && execution.stopOnDeath && (!isStanding(source) || ctx.state.result)) break;
    if (execution.kind === 'action' && ctx.state.result && !canSettleAfterBattle(effect, execution.settling)) continue;

    const healingGroup = execution.kind === 'action' && effect.type === EffectType.Heal && effect.targeting?.recoveryTarget === 'injured';
    const expansion = execution.kind === 'nested' ? effect.expandTargets : undefined;
    const resolved = expansion
      ? expandTargetSelection(targets, poolFor(ctx, source, skill), evalExpr(expansion.count, env))
      : effect.targeting
        ? resolveSkillTargets(ctx, source, {
            ...skill, targeting: effect.targeting, ...(execution.kind !== 'reaction' && { effects: [effect] }),
          }, execution.kind === 'action' ? execution.targetIds : targets.map(target => target.id), undefined, undefined,
          execution.kind === 'nested' || healingGroup ? { ...env, state: ctx.state } : undefined)
        : targets;
    const scope = execution.kind === 'reaction'
      ? { ...execution.scope, markKey: `${execution.scope.markKey}:${index}` }
      : execution.kind === 'action'
        ? { source, skill, skillId: skill.id, target: env.target, markKey: `${skill.id}:effect` }
        : effectScope(source, skill, env.target, env);
    const perTarget = execution.kind === 'reaction'
      ? execution.perTarget || !!effect.targeting
      : execution.kind === 'action' && !!effect.targeting && !healingGroup;

    if (!resolved.length && (healingGroup || expansion ||
      (execution.kind === 'nested' && effect.targeting) ||
      (execution.kind === 'reaction' && (perTarget || needsHookTarget(effect))))) continue;

    const dispatch = (recipients: Unit[], effectEnv: ExprEnv, whenTarget: Unit | undefined) => {
      const childEnv = { ...effectEnv, targetStatusStacks: targetStatusStacks(ctx,
        effect.when ?? (execution.kind === 'reaction' ? execution.when : undefined), whenTarget) };
      if (execution.kind === 'reaction') {
        if (!applied) execution.onFirstEffect();
        applied = true;
        execution.apply(effect, recipients, childEnv);
      } else applyEffect(ctx, source, skill, effect, recipients, childEnv);
    };

    let first: Unit | undefined;
    if (perTarget) {
      const eligible = execution.kind === 'action' && effect.when
        ? resolved.filter(target => matchesWhen(ctx, effect.when, { ...scope, target }))
        : resolved;
      for (const target of eligible) {
        if (!claimWhen(ctx, effect.when, { ...scope, target })) continue;
        first ??= target;
        dispatch([target], { ...(execution.kind === 'action' ? makeEnv(source, skill, eligible) : env), target }, target);
      }
      if (resolved.length && !first) continue;
    } else if (execution.kind === 'reaction') {
      if (!claimWhen(ctx, effect.when, scope)) continue;
      dispatch(resolved, env, scope.target);
    } else {
      const matched = claimEffectGroup(ctx, effect.when, scope, resolved);
      if (!matched) continue;
      first = matched[0];
      if (expansion?.recordActionTargets && ctx.currentAction?.sourceId === source.id)
        ctx.currentAction.targetIds = matched.map(target => target.id);
      const target = first ?? env.target;
      dispatch(matched, {
        ...env, target,
        targets: healingGroup || (execution.kind === 'nested' && (expansion || effect.targeting)) ? matched.length : env.targets,
      }, target);
    }
    if (execution.kind === 'action') {
      env.damage = ctx.lastStrikeDamage;
      const target = first ?? env.target;
      env.impactDamage = target ? (ctx.currentAction?.impactDamageByTarget[target.id] ?? 0) : 0;
    }
  }
}

function handleHeal(ctx: BattleContext, source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'heal' }>, targets: Unit[], env: ExprEnv,
): void {
  const base = healingBase(effect, env);
  const recipientList = effect.self ? [source] : targets;
  const healingOutcome = { restoredCount: 0, restoredPlayerCount: 0 };
  for (const target of recipientList) {
    const power = evalExpr(effect.power, { ...env, target, healBase: base });
    const healing = applyHeal(ctx, source, target, power, effect);
    const action = ctx.currentAction;
    if (healing.accepted && effect.recordActionTargets !== false && action?.sourceId === source.id && ctx.suppressHooks === 0 && !ctx.invocations?.includes('attack-sequence') && effect.origin !== DamageOrigin.HookDerived) {
      const healed = action.healedTargetIds ??= [];
      if (!healed.includes(target.id)) healed.push(target.id);
    }
    if (healing.netHpGain <= 0) continue;
    healingOutcome.restoredCount++;
    if (target.kind === UnitKind.Player) healingOutcome.restoredPlayerCount++;
    if (effect.afterHealed) executeEffects(ctx, source, skill, effect.afterHealed, [target], { ...env, target, heal: healing.netHpGain });
  }
  if (!effect.afterHealing || !healingOutcome.restoredCount) return;
  const scope = { source, target: recipientList[0], skill, skillId: skill.id, healingOutcome, markKey: skill.id + ':healed' };
  if (claimWhen(ctx, effect.afterHealing.when, scope)) {
    executeEffects(ctx, source, skill, effect.afterHealing.effects, recipientList.slice(0, 1), { ...env, healingOutcome });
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
  for (const target of effect.self ? [source] : targets) {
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
  const action = ctx.currentAction?.sourceId === source.id ? ctx.currentAction : undefined;
  const primaryTarget = action?.primaryTargetId === undefined ? env.primaryTarget : ctx.state.units.find(unit => unit.id === action.primaryTargetId);
  env = { ...env, primaryTarget, actionFacts: action?.marks, initialSourceAttrs: env.initialSourceAttrs ?? action?.initialSourceAttrs,
    initialSourceFacts: env.initialSourceFacts ?? action?.initialSourceFacts,
    initialOwnedStatusKindsByTarget: action?.initialOwnedStatusKindsByTarget, paidBarrierId: action?.paidBarrierId,
    requestedPrimaryId: action?.requestedPrimaryId,
    targetPendingAction: env.target && ctx.pendingActionIds?.has(env.target.id),
    targetAlreadyActed: env.target && ctx.pendingActionIds && !ctx.pendingActionIds.has(env.target.id),
    paidHpCost: action?.paidHpCost, paidMpCost: action?.paidMpCost, state: ctx.state, skills: ctx.skills, statusDefs: ctx.statusDefs, actionTargetIds: ctx.currentAction?.targetIds, allyPetSkillUnused: action?.allyPetSkillUnused ?? false, normalTargetIds: ctx.currentAction?.normalTargetIds, killedTargetIds: ctx.currentAction?.killedTargetIds, nativeSpell: env.nativeSpell ?? action?.beforeSpellRepeat, firstStandingPlayerId: ctx.firstStandingPlayerId }
  const hostile = effect.type === EffectType.DamageMp || effect.type === EffectType.Wound ||
    (effect.type === EffectType.RemoveStatus && !effect.ownedOnly);
  if (hostile && targets.length) {
    targets = targets.filter(target => !interceptHostileAction(ctx, source, target, skill.id));
    if (!targets.length) return;
  }
  if (
    effect.type !== EffectType.SkipNextAction &&
    effect.type !== EffectType.RandomBranch &&
    effect.type !== EffectType.Repeat &&
    effect.type !== EffectType.WithTargets &&
    effect.type !== EffectType.ChooseEffects &&
    effect.type !== EffectType.SampleCount &&
    effect.type !== EffectType.SampleEffects &&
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
    effect.type !== EffectType.ModifyResourceQueue &&
    effect.type !== EffectType.ModifyFact &&
    effect.type !== EffectType.ModifyChance &&
    effect.type !== EffectType.ClearSkipNextAction
  ) {
    if (targets.length === 0) {
      failAction(ctx, source.id, FailReason.NoTarget)
      return
    }
  }
  if (effect.roundFactKey && !spendRoundFact(ctx, source, effect.roundFactKey)) return;
  const handler = handlers[effect.type] as EffectHandler
  handler(ctx, source, skill, effect, targets, env)
}

function handleChangeStatuses(ctx: BattleContext, source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'changeStatuses' }>, targets: Unit[], env: ExprEnv,
): void {
  for (const target of targets) {
    const { statuses: candidates, afterChanged } = chooseStatusChange(ctx, source, target, skill, effect);
    if (!candidates.length) continue;
    let changed = candidates;
    if (effect.operation === 'transferToSource') {
      if (!transferStatuses(ctx, target, source, candidates)) continue;
    } else {
      changed = candidates.filter(status => {
        if (!target.statuses.includes(status)) return false;
        removeStatus(ctx, target, status.id, StatusRemoveReason.Dispel, status.sourceId, source);
        return !target.statuses.includes(status);
      });
    }
    if (!changed.length || !afterChanged) continue;
    executeEffects(ctx, source, skill, afterChanged, [target], {
      ...env, target, changedStatuses: describeStatusChanges(ctx, changed),
    });
  }
}

function describeStatusChanges(ctx: BattleContext, changed: StatusInstance[]) {
  const seals = changed.filter(status => isOrdinarySchoolSeal(ctx.statusDefs.get(status.id)));
  return { count: changed.length, ordinarySealCount: seals.length,
    currentRoundSealCount: seals.filter(status => status.appliedRound === ctx.state.round).length };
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
      removeStatus(ctx, target, status.id, StatusRemoveReason.Consumed, status.sourceId, effect.attributeToCaster === false ? undefined : source)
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
  if (!resource || resource.positions !== undefined) return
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
  const next = effect.mode === 'set' ? value : resource.current + value
  const result = writeResource(ctx, source, recipient, resource, next)
  if (effect.mode === 'set' || value <= 0) return;
  if (result.after > result.before && action) {
    action.resourceGains[gainKey] = (action.resourceGains[gainKey] ?? 0) + result.after - result.before
  }
  if (!result.reachedMax && !result.overflow) return;
  settleResourceGain(ctx, recipient, resource.id, result);
}

function settleResourceGain(ctx: BattleContext, owner: Unit, resourceId: string, result: ReturnType<typeof writeResource>): void {
  for (const passive of passiveSkills(ctx.skills, owner)) {
    for (const [index, reaction] of (passive.resourceGainReactions ?? []).entries()) {
      if (reaction.resourceId !== resourceId || (reaction.on === 'reachedMax' && !result.reachedMax) ||
          (reaction.on === 'overflow' && !result.overflow)) continue;
      runReaction(ctx, reaction, owner.id, () => {
        const key = `resourceGain:${passive.id}:${index}`;
        let overflow = result.overflow;
        const limit = reaction.on === 'overflow' ? reaction.maxUnitsPerRound : undefined;
        const facts = owner.combatFacts;
        const used = facts?.[key + ':round'] === ctx.state.round ? (facts[key] ?? 0) : 0;
        if (limit !== undefined) {
          overflow = Math.min(overflow, limit - used);
          if (overflow <= 0) return;
        }
        const scope = { source: owner, target: owner, skill: passive, skillId: passive.id, markKey: key, resourceOverflow: overflow };
        if (!claimWhen(ctx, reaction.when, scope)) return;
        if (limit !== undefined) Object.assign(owner.combatFacts ??= {}, { [key + ':round']: ctx.state.round, [key]: used + overflow });
        executeEffects(ctx, owner, passive, reaction.effects, [owner], { ...makeEnv(owner, passive, [owner]), resourceOverflow: overflow });
      });
    }
  }
}

function handleApplyStatus(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.ApplyStatus }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const target of effect.self ? [source] : targets) {
    if (effect.skipIfImmune) {
      const definition = ctx.statusDefs.get(effect.statusId);
      if (!definition || isStatusImmune(ctx, target, definition, source)) continue;
    }
    const hitSkill = effect.statusSkill
      ? skillOf(ctx.skills, source, effect.statusSkill.id) ?? { ...skill, ...effect.statusSkill }
      : skill;
    const hitLevel = effect.sealLevelFallback !== undefined
      ? source.skillLevels[hitSkill.id] ?? evalExpr(effect.sealLevelFallback, { ...env, target })
      : effect.statusSkill ? skillLevelOf(source, hitSkill.id) : env.skillLevel;
    const hitEnv = { ...env, target, skillLevel: hitLevel };
    const prior = effect.afterApplied ? statusBeforeEffect(ctx, target, effect.statusId, source.id) : undefined;
    const priorPriority = prior?.priority ?? 0;
    const priorDuration = prior?.remainingRounds ?? 0;
    const snapshot = captureAppliedSnapshot(ctx, source, hitSkill, target, effect, hitEnv);
    const result = resolveStatusEffect(ctx, source, target, hitSkill, effect, hitEnv, {
      forceSeal: Boolean(evalExpr(effect.forceSeal, hitEnv)),
      checkImmunityBeforeRoll: effect.checkImmunityBeforeRoll,
      origin: effect.origin,
    });
    if (result === 'applied' && snapshot) {
      const current = target.statuses.find(status => status.id === effect.statusId &&
        (!ctx.statusDefs.get(status.id)?.sourceBound || status.sourceId === source.id));
      if (current) {
        Object.assign(current.attrMods, snapshot.attrMods);
        if (snapshot.modifiers) current.snapshotModifiers = snapshot.modifiers;
      }
    }
    const resultEnv = { ...env, target, statusResult: result };
    if (result === 'applied' && effect.afterApplied) {
      const current = statusBeforeEffect(ctx, target, effect.statusId, source.id);
      const statusImproved = !!current && (!prior || (current.priority ?? 0) > priorPriority || current.remainingRounds > priorDuration);
      executeEffects(ctx, source, skill, effect.afterApplied, [target], {
        ...resultEnv, statusImproved, appliedStatusId: effect.statusId, statusDuration: current?.remainingRounds,
      });
    }
    if (effect.afterResolved) executeEffects(ctx, source, skill, effect.afterResolved, [target], resultEnv);
  }
}

function captureAppliedSnapshot(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit,
  effect: Extract<SkillEffect, { type: typeof EffectType.ApplyStatus }>, env: ExprEnv) {
  const snapshot = effect.appliedSnapshot;
  if (!snapshot || !matchesWhen(ctx, snapshot.when, effectScope(source, skill, target, env))) return undefined;
  const previous = target.statuses.find(status => status.id === effect.statusId);
  const targetBeforeRefresh = effectiveAttrs({ ...target, statuses: target.statuses.filter(status => status !== previous) });
  if (snapshot.includePhysicalDefenseModifiers) {
    const modifiers = combatModifiers(ctx, target, { target: source, kind: DamageKind.Physical });
    targetBeforeRefresh.physicalDef += modifierValue(modifiers, 'physicalDefenseAdd', target, source, undefined, ctx);
  }
  return {
    attrMods: Object.fromEntries(Object.entries(snapshot.attrMods ?? {}).map(([key, value]) =>
      [key, evalExpr(value, { ...env, targetBeforeRefresh })])),
    modifiers: snapshot.modifiers && structuredClone(snapshot.modifiers),
  };
}

function statusBeforeEffect(ctx: BattleContext, target: Unit, statusId: string, sourceId: string) {
  const definition = ctx.statusDefs.get(statusId);
  if (!definition) return undefined;
  return target.statuses.find(status => status.kind === definition.kind && (!definition.sourceBound || status.sourceId === sourceId));
}

/** Resolve one targeted status through the ordinary guard, hit and immunity pipeline. */
function resolveStatusEffect(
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
  const durationEnv = { ...env, target: t };
  const bonus = effect.durationBonus;
  let duration = evalExpr(effect.duration, durationEnv);
  const bonusChance = bonus ? Math.min(1, evalExpr(bonus.chance, durationEnv)) : 0;
  if (bonus && bonusChance > 0 && resolveChance(ctx, bonus.branchId, source, bonusChance, t))
    duration += evalExpr(bonus.amount, durationEnv);
  duration = floorAtLeast(1, duration);
  const resolution = { skillId: skill.id, hit: effect.hit ?? StatusHit.Always, duration };
  if ((t.flags.downed || t.flags.dead) && !(effect.allowDowned || (effect.targeting?.includeDowned ?? skill.targeting.includeDowned))) {
    return reportStatusResult(ctx, t, effect.statusId, source.id, 'rejected', { ...resolution, reason: 'invalid-target' });
  }
  const snapshot = { env: { ...env, target: t }, applicationLevel: effect.applicationLevel,
    refreshEqualPriority: effect.refreshEqualPriority, useRefreshPolicy: true };
  if (effect.delivery === 'attached')
    return applyStatus(ctx, t, effect.statusId, duration, source.id, snapshot);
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
    const base = effect.sealBase === undefined ? skill.sealBase : evalExpr(effect.sealBase, durationEnv);
    const sealBase = effect.sealBaseAdd === undefined ? base : (base ?? 0) + evalExpr(effect.sealBaseAdd, durationEnv);
    const baseChance = ctx.rules.formulas.sealHitChance({ ...source, attrs: sourceAttrs }, { ...t, attrs: effectiveAttrs(t) }, env.skillLevel, sealBase, additiveChance, ceiling)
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
    ...snapshot,
    storedTargetId: effect.storeTarget ? (t.id === source.id ? env.target?.id : t.id) : undefined,
    resolution: { ...resolution, chance },
  })
}

function handleDispel(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.Dispel }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  const dest = targets.length ? targets : [source];
  const perTarget = effect.resolvePerTarget;
  const eligible = perTarget ? dest : dest.filter(target => !interceptHostileAction(ctx, source, target, skill.id));
  const changed: StatusInstance[] = [];
  const byTarget = new Map<string, number>();
  const priority = effect.categoryPriority ?? [StatusCategory.Control, StatusCategory.Debuff, StatusCategory.Dot, StatusCategory.Buff];
  for (const t of eligible) {
    if (perTarget && interceptHostileAction(ctx, source, t, skill.id)) continue;
    const targetEnv = { ...env, target: t };
    const maxCount = effect.maxCount === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.floor(evalExpr(effect.maxCount, targetEnv)))
    const candidates = dispelCandidates(ctx.statusDefs, t, effect, ctx.state.units);
    if (effect.order === 'newest') candidates.reverse().sort((a, b) => b.appliedRound - a.appliedRound)
    else if (effect.order === 'longest') candidates.sort((a, b) => b.remainingRounds - a.remainingRounds || a.appliedRound - b.appliedRound)
    else if (effect.order !== 'application') candidates.sort((a, b) => {
      const aCategory = ctx.statusDefs.get(a.id)?.category
      const bCategory = ctx.statusDefs.get(b.id)?.category
      const aPriority = aCategory === undefined ? priority.length : priority.indexOf(aCategory)
      const bPriority = bCategory === undefined ? priority.length : priority.indexOf(bCategory)
      return aPriority - bPriority || a.appliedRound - b.appliedRound || a.id.localeCompare(b.id)
    })
    const deprioritized = effect.deprioritizeStatusIds
    if (deprioritized) candidates.sort((a, b) => Number(deprioritized.includes(a.id)) - Number(deprioritized.includes(b.id)))

    if (effect.random) {
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(ctx.rng.next() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
    }
    const initialCount = changed.length;
    const branch = effect.chanceBranch;
    for (const status of candidates.slice(0, maxCount)) {
      const present = t.statuses.includes(status);
      if (perTarget && !present) continue;
      const cls = ctx.statusDefs.get(status.id)?.dispelClass;
      const rate = (cls ? effect.chanceByClass?.[cls] : undefined) ?? effect.chance;
      if (rate !== undefined) {
        const branchId = branch && 'branchId' in branch ? branch.branchId :
          (branch?.branchIdPrefix ?? `${skill.id}.dispel.`) + status.id;
        if (!resolveChance(ctx, branchId, source, evalExpr(rate, targetEnv), branch?.omitTarget ? undefined : t)) continue;
      }
      const remover = effect.attributeToCaster === false ? undefined : source
      removeStatus(ctx, t, status.id, StatusRemoveReason.Dispel, status.sourceId, remover)
      if (effect.afterDispel && present) changed.push(status);
      if (effect.preventReapplyThisRound || effect.immunityRounds) (t.flags.statusImmunityThroughRound ??= {})[status.kind] = ctx.state.round + (effect.immunityRounds ?? 0)
    }
    if (changed.length > initialCount) byTarget.set(t.id, changed.length - initialCount);
  }
  if (effect.afterDispel)
    executeEffects(ctx, source, skill, effect.afterDispel, dest, {
      ...env, changedStatuses: { ...describeStatusChanges(ctx, changed), byTarget },
    });
}

function handleRestoreMp(
  ctx: BattleContext,
  source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RestoreMp }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const t of effect.self ? [source] : targets) {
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
  skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.Revive }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const t of targets) {
    if (effect.standingHeal !== undefined && isStanding(t)) {
      applyHeal(ctx, source, t, evalExpr(effect.standingHeal, { ...env, target: t }), { includeHealPower: false });
      if (effect.afterRecovery) executeEffects(ctx, source, skill, effect.afterRecovery, [t], { ...env, target: t });
      continue;
    }
    if (effect.chance) {
      if (ctx.state.result || !canRevive(ctx, t, effect.natural)) continue;
      if (!resolveChance(ctx, effect.chance.branchId, source, evalExpr(effect.chance.rate, { ...env, target: t }),
        effect.chance.omitTarget ? undefined : t)) continue;
    }
    const hp =
      effect.hpRatio !== undefined
        ? t.attrs.maxHp * evalExpr(effect.hpRatio, { ...env, target: t })
        : evalExpr(effect.hp, { ...env, target: t })
    const restore = effect.respectHealTaken ? Math.floor(hp) * healTakenFactor(t) : hp
    const revived = applyRevive(ctx, source, t, restore, effect.natural);
    if (revived && effect.afterRevived) executeEffects(ctx, source, skill, effect.afterRevived, [t], { ...env, target: t });
    if (revived && effect.afterRecovery) executeEffects(ctx, source, skill, effect.afterRecovery, [t], { ...env, target: t });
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
  const physical = effect.type === EffectType.PhysicalHit ? effect : undefined
  const spell = effect.type === EffectType.SpellHit ? effect : undefined
  const afterHits = spell?.afterHits;
  if (spell?.beforeAttack) executeEffects(ctx, source, skill, spell.beforeAttack, targets, env);
  const hitModifiers = combatModifiers(ctx, source, { skill, skillId: skill.id });
  const attackFactors = physical && (hitModifiers.find(mod => mod.physicalAttackFactors)?.physicalAttackFactors ?? physical.attackFactors)
  const countEnv = { ...env, state: ctx.state }
  const hits = attackFactors?.length ?? floorAtLeast(1, evalExpr(effect.hits ?? DEFAULT_HITS, countEnv) + (effect.type === EffectType.PhysicalHit ? modifierValue(hitModifiers, 'physicalHitsAdd', source, targets[0], skill) : 0))
  const coeffSpec = effect.coeff
  const formula = effect.formula ?? skill.formula
  const completeAfterSourceDown = 'completeAfterSourceDown' in effect && effect.completeAfterSourceDown;
  const formulaTargets = spell?.formulaTargets === undefined ? env.targets : floorAtLeast(1, evalExpr(spell.formulaTargets, countEnv));
  const trueDamage = effect.type === EffectType.FixedHit ? true : effect.trueDamage
  const fixed = effect.type === EffectType.FixedHit || trueDamage === true || formula === FormulaFamily.Fixed || formula === FormulaFamily.Judge
  const kind = fixed
    ? DamageKind.Fixed
    : effect.type === EffectType.PhysicalHit
      ? DamageKind.Physical
      : DamageKind.Spell
  const outcome = spell?.afterAttack?.length || spell?.afterAttempt?.length
    ? { hitCount: 0, defeatCount: 0, primaryHit: false, primaryDefeated: false, primaryHpDamage: 0, hitTargetIds: [] as string[] } : undefined;
  for (const [targetIndex, t] of targets.entries()) {
    if (effect.when?.targetSlot === "primary" && ctx.currentAction?.primaryTargetId !== t.id) continue
    const secondaryBonus = targetIndex > 0 ? modifierValue(hitModifiers, 'secondaryResultFactorAdd', source, t, skill, ctx) : 0
    const targetFactor = Math.min(1, (physical?.targetResultFactors?.[targetIndex] ?? 1) + secondaryBonus)
    const isPrimary = spell?.primaryInGroup ? targetIndex === 0 : (ctx.currentAction?.primaryTargetId ?? env.primaryTarget?.id) === t.id;
    const targetEnv = { ...env, target: t };
    const makeStrike = (i: number) => {
      const strikeEnv = { ...targetEnv, actionFacts: ctx.currentAction?.sourceId === source.id ? ctx.currentAction.marks : env.actionFacts };
      const profile = spell?.strikeOverrides?.length ? resolveSpellStrike(spell, strikeEnv,
        when => matchesWhen(ctx, when, { ...effectScope(source, skill, t, strikeEnv), kind, isPrimary })) : spell;
      const coeff = profile ? profile.coeff : coeffSpec;
      const percent = profile?.resultPercent === undefined ? undefined : evalExpr(profile.resultPercent, strikeEnv);
      const lateCritBonus = evalExpr(physical?.lateCritMultiplierAdd, strikeEnv);
      return {
        percentageDamage: effect.type === EffectType.FixedHit
          ? (effect.targetHpFraction ? true : effect.percentageDamage) : undefined,
        source,
        target: t,
        kind,
        coeff: Array.isArray(coeff)
          ? coeff[i] ?? coeff[coeff.length - 1] ?? 1
          : evalExpr(coeff ?? 1, strikeEnv),
        resultFactor: (effect.resultFactors?.[i] ?? 1) * evalExpr(physical?.resultFactor ?? profile?.resultFactor ?? 1, strikeEnv) * targetFactor,
        resultAddBeforeMitigation: evalExpr(physical?.finalDamageAdd ?? spell?.finalDamageAdd, { ...env, target: t }),
        resultPercent: percent === 100 ? undefined : percent,
        magicAttackAdd: evalExpr(profile?.magicAttackAdd, strikeEnv),
        critChanceAdd: evalExpr(profile?.critChanceAdd, strikeEnv),
        attackFactor: attackFactors?.[i],
        attackAdd: physical?.attackAdd === undefined ? undefined : evalExpr(physical.attackAdd, { ...env, target: t }),
        checkHit: physical?.checkHit,
        critMultiplier: lateCritBonus ? (physical?.critMultiplier ?? ctx.rules.formulas.critMultiplier) + lateCritBonus : physical?.critMultiplier,
        healInstead: effect.type === EffectType.PhysicalHit ? effect.healInstead : undefined,
        mpDamageRatio: effect.type === EffectType.PhysicalHit ? effect.mpDamageRatio : undefined,
        defenseSubtract: effect.type === EffectType.PhysicalHit ? evalExpr(effect.defenseSubtract, { ...env, target: t }) : undefined,
        defendFactor: effect.type === EffectType.PhysicalHit ? effect.defendFactor : undefined,
        power: effect.type === EffectType.FixedHit
          ? fixedHitPower(effect, strikeEnv) : evalExpr(profile ? profile.power : effect.power, strikeEnv),
        postSplashPower: profile?.postSplashPower === undefined ? undefined : evalExpr(profile.postSplashPower, strikeEnv),
        trueDamage,
        defenseIgnore: evalExpr(profile?.defenseIgnore ?? physical?.defenseIgnore, strikeEnv),
        cannotKill: effect.cannotKill,
        formula,
        skillLevel: env.skillLevel,
        targetCount: formulaTargets,
        schoolTerm: skill.schoolTerm,
        splash: skill.splash,
        skillId: skill.id,
        isPrimary,
        origin: effect.origin,
        segmentIndex: i,
        beforeSpellImpact: spell?.beforeImpact,
      };
    };
    const direct = kind === DamageKind.Physical && !physical?.healInstead && !ctx.suppressHooks &&
      (effect.origin === undefined || effect.origin === DamageOrigin.ActionDirect) &&
      !ctx.invocations?.length && ctx.currentAction?.sourceId === source.id &&
      ctx.currentAction.primaryTargetId === t.id
    if (direct && source.statuses.some(status => ctx.statusDefs.get(status.id)?.physicalKillFollowUp))
      (ctx.currentAction!.physicalSegments ??= []).push(...Array.from({ length: hits }, (_, i) => makeStrike(i)))
    let resolvedHits = 0;
    for (let i = 0; i < hits; i++) {
      if ((!completeAfterSourceDown && !isStanding(source)) || !isStanding(t) || ctx.state.result) break
      const strike = makeStrike(i)
      if (effect.type === EffectType.FixedHit && effect.targetHpFraction && strike.power <= 0) continue
      const result = resolveStrike(ctx, strike, !!afterHits);
      if (result.hpOrControlBarrierLost) resolvedHits++;
      if (result.outcome !== 'hit') continue;
      const hpDamage = result.damage?.hpDamage ?? 0;
      const defeated = result.damage?.defeated ?? false;
      if (outcome) {
        outcome.hitCount++;
        if (!outcome.hitTargetIds.includes(t.id)) outcome.hitTargetIds.push(t.id);
        if (defeated) outcome.defeatCount++;
        if (isPrimary) {
          outcome.primaryHit = true;
          outcome.primaryDefeated ||= defeated;
          outcome.primaryHpDamage += hpDamage;
        }
      }
      if (effect.afterStrike?.length)
        executeEffects(ctx, source, skill, effect.afterStrike, [t], { ...targetEnv, hpDamage,
          strikeDispelCount: result.dispelledBeforeImpact, strikeDispelLimit: result.impactDispelLimit,
          strikeOverkill: result.damage?.overkill ?? 0, strikeDefeated: defeated });
    }
    if (afterHits) executeEffects(ctx, source, skill, afterHits, [t], { ...env, target: t, resolvedHits });
  }
  if (!outcome) return;
  const settlementEnv = { ...env, attackOutcome: outcome };
  if (outcome.hitCount && spell?.afterAttack) executeEffects(ctx, source, skill, spell.afterAttack, targets, settlementEnv);
  if (spell?.afterAttempt) executeEffects(ctx, source, skill, spell.afterAttempt, targets, settlementEnv);
}

export function makeEnv(source: Unit, skill: SkillDef, targets: Unit[]): ExprEnv {
  return envFor(source, skill.id, targets.length, targets[0])
}
