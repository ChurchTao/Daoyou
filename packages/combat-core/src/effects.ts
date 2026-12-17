import { modifySkillCooldown, recordRecipient } from './cooldown.js';
import { barriersOf, statusesOf } from './effect-instances.js';
/**
 * 效果原语派发。新增效果 = 注册一个 handler，不要在 applyEffect 里继续堆 if。
 */
import { combatModifiers, modifierValue, sealHitTakenFactor } from './modifiers.js';
import { DEFAULT_HITS, MIN_HP } from "./constants.js"
import { actionDefeatIds, effectOrigin, failAction, runReaction, type BattleContext } from "./context.js"
import { absorbBarriers, applyBarrier } from "./barriers.js"
import { applyDotDamage, applySplashDamage, canRevive, changeWound, depleteHp, recoverHp, resolveStrike } from "./damage.js"
import { DamageKind, DamageOrigin, EffectType, EventType, FailReason, StatusCategory, StatusHit, StatusRemoveReason, UnitKind } from "./enums.js"
import { captureExprValues, captureTargetGroup, evalExpr, fixedHitPower, healingBase, resolveSpellStrike, sampleCountEnv, sampleCountParameters, skillLevelOf, strikeCoefficient, strikeFactors, strikeFormula } from "./expr.js"
import { atLeast, floorAtLeast } from "./math.js"
import { advanceRoundEndDot, applyStatus, canReserveStatusHp, changeStatusInstances, envFor, isOrdinarySchoolSeal, isStatusImmune } from './status.js';
import { interceptHostileAction } from './action-guard.js';
import { reportStatusResult } from './status-result.js';
import { findStatus, resolveSelectedStatuses, selectStatuses, statusCandidates } from './status-selection.js';
import type { HookContext } from './hooks.js';
import { expandTargetSelection, poolFor, resolveSkillTargets } from "./targeting.js"
import { passiveIds, passiveSkills, skillOf } from './skills.js';
import { borrowPassives, releaseBorrowedPassives } from './passive-borrowing.js';
import { changeResource, updateResourceQueue } from './resources.js';
import { recordChance, resolveChance, spendRoundFact } from './chance.js';
import { clearMemory, memoryValue, readMemory, storeMemory } from './memory.js';
import { emptyAttackOutcome, recordAttackHits } from './read-model.js';
import type { ExprEnv, SkillDef, SkillEffect, SkillHook, StatusApplyResult, StatusInstance, StrikeEffect, Unit } from "./types.js"
import { effectiveAttrs, revivalPower, isStanding, resourceOf } from "./units.js"
import { bindActionExpressionFacts, claimEffectGroup, claimWhen, consumeWhen, matchesWhen, targetStatusStacks, type WhenScope } from "./when.js"

type EffectHandler<T extends SkillEffect = SkillEffect> = (
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: T,
  targets: Unit[],
  env: ExprEnv,
) => void

const handlers: { [K in SkillEffect["type"]]?: EffectHandler<Extract<SkillEffect, { type: K }>> } = {
  [EffectType.InvokeSkill]: (ctx, source, _skill, effect, targets, env) => {
    ctx.invokeSkill?.(source, effect.skillId, targets, {
      waiveMpCost: effect.waiveMpCost,
      initialActionFacts: captureExprValues(effect.initialActionFacts, env),
    });
  },
  [EffectType.InvokeAttackSkills]: (ctx, source, skill, _effect, targets) => {
    ctx.invokeAttackSkills(source, skill, targets)
  },
  [EffectType.Repeat]: (ctx, source, skill, effect, targets, env) => {
    const count = effect.min + Math.floor(ctx.rng.next() * (effect.max - effect.min + 1))
    for (let i = 0; i < count && isStanding(source) && !ctx.state.result; i++) {
      executeEffects(ctx, source, skill, effect.effects, targets, env, { whileStanding: true })
    }
  },
  [EffectType.WithTargets]: (ctx, source, skill, effect, targets, env) => {
    const targetIds = targets.map(target => target.id);
    const select = (targeting: SkillDef['targeting'], excludeIds?: string[]) => resolveSkillTargets(ctx, source,
      { ...skill, targeting, effects: [] }, targetIds, { effectEnv: env, excludeIds }).targets;
    const primary = env.primaryTarget ?? targets[0];
    const excluded = [
      ...(effect.excludeInherited ? targetIds : []),
      ...(effect.excludeHitTargets ? env.attackOutcome?.hitTargetIds ?? [] : []),
    ];
    const selected = effect.select === 'primary' ? (primary ? [primary] : []) :
      effect.select === 'groupPrimary' ? targets.slice(0, 1) :
      effect.select === 'directPhysicalDefeats' ? (ctx.currentAction?.sourceId === source.id
        ? actionDefeatIds(ctx.currentAction.defeats, 'directPhysical') : [])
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
      else (action.marks ??= Object.create(null))[effect.key] = memoryValue(evalExpr(effect.value, env), effect.valueType);
      return;
    }
    const scopedTarget = effect.scope === 'targetFromSource';
    const owner = scopedTarget || effect.affectTarget ? targets[0] : source;
    if (!owner) return;
    const ownerSource = scopedTarget ? source.id : undefined;
    if (effect.mode === 'clear') clearMemory(owner, effect.key, ownerSource);
    else storeMemory(owner, effect.key, memoryValue(evalExpr(effect.value, { ...env, state: ctx.state }), effect.valueType),
      ctx.state.round, effect.lifetime === undefined || effect.lifetime === 'action' ? 'battle' : effect.lifetime, ownerSource);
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
      const status = findStatus(ctx, target, { statusIds: [effect.statusId] });
      if (!status) continue;
      changeStatusInstances(ctx, target, [status], {
        operation: 'update', stacks: evalExpr(effect.stacks, { ...env, target }), removeReason: effect.removeReason ?? StatusRemoveReason.Consumed,
      });
    }
  },
  [EffectType.AdvanceStatusTick]: (ctx, source, skill, effect, targets, env) => {
    const match = { kinds: [effect.kind], source: effect.ownedOnly ? 'caster' as const : undefined };
    for (const target of targets) {
      const status = findStatus(ctx, target, match, source);
      if (status && advanceRoundEndDot(ctx, target, status) && effect.afterAdvanced)
        executeEffects(ctx, source, skill, effect.afterAdvanced, [target], { ...env, target });
    }
  },
  [EffectType.ModifyStatusDuration]: (ctx, source, _skill, effect, targets, env) => {
    const match = { source: effect.ownedOnly ? 'caster' as const : undefined, anyOf: [
      ...(effect.kinds ? [{ kinds: effect.kinds }] : []),
      ...(effect.categories ? [{ categories: effect.categories, dispellable: true as const }] : []),
    ] };
    for (const target of effect.self ? [source] : targets) {
      const { statuses } = selectStatuses(ctx, target, {
        match, random: effect.random || undefined, maxCount: effect.maxCount,
      }, { source }, ctx.rng);
      changeStatusInstances(ctx, target, statuses, {
        operation: 'update',
        duration: status => Math.min(effect.maxRemaining ?? Infinity,
          status.remainingRounds + Math.floor(evalExpr(effect.amount, { ...env, target, state: ctx.state }))),
      });
    }
  },
  [EffectType.ModifyCooldown]: (ctx, source, _skill, effect, _targets, env) => {
    const settle = () => {
      modifySkillCooldown(source, effect.skillId, ctx.state.round, evalExpr(effect.amount, { ...env, state: ctx.state }));
    };
    const settlements = ctx.commandScope?.settlements;
    if (effect.timing === 'afterCommand' && settlements) settlements.push(settle);
    else settle();
  },
  [EffectType.SpendHp]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) changeResource(ctx, source, target, {
      kind: 'hp', operation: 'pay', amount: evalExpr(effect.power, { ...env, source, target }),
    });
  },
  [EffectType.DepleteHp]: (ctx, source, _skill, _effect, targets) => {
    for (const target of targets) depleteHp(ctx, source, target)
  },
  [EffectType.LoseHp]: (ctx, source, _skill, effect, targets, env) => {
    for (const target of targets) applyDotDamage(ctx, source, target, Math.max(0, Math.floor(evalExpr(effect.power, { ...env, target }))), false)
  },
  [EffectType.RandomBranch]: handleRandomBranch,
  [EffectType.SurviveFatal]: (ctx, source, skill, _effect, targets) => {
    for (const target of targets) {
      if (!recoverHp(ctx, source, target, MIN_HP, { mode: 'prevent-fatal' }).accepted) continue;
      ctx.emit({ type: EventType.MechanicTriggered, mechanicId: skill.id, name: skill.name,
        sourceId: source.id, targetId: target.id });
    }
  },
  [EffectType.ApplyStatus]: handleApplyStatus,
  [EffectType.ChangeStatuses]: handleStatusChange,
  [EffectType.EmitMechanic]: (ctx, source, _skill, effect, targets, env) => {
    const { nameValues } = effect;
    const name = nameValues ? effect.name.replace(/\{([a-z][a-zA-Z0-9_]*)\}/g, (placeholder, key: string) =>
      Object.hasOwn(nameValues, key) ? String(evalExpr(nameValues[key], env)) : placeholder) : effect.name
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: effect.mechanicId, name, sourceId: source.id, targetId: effect.omitTarget ? undefined : targets[0]?.id })
  },
  [EffectType.Heal]: handleHeal,
  [EffectType.RestoreHp]: handleRestoreHp,
  [EffectType.RestoreMp]: handleRestoreMp,
  [EffectType.Revive]: handleRevive,
  [EffectType.DamageMp]: (ctx, source, _skill, effect, targets, env) => {
    const power = evalExpr(effect.power, env);
    for (const t of targets) changeResource(ctx, source, t, { kind: 'mp', operation: 'drain',
      amount: power, allowDowned: effect.allowDowned });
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
      if (effect.linkToAppliedStatus && !statusesOf(target).some(status => status.id === linkedStatusId && status.sourceId === source.id)) continue;
      const modifiers = effect.fixedBase ? [] : combatModifiers(ctx, source, { skill, skillId: skill.id, target });
      const durationAdd = modifiers.reduce((sum, modifier) => sum +
        (modifier.statusDurationAdd?.statusId === effect.breakStatus?.id
          ? evalExpr(modifier.statusDurationAdd?.amount, { ...env, target }) : 0), 0);
      const base = evalExpr(effect.power, { ...env, target });
      const existing = effect.refreshIfNotWeaker && barriersOf(target).find(barrier => barrier.kind === effect.kind);
      const amount = effect.fixedBase ? base : ctx.hooks.emit("onBarrierCalc", {
        origin: effectOrigin(ctx),
        source,
        target,
        barrier: base + (effect.includeBarrierPower === false ? 0 : modifierValue(modifiers, 'barrierPowerAdd', source, target, skill, ctx)),
        skillId: ctx.currentAction?.skillId,
      }).barrier ?? 0;
      if (existing && existing.current > amount) continue;
      const applied = applyBarrier(ctx, source, target, {
        id: effect.id,
        kind: effect.kind,
        linkedStatusId,
        absorbsHealing: effect.absorbsHealing,
        reserveHp: effect.reserveHp,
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
      });
      if (applied) recordRecipient(ctx, source, skill, target);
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
      for (const barrier of barriersOf(target)) {
        if (barrier.kind !== effect.kind || (effect.ownedOnly && barrier.sourceId !== source.id) ||
          (effect.appliedRoundsAgo !== undefined && barrier.appliedRound !== ctx.state.round - effect.appliedRoundsAgo)) continue;
        if (barrier.remainingRounds !== undefined) barrier.remainingRounds += amount;
      }
    }
  },
  [EffectType.Strike]: handleHit,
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
  return { source, target, skill, skillId: skill.id, markKey: `${skill.id}:effect`, values: env,
    statusImproved: env.statusImproved, statusResult: env.statusResult };
}

export function selectEffectBranch(ctx: Parameters<typeof matchesWhen>[0], source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'chooseEffects' }>, target: Unit | undefined, env: ExprEnv) {
  return effect.choices.find(choice => matchesWhen(ctx, choice.when, effectScope(source, skill, target, env)));
}

type EffectListOptions = {
  commandTargets?: readonly string[];
  settling?: boolean;
  whileStanding?: boolean;
  event?: { scope: WhenScope; hook: SkillHook; calculation: HookContext };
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

const emptyTargetRules: Partial<Record<SkillEffect['type'], 'always' | 'effect' | 'reaction'>> = {
  [EffectType.ApplyStatus]: 'always',
  [EffectType.ModifyChance]: 'always',
  [EffectType.ModifyDefenseIgnore]: 'always',
  [EffectType.ModifyFact]: 'always',
  [EffectType.ModifyHeal]: 'always',
  [EffectType.ModifyResource]: 'always',
  [EffectType.ModifyResourceQueue]: 'always',
  [EffectType.ModifyStrike]: 'always',
  [EffectType.SetCrit]: 'always',
  [EffectType.ModifyBarrier]: 'reaction',
  [EffectType.ModifyWound]: 'reaction',
  [EffectType.ChooseEffects]: 'effect',
  [EffectType.EmitMechanic]: 'effect',
  [EffectType.InvokeAttackSkills]: 'effect',
  [EffectType.RandomBranch]: 'effect',
  [EffectType.Repeat]: 'effect',
  [EffectType.SampleCount]: 'effect',
  [EffectType.SampleEffects]: 'effect',
  [EffectType.WithTargets]: 'effect',
};

function acceptsNoTargets(effect: SkillEffect, phase: 'effect' | 'reaction'): boolean {
  if (effect.type === EffectType.ChangeStatuses)
    return !!effect.fallbackSelf || phase === 'effect' &&
      (effect.change?.operation === 'copy' || effect.change?.operation === 'remove' && effect.change.reason === 'consumed');
  const rule = emptyTargetRules[effect.type];
  return rule === 'always' || rule === phase;
}

/** One list executor for casts, continuations, and reactions. */
export function executeEffects(
  ctx: BattleContext, source: Unit, skill: SkillDef, effects: readonly SkillEffect[],
  targets: Unit[], env: ExprEnv, { commandTargets, settling, whileStanding, event }: EffectListOptions = {},
): void {
  let eventLimit = event?.hook.limitConsumption !== 'onAttempt' ? event?.hook.when : undefined;
  for (const [index, effect] of effects.entries()) {
    if (ctx.state.result && commandTargets && !canSettleAfterBattle(effect, settling)) continue;
    if (whileStanding && (!isStanding(source) || ctx.state.result)) break;

    const targeting = effect.targeting;
    const expansion = effect.expandTargets;
    const healingGroup = commandTargets && effect.type === EffectType.Heal && targeting?.recoveryTarget === 'injured';
    const localCount = expansion || (!event && (!commandTargets || healingGroup));
    const resolved = expansion ? expandTargetSelection(targets, poolFor(ctx, source, skill), evalExpr(expansion.count, {
      ...env, state: ctx.state, actionFacts: ctx.currentAction?.sourceId === source.id ? ctx.currentAction.marks : env.actionFacts,
    }))
      : targeting ? resolveSkillTargets(ctx, source, { ...skill, targeting, effects: event ? skill.effects : [effect] },
        commandTargets ?? targets.map(target => target.id), { effectEnv: localCount ? { ...env, state: ctx.state } : undefined }).targets
      : targets;
    const perTarget = !expansion && (event?.hook.targeting || (targeting && (event || (commandTargets && !healingGroup))));
    const useEventTarget = event && !perTarget && !expansion;
    if (!resolved.length && (expansion || (localCount && targeting) ||
        (event && (perTarget || !acceptsNoTargets(effect, 'reaction'))))) continue;

    const scope = event ? { ...event.scope, markKey: `${event.scope.markKey}:${index}` }
      : effectScope(source, skill, env.target, env);
    // Quoted per-seat effects fix their eligible count before the first seat settles.
    const eligible = perTarget && commandTargets && effect.when
      ? resolved.filter(target => matchesWhen(ctx, effect.when, { ...scope, target })) : resolved;
    const groups = perTarget ? eligible.map(target => [target]) : [eligible];
    let first: Unit | undefined;
    let settled = perTarget && !resolved.length;
    for (const group of groups) {
      const claimed = claimEffectGroup(ctx, effect.when, scope, useEventTarget ? [] : group);
      if (!claimed) continue;
      const recipients = useEventTarget ? group : claimed;
      first ??= recipients[0];
      settled = true;
      if (event && eventLimit) {
        consumeWhen(ctx, eventLimit, event.scope);
        eventLimit = undefined;
      }
      if (expansion?.recordActionTargets && ctx.currentAction?.sourceId === source.id)
        ctx.currentAction.targetIds = recipients.map(target => target.id);
      const target = useEventTarget ? env.target : recipients[0] ?? env.target;
      const baseEnv = perTarget && commandTargets ? makeEnv(source, skill, eligible) : env;
      applyEffect(ctx, source, skill, effect, recipients, {
        ...baseEnv, target,
        targets: (localCount && (expansion || targeting)) ? recipients.length : baseEnv.targets,
        targetStatusStacks: targetStatusStacks(ctx, effect.when ?? event?.hook.when, useEventTarget ? scope.target : target),
      }, event?.calculation);
    }
    if (commandTargets && settled) {
      const target = first ?? env.target;
      env.impactDamage = target ? (ctx.currentAction?.impacts[target.id]?.amount ?? 0) : 0;
    }
  }
}

function handleHeal(ctx: BattleContext, source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'heal' }>, targets: Unit[], env: ExprEnv,
): void {
  const base = healingBase(effect, env);
  const recipientList = effect.self ? [source] : targets;
  const policy = { mode: 'heal' as const, fixedBase: effect.fixedBase, origin: effect.origin };
  const healingOutcome = { restoredCount: 0, restoredPlayerCount: 0 };
  for (const target of recipientList) {
    const power = evalExpr(effect.power, { ...env, target, healBase: base });
    const healing = recoverHp(ctx, source, target, power, policy);
    const action = ctx.currentAction;
    if (healing.accepted && effect.recordActionTargets !== false && action?.sourceId === source.id && effectOrigin(ctx) === DamageOrigin.ActionDirect && !ctx.invocations?.includes('attack-sequence') && effect.origin !== DamageOrigin.HookDerived) {
      const healed = action.healedTargetIds ??= [];
      if (!healed.includes(target.id)) healed.push(target.id);
    }
    if (healing.netHpGain <= 0) continue;
    recordRecipient(ctx, source, skill, target);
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
    const roundKey = `hpRestore:${skill.id}`;
    const roundCap = effect.maxGainPerRound === undefined ? undefined
      : atLeast(0, Math.floor(evalExpr(effect.maxGainPerRound, { ...env, target })))
    const targetPower = roundCap === undefined ? power
      : Math.min(power, Math.max(0, roundCap - (readMemory(source, roundKey, target.id) ?? 0)))
    const { restored } = recoverHp(ctx, source, target, targetPower, { mode: 'restore' })
    if (restored > 0) recordRecipient(ctx, source, skill, target);
    totalRestored += restored;
    if (roundCap !== undefined && restored > 0)
      storeMemory(source, roundKey, (readMemory(source, roundKey, target.id) ?? 0) + restored, ctx.state.round, 1, target.id);
    if (action && restored > 0) {
      action.hpRestoreGains[gainKey] = (action.hpRestoreGains[gainKey] ?? 0) + restored
    }
  }
  if (effect.gainCounter && totalRestored > 0)
    storeMemory(source, effect.gainCounter, (readMemory(source, effect.gainCounter) ?? 0) + 1, ctx.state.round, 'battle');
}

const calculationValues = {
  [EffectType.ModifyStrike]: 'damage', [EffectType.ModifyDefenseIgnore]: 'defenseIgnore',
  [EffectType.ModifyHeal]: 'heal', [EffectType.ModifyBarrier]: 'barrier',
  [EffectType.ModifyWound]: 'wound', [EffectType.ModifyChance]: 'chance',
  [EffectType.SetCrit]: 'crit',
} as const;
type CalculationEffect = Extract<SkillEffect, { type: Exclude<keyof typeof calculationValues, 'setCrit'> }>;

function applyEffect(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: SkillEffect,
  targets: Unit[],
  env: ExprEnv,
  calculation?: HookContext,
): void {
  const field = calculation && calculationValues[effect.type as keyof typeof calculationValues];
  if (!field) {
    const hostile = effect.type === EffectType.DamageMp || effect.type === EffectType.Wound ||
      (effect.type === EffectType.ChangeStatuses && effect.guard === 'effect');
    if (hostile && targets.length) {
      targets = targets.filter(target => !interceptHostileAction(ctx, source, target, skill.id));
      if (!targets.length) return;
    }
    if (!targets.length && !acceptsNoTargets(effect, 'effect')) {
      failAction(ctx, source.id, FailReason.NoTarget);
      return;
    }
  }
  if (effect.roundFactKey && !spendRoundFact(ctx, source, effect.roundFactKey)) return;
  const action = ctx.currentAction?.sourceId === source.id ? ctx.currentAction : undefined;
  bindActionExpressionFacts(env, action, true);
  if (calculation && field) {
    if (field === 'crit') calculation.crit = true;
    else {
      const { factor, add } = effect as CalculationEffect;
      calculation[field] = (calculation[field] ?? 0) * evalExpr(factor ?? 1, env) + evalExpr(add, env);
      if (effect.type === EffectType.ModifyStrike && effect.finalAdd !== undefined)
        calculation.finalAdd = (calculation.finalAdd ?? 0) + evalExpr(effect.finalAdd, env);
    }
    return;
  }
  if (action?.primaryTargetId !== undefined) env.primaryTarget = ctx.state.units.find(unit => unit.id === action.primaryTargetId);
  env.targetPendingAction = env.target && ctx.pendingActionIds?.has(env.target.id);
  env.targetAlreadyActed = env.target && ctx.pendingActionIds && !ctx.pendingActionIds.has(env.target.id);
  env.state = ctx.state;
  env.skills = ctx.skills;
  env.statusDefs = ctx.statusDefs;
  env.actionTargetIds = ctx.currentAction?.targetIds;
  env.normalTargetIds = ctx.currentAction?.normalTargetIds;
  env.actionDefeats = ctx.currentAction?.defeats;
  env.firstStandingPlayerId = ctx.firstStandingPlayerId;
  const handler = handlers[effect.type] as EffectHandler
  handler?.(ctx, source, skill, effect, targets, env)
}

function handleStatusChange(ctx: BattleContext, source: Unit, skill: SkillDef,
  effect: Extract<SkillEffect, { type: 'changeStatuses' }>, targets: Unit[], env: ExprEnv,
): void {
  const { selection, change, guard, fallbackSelf, afterStatusGroup: afterGroup } = effect;
  if (change?.operation === 'copy') {
    const primary = ctx.state.units.find(unit => unit.id === ctx.currentAction?.primaryTargetId);
    if (!primary) return;
    const selected = statusCandidates(ctx, primary, selection, { source, env });
    const durationAdd = Math.floor(evalExpr(change.durationAdd ?? 0, env));
    for (const target of targets) if (target !== primary)
      changeStatusInstances(ctx, target, selected, { operation: 'copy', source, durationAdd });
    return;
  }
  const dest = fallbackSelf && !targets.length ? [source] : targets;
  const guarded = (target: Unit) => interceptHostileAction(ctx, source, target, skill.id);
  const eligible = guard === 'group' ? dest.filter(target => !guarded(target)) : dest;
  const changed: StatusInstance[] | undefined = afterGroup && [];
  const byTarget = afterGroup && new Map<string, number>();
  for (const target of eligible) {
    if (guard === 'target' && guarded(target)) continue;
    const result = resolveSelectedStatuses(ctx, target, { selection, change }, { source, skill, env: { ...env, target } });
    if (!result.changed.length) continue;
    recordRecipient(ctx, source, skill, target);
    if (changed) {
      changed.push(...result.changed);
      byTarget!.set(target.id, result.changed.length);
    } else {
      const after = result.after ?? effect.afterChanged;
      if (after) executeEffects(ctx, source, skill, after, [target], {
        ...env, target, changedStatuses: describeStatusChanges(ctx, result.changed),
      });
    }
  }
  if (afterGroup)
    executeEffects(ctx, source, skill, afterGroup, dest, {
      ...env, changedStatuses: { ...describeStatusChanges(ctx, changed!), byTarget },
    });
}

function describeStatusChanges(ctx: BattleContext, changed: readonly StatusInstance[]) {
  const seals = changed.filter(status => isOrdinarySchoolSeal(ctx.statusDefs.get(status.id)));
  return { count: changed.length, ordinarySealCount: seals.length,
    currentRoundSealCount: seals.filter(status => status.appliedRound === ctx.state.round).length };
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
  const value = Math.floor(evalExpr(effect.amount, env) + bonuses.reduce((sum, modifier) =>
    sum + evalExpr(modifier.resourceGain?.amount, env), 0))
  const result = changeResource(ctx, source, recipient, { kind: 'scalar', resource, operation: effect.mode ?? 'add', amount: value });
  if (effect.mode === 'set' || value <= 0) return;
  if (!result.reachedMax && !result.overflow) return;
  settleResourceGain(ctx, recipient, resource.id, result);
}

function settleResourceGain(ctx: BattleContext, owner: Unit, resourceId: string, result: ReturnType<typeof changeResource>): void {
  for (const passive of passiveSkills(ctx.skills, owner)) {
    for (const [index, reaction] of (passive.resourceGainReactions ?? []).entries()) {
      if (reaction.resourceId !== resourceId || (reaction.on === 'reachedMax' && !result.reachedMax) ||
          (reaction.on === 'overflow' && !result.overflow)) continue;
      runReaction(ctx, reaction, owner.id, () => {
        const key = `resourceGain:${passive.id}:${index}`;
        let overflow = result.overflow;
        const limit = reaction.on === 'overflow' ? reaction.maxUnitsPerRound : undefined;
        const used = readMemory(owner, key) ?? 0;
        if (limit !== undefined) {
          overflow = Math.min(overflow, limit - used);
          if (overflow <= 0) return;
        }
        const scope = { source: owner, target: owner, skill: passive, skillId: passive.id, markKey: key, resourceOverflow: overflow };
        if (!claimWhen(ctx, reaction.when, scope)) return;
        if (limit !== undefined) storeMemory(owner, key, used + overflow, ctx.state.round, 1);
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
  const definition = ctx.statusDefs.get(effect.statusId);
  if (effect.self && definition?.selfRestriction === 'rest') {
    const target = targets[0];
    const modifiers = combatModifiers(ctx, source, { skill, skillId: skill.id, target });
    const chance = modifierValue(modifiers, 'restExemptionChance', source, target, skill);
    if (chance > 0 && recordChance(ctx, `${skill.id}.recovery`, source, Math.min(1, chance))) return;
  }
  for (const target of effect.self ? [source] : targets) {
    if (!canReserveStatusHp(ctx, target, effect)) continue;
    if (effect.skipIfImmune && (!definition || isStatusImmune(ctx, target, definition, source))) continue;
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
    if (result === 'applied') recordRecipient(ctx, source, skill, target);
    if (result === 'applied' && snapshot) {
      const current = statusesOf(target).find(status => status.id === effect.statusId &&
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
  const previous = statusesOf(target).find(status => status.id === effect.statusId);
  const targetBeforeRefresh = effectiveAttrs(target, statusesOf(target).filter(status => status !== previous));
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
  return statusesOf(target).find(status => status.kind === definition.kind && (!definition.sourceBound || status.sourceId === sourceId));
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
  const snapshot = { env: durationEnv, applicationLevel: effect.applicationLevel,
    refreshEqualPriority: effect.refreshEqualPriority, useRefreshPolicy: true,
    stacks: effect.stacks === undefined ? undefined : evalExpr(effect.stacks, durationEnv),
    stackLimit: effect.stackLimit === undefined ? undefined : evalExpr(effect.stackLimit, durationEnv) };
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
    const resistance = Math.min(0.25, passiveIds(t).reduce((sum, id) => sum + ((t.skillOverrides[id] ?? ctx.skills.get(id))?.innate?.negativeSpellResistance ?? 0), 0))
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
    const immune = statusesOf(t).some(status => ctx.statusDefs.get(status.id)?.immuneToSeal) ||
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

function handleRestoreMp(
  ctx: BattleContext,
  source: Unit,
  _skill: SkillDef,
  effect: Extract<SkillEffect, { type: typeof EffectType.RestoreMp }>,
  targets: Unit[],
  env: ExprEnv,
): void {
  for (const t of effect.self ? [source] : targets)
    changeResource(ctx, source, t, { kind: 'mp', operation: 'restore', amount: evalExpr(effect.power, { ...env, target: t }) });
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
      const healing = recoverHp(ctx, source, t, evalExpr(effect.standingHeal, { ...env, target: t }), { mode: 'heal' });
      if (healing.netHpGain > 0) recordRecipient(ctx, source, skill, t);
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
    const restore = revivalPower(t, hp, effect.respectHealTaken)
    const { revived } = recoverHp(ctx, source, t, restore, { mode: 'revive', natural: effect.natural });
    if (revived) recordRecipient(ctx, source, skill, t);
    if (revived && effect.afterRevived) executeEffects(ctx, source, skill, effect.afterRevived, [t], { ...env, target: t });
    if (revived && effect.afterRecovery) executeEffects(ctx, source, skill, effect.afterRecovery, [t], { ...env, target: t });
  }
}

function handleHit(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  effect: StrikeEffect,
  targets: Unit[],
  env: ExprEnv,
): void {
  const { beforeAttack, afterStrike, afterHits, afterAttack, afterAttempt } = effect;
  if (beforeAttack) executeEffects(ctx, source, skill, beforeAttack, targets, env);
  const physical = effect.kind === DamageKind.Physical ? effect : undefined;
  const spell = effect.kind === DamageKind.Spell ? effect : undefined;
  const continueAfterStrike = spell?.continueAfterStrike;
  const fixed = effect.kind === DamageKind.Fixed ? effect : undefined;
  const hitModifiers = combatModifiers(ctx, source, { skill, skillId: skill.id });
  const attackFactors = physical && (hitModifiers.find(mod => mod.physicalAttackFactors)?.physicalAttackFactors ?? physical.attackFactors);
  const countEnv = { ...env, state: ctx.state };
  const hits = attackFactors?.length ?? floorAtLeast(1, evalExpr(effect.hits ?? DEFAULT_HITS, countEnv) +
    (physical ? modifierValue(hitModifiers, 'physicalHitsAdd', source, targets[0], skill) : 0));
  const { family, formula, percentageDamage } = strikeFormula(effect, skill);
  const formulaTargets = spell?.formulaTargets === undefined ? env.targets : floorAtLeast(1, evalExpr(spell.formulaTargets, countEnv));
  const kind = effect.kind;
  const outcome = afterAttack?.length || afterAttempt?.length ? emptyAttackOutcome() : undefined;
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
      const formulaValues = profile ?? effect;
      const percent = profile?.resultPercent === undefined ? undefined : evalExpr(profile.resultPercent, strikeEnv);
      const lateCrit = evalExpr(physical?.lateCritMultiplierAdd, strikeEnv);
      return {
        source, target: t, kind, percentageDamage,
        ...strikeFactors(source, family, strikeCoefficient(profile?.coeff ?? physical?.coeff, i, strikeEnv),
          attackFactors?.[i], effect.resultFactors?.[i] ?? 1, targetFactor, evalExpr(formulaValues.resultFactor ?? 1, strikeEnv)),
        resultAddBeforeMitigation: evalExpr(effect.resultAddBeforeMitigation, targetEnv),
        resultPercent: percent === 100 ? undefined : percent,
        magicAttackAdd: evalExpr(profile?.magicAttackAdd, strikeEnv),
        critChanceAdd: evalExpr(profile?.critChanceAdd, strikeEnv),
        attackAdd: physical?.attackAdd === undefined ? undefined : evalExpr(physical.attackAdd, targetEnv),
        critMultiplier: lateCrit ? (physical?.critMultiplier ?? ctx.rules.formulas.critMultiplier) + lateCrit : physical?.critMultiplier,
        healInstead: physical?.healInstead,
        mpDamageRatio: physical?.mpDamageRatio,
        defenseSubtract: physical && evalExpr(physical.defenseSubtract, targetEnv),
        defendFactor: physical?.defendFactor,
        spellCultivationCap: fixed?.spellCultivationCap === undefined ? undefined : evalExpr(fixed.spellCultivationCap, strikeEnv),
        power: fixed ? fixedHitPower(fixed, strikeEnv) : evalExpr(formulaValues.power, strikeEnv),
        postSplashPower: profile?.postSplashPower === undefined ? undefined : evalExpr(profile.postSplashPower, strikeEnv),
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
        trackTargetBalance: Boolean(afterHits),
      };
    };
    const direct = kind === DamageKind.Physical && !physical?.healInstead && effectOrigin(ctx) === DamageOrigin.ActionDirect &&
      (effect.origin === undefined || effect.origin === DamageOrigin.ActionDirect) &&
      !ctx.invocations?.length && ctx.currentAction?.sourceId === source.id &&
      ctx.currentAction.primaryTargetId === t.id
    if (direct && statusesOf(source).some(status => ctx.statusDefs.get(status.id)?.physicalKillFollowUp))
      (ctx.currentAction!.physicalSegments ??= []).push(...Array.from({ length: hits }, (_, i) => makeStrike(i)))
    let resolvedHits = 0;
    for (let i = 0; i < hits; i++) {
      if ((!effect.completeAfterSourceDown && !isStanding(source)) || !isStanding(t) || ctx.state.result) break
      const strike = makeStrike(i)
      if (fixed && strike.spellCultivationCap === undefined && strike.power <= 0) continue
      const result = resolveStrike(ctx, strike);
      if ((result.targetBalanceLoss ?? 0) > 0) resolvedHits++;
      if (result.outcome !== 'hit') {
        if (continueAfterStrike !== undefined) break;
        continue;
      }
      recordRecipient(ctx, source, skill, t);
      if (outcome) recordAttackHits(outcome, t.id, isPrimary, result.targetDamage);
      if (!afterStrike?.length && continueAfterStrike === undefined) continue;
      const resultEnv = { ...targetEnv, strike: { ...result, segment: i + 1 } };
      if (afterStrike?.length) executeEffects(ctx, source, skill, afterStrike, [t], resultEnv);
      if (continueAfterStrike !== undefined && !evalExpr(continueAfterStrike, resultEnv)) break;
    }
    if (afterHits) executeEffects(ctx, source, skill, afterHits, [t], { ...targetEnv, resolvedHits });
  }
  if (!outcome) return;
  const settlementEnv = { ...env, attackOutcome: outcome };
  if (outcome.hitCount && afterAttack) executeEffects(ctx, source, skill, afterAttack, targets, settlementEnv);
  if (afterAttempt) executeEffects(ctx, source, skill, afterAttempt, targets, settlementEnv);
}

export function makeEnv(source: Unit, skill: SkillDef, targets: Unit[]): ExprEnv {
  return envFor(source, skill.id, targets.length, targets[0])
}
