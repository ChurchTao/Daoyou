/**
 * 把技能表里的 hooks 绑到 HookBus。连击/反击/反震走这里，不要在引擎里写传承灵印 id。
 * suppressHooks 期间的打击不再触发 afterHit/onBeHit，避免连击连环、反击反震互爆。
 */
import type { BattleContext } from "./context.js"
import { BUILTIN_SKILL_ID } from './constants.js';
import { applyBranchEffects, applyEffect, makeEnv } from "./effects.js"
import { DamageKind, DamageOrigin, EffectType, HookAim, HookName, SkillTag, TargetMode, TargetSide } from "./enums.js"
import { combatModifiers, modifierValue } from './modifiers.js'
import { evalExpr, skillLevelOf } from "./expr.js"
import type { HookContext } from "./hooks.js"
import { commandRestrictions } from './status.js'
import { skillOf } from "./skills.js"
import { enemiesOf } from './unit-query.js';
import { isUntargetableBy, poolFor, resolveSkillTargets } from "./targeting.js"
import type { HookAim as HookAimType } from './enums.js';
import type { SkillDef, SkillEffect, SkillHook, Unit } from './types.js';
import { consumeWhen, matchesWhen, targetStatusStacks, type WhenScope } from "./when.js"
import { isStanding } from "./units.js"

const ordinaryAttack: SkillDef = {
  id: BUILTIN_SKILL_ID.Attack, name: '普通攻击', tags: [SkillTag.Physical], targeting: { side: TargetSide.Enemy }, effects: [],
};

export function bindDataHooks(ctx: BattleContext): void {
  const borrowingDefinitions = [...ctx.skills.values()].filter(skill => skill.passiveBorrowing);
  for (const unit of ctx.state.units) {
    // Reserve hook order up front so a temporary passive behaves identically after a session restore.
    const skills = new Set([...unit.passives, ...unit.skills]);
    const reserved = new Set(borrowingDefinitions.flatMap(skill => {
      const pool = skillOf(ctx.skills, unit, skill.id)?.passiveBorrowing;
      return pool?.requiresAny.some(id => skills.has(id)) ? pool.candidates.map(candidate => candidate.skillId) : [];
    }));
    const known = new Set([...skills].filter(id => !reserved.has(id)))
    for (const id of reserved) known.add(id)
    for (const id of known) {
      const skill = skillOf(ctx.skills, unit, id)
      if (!skill?.hooks?.length) continue
      skill.hooks.forEach((hook, hookIndex) => {
        const invoked = hook.effects.find(effect => effect.type === EffectType.InvokeSkill);
        const followUp = hook.followUpCommand;
        let settlingCurrentAction = false;
        const trigger = (hctx: HookContext) => {
          if (settlingCurrentAction) return;
          if (!unit.passives.includes(id) && !unit.skills.includes(id)) return
          if (reserved.has(id) && unit.flags.downed && hook.on !== HookName.OnFatal) return
          if (skill.conflicts?.some(other => unit.passives.includes(other) || unit.skills.includes(other))) return
          // A terminal battle may cancel an early-opened defensive window.
          // Its closure is bookkeeping, not an opportunity for further effects.
          if (hook.on === HookName.AfterActionWindow && hctx.cancelled && !hook.synchronizeState) return
          if (hook.divineRevival && unit.attrs.hp > 0) return
          if (hook.targetIsSelf && hctx.target?.id !== unit.id) return
          if (hook.sourceIsEnemy && (!hctx.source || hctx.source.side === unit.side)) return
          if (hook.sourceIsSelf && hctx.source?.id !== unit.id) return
          if (hook.sourceIsOwnedPet && (hctx.source?.kind !== "pet" || hctx.source.ownerId !== unit.id)) return
          if (hook.targetIsOwnedPet && (hctx.target?.kind !== "pet" || hctx.target.ownerId !== unit.id)) return
          if (hook.requireKind && hctx.kind !== hook.requireKind) return
          if (hook.on === HookName.AfterHeal && hctx.origin === DamageOrigin.HookDerived && !hook.when?.damageOrigins?.includes(DamageOrigin.HookDerived)) return
          if (hook.parry && hctx.source) {
            const attacker = hctx.source
            if (attacker.passives.some((id) => skillOf(ctx.skills, attacker, id)?.innate?.ignoreParry)) return
          }
          if (hook.retaliation && hctx.source) {
            const attacker = hctx.source
            const capability = hctx.kind === DamageKind.Physical ? 'suppressPhysicalRetaliation'
              : hctx.kind === DamageKind.Spell ? 'suppressSpellRetaliation' : undefined
            if (capability && attacker.passives.some((id) => skillOf(ctx.skills, attacker, id)?.innate?.[capability])) return
          }
          if (
            hctx.kind === DamageKind.Fixed &&
            (hook.on === HookName.OnHitCalc || hook.on === HookName.OnCritRoll || hook.on === HookName.OnDefenseIgnoreCalc) &&
            hook.requireKind !== DamageKind.Fixed &&
            hook.when?.requireKind !== DamageKind.Fixed
          ) return
          if (!hook.synchronizeState && (unit.flags.escaped || unit.flags.benched || (unit.flags.dead && hook.on !== HookName.OnFatal))) return

          const skillId = hctx.skillId ?? ctx.currentAction?.skillId
          const actor = hctx.source ?? unit
          const actionSkill = skillId ? skillOf(ctx.skills, actor, skillId) : undefined
          const effectSource = hook.effectSource === 'eventSource' ? hctx.source : unit;
          const effectSkill = hook.effectSkill === 'eventSkill' ? actionSkill ?? (skillId === BUILTIN_SKILL_ID.Attack ? ordinaryAttack : undefined) :
            hook.effectSkill && effectSource ? skillOf(ctx.skills, effectSource, hook.effectSkill.skillId) : skill;
          if (!effectSource || !effectSkill) return;
          if (hook.useCurrentAction === true && ctx.currentAction?.sourceId !== effectSource.id) return;
          if (hook.timing === 'afterCommand' && followUp &&
              (ctx.state.result || !isStanding(effectSource) || effectSource.flags.skipNextAction)) return;
          if (hook.requireSelectableTarget && (!hctx.target || !poolFor(ctx, effectSource, effectSkill).includes(hctx.target))) return;
          if (followUp === 'attack' && commandRestrictions(ctx, effectSource, 'attack').current) return;
          if (followUp === 'skill' && commandRestrictions(ctx, effectSource, 'skill', effectSkill).current) return;
          if (invoked) {
            const castBlocked = (skillId: string) => {
              const child = skillOf(ctx.skills, effectSource, skillId);
              return !child || commandRestrictions(ctx, effectSource, 'skill', child).current;
            };
            if (followUp === 'invokedSkill' && castBlocked(invoked.skillId)) return;
            // An ungrouped hook (including frozen casts) spends no attempt if every effect is a blocked cast.
            if (!followUp && hook.effects.every(effect => effect.type === EffectType.InvokeSkill && castBlocked(effect.skillId))) return;
          } else if (followUp === 'invokedSkill') return;
          const costEnv = actionSkill ? makeEnv(unit, actionSkill, []) : undefined
          const originalResourceCosts = (actionSkill?.originalResourceCosts ?? actionSkill?.resourceCosts ?? [])
            .map(cost => ({ resourceId: cost.resourceId, amount: evalExpr(cost.amount, costEnv!) }));
          const originalResourceCost = originalResourceCosts.reduce((sum, cost) => sum + cost.amount, 0);
          const resourceCost = (actionSkill?.resourceCosts ?? []).reduce((sum, cost) => sum + evalExpr(cost.amount, costEnv!), 0)
          const scope: WhenScope = {
            statusId: hctx.statusId,
            statusKind: hctx.statusKind,
            statusHit: hctx.statusHit,
            statusResult: hctx.statusResult,
            statusChance: hctx.statusChance,
            statusDuration: hctx.statusDuration,
            removedStatusKind: hctx.removedStatusKind,
            removedStatusId: hctx.removedStatusId,
            removedStatusRounds: hctx.removedStatusRounds,
            removedStatusSkillLevel: hctx.removedStatusSkillLevel,
            removedStatusCategory: hctx.removedStatusCategory,
            removedStatusDispellable: hctx.removedStatusDispellable,
            removedStatusWasSeal: hctx.removedStatusWasSeal,
            removedStatusFlags: hctx.removedStatusFlags,
            statusRemovedByAlly: hctx.statusRemovedByAlly,
            dotStatusId: hctx.dotStatusId,
            statusRemoveReason: hctx.statusRemoveReason,
            originalResourceCost,
            originalResourceCosts,
            petEntryKind: hctx.petEntryKind,
            source: unit,
            target: hctx.target,
            skill: actionSkill,
            skillId,
            kind: hctx.kind ?? hook.requireKind,
            origin: hctx.origin,
            isPrimary: hctx.isPrimary,
            percentageDamage: hctx.percentageDamage,
            retaliationDamage: hctx.retaliationDamage,
            damage: hctx.damage,
            hpDamage: hctx.hpDamage,
            strikeCrit: hctx.crit,
            unprotectedDamage: hctx.unprotectedDamage,
            heal: hctx.heal,
            markKey: `${skill.id}:${hookIndex}`,
          }
          if (!matchesWhen(ctx, hook.when, scope)) return

          if (hook.limitConsumption === "onAttempt") consumeWhen(ctx, hook.when, scope)

          const env = {
            removedStatusRounds: hctx.removedStatusRounds,
            removedStatusSkillLevel: hctx.removedStatusSkillLevel,
            statusChance: hctx.statusChance,
            statusDuration: hctx.statusDuration,
            statusDefs: ctx.statusDefs,
            skills: ctx.skills,
            allyPetSkillUnused: ctx.currentAction?.sourceId === unit.id ? ctx.currentAction.allyPetSkillUnused : false,
            ...makeEnv(unit, skill, hctx.target ? [hctx.target] : []),
            state: ctx.state,
            normalTargetIds: ctx.currentAction?.normalTargetIds,
            actionTargetIds: ctx.currentAction?.targetIds,
            damage: hctx.damage,
            hpDamage: hctx.hpDamage,
            strikeCrit: hctx.crit,
            unprotectedDamage: hctx.unprotectedDamage,
            hitResourceFactor: hctx.hitResourceFactor,
            heal: hctx.heal,
            healBase: hctx.healBase,
            originalResourceCost,
            originalResourceCosts,
            resourceCost,
            targetStatusStacks: targetStatusStacks(ctx, hook.when, hctx.target),
          }
          if (hook.chance !== undefined) {
            const reduction = hook.divineRevival && hctx.source && ctx.directPhysicalTargetId === unit.id
              ? modifierValue(combatModifiers(ctx, hctx.source, { target: unit, skill: actionSkill,
                skillId, kind: hctx.kind, origin: hctx.origin }), 'divineRevivalChanceTakenAdd', hctx.source, unit, actionSkill, ctx)
              : 0;
            if (!ctx.rng.chance(evalExpr(hook.chance, env) + reduction)) return
          }

          const targets = resolveHookTargets(ctx, hook, unit, hctx, skill)
          const effectEnv = hook.effectSource === 'eventSource' || hook.effectSkill
            ? { ...env, source: effectSource, skillLevel: skillLevelOf(effectSource, hook.effectSkill ? effectSkill.id : hctx.skillId ?? skill.id),
              primaryTarget: hook.timing === 'afterCommand' ? hctx.target : undefined }
            : env;
          let applied = false
          const suppress = hook.useCurrentAction ? 0 : 1;
          settlingCurrentAction = Boolean(hook.useCurrentAction);
          ctx.suppressHooks += suppress;
          if (hook.retaliation) ctx.retaliationDepth = (ctx.retaliationDepth ?? 0) + 1
          try {
            for (const [effectIndex, effect] of hook.effects.entries()) {
              const effectScope = { ...scope, markKey: `${scope.markKey}:${effectIndex}` }
              // Explicit target selectors evaluate child conditions against each selected unit.
              if (hook.targeting || effect.targeting) {
                const resolved = effect.targeting
                  ? resolveSkillTargets(ctx, effectSource, { ...effectSkill, targeting: effect.targeting }, targets.map(t => t.id))
                  : targets
                for (const target of resolved) {
                  const selectedScope = { ...effectScope, target }
                  if (!matchesWhen(ctx, effect.when, selectedScope)) continue
                  applyHookEffect(ctx, effectSource, effectSkill, effect, [target], { ...effectEnv, target, targetStatusStacks: targetStatusStacks(ctx, effect.when ?? hook.when, target) }, hctx)
                  consumeWhen(ctx, effect.when, selectedScope)
                  applied = true
                }
              } else {
                if (!matchesWhen(ctx, effect.when, effectScope)) continue
                if (!targets.length && needsHookTarget(effect)) continue
                applyHookEffect(ctx, effectSource, effectSkill, effect, targets, { ...effectEnv, targetStatusStacks: targetStatusStacks(ctx, effect.when ?? hook.when, hctx.target) }, hctx)
                consumeWhen(ctx, effect.when, effectScope)
                applied = true
              }
            }
          } finally {
            settlingCurrentAction = false;
            if (hook.retaliation) ctx.retaliationDepth = (ctx.retaliationDepth ?? 1) - 1
            ctx.suppressHooks -= suppress;
          }
          if (applied && hook.limitConsumption !== "onAttempt") consumeWhen(ctx, hook.when, scope)
        };
        ctx.hooks.on(hook.on, hook.timing === 'afterCommand' ? hctx => {
          if (!ctx.afterCommand || (hook.sourceIsSelf && hctx.source?.id !== unit.id) ||
              (hook.targetIsSelf && hctx.target?.id !== unit.id)) return;
          if (hook.when?.removedStatusIds && (!hctx.removedStatusId || !hook.when.removedStatusIds.includes(hctx.removedStatusId))) return;
          const event = { ...hctx };
          ctx.afterCommand.push(() => trigger(event));
        } : trigger, hook.order)
      })
    }
  }
}

export function bindStatusDamageReactions(ctx: BattleContext): void {
  if (![...ctx.statusDefs.values()].some(definition => definition.afterOwnerDamaged)) return;
  ctx.hooks.on(HookName.AfterDamage, ({ source, target, origin, hpDamage }) => {
    if (!source || !target || source.side === target.side || origin !== DamageOrigin.ActionDirect ||
        !hpDamage || target.attrs.hp <= 0 || !isStanding(target)) return;
    for (const status of [...target.statuses]) {
      const rule = ctx.statusDefs.get(status.id)?.afterOwnerDamaged;
      if (!rule || !target.statuses.includes(status) || (rule.oncePerRound && status.lastDamageReactionRound === ctx.state.round)) continue;
      const applier = ctx.state.units.find(unit => unit.id === status.sourceId);
      const skill = applier && skillOf(ctx.skills, applier, rule.skillId);
      if (!applier || !skill || !matchesWhen(ctx, rule.when, { source: applier, target, skill, skillId: skill.id, hpDamage })) continue;
      if (rule.oncePerRound) status.lastDamageReactionRound = ctx.state.round;
      for (const effect of rule.effects)
        applyEffect(ctx, applier, skill, effect, [target], { ...makeEnv(applier, skill, [target]), hpDamage });
    }
  });
}

export function bindRoundEndStatusEffects(ctx: BattleContext): void {
  if (![...ctx.statusDefs.values()].some(definition => definition.roundEndEffects)) return;
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    for (const target of ctx.state.units) {
      if (!isStanding(target)) continue;
      for (const status of [...target.statuses]) {
        const rule = ctx.statusDefs.get(status.id)?.roundEndEffects;
        if (!rule || !target.statuses.includes(status)) continue;
        const source = ctx.state.units.find(unit => unit.id === status.sourceId);
        const skill = source && skillOf(ctx.skills, source, rule.skillId);
        if (!source || !skill) continue;
        applyBranchEffects(ctx, source, skill, rule.effects, [target], {
          ...makeEnv(source, skill, [target]), skillLevel: status.appliedSkillLevel ?? 0,
        });
      }
    }
  }, 20);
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

function applyHookEffect(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  effect: SkillEffect,
  targets: Unit[],
  env: ReturnType<typeof makeEnv> & { damage?: number; hpDamage?: number },
  hctx: HookContext,
): void {
  if (effect.type === EffectType.ModifyStrike) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.damage = (hctx.damage ?? 0) * factor + add
    if (effect.finalAdd !== undefined) hctx.finalDamageAdd = (hctx.finalDamageAdd ?? 0) + evalExpr(effect.finalAdd, env)
    return
  }
  if (effect.type === EffectType.ModifyDefenseIgnore) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.defenseIgnore = (hctx.defenseIgnore ?? 0) * factor + add
    return
  }
  if (effect.type === EffectType.ModifyHeal) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.heal = (hctx.heal ?? 0) * factor + add
    return
  }
  if (effect.type === EffectType.ModifyBarrier) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.barrier = (hctx.barrier ?? 0) * factor + add
    return
  }
  if (effect.type === EffectType.ModifyWound) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.wound = (hctx.wound ?? 0) * factor + add
    return
  }
  if (effect.type === EffectType.SetCrit) {
    hctx.crit = true
    return
  }
  if (effect.type === EffectType.ModifyChance) {
    const factor = evalExpr(effect.factor ?? 1, env)
    const add = evalExpr(effect.add ?? 0, env)
    hctx.chance = (hctx.chance ?? 0) * factor + add
    return
  }
  applyEffect(ctx, unit, skill, effect, targets, env)
}

function resolveHookTargets(
  ctx: BattleContext,
  hook: SkillHook,
  unit: Unit,
  hctx: { source?: Unit; target?: Unit },
  skill: SkillDef,
): Unit[] {
  if (hook.targeting) return resolveSkillTargets(ctx, unit, { ...skill, targeting: hook.targeting }, hctx.target ? [hctx.target.id] : [])
  const aim: HookAimType | undefined = hook.aim
  if (aim === HookAim.HookSource) return hctx.source ? [hctx.source] : []
  if (aim === HookAim.Self) return [unit]
  if (aim === HookAim.OwnedPet) return ctx.state.units.filter(u => u.kind === 'pet' && u.ownerId === unit.id && isStanding(u)).slice(0, 1)
  if (aim === HookAim.HookTarget) return hctx.target ? [hctx.target] : []
  if (aim === HookAim.Others) {
    const exclude = new Set<string>([unit.id, hctx.target?.id].filter((id): id is string => Boolean(id)))
    const pool = enemiesOf(ctx.state, unit).filter((u) => isStanding(u) && !exclude.has(u.id) && !isUntargetableBy(ctx, unit, u))
    const count = Math.max(1, Math.floor(evalExpr(hook.aimCount ?? 1, { skillLevel: 0, targets: pool.length, source: unit })))
    return pickByMode(ctx, pool, hook.aimMode ?? TargetMode.Random, count)
  }
  if (hctx.target) return [hctx.target]
  return [unit]
}

function pickByMode(ctx: BattleContext, pool: Unit[], mode: string, count: number): Unit[] {
  const copy = pool.slice()
  if (mode === TargetMode.LowestHp) {
    copy.sort((a, b) => a.attrs.hp / Math.max(1, a.attrs.maxHp) - b.attrs.hp / Math.max(1, b.attrs.maxHp) || a.slot - b.slot)
    return copy.slice(0, count)
  }
  if (mode === TargetMode.LowestDef) {
    copy.sort((a, b) => a.attrs.physicalDef - b.attrs.physicalDef || a.slot - b.slot)
    return copy.slice(0, count)
  }
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng.next() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy.slice(0, count)
}
