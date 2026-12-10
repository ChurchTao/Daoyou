/**
 * 单次打击：命中 → 公式 → 必杀/波动/防御 → 扣血。
 * 修炼、师门项、分灵都在 rules.baseDamage 里算，这里只把 skillLevel / 人数传过去。
 */
import { combatModifiers, modifierValue, isReviveBlocked } from './modifiers.js';
import { evalExpr } from './expr.js';
import { recordHpLoss } from './hp-loss.js';
import { skillOf, passiveSkills } from "./skills.js"
import { BUILTIN_SKILL_ID, MIN_DAMAGE, MIN_HP, NORMAL_ATTACK_COEFF } from "./constants.js"
import { absorbBarriers, absorbControlBarrier } from "./barriers.js"
import { effectOrigin, failAction, type BattleContext } from "./context.js"
import { DamageKind, DamageOrigin, EventType, FailReason, FormulaFamily, HookName, SkillTag, StatusRemoveReason, TargetMode, TargetSide } from "./enums.js"
import { interceptHostileAction } from './action-guard.js';
import { atLeast, floorAtLeast } from "./math.js"
import { alliesOf, tryUnit } from "./unit-query.js"
import { breakStatusesOnDamage, clearCombatStatuses, dispelStatuses, removeStatus } from "./status-removal.js"
import { recordChance, resolveChance, spendRoundFact } from './chance.js';
import { commandRestrictions, envFor, ordinaryBuffsForDispel, statusProvidesDefense } from './status.js'
import { isUntargetableBy, poolFor, targetCount } from "./targeting.js"
import type { DamageKind as DamageKindType, DamageOrigin as DamageOriginType } from './enums.js';
import type { SchoolTerm, SkillDef, SpellImpactStatusEffects, SplashSpec, Unit } from './types.js';
import { damageTakenFactor, effectiveAttrs, healDealtFactor, healTakenFactor, isStanding, recoverableHp } from "./units.js"

export type StrikeInput = {
  percentageDamage?: boolean
  source: Unit
  target: Unit
  kind: DamageKindType
  coeff: number
  resultFactor?: number
  /** Whole-number percent applied before the result is rounded. */
  resultPercent?: number
  resultAddBeforeMitigation?: number
  attackFactor?: number
  attackAdd?: number
  magicAttackAdd?: number
  critChanceAdd?: number
  critMultiplier?: number
  healInstead?: boolean
  mpDamageRatio?: number
  power: number
  postSplashPower?: number
  trueDamage?: boolean
  formula?: string
  skillLevel?: number
  targetCount?: number
  schoolTerm?: SchoolTerm
  splash?: SplashSpec
  defenseIgnore?: number
  defenseSubtract?: number
  defendFactor?: number
  skillId?: string
  isPrimary?: boolean
  /** The ordinary attack command rolls against the target's dodge. */
  checkHit?: boolean
  cannotKill?: boolean
  origin?: DamageOriginType
  /** 同一次多段里的序号。贤影只拦截第 0 段。 */
  segmentIndex?: number
  /** Runs on confirmed contact before impact attributes, damage and mitigation are evaluated. */
  beforeSpellImpact?: SpellImpactStatusEffects
}

type HpDamageResult = {
  hpDamage: number;
  overkill: number;
  defeated: boolean;
};

type DamagePacket = {
  kind: DamageKindType;
  origin: DamageOriginType;
  silent?: boolean;
  cannotKill?: boolean;
  percentageDamage?: boolean;
  barrierFactor?: number;
  barrierDrainBonus?: number;
  directPhysicalStrike?: { skillId?: string; isPrimary: boolean };
  hitResourceFactor?: number;
  notifyDamageReceived?: boolean;
  dotAffectsBarriers?: boolean;
  redirected?: 'quiet' | 'after-damage';
};

type StrikeContact =
  | { outcome: 'missed' | 'intercepted' | 'guarded' | 'converted-to-healing' }
  | {
      outcome: 'hit';
      damage?: HpDamageResult;
      dispelledBeforeImpact?: number;
      impactDispelLimit?: number;
    };

/** A hit result is independent of the public hit and damage events. */
export function resolveStrike(ctx: BattleContext, input: StrikeInput): StrikeContact {
  // 物理才会触发保护；法术不拦。危机保护未实现。
  const source = input.source
  const target = input.target
  const defaultOrigin = effectOrigin(ctx);
  const origin = input.origin ?? defaultOrigin;
  const silent = origin !== DamageOrigin.ActionDirect || defaultOrigin === DamageOrigin.HookDerived;

  const skillId = input.skillId ?? ctx.currentAction?.skillId
  const skill = skillId ? skillOf(ctx.skills, source, skillId) : undefined
  if (input.kind === DamageKind.Physical && !silent && !ctx.invocations?.length &&
      !input.healInstead && ctx.currentAction?.sourceId === source.id)
    ctx.currentAction.physicalStrikeAttempts = (ctx.currentAction.physicalStrikeAttempts ?? 0) + 1
  const spellAttack = !silent && !ctx.invocations?.includes('attack-sequence') && !input.healInstead && source.side !== target.side &&
    skill?.tags.includes(SkillTag.Spell) && !skill.tags.includes(SkillTag.Physical);
  if (spellAttack) (target.combatFacts ??= {})[`spellAttackedRound:${source.id}`] = ctx.state.round;
  if (!input.healInstead && (input.segmentIndex ?? 0) === 0 && interceptHostileAction(ctx, source, target, skillId, origin, input.kind)) return { outcome: 'intercepted' }
  let dispelledBeforeImpact: number | undefined;
  let impactDispelLimit: number | undefined;
  let resultFactor = input.resultFactor ?? 1;
  const isPrimary = input.isPrimary ?? (ctx.currentAction?.primaryTargetId !== undefined && target.id === ctx.currentAction.primaryTargetId)
  if (!input.checkHit && input.kind === DamageKind.Spell && input.beforeSpellImpact && (!input.beforeSpellImpact.primaryOnly || isPrimary)) {
    const impact = input.beforeSpellImpact;
    for (const id of impact.consumeOwnedStatusIds ?? []) removeStatus(ctx, target, id, StatusRemoveReason.Consumed, source.id, source);
    if (impact.dispel) {
      const env = { ...envFor(source, skillId ?? '', 1, target), skillLevel: input.skillLevel ?? source.level, state: ctx.state };
      impactDispelLimit = Math.max(0, Math.floor(evalExpr(impact.dispel.maxCount, env)));
      const candidates = ordinaryBuffsForDispel(ctx.statusDefs, target, impact.dispel);
      const bonus = evalExpr(impact.dispel.defensiveResultAdd, env);
      if (bonus && candidates.some(status => statusProvidesDefense(ctx.statusDefs.get(status.id), status)))
        resultFactor = Math.min(impact.dispel.resultFactorCeil ?? Infinity, resultFactor + bonus);
      const statuses = candidates.slice(0, impactDispelLimit);
      dispelStatuses(ctx, target, statuses, source, { matchReplacement: true });
      dispelledBeforeImpact = statuses.length;
    }
  }
  const src = effectiveAttrs(source)
  const dst = effectiveAttrs(target)
  const modifiers = combatModifiers(ctx, source, { target, skill, skillId, kind: input.kind, origin, percentageDamage: input.percentageDamage })
  const defenseModifiers = combatModifiers(ctx, target, { target: source, skill, skillId, kind: input.kind, origin, percentageDamage: input.percentageDamage })
  if (input.checkHit) src.hit += modifierValue(modifiers, 'hitAdd', source, target, skill, ctx)
  src.magicAtk += (input.magicAttackAdd ?? 0) + modifierValue(modifiers, 'magicAttackAdd', source, target, skill, ctx)
  src.physicalAtk += modifierValue(modifiers, 'physicalAttackAdd', source, target, skill, ctx)
  dst.physicalDef += modifierValue(defenseModifiers, 'physicalDefenseAdd', target, source, skill, ctx)
  dst.magicDef += modifierValue(defenseModifiers, 'magicDefenseAdd', target, source, skill, ctx)
  const protector = input.kind === DamageKind.Physical && !input.healInstead && !skill?.ignoreProtection && !modifiers.some(m => m.ignoreProtection)
    ? findProtector(ctx, target) ?? (origin === DamageOrigin.ActionDirect ? tryOwnedPetProtection(ctx, target) : undefined)
    : undefined;
  if (protector) ctx.emit({ type: EventType.ProtectTrigger, protectorId: protector.id, originalTargetId: target.id })

  if (input.checkHit && !rollAttackHit(ctx, source, target, src, dst, skillId)) return { outcome: 'missed' }
  if (input.kind === DamageKind.Physical && !input.healInstead && !input.percentageDamage && !silent &&
      !ctx.invocations?.length && source.side !== target.side &&
      guardPhysicalSegment(ctx, input)) return { outcome: 'guarded' }
  if (spellAttack) (target.combatFacts ??= {})[`spellHitRound:${source.id}`] = ctx.state.round;

  const fury = input.kind === DamageKind.Physical && ctx.rng.chance(src.physicalFuryRate + modifierValue(modifiers, 'physicalFuryChanceAdd', source, target, skill, ctx))
  const critChance = input.kind === DamageKind.Fixed ? 0 : input.kind === DamageKind.Physical ? src.critRate : src.spellCritRate
  let burstFactor = 1
  if (input.kind === DamageKind.Physical && !input.healInstead) {
    for (const passive of passiveSkills(ctx.skills, source)) {
      const burst = passive.innate?.physicalBurst
      if (!burst || (origin !== DamageOrigin.ActionDirect && !burst.derivedSkillIds?.includes(skillId ?? ''))) continue
      if (recordChance(ctx, `${passive.id}.burst`, source, burst.chance, target)) { burstFactor = burst.factor; break }
    }
  }
  const critRoll = burstFactor !== 1 ? undefined : ctx.hooks.emit(HookName.OnCritRoll, {
    source,
    target,
    kind: input.kind,
    skillId,
    isPrimary,
    chance: critChance + (input.critChanceAdd ?? 0) + modifierValue(modifiers, 'critChanceAdd', source, target, skill, ctx),
    origin,
  })
  const crit = input.kind === DamageKind.Fixed || burstFactor !== 1 ? false : critRoll?.crit ?? ctx.rng.chance(Math.min(1, Math.max(0, critRoll?.chance ?? critChance)))

  const defenseIgnoreHook = ctx.hooks.emit(HookName.OnDefenseIgnoreCalc, {
    percentageDamage: input.percentageDamage,
    source,
    target,
    kind: input.kind,
    skillId,
    isPrimary,
    defenseIgnore: (input.defenseIgnore ?? 0) + modifierValue(modifiers, 'defenseIgnoreAdd', source, target, skill, ctx) + (input.kind === DamageKind.Physical
      ? source.statuses.reduce((sum, status) => sum + (ctx.statusDefs.get(status.id)?.physicalDefenseIgnore ?? 0), 0)
      : 0),
    origin,
  })
  const strikeInput = { ...input, origin, defenseIgnore: defenseIgnoreHook.defenseIgnore }
  let raw = computeBase(ctx, source, target, src, dst, strikeInput, fury)
  const critAdd = modifierValue(modifiers, 'critMultiplierAdd', source, target, skill, ctx)
  const extraTakenFactor = input.healInstead ? 1 : passiveSkills(ctx.skills, target).reduce((factor, passive) => factor * (passive.innate?.criticalExtraTakenFactor ?? 1), 1)
  const criticalMultiplier = 1 + ((input.critMultiplier ?? ctx.rules.formulas.critMultiplier) + critAdd - 1) * extraTakenFactor
  // An explicit critical multiplier belongs with the final result factor, avoiding
  // intermediate rounding (e.g. a 2x strike becoming exactly 3x on a critical).
  const resultCritFactor = crit && input.critMultiplier !== undefined ? criticalMultiplier : 1
  raw = crit && input.critMultiplier === undefined ? Math.floor(raw * criticalMultiplier) : raw
  if (input.kind !== DamageKind.Fixed) raw = applyFluctuation(ctx, raw, input.kind, source)
  if (input.healInstead) {
    ctx.emit({ type: EventType.Hit, sourceId: source.id, targetId: target.id, kind: input.kind, crit, fury })
    applyHeal(ctx, source, target, raw * resultFactor * resultCritFactor, { fixedBase: true })
    return { outcome: 'converted-to-healing' }
  }
  const defendFactor = input.kind === DamageKind.Physical && target.flags.defending
    ? input.defendFactor ?? ctx.rules.formulas.defendPhysicalFactor : undefined;
  if (defendFactor !== undefined) raw = floorAtLeast(MIN_DAMAGE, raw * defendFactor);
  raw = floorAtLeast(MIN_DAMAGE, raw * damageTakenFactor(target, input.kind))
  raw *= modifiers.reduce((factor, modifier) => Math.min(factor, modifier.damagePenaltyFactor ?? 1), 1)

  const hooked = ctx.hooks.emit(HookName.OnHitCalc, {
    percentageDamage: input.percentageDamage,
    source,
    target,
    damage: raw,
    kind: input.kind,
    skillId,
    isPrimary,
    origin,
  })
  const action = ctx.currentAction;
  if (origin === DamageOrigin.ActionDirect && input.kind !== DamageKind.Fixed && source.side !== target.side) {
    const matched = [source, target].flatMap(owner => owner.statuses.flatMap(status => {
      const def = ctx.statusDefs.get(status.id)?.directStrikeFactor;
      const snapshot = status.directStrikeFactor;
      if (!def || !snapshot || Boolean(def.incoming) !== (owner === target) ||
          (def.requireKind !== undefined && def.requireKind !== input.kind) ||
          (def.ownApplicationOnly && owner.id !== status.sourceId) ||
          (action?.targetIds.length ?? 1) < snapshot.minTargets) return [];
      return [{ status, snapshot, consume: !!def.consumeAfterAction }];
    })).sort((a, b) => Number(a.consume) - Number(b.consume));
    for (const { status, snapshot, consume } of matched) {
      hooked.damageResultFactor = (hooked.damageResultFactor ?? 1) * snapshot.factor;
      if (consume && action?.sourceId === source.id) (action.damageFactorStatusesUsed ??= new Set()).add(status);
    }
  }
  const repeatFactor = input.kind === DamageKind.Spell && ctx.currentAction?.sourceId === source.id
    ? ctx.currentAction.spellRepeatFactor ?? 1 : 1
  let relationFactor = 1
  if (input.kind === DamageKind.Physical || input.kind === DamageKind.Spell) {
    const sourcePassives = passiveSkills(ctx.skills, source)
    const targetPassives = passiveSkills(ctx.skills, target)
    if (targetPassives.some(s => s.innate?.delayedRevivalRounds))
      for (const s of sourcePassives) relationFactor *= s.innate?.damageToDelayedRevival ?? 1
    if (sourcePassives.some(s => s.innate?.delayedRevivalRounds))
      for (const s of targetPassives) relationFactor *= s.innate?.damageFromDelayedRevival ?? 1
  }
  let dealtFactor = 1
  if (input.kind !== DamageKind.Fixed) {
    for (const status of source.statuses) {
      const def = ctx.statusDefs.get(status.id)
      dealtFactor *= (input.kind === DamageKind.Physical ? def?.damageDealtPhysical : def?.damageDealtSpell) ?? 1
    }
  }
  const sourceBoundFactor = sourceBoundDamageTakenFactor(ctx, target, source)
  const incomingFactor = Math.max(0, 1 + modifierValue(defenseModifiers, 'damageTakenBonus', target, source, skill, ctx))
  const incomingAdd = modifierValue(defenseModifiers, 'damageTakenAdd', target, source, skill, ctx)
  const damageResultFactor = modifiers.reduce((factor, modifier) => factor * evalExpr(modifier.damageResultFactor ?? 1, { source, target, state: ctx.state, actionTargetIds: ctx.currentAction?.targetIds, skills: ctx.skills, statusDefs: ctx.statusDefs, skillLevel: input.skillLevel ?? source.level, targets: input.targetCount ?? 1 }), 1)
  const scaledResult = ((hooked.damage ?? raw) * (1 + modifierValue(modifiers, 'damageBonus', source, target, skill, ctx)) + modifierValue(modifiers, 'damageAdd', source, target, skill, ctx)) * repeatFactor * relationFactor * dealtFactor * sourceBoundFactor * resultFactor * resultCritFactor * burstFactor * damageResultFactor;
  const result = input.resultPercent === undefined ? scaledResult : scaledResult * input.resultPercent / 100;
  const takenFactor = damageTakenFactor(target, input.kind);
  const flatResult = input.resultAddBeforeMitigation ?? 0;
  // Physical result additions share the strike’s mitigation without triggering a second hit.
  const physicalMitigation = input.kind === DamageKind.Physical ? (defendFactor ?? 1) * sourceBoundFactor : 1;
  const flatBeforeMitigation = flatResult * takenFactor * physicalMitigation;
  const amount = floorAtLeast(MIN_DAMAGE, ((result + flatBeforeMitigation) * incomingFactor + incomingAdd +
    (hooked.finalDamageAdd ?? 0)) * (hooked.damageResultFactor ?? 1));

  ctx.emit({
    type: EventType.Hit,
    sourceId: source.id,
    targetId: target.id,
    kind: input.kind,
    crit,
    fury,
  })

  const damage = { kind: input.kind, origin, silent, cannotKill: input.cannotKill, percentageDamage: input.percentageDamage };
  let targetAmount = amount
  if (protector) {
    const keep = ctx.rules.protectionTargetRatio ?? 0
    settleDamage(ctx, source, protector, Math.floor(amount * (1 - keep)), damage);
    targetAmount = Math.floor(amount * keep * (1 + modifierValue(modifiers, 'protectedDamageBonus', source, target, skill, ctx)))
  }
  const barrierFactor = 1 + modifierValue(modifiers, 'barrierDamageBonus', source, target, skill, ctx)
  const barrierDrainBonus = modifierValue(modifiers, 'barrierDrainBonus', source, target, skill, ctx)
  const directPhysical = input.kind === DamageKind.Physical && !silent && !input.percentageDamage &&
    !ctx.invocations?.length && source.side !== target.side &&
    ctx.currentAction?.sourceId === source.id;
  if (directPhysical) {
    const hitTargets = (ctx.currentAction!.physicalHitTargets ??= []);
    if (!hitTargets.includes(target.id)) hitTargets.push(target.id);
  }
  const settlement = settleDamage(ctx, source, target, targetAmount, {
    ...damage, barrierFactor, barrierDrainBonus,
    directPhysicalStrike: directPhysical ? { skillId, isPrimary } : undefined,
    hitResourceFactor: modifiers.reduce((factor, modifier) => factor * (modifier.hitResourceFactor ?? 1), 1),
  });
  const hpDamage = settlement?.hpDamage ?? 0;
  if (ctx.currentAction?.sourceId === source.id && origin === DamageOrigin.ActionDirect && !input.percentageDamage) {
    if (isPrimary) ctx.currentAction.primaryHpDamage = (ctx.currentAction.primaryHpDamage ?? 0) + hpDamage;
    if (input.kind !== DamageKind.Fixed && hpDamage > 0) {
      const targets = (ctx.currentAction.incomingAttackTargetIds ??= []);
      if (!targets.includes(target.id)) targets.push(target.id);
    }
  }
  if (!silent) {
    // 溅射继承本击的最终结果；不重新命中、暴击、减防或递归触发溅射。
    const derived: DamagePacket = { kind: input.kind, origin: DamageOrigin.HookDerived };
    for (const modifier of modifiers) {
      if (modifier.splash) {
        const pool = ctx.state.units.filter(u => u.side !== source.side && u.id !== target.id && isStanding(u))
        const count = Math.max(0, Math.floor(evalExpr(modifier.splash.count, { source, target, targets: pool.length, skillLevel: source.level })))
        const key = `${target.id}:${modifier.splash.factor}:${count}`
        const cache = ctx.currentAction?.sourceId === source.id ? (ctx.currentAction.splashTargetIds ??= {}) : undefined
        const targetIds = cache?.[key] ?? []
        if (!cache?.[key]) {
          for (let i = 0; i < count && pool.length; i++) targetIds.push(pool.splice(Math.floor(ctx.rng.next() * pool.length), 1)[0].id)
          if (cache) cache[key] = targetIds
        }
        for (const id of targetIds) {
          const recipient = ctx.state.units.find(u => u.id === id)!
          settleDamage(ctx, source, recipient, Math.floor(amount * modifier.splash.factor), derived);
        }
      }
      if (modifier.mirrorToTargetPet && target.kind === 'player') {
        for (const pet of ctx.state.units.filter(u => u.ownerId === target.id && u.kind === 'pet' && isStanding(u)))
          settleDamage(ctx, source, pet, amount, derived);
      }
    }
  }
  if (input.mpDamageRatio !== undefined && hpDamage > 0) {
    const lost = Math.min(target.attrs.mp, Math.max(0, Math.floor(hpDamage * input.mpDamageRatio)));
    if (lost > 0) {
      target.attrs.mp -= lost;
      ctx.emit({ type: EventType.MpDamage, sourceId: source.id, targetId: target.id, amount: lost, mpAfter: target.attrs.mp });
    }
  }
  if (!silent) {
    const hit = {
      source,
      target,
      damage: amount,
      unprotectedDamage: targetAmount,
      crit,
      hpDamage,
      kind: input.kind,
      skillId,
      isPrimary,
      origin,
      percentageDamage: input.percentageDamage,
    }
    ctx.hooks.emit(HookName.AfterStrike, { ...hit })
    if (hpDamage > 0) ctx.hooks.emit(HookName.AfterHit, hit)
  }
  return { outcome: 'hit', damage: settlement, dispelledBeforeImpact, impactDispelLimit };
}

/** A guard stops one landed segment; an effect returned by it cannot trigger another guard. */
function guardPhysicalSegment(ctx: BattleContext, input: StrikeInput): boolean {
  const action = ctx.currentAction;
  if (!action) return false;
  const { source: attacker, target: defender } = input;
  const guards = defender.statuses.flatMap(status => {
    const def = ctx.statusDefs.get(status.id);
    return def?.physicalGuard ? [{ def, guard: def.physicalGuard }] : [];
  }).sort((a, b) => Number(Boolean(b.guard.barrierId)) - Number(Boolean(a.guard.barrierId)));
  if (!guards.length) return false;
  const modifiers = combatModifiers(ctx, defender, { target: attacker, kind: DamageKind.Physical });
  for (const { def, guard } of guards) {
    const key = 'physicalGuard:' + def.id;
    if (defender.combatFacts?.[key] === ctx.state.round) continue;
    if (guard.barrierId) {
      if (!defender.barriers.some(barrier => barrier.id === guard.barrierId && barrier.current > 0)) continue;
    } else {
      const attempt = `physicalGuardAttempt:${defender.id}:${def.id}`;
      const marks = (action.marks ??= {});
      if (marks[attempt]) continue;
      marks[attempt] = true;
      const slower = effectiveAttrs(defender).speed < effectiveAttrs(attacker).speed;
      const chance = Math.min(1, (slower ? guard.slowerChance ?? guard.chance : guard.chance) +
        modifierValue(modifiers, 'physicalGuardChanceAdd', defender, attacker, undefined, ctx));
      if (!recordChance(ctx, def.id, defender, chance, attacker)) continue;
    }
    (defender.combatFacts ??= {})[key] = ctx.state.round;
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: def.id, name: def.name,
      sourceId: defender.id, targetId: attacker.id });
    if (!commandRestrictions(ctx, defender, 'attack').current && isStanding(attacker)) {
      const bonus = guard.barrierId ? modifierValue(modifiers, 'physicalGuardCounterAdd', defender, attacker, undefined, ctx) : 0;
      resolveStrike(ctx, { source: defender, target: attacker, kind: DamageKind.Physical,
        skillId: BUILTIN_SKILL_ID.Attack, coeff: NORMAL_ATTACK_COEFF, power: 0,
        resultFactor: 1 + bonus, checkHit: true, origin: DamageOrigin.HookDerived });
    }
    return true;
  }
  return false;
}

export function finishPhysicalKillFollowUp(ctx: BattleContext, source: Unit, skill?: SkillDef): void {
  const action = ctx.currentAction;
  if (!action?.primaryTargetId || !action.defeats?.some(defeat => defeat.targetId === action.primaryTargetId && defeat.outcome === 'directPhysical') ||
      !action.physicalSegments?.length || ctx.state.result || !isStanding(source) ||
      skill?.excludeKillFollowUp || (skill && (skill.targeting.side !== TargetSide.Enemy ||
        skill.targeting.mode === TargetMode.Fill || skill.targeting.mode === TargetMode.All ||
        action.targetIds.length !== 1 || targetCount(source, skill, 1, ctx) !== 1))) return;
  const followUp = source.statuses.flatMap(status => {
    const def = ctx.statusDefs.get(status.id);
    return def?.physicalKillFollowUp ? [{ def, factor: def.physicalKillFollowUp }] : [];
  })[0];
  if (!followUp) return;
  const candidates = skill ? poolFor(ctx, source, skill)
    : ctx.state.units.filter(unit => unit.side !== source.side && !isUntargetableBy(ctx, source, unit));
  const target = candidates.filter(isStanding)
    .sort((a, b) => a.attrs.hp - b.attrs.hp || a.slot - b.slot || a.id.localeCompare(b.id))[0];
  if (!target) return;
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: followUp.def.id, name: followUp.def.name,
    sourceId: source.id, targetId: target.id });
  for (const segment of action.physicalSegments) {
    if (!isStanding(source) || !isStanding(target) || ctx.state.result) break;
    resolveStrike(ctx, { ...segment, target, isPrimary: false, checkHit: true,
      resultFactor: (segment.resultFactor ?? 1) * followUp.factor, origin: DamageOrigin.HookDerived });
  }
}

function findProtector(ctx: BattleContext, target: Unit): Unit | undefined {
  if (!isStanding(target)) return undefined
  return alliesOf(ctx.state, target).find(
    (ally) => (ally.flags.protecting === target.id || target.statuses.some(s => s.sourceId === ally.id && ctx.statusDefs.get(s.id)?.protectsTarget)) && isStanding(ally) && ally.id !== target.id,
  )
}

function tryOwnedPetProtection(ctx: BattleContext, target: Unit): Unit | undefined {
  const protection = passiveSkills(ctx.skills, target).find(passive => passive.ownedPetProtection)?.ownedPetProtection;
  if (!protection) return undefined;
  const pet = ctx.state.units.find(unit => unit.kind === 'pet' && unit.ownerId === target.id && isStanding(unit));
  if (!pet || !spendRoundFact(ctx, target, protection.roundFactKey)) return undefined;
  const chance = evalExpr(protection.chance, { source: target, target: pet, targets: 1, skillLevel: target.level,
    state: ctx.state, skills: ctx.skills, statusDefs: ctx.statusDefs });
  return resolveChance(ctx, protection.branchId, target, chance, pet) ? pet : undefined;
}

function withAttrs(unit: Unit, attrs: ReturnType<typeof effectiveAttrs>): Unit {
  return { ...unit, attrs }
}

function rollAttackHit(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  src: ReturnType<typeof effectiveAttrs>,
  dst: ReturnType<typeof effectiveAttrs>,
  skillId: string | undefined,
): boolean {
  const chance = ctx.rules.formulas.physicalHitChance(withAttrs(source, src), withAttrs(target, dst))
  const hitRoll = ctx.hooks.emit(HookName.OnHitRoll, {
    source,
    target,
    kind: DamageKind.Physical,
    skillId,
    chance,
    origin: effectOrigin(ctx),
  })
  if (ctx.rng.chance(Math.min(1, Math.max(0, hitRoll.chance ?? chance)))) return true
  ctx.emit({ type: EventType.Miss, sourceId: source.id, targetId: target.id, kind: DamageKind.Physical })
  return false
}

function computeBase(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  src: ReturnType<typeof effectiveAttrs>,
  dst: ReturnType<typeof effectiveAttrs>,
  input: StrikeInput,
  fury: boolean,
): number {
  const family =
    input.formula ??
    (input.trueDamage
      ? FormulaFamily.Fixed
      : input.kind === DamageKind.Physical
        ? FormulaFamily.Physical
        : FormulaFamily.Spell)
  const defenseIgnore = Math.min(1, Math.max(0, input.defenseIgnore ?? 0))
  const targetAttrs = { ...dst,
    physicalDef: input.kind === DamageKind.Physical
      ? Math.max(0, dst.physicalDef - Math.max(0, input.defenseSubtract ?? 0)) : dst.physicalDef }
  const effectiveTarget =
    (input.kind === DamageKind.Physical || input.kind === DamageKind.Spell) && defenseIgnore > 0
      ? withAttrs(target, {
          ...targetAttrs,
          physicalDef: input.kind === DamageKind.Physical
            ? Math.floor(targetAttrs.physicalDef * (1 - defenseIgnore))
            : targetAttrs.physicalDef,
          magicDef: input.kind === DamageKind.Spell
            ? Math.floor(dst.magicDef * (1 - defenseIgnore))
            : dst.magicDef,
        })
      : withAttrs(target, targetAttrs)
  return ctx.rules.formulas.baseDamage({
    percentageDamage: input.percentageDamage,
    origin: input.origin,
    family,
    kind: input.kind,
    source: withAttrs(source, input.attackFactor === undefined && input.attackAdd === undefined ? src : {
      ...src, physicalAtk: src.physicalAtk * (input.attackFactor ?? 1) + (input.attackAdd ?? 0),
    }),
    target: effectiveTarget,
    coeff: input.coeff,
    power: input.power,
    postSplashPower: input.postSplashPower,
    fury,
    furyMultiplier: ctx.rules.formulas.furyAtkMultiplier,
    skillLevel: input.skillLevel ?? 0,
    targetCount: input.targetCount ?? 1,
    schoolTerm: input.schoolTerm,
    splash: input.splash,
    defenseIgnore,
  })
}

function applyFluctuation(ctx: BattleContext, raw: number, kind: DamageKindType, source: Unit): number {
  if (kind === DamageKind.Spell) {
    for (const id of source.passives) {
      const range = skillOf(ctx.skills, source, id)?.innate?.spellFluctuation;
      if (range) return floorAtLeast(MIN_DAMAGE, raw * ctx.rng.range(range.min, range.max));
    }
  }
  const formulas = ctx.rules.formulas
  const min =
    kind === DamageKind.Physical ? formulas.physicalFluctuationMin : formulas.fluctuationMin
  const max =
    kind === DamageKind.Physical ? formulas.physicalFluctuationMax : formulas.fluctuationMax
  return floorAtLeast(MIN_DAMAGE, raw * ctx.rng.range(min, max))
}

/** MP absorption funds a portion of post-barrier nominal damage, including overkill. */
function absorbDamageWithMp(ctx: BattleContext, target: Unit, amount: number): number {
  let ratio = 0
  let statusId: string | undefined
  for (const status of target.statuses) {
    const candidate = ctx.statusDefs.get(status.id)?.mpShieldRatio ?? 0
    if (candidate > ratio) { ratio = Math.min(1, candidate); statusId = status.id }
  }
  const absorbed = Math.min(Math.floor(Math.max(0, amount) * ratio), Math.max(0, Math.floor(target.attrs.mp)))
  if (absorbed > 0) {
    target.attrs.mp -= absorbed
    ctx.emit({ type: EventType.MpCost, unitId: target.id, amount: absorbed, mpAfter: target.attrs.mp, absorbedDamage: absorbed, statusId })
  }
  return amount - absorbed
}

/** Settle periodic fixed damage with optional ordinary barrier absorption. */
export function applyDotDamage(ctx: BattleContext, source: Unit, target: Unit, amount: number, affectsBarriers: boolean): void {
  settleDamage(ctx, source, target, amount, { kind: DamageKind.Fixed, origin: DamageOrigin.Status, dotAffectsBarriers: affectsBarriers });
}

function sourceBoundDamageTakenFactor(ctx: BattleContext, target: Unit, source: Unit): number {
  return target.statuses.reduce((factor, status) => factor *
    (status.sourceId === source.id ? ctx.statusDefs.get(status.id)?.damageTakenFromSource ?? 1 : 1), 1)
}

/** Apply an already rolled result with the recipient's own damage reductions and absorption. */
export function applySplashDamage(ctx: BattleContext, source: Unit, target: Unit, amount: number, kind: DamageKindType): void {
  const origin = DamageOrigin.HookDerived
  const skillId = ctx.currentAction?.skillId
  const skill = skillId ? skillOf(ctx.skills, source, skillId) : undefined
  const modifiers = combatModifiers(ctx, target, { target: source, skill, skillId, kind, origin })
  const typedDamage = Math.floor(amount * damageTakenFactor(target, kind))
  const incomingFactor = Math.max(0, 1 + modifierValue(modifiers, 'damageTakenBonus', target, source, skill, ctx))
  const incomingAdd = modifierValue(modifiers, 'damageTakenAdd', target, source, skill, ctx)
  const reduced = Math.floor(typedDamage * sourceBoundDamageTakenFactor(ctx, target, source) * incomingFactor + incomingAdd)
  if (reduced <= 0) return;
  settleDamage(ctx, source, target, reduced, { kind, origin, notifyDamageReceived: true });
}

function settleDamage(
  ctx: BattleContext, source: Unit, target: Unit, amount: number, packet: DamagePacket,
): HpDamageResult | undefined {
  if (!isStanding(target)) return;
  const { kind, origin, percentageDamage = false } = packet;
  const skill = ctx.currentAction?.skillId ? skillOf(ctx.skills, source, ctx.currentAction.skillId) : undefined
  const finalModifiers = combatModifiers(ctx, target, { target: source, skill, skillId: skill?.id, kind, origin, percentageDamage })
  const received = Math.max(0, Math.floor(amount * Math.max(0, 1 + modifierValue(finalModifiers, 'allDamageTakenBonus', target, source, skill, ctx))))
  const kept = redirectOverflow(ctx, source, target, received, kind, origin)
  return settleDamagePortion(ctx, source, target, kept, packet, finalModifiers.some(modifier => modifier.deferFatalRetaliation));
}

/** Apply an allocated amount once. Status sharing starts here, after allocation and recipient modifiers. */
function settleDamagePortion(
  ctx: BattleContext, source: Unit, target: Unit, amount: number, packet: DamagePacket,
  mayDeferFatal = false,
): HpDamageResult | undefined {
  const { kind, origin, silent = origin !== DamageOrigin.ActionDirect, cannotKill,
    barrierFactor, barrierDrainBonus, dotAffectsBarriers, directPhysicalStrike,
    percentageDamage = false, hitResourceFactor = 1, notifyDamageReceived, redirected } = packet;
  const direct = !redirected && origin === DamageOrigin.ActionDirect;
  const afterBarriers = origin === DamageOrigin.Status && !dotAffectsBarriers ? amount
    : absorbBarriers(ctx, target, amount, barrierFactor, barrierDrainBonus, source, direct, kind);
  const afterMp = absorbDamageWithMp(ctx, target, afterBarriers)
  const enteringHp = redirected ? afterMp : absorbControlBarrier(ctx, target, afterMp,
    direct ? StatusRemoveReason.BarrierBroken : StatusRemoveReason.Damage);
  const action = direct && ctx.currentAction?.sourceId === source.id ? ctx.currentAction : undefined;
  const spellHit = kind === DamageKind.Spell && !action?.spellRepeatFactor && (enteringHp > 0 || afterMp > enteringHp);
  const absorbedBeforeHp = amount - enteringHp
  const retaliationDamage = ctx.reactions?.some(response => response.retaliation) ?? false;
  const deferFatal = mayDeferFatal && !cannotKill && kind === DamageKind.Fixed && origin === DamageOrigin.HookDerived &&
    retaliationDamage && ctx.currentAction?.sourceId === target.id &&
    enteringHp >= target.attrs.hp;
  if (deferFatal && !target.pendingRetaliationFatal)
    target.pendingRetaliationFatal = { sourceId: source.id, skillId: ctx.currentAction?.skillId }
  const appliedToHp = deferFatal || cannotKill
    ? Math.min(enteringHp, Math.max(0, target.attrs.hp - MIN_HP))
    : enteringHp
  if (!redirected) ctx.lastStrikeDamage = enteringHp;
  const hpAfter = Math.max(0, target.attrs.hp - appliedToHp);
  const impact = absorbedBeforeHp + target.attrs.hp - hpAfter;
  if (action) {
    if (absorbedBeforeHp > 0 || appliedToHp > 0) {
      if (kind !== DamageKind.Fixed) action.hasPhysicalOrSpellImpact = true;
      if (!ctx.invocations?.length && source.side !== target.side)
        (source.combatFacts ??= {}).lastDamagingActionRound = ctx.state.round;
    }
    if (impact > 0 || spellHit) {
      const total = action.impacts[target.id] ??= { amount: 0, spellHits: 0 };
      if (impact > 0) total.amount += impact;
      if (spellHit) total.spellHits++;
    }
  }
  if (appliedToHp <= 0) return;

  const outcome = commitHpDamage(ctx, source, target, hpAfter, enteringHp, kind, redirected === 'quiet' ? undefined : (hpDamage) => {
    const received = { source, target, damage: enteringHp, hpDamage, kind, origin, skillId: ctx.currentAction?.skillId,
      ...(!redirected && { percentageDamage, retaliationDamage }) };
    if (!redirected && (!silent || notifyDamageReceived)) {
      const receivedHit = {
        ...received, hitResourceFactor, isPrimary: ctx.currentAction?.primaryTargetId === target.id,
      };
      if (!silent) ctx.hooks.emit(HookName.OnBeHit, { ...receivedHit });
      ctx.hooks.emit(HookName.OnDamageReceived, receivedHit);
    }
    ctx.hooks.emit(HookName.AfterDamage, received);
    if (!redirected) breakStatusesOnDamage(ctx, target, hpDamage);
  }, redirected ? undefined : { kind, origin, directPhysical: !!directPhysicalStrike });
  if (directPhysicalStrike && outcome.defeated) {
    (source.combatFacts ??= {}).lastDirectPhysicalKillRound = ctx.state.round;
    ctx.hooks.emit(HookName.OnDirectPhysicalKill, { source, target, kind, origin, ...directPhysicalStrike });
  }
  return outcome;
}

/** Complete a previously deferred reflected fatal hit after the attacker's action. */
export function settleDeferredRetaliationFatal(ctx: BattleContext, target: Unit): void {
  const pending = target.pendingRetaliationFatal
  if (!pending) return
  target.pendingRetaliationFatal = undefined
  if (target.flags.dead || target.flags.downed || target.flags.escaped || target.attrs.hp <= 0) return
  const source = ctx.state.units.find(unit => unit.id === pending.sourceId)
  commitHpDamage(ctx, source, target, 0, target.attrs.hp, DamageKind.Fixed, undefined,
    { skillId: pending.skillId, kind: DamageKind.Fixed, origin: DamageOrigin.HookDerived });
}

function commitHpDamage(
  ctx: BattleContext, source: Unit | undefined, target: Unit, hpAfter: number, enteringHp: number,
  kind: DamageKindType, onDamage?: (hpDamage: number) => void,
  fatal?: { skillId?: string; kind?: DamageKindType; origin?: DamageOriginType; directPhysical?: boolean },
): HpDamageResult {
  const hpBefore = target.attrs.hp;
  const hpDamage = hpBefore - hpAfter;
  target.attrs.hp = hpAfter;
  recordHpDamage(ctx, target, hpDamage, source);
  if (source) ctx.emit({ type: EventType.Damage, sourceId: source.id, targetId: target.id, amount: enteringHp, hpAfter, kind });
  onDamage?.(hpDamage);
  let defeated = false;
  if (hpAfter <= 0 && !target.flags.downed && !target.flags.dead) {
    const skillId = fatal && 'skillId' in fatal ? fatal.skillId : ctx.currentAction?.skillId;
    const defeat = ctx.applyHpZero(target, { ...fatal, source, skillId });
    defeated = target.flags.downed || target.flags.dead;
    if (fatal?.directPhysical && defeated && defeat?.outcome === 'defeated') defeat.outcome = 'directPhysical';
  }
  return { hpDamage, defeated, overkill: defeated ? Math.max(0, enteringHp - hpBefore) : 0 };
}

function recordHpDamage(ctx: BattleContext, target: Unit, amount: number, source?: Unit): void {
  recordHpLoss(ctx, target, amount)
  const previous = target.hpDamageThisRound
  target.hpDamageThisRound = {
    round: ctx.state.round,
    amount: (previous?.round === ctx.state.round ? previous.amount : 0) + amount,
  }
  if (amount > 0) ctx.hooks.emit(HookName.OnHpDamage, { source, target, hpDamage: amount })
}

/** 我佛慈悲一类：目标留下 keep，其余打到状态来源。 */
function redirectOverflow(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  amount: number,
  kind: DamageKindType,
  origin: DamageOriginType,
): number {
  const inst = target.statuses.find((s) => ctx.statusDefs.get(s.id)?.redirectTaken)
  const spec = inst ? ctx.statusDefs.get(inst.id)?.redirectTaken : undefined
  if (!inst || !spec) return amount
  const caster = tryUnit(ctx.state, inst.sourceId)
  if (spec.activeHostileOnly &&
    (origin !== DamageOrigin.ActionDirect || source.side === target.side ||
      !caster || !isStanding(caster) || caster.id === target.id)) return amount
  const kept = atLeast(0, Math.floor(amount * spec.keep))
  const bounced = atLeast(0, Math.floor(amount * spec.toCaster))
  if (caster && isStanding(caster) && caster.id !== target.id && bounced > 0)
    settleDamagePortion(ctx, source, caster, bounced, { kind, origin, redirected: spec.activeHostileOnly ? 'quiet' : 'after-damage' });
  return kept
}

/** 倒地单位不受治疗，只能走 revive。 */
export function applyHeal(ctx: BattleContext, source: Unit, target: Unit, power: number, {
  fixedBase = false, includeHealPower = true,
  origin = effectOrigin(ctx),
}: { fixedBase?: boolean; includeHealPower?: boolean; origin?: DamageOriginType } = {}) {
  if (target.flags.dead || target.flags.escaped || target.flags.downed) return { accepted: false, restored: 0, netHpGain: 0 }
  if (passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery)) return { accepted: false, restored: 0, netHpGain: 0 }

  const hpBefore = target.attrs.hp
  // 独立治疗公式可自行计入治疗能力，同时仍接受通用施疗与受疗修正。
  const rawAmount = floorAtLeast(MIN_DAMAGE, power + (fixedBase || !includeHealPower ? 0 : effectiveAttrs(source).healPower))
  const calculationOrigin = effectOrigin(ctx);
  const dealtAdd = calculationOrigin === DamageOrigin.HookDerived
    ? 0
    : passiveSkills(ctx.skills, source).reduce((sum, skill) => sum + (skill.innate?.healDealtAdd ?? 0), 0)
  const amount = rawAmount * (1 + dealtAdd)
  const isPrimary =
    ctx.currentAction?.primaryTargetId !== undefined && target.id === ctx.currentAction.primaryTargetId
  const taken = healTakenFactor(target) * (fixedBase ? 1 : healDealtFactor(source))
  const hooked = ctx.hooks.emit(HookName.OnHealCalc, {
    origin: calculationOrigin,
    source,
    target,
    heal: amount * taken,
    healBase: amount,
    skillId: ctx.currentAction?.skillId,
    isPrimary,
  })
  const finalHeal = floorAtLeast(0, (fixedBase ? amount * taken : hooked.heal ?? amount * taken) * (ctx.rules.hpRecoveryMultiplier?.(ctx.state) ?? 1))
  const remainingHeal = absorbControlBarrier(ctx, target, finalHeal, StatusRemoveReason.BarrierMelted)
  const hpAfter = Math.min(recoverableHp(target), target.attrs.hp + remainingHeal);
  const restored = commitHealing(ctx, source, target, hpAfter, origin, isPrimary);
  return { accepted: finalHeal > 0, restored, netHpGain: target.attrs.hp - hpBefore }
}

function commitHealing(ctx: BattleContext, source: Unit, target: Unit, hpAfter: number,
  origin: DamageOriginType, isPrimary?: boolean): number {
  const restored = Math.max(0, hpAfter - target.attrs.hp);
  target.attrs.hp = hpAfter;
  if (restored > 0) {
    ctx.emit({ type: EventType.Heal, sourceId: source.id, targetId: target.id, amount: restored, hpAfter });
    ctx.hooks.emit(HookName.AfterHeal, {
      source, target, heal: restored, skillId: ctx.currentAction?.skillId, origin, isPrimary,
    });
  }
  return restored;
}

function needsRevive(ctx: BattleContext, target: Unit, natural: boolean): boolean {
  if (target.flags.escaped) return false
  if (!natural && passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery)) return false
  return target.flags.downed || target.flags.dead || target.attrs.hp <= 0
}

export function canRevive(ctx: BattleContext, target: Unit, natural = false): boolean {
  return needsRevive(ctx, target, natural) && !isReviveBlocked(ctx, target)
}

export function applyRevive(ctx: BattleContext, source: Unit, target: Unit, hp: number, natural = false): boolean {
  if (!needsRevive(ctx, target, natural)) return false
  if (isReviveBlocked(ctx, target)) {
    failAction(ctx, source.id, FailReason.ReviveBlocked)
    return false
  }
  restoreRevivedHp(ctx, source, target, hp * (ctx.rules.hpRecoveryMultiplier?.(ctx.state) ?? 1))
  return true
}

function restoreRevivedHp(ctx: BattleContext, source: Unit, target: Unit, amount: number): number {
  const restored = Math.max(MIN_HP, Math.min(recoverableHp(target), Math.floor(amount)))
  target.attrs.hp = restored
  target.flags.downed = false
  target.flags.dead = false
  target.flags.revivedRound = ctx.state.round
  ctx.emit({ type: EventType.UnitRevived, unitId: target.id, hp: restored })
  ctx.emit({ type: EventType.Heal, sourceId: source.id, targetId: target.id, amount: restored, hpAfter: restored })
  return restored
}

/** 精确恢复气血：不读取 healPower 与施疗/受疗倍率，仍受规则级恢复倍率影响。 */
export function applyHpRestore(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  amount: number,
  options: { revive?: boolean; clearStatuses?: boolean; allowFatal?: boolean } = {},
): number {
  if (target.flags.escaped) return 0
  if (passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery)) return 0
  amount *= ctx.rules.hpRecoveryMultiplier?.(ctx.state) ?? 1
  if (options.revive && target.attrs.hp <= 0) {
    if (isReviveBlocked(ctx, target)) {
      failAction(ctx, source.id, FailReason.ReviveBlocked)
      return 0
    }
    if (options.clearStatuses) clearCombatStatuses(ctx, target)
    return restoreRevivedHp(ctx, source, target, amount)
  }
  if (!isStanding(target) && !(options.allowFatal && target.attrs.hp <= 0 && !target.flags.downed && !target.flags.dead && !target.flags.benched)) return 0
  const restored = Math.max(0, Math.min(recoverableHp(target) - target.attrs.hp, Math.floor(amount)))
  if (restored <= 0) return 0
  return commitHealing(ctx, source, target, target.attrs.hp + restored, effectOrigin(ctx));
}

/** Cost paid directly by the affected unit without triggering hit reactions. */
export function spendNonlethalHp(ctx: BattleContext, unit: Unit, amount: number): number {
  const spend = Math.min(Math.max(0, unit.attrs.hp - 1), Math.max(0, Math.floor(amount)));
  if (spend <= 0) return 0;
  unit.attrs.hp -= spend;
  recordHpLoss(ctx, unit, spend);
  ctx.emit({ type: EventType.HpCost, unitId: unit.id, amount: spend, hpAfter: unit.attrs.hp });
  return spend;
}

export function applyMpDamage(ctx: BattleContext, source: Unit, target: Unit, amount: number): void {
  if (!isStanding(target)) return
  const lost = Math.max(0, Math.min(target.attrs.mp, Math.floor(amount)))
  target.attrs.mp -= lost
  if (lost > 0) {
    ctx.emit({ type: EventType.MpDamage, sourceId: source.id, targetId: target.id, amount: lost, mpAfter: target.attrs.mp })
  }
}

/** 中立伤势增减入口；正数增加、负数恢复，均不视为伤害或治疗。 */
export function changeWound(ctx: BattleContext, source: Unit, target: Unit, amount: number): void {
  if (target.flags.dead || target.flags.escaped) return
  const before = target.wound
  target.wound = Math.max(0, Math.min(target.attrs.maxHp - MIN_HP, before + Math.floor(amount)))
  if (target.wound === before) return
  const hpBefore = target.attrs.hp
  target.attrs.hp = Math.min(target.attrs.hp, recoverableHp(target))
  recordHpLoss(ctx, target, hpBefore - target.attrs.hp)
  ctx.emit({ type: EventType.WoundChanged, sourceId: source.id, targetId: target.id, before, after: target.wound, hpAfter: target.attrs.hp, recoverableHpAfter: recoverableHp(target) })
}

/** 原目标死亡/隐身时转火：按敌方站位取下一个可打的存活者。 */
export function resolveAliveTarget(
  ctx: BattleContext,
  source: Unit,
  targetId: string | undefined,
  _skill?: SkillDef,
): Unit | undefined {
  void _skill
  const current = targetId ? tryUnit(ctx.state, targetId) : undefined
  if (
    current &&
    isStanding(current) &&
    current.side !== source.side &&
    !isUntargetableBy(ctx, source, current)
  ) {
    return current
  }

  const fallback = ctx.state.units
    .filter((u) => u.side !== source.side && isStanding(u) && !isUntargetableBy(ctx, source, u))
    .sort((a, b) => a.slot - b.slot)[0]
  if (fallback && current && current.id !== fallback.id) {
    ctx.emit({ type: EventType.Retarget, unitId: source.id, from: current.id, to: fallback.id })
  } else if (fallback && !current && targetId) {
    ctx.emit({ type: EventType.Retarget, unitId: source.id, from: targetId, to: fallback.id })
  }
  return fallback
}
