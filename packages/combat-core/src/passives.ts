/**
 * 把技能表里的 hooks 绑到 HookBus。连击/反击/反震走这里，不要在引擎里写传承灵印 id。
 * suppressHooks 期间的打击不再触发 afterHit/onBeHit，避免连击连环、反击反震互爆。
 */
import { runReaction, type BattleContext } from "./context.js"
import { BUILTIN_SKILL_ID } from './constants.js';
import { executeEffects, makeEnv } from "./effects.js"
import { DamageKind, DamageOrigin, EffectType, HookAim, HookName, SkillTag, StatusRemoveReason, TargetMode, TargetSide } from "./enums.js"
import { combatModifiers, modifierValue } from './modifiers.js'
import { evalExpr, skillLevelOf } from "./expr.js"
import type { HookContext } from "./hooks.js"
import { commandRestrictions, expireStatus } from './status.js'
import { settlePeriodicHealing } from './periodic-healing.js';
import { removeStatusInstance } from './status-removal.js';
import { skillOf } from "./skills.js"
import { enemiesOf } from './unit-query.js';
import { isUntargetableBy, poolFor, resolveSkillTargets, selectAutomaticTargets } from "./targeting.js"
import type { HookAim as HookAimType } from './enums.js';
import type { SkillDef, SkillHook, StatusReaction, Unit } from './types.js';
import { claimWhen, consumeWhen, matchesWhen, targetStatusStacks, type WhenScope } from "./when.js"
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
        const trigger = (hctx: HookContext) => runReaction(ctx, hook, unit.id, () => {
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
          const reactionValues = {
            removedStatusRounds: hctx.removedStatusRounds,
            removedStatusSkillLevel: hctx.removedStatusSkillLevel,
            statusChance: hctx.statusChance,
            statusDuration: hctx.statusDuration,
            damage: hctx.damage,
            hpDamage: hctx.hpDamage,
            strikeCrit: hctx.crit,
            unprotectedDamage: hctx.unprotectedDamage,
            heal: hctx.heal,
            originalResourceCost,
            originalResourceCosts,
          };
          const scope: WhenScope = {
            ...hctx,
            ...reactionValues,
            source: unit,
            skill: actionSkill,
            skillId,
            kind: hctx.kind ?? hook.requireKind,
            markKey: `${skill.id}:${hookIndex}`,
          }
          if (!matchesWhen(ctx, hook.when, scope)) return

          if (hook.limitConsumption === "onAttempt") consumeWhen(ctx, hook.when, scope)

          const env = {
            ...reactionValues,
            ...makeEnv(unit, skill, hctx.target ? [hctx.target] : []),
            statusDefs: ctx.statusDefs,
            skills: ctx.skills,
            allyPetSkillUnused: ctx.currentAction?.sourceId === unit.id ? ctx.currentAction.allyPetSkillUnused : false,
            state: ctx.state,
            normalTargetIds: ctx.currentAction?.normalTargetIds,
            actionTargetIds: ctx.currentAction?.targetIds,
            hitResourceFactor: hctx.hitResourceFactor,
            healBase: hctx.healBase,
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
          const suppress = hook.useCurrentAction ? 0 : 1;
          ctx.suppressHooks += suppress;
          if (hook.retaliation) ctx.retaliationDepth = (ctx.retaliationDepth ?? 0) + 1
          try {
            executeEffects(ctx, effectSource, effectSkill, hook.effects, targets, effectEnv, {
              event: { scope, hook, calculation: hctx },
            });
          } finally {
            if (hook.retaliation) ctx.retaliationDepth = (ctx.retaliationDepth ?? 1) - 1
            ctx.suppressHooks -= suppress;
          }
        });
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

const statusPhases = {
  [HookName.AfterDamage]: 'afterOwnerDamaged',
  [HookName.AfterDown]: 'onOwnerDowned',
  [HookName.OnRoundEnd]: 'roundEndEffects',
} as const;

/** Resolve the existing JSON fields into phase declarations once per battle. */
export function bindStatusReactions(ctx: BattleContext): (owner: Unit) => void {
  type Phase = keyof typeof statusPhases;
  const phases = [HookName.AfterDamage, HookName.AfterDown, HookName.OnRoundEnd] as const;
  const byPhase = new Map(phases.map(phase => [phase, new Map<string, StatusReaction>()]));
  for (const definition of ctx.statusDefs.values()) {
    for (const phase of phases) {
      const reaction = definition[statusPhases[phase]];
      if (reaction) byPhase.get(phase)!.set(definition.id, reaction);
    }
  }
  function settle(phase: Phase, owner: Unit, hpDamage?: number): void {
    const reactions = byPhase.get(phase)!;
    if (!reactions.size) return;
    for (const status of [...owner.statuses]) {
      if (phase === HookName.AfterDown && !owner.flags.downed) break;
      const reaction = reactions.get(status.id);
      if (!reaction || !owner.statuses.includes(status) ||
          (reaction.oncePerRound && status.lastDamageReactionRound === ctx.state.round)) continue;
      if (reaction.consume) removeStatusInstance(ctx, owner, status, StatusRemoveReason.Consumed);
      const source = ctx.state.units.find(unit => unit.id === status.sourceId);
      if (!source) continue;
      const skill = reaction.skillId ? skillOf(ctx.skills, source, reaction.skillId) : {
        ...ordinaryAttack, id: status.id, name: ctx.statusDefs.get(status.id)!.name,
        tags: [SkillTag.Passive], targeting: { side: TargetSide.Ally },
      };
      if (!skill) continue;
      runReaction(ctx, reaction, source.id, () => {
        const env = makeEnv(source, skill, [owner]);
        if (phase !== HookName.AfterDamage) env.skillLevel = status.appliedSkillLevel ?? 0;
        if (!claimWhen(ctx, reaction.when, { source, target: owner, skill, skillId: skill.id, hpDamage, markKey: status.id })) return;
        if (reaction.oncePerRound) status.lastDamageReactionRound = ctx.state.round;
        executeEffects(ctx, source, skill, reaction.effects, [owner], { ...env, hpDamage });
      });
    }
  }

  if (byPhase.get(HookName.AfterDamage)!.size) ctx.hooks.on(HookName.AfterDamage, ({ source, target, origin, hpDamage }) => {
    if (source && target && source.side !== target.side && origin === DamageOrigin.ActionDirect &&
        hpDamage && target.attrs.hp > 0 && isStanding(target)) settle(HookName.AfterDamage, target, hpDamage);
  });
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    for (const owner of ctx.state.units)
      if (isStanding(owner)) settle(HookName.OnRoundEnd, owner);
    settlePeriodicHealing(ctx, (unit, status) => expireStatus(ctx, unit, status, status.sourceId));
  }, 20);
  return owner => settle(HookName.AfterDown, owner);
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
    return selectAutomaticTargets(ctx, pool, hook.aimMode ?? TargetMode.Random, count)
  }
  if (hctx.target) return [hctx.target]
  return [unit]
}
