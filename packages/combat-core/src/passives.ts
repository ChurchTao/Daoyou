/**
 * 把技能表里的 hooks 绑到 HookBus。连击/反击/反震走这里，不要在引擎里写传承灵印 id。
 * suppressHooks 期间的打击不再触发 afterHit/onBeHit，避免连击连环、反击反震互爆。
 */
import type { BattleContext } from "./context.js"
import { applyEffect, makeEnv } from "./effects.js"
import { DamageKind, DamageOrigin, EffectType, HookAim, HookName, TargetMode } from "./enums.js"
import { combatModifiers, modifierValue } from './modifiers.js'
import { evalExpr, skillLevelOf } from "./expr.js"
import type { HookContext } from "./hooks.js"
import { commandRestrictions } from './status.js'
import { skillOf } from "./skills.js"
import { enemiesOf } from './unit-query.js';
import { isUntargetableBy, resolveSkillTargets } from "./targeting.js"
import type { HookAim as HookAimType } from './enums.js';
import type { SkillDef, SkillEffect, SkillHook, Unit } from './types.js';
import { consumeWhen, matchesWhen, targetStatusStacks, type WhenScope } from "./when.js"
import { isStanding } from "./units.js"

export function bindDataHooks(ctx: BattleContext): void {
  for (const unit of ctx.state.units) {
    // Reserve hook order up front so a temporary passive behaves identically after a session restore.
    const reserved = new Set(ctx.rules.reservePassiveHooks?.(unit))
    const known = new Set([...unit.passives, ...unit.skills].filter(id => !reserved.has(id)))
    for (const id of reserved) known.add(id)
    for (const id of known) {
      const skill = skillOf(ctx.skills, unit, id)
      if (!skill?.hooks?.length) continue
      skill.hooks.forEach((hook, hookIndex) => {
        const invoked = hook.effects.find(effect => effect.type === EffectType.InvokeSkill);
        const followUp = hook.followUpCommand;
        ctx.hooks.on(hook.on, (hctx) => {
          if (!unit.passives.includes(id) && !unit.skills.includes(id)) return
          if (reserved.has(id) && unit.flags.downed && hook.on !== HookName.OnFatal) return
          if (skill.conflicts?.some(other => unit.passives.includes(other) || unit.skills.includes(other))) return
          // A terminal battle may cancel an early-opened defensive window.
          // Its closure is bookkeeping, not an opportunity for further effects.
          if (hook.on === HookName.AfterActionWindow && hctx.cancelled) return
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
          if (unit.flags.escaped || unit.flags.benched) return
          if (unit.flags.dead && hook.on !== HookName.OnFatal) return

          const skillId = hctx.skillId ?? ctx.currentAction?.skillId
          const actor = hctx.source ?? unit
          const actionSkill = skillId ? skillOf(ctx.skills, actor, skillId) : undefined
          const effectSource = hook.effectSource === 'eventSource' ? hctx.source : unit;
          const effectSkill = hook.effectSkill === 'eventSkill' ? actionSkill : skill;
          if (!effectSource || !effectSkill) return;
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
          const originalResourceCost = (actionSkill?.originalResourceCosts ?? actionSkill?.resourceCosts ?? []).reduce((sum, cost) => sum + evalExpr(cost.amount, costEnv!), 0)
          const resourceCost = (actionSkill?.resourceCosts ?? []).reduce((sum, cost) => sum + evalExpr(cost.amount, costEnv!), 0)
          const scope: WhenScope = {
            statusId: hctx.statusId,
            statusKind: hctx.statusKind,
            statusHit: hctx.statusHit,
            statusResult: hctx.statusResult,
            statusChance: hctx.statusChance,
            statusDuration: hctx.statusDuration,
            removedStatusKind: hctx.removedStatusKind,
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
            hitResourceFactor: hctx.hitResourceFactor,
            heal: hctx.heal,
            healBase: hctx.healBase,
            originalResourceCost,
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
          const effectEnv = hook.effectSource === 'eventSource' || hook.effectSkill === 'eventSkill'
            ? { ...env, source: effectSource, skillLevel: skillLevelOf(effectSource, hook.effectSkill === 'eventSkill' ? effectSkill.id : hctx.skillId ?? skill.id) }
            : env;
          let applied = false
          ctx.suppressHooks += 1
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
            if (hook.retaliation) ctx.retaliationDepth = (ctx.retaliationDepth ?? 1) - 1
            ctx.suppressHooks -= 1
          }
          if (applied && hook.limitConsumption !== "onAttempt") consumeWhen(ctx, hook.when, scope)
        })
      })
    }
  }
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
