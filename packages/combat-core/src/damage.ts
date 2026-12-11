import { barriersOf, statusesOf } from './effect-instances.js';
/**
 * 单次打击：命中 → 公式 → 必杀/波动/防御 → 扣血。
 * 修炼、师门项、分灵都在 rules.baseDamage 里算，这里只把 skillLevel / 人数传过去。
 */
import { combatModifiers, modifierValue, isReviveBlocked } from './modifiers.js';
import { evalExpr } from './expr.js';
import { recordHpLoss } from './hp-loss.js';
import { readMemory, storeMemory } from './memory.js';
import { changeResource } from './resources.js';
import { skillOf, passiveSkills } from "./skills.js"
import { BUILTIN_SKILL_ID, MIN_DAMAGE, MIN_HP, NORMAL_ATTACK_COEFF } from "./constants.js"
import { absorbBarriers, absorbControlBarrier } from "./barriers.js"
import { effectOrigin, failAction, type BattleContext, type FatalHit } from "./context.js"
import { DamageKind, DamageOrigin, EventType, FailReason, FormulaFamily, HookName, SkillTag, StatusRemoveReason, TargetMode, TargetSide } from "./enums.js"
import { interceptHostileAction } from './action-guard.js';
import { atLeast, floorAtLeast } from "./math.js"
import { alliesOf, tryUnit } from "./unit-query.js"
import { breakStatusesOnDamage, clearCombatStatuses, removeStatus } from "./status-removal.js"
import { recordChance, resolveChance, spendRoundFact } from './chance.js';
import { changeStatusInstances, commandRestrictions, envFor, ordinaryBuffsForDispel, statusProvidesDefense } from './status.js'
import { isUntargetableBy, poolFor, targetCount } from "./targeting.js"
import type { DamageKind as DamageKindType, DamageOrigin as DamageOriginType } from './enums.js';
import type { CombatModifier, SchoolTerm, SkillDef, SpellImpactStatusEffects, SplashSpec, StrikeFacts, Unit } from './types.js';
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
  /** Measure net HP and control barrier loss across synchronous reactions. */
  trackTargetBalance?: boolean
}

type TargetDamage = NonNullable<StrikeFacts['targetDamage']>;

export type DamageReceipt = TargetDamage & {
  targetId: string;
  route: 'target' | 'protection' | 'status-share' | 'splash';
  origin: DamageOriginType;
  enteringHp: number;
  ordinaryBarrierAbsorbed: number;
  mpAbsorbed: number;
  controlBarrierAbsorbed: number;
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
  route?: DamageReceipt['route'] | 'quiet-share';
};

export type StrikeResult = {
  /** Present only when the caller asks for the net effect across reactions. */
  targetBalanceLoss?: number;
} & (
  | { outcome: 'missed' | 'intercepted' | 'guarded' | 'converted-to-healing' }
  | (StrikeFacts & { outcome: 'hit' })
);

/** Settle a segment. An optional receiver records allocations in settlement order. */
export function resolveStrike(ctx: BattleContext, input: StrikeInput, receipts?: DamageReceipt[]): StrikeResult {
  const balance = input.trackTargetBalance ? targetBalance(input.target) : undefined;
  const result = strike(ctx, input, receipts);
  if (balance !== undefined) result.targetBalanceLoss = Math.max(0, balance - targetBalance(input.target));
  return result;
}

function targetBalance(target: Unit): number {
  return barriersOf(target).reduce((total, barrier) => total + (barrier.absorbsHealing ? barrier.current : 0), target.attrs.hp);
}

function strike(ctx: BattleContext, input: StrikeInput, receipts?: DamageReceipt[]): StrikeResult {
  // 物理才会触发保护；法术不拦。危机保护未实现。
  const { source, target, kind } = input;
  const defaultOrigin = effectOrigin(ctx);
  const origin = input.origin ?? defaultOrigin;
  const silent = origin !== DamageOrigin.ActionDirect || defaultOrigin === DamageOrigin.HookDerived;

  const skillId = input.skillId ?? ctx.currentAction?.skillId
  const skill = skillId ? skillOf(ctx.skills, source, skillId) : undefined
  if (kind === DamageKind.Physical && !silent && !ctx.invocations?.length &&
      !input.healInstead && ctx.currentAction?.sourceId === source.id)
    ctx.currentAction.physicalStrikeAttempts = (ctx.currentAction.physicalStrikeAttempts ?? 0) + 1
  const spellAttack = !silent && !ctx.invocations?.includes('attack-sequence') && !input.healInstead && source.side !== target.side &&
    skill?.tags.includes(SkillTag.Spell) && !skill.tags.includes(SkillTag.Physical);
  if (spellAttack) storeMemory(target, 'spellAttackedRound', ctx.state.round, ctx.state.round, 2, source.id);
  if (!input.healInstead && (input.segmentIndex ?? 0) === 0 && interceptHostileAction(ctx, source, target, skillId, origin, kind))
    return { outcome: 'intercepted' };
  let dispelledBeforeImpact: number | undefined;
  let impactDispelLimit: number | undefined;
  let resultFactor = input.resultFactor ?? 1;
  const isPrimary = input.isPrimary ?? (ctx.currentAction?.primaryTargetId !== undefined && target.id === ctx.currentAction.primaryTargetId)
  const strikeContext = { source, target, kind, skillId, isPrimary, origin };
  if (!input.checkHit && kind === DamageKind.Spell && input.beforeSpellImpact && (!input.beforeSpellImpact.primaryOnly || isPrimary)) {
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
      changeStatusInstances(ctx, target, statuses, {
        operation: 'remove', reason: StatusRemoveReason.Dispel, source, matchReplacement: true,
      });
      dispelledBeforeImpact = statuses.length;
    }
  }
  const src = effectiveAttrs(source)
  const dst = effectiveAttrs(target)
  const modifiers = combatModifiers(ctx, source, { target, skill, skillId, kind, origin, percentageDamage: input.percentageDamage })
  const defenseModifiers = combatModifiers(ctx, target, { target: source, skill, skillId, kind, origin, percentageDamage: input.percentageDamage })
  if (input.checkHit) src.hit += modifierValue(modifiers, 'hitAdd', source, target, skill, ctx)
  src.magicAtk += (input.magicAttackAdd ?? 0) + modifierValue(modifiers, 'magicAttackAdd', source, target, skill, ctx)
  src.physicalAtk += modifierValue(modifiers, 'physicalAttackAdd', source, target, skill, ctx)
  dst.physicalDef += modifierValue(defenseModifiers, 'physicalDefenseAdd', target, source, skill, ctx)
  dst.magicDef += modifierValue(defenseModifiers, 'magicDefenseAdd', target, source, skill, ctx)
  const protector = kind === DamageKind.Physical && !input.healInstead && !skill?.ignoreProtection && !modifiers.some(m => m.ignoreProtection)
    ? findProtector(ctx, target) ?? (origin === DamageOrigin.ActionDirect ? tryOwnedPetProtection(ctx, target) : undefined)
    : undefined;
  if (protector) ctx.emit({ type: EventType.ProtectTrigger, protectorId: protector.id, originalTargetId: target.id })

  if (input.checkHit && !rollAttackHit(ctx, source, target, src, dst, skillId)) return { outcome: 'missed' }
  if (kind === DamageKind.Physical && !input.healInstead && !input.percentageDamage && !silent &&
      !ctx.invocations?.length && source.side !== target.side &&
      guardPhysicalSegment(ctx, input)) return { outcome: 'guarded' }
  if (spellAttack) storeMemory(target, 'spellHitRound', ctx.state.round, ctx.state.round, 1, source.id);

  const fury = kind === DamageKind.Physical && ctx.rng.chance(src.physicalFuryRate + modifierValue(modifiers, 'physicalFuryChanceAdd', source, target, skill, ctx))
  const critChance = kind === DamageKind.Fixed ? 0 : kind === DamageKind.Physical ? src.critRate : src.spellCritRate
  let burstFactor = 1
  if (kind === DamageKind.Physical && !input.healInstead) {
    for (const passive of passiveSkills(ctx.skills, source)) {
      const burst = passive.innate?.physicalBurst
      if (!burst || (origin !== DamageOrigin.ActionDirect && !burst.derivedSkillIds?.includes(skillId ?? ''))) continue
      if (recordChance(ctx, `${passive.id}.burst`, source, burst.chance, target)) { burstFactor = burst.factor; break }
    }
  }
  const critRoll = burstFactor !== 1 ? undefined : ctx.hooks.emit(HookName.OnCritRoll, {
    ...strikeContext,
    chance: critChance + (input.critChanceAdd ?? 0) + modifierValue(modifiers, 'critChanceAdd', source, target, skill, ctx),
  })
  const crit = kind === DamageKind.Fixed || burstFactor !== 1 ? false : critRoll?.crit ?? ctx.rng.chance(Math.min(1, Math.max(0, critRoll?.chance ?? critChance)))

  const defenseIgnoreHook = ctx.hooks.emit(HookName.OnDefenseIgnoreCalc, {
    ...strikeContext,
    percentageDamage: input.percentageDamage,
    defenseIgnore: (input.defenseIgnore ?? 0) + modifierValue(modifiers, 'defenseIgnoreAdd', source, target, skill, ctx) + (kind === DamageKind.Physical
      ? statusesOf(source).reduce((sum, status) => sum + (ctx.statusDefs.get(status.id)?.physicalDefenseIgnore ?? 0), 0)
      : 0),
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
  if (kind !== DamageKind.Fixed) raw = applyFluctuation(ctx, raw, kind, source)
  if (input.healInstead) {
    emitHit(ctx, source, target, kind, crit, fury)
    recoverHp(ctx, source, target, raw * resultFactor * resultCritFactor, { mode: 'heal', fixedBase: true })
    return { outcome: 'converted-to-healing' }
  }
  const defendFactor = kind === DamageKind.Physical && target.flags.defending
    ? input.defendFactor ?? ctx.rules.formulas.defendPhysicalFactor : undefined;
  if (defendFactor !== undefined) raw = floorAtLeast(MIN_DAMAGE, raw * defendFactor);
  raw = floorAtLeast(MIN_DAMAGE, raw * damageTakenFactor(target, kind))
  raw *= modifiers.reduce((factor, modifier) => Math.min(factor, modifier.damagePenaltyFactor ?? 1), 1)

  const hooked = ctx.hooks.emit(HookName.OnHitCalc, {
    ...strikeContext,
    percentageDamage: input.percentageDamage,
    damage: raw,
  })
  const action = ctx.currentAction;
  if (origin === DamageOrigin.ActionDirect && kind !== DamageKind.Fixed && source.side !== target.side) {
    const matched = [source, target].flatMap(owner => statusesOf(owner).flatMap(status => {
      const def = ctx.statusDefs.get(status.id)?.directStrikeFactor;
      const snapshot = status.directStrikeFactor;
      if (!def || !snapshot || Boolean(def.incoming) !== (owner === target) ||
          (def.requireKind !== undefined && def.requireKind !== kind) ||
          (def.ownApplicationOnly && owner.id !== status.sourceId) ||
          (action?.targetIds.length ?? 1) < snapshot.minTargets) return [];
      return [{ status, snapshot, consume: !!def.consumeAfterAction }];
    })).sort((a, b) => Number(a.consume) - Number(b.consume));
    for (const { status, snapshot, consume } of matched) {
      hooked.damageResultFactor = (hooked.damageResultFactor ?? 1) * snapshot.factor;
      if (consume && action?.sourceId === source.id) (action.damageFactorStatusesUsed ??= new Set()).add(status);
    }
  }
  const repeatFactor = kind === DamageKind.Spell && ctx.currentAction?.sourceId === source.id
    ? ctx.currentAction.spellRepeatFactor ?? 1 : 1
  let relationFactor = 1
  if (kind === DamageKind.Physical || kind === DamageKind.Spell) {
    const sourcePassives = passiveSkills(ctx.skills, source)
    const targetPassives = passiveSkills(ctx.skills, target)
    if (targetPassives.some(s => s.innate?.delayedRevivalRounds))
      for (const s of sourcePassives) relationFactor *= s.innate?.damageToDelayedRevival ?? 1
    if (sourcePassives.some(s => s.innate?.delayedRevivalRounds))
      for (const s of targetPassives) relationFactor *= s.innate?.damageFromDelayedRevival ?? 1
  }
  let dealtFactor = 1
  if (kind !== DamageKind.Fixed) {
    for (const status of statusesOf(source)) {
      const def = ctx.statusDefs.get(status.id)
      dealtFactor *= (kind === DamageKind.Physical ? def?.damageDealtPhysical : def?.damageDealtSpell) ?? 1
    }
  }
  const sourceBoundFactor = sourceBoundDamageTakenFactor(ctx, target, source)
  const damageResultFactor = modifiers.reduce((factor, modifier) => factor * evalExpr(modifier.damageResultFactor ?? 1, { source, target, state: ctx.state, actionTargetIds: ctx.currentAction?.targetIds, skills: ctx.skills, statusDefs: ctx.statusDefs, skillLevel: input.skillLevel ?? source.level, targets: input.targetCount ?? 1 }), 1)
  const scaledResult = ((hooked.damage ?? raw) * (1 + modifierValue(modifiers, 'damageBonus', source, target, skill, ctx)) + modifierValue(modifiers, 'damageAdd', source, target, skill, ctx)) * repeatFactor * relationFactor * dealtFactor * sourceBoundFactor * resultFactor * resultCritFactor * burstFactor * damageResultFactor;
  const result = input.resultPercent === undefined ? scaledResult : scaledResult * input.resultPercent / 100;
  const takenFactor = damageTakenFactor(target, kind);
  const flatResult = input.resultAddBeforeMitigation ?? 0;
  // Physical result additions share the strike’s mitigation without triggering a second hit.
  const physicalMitigation = kind === DamageKind.Physical ? (defendFactor ?? 1) * sourceBoundFactor : 1;
  const flatBeforeMitigation = flatResult * takenFactor * physicalMitigation;
  const received = incomingDamage(ctx, source, target, skill, defenseModifiers, result + flatBeforeMitigation);
  const amount = floorAtLeast(MIN_DAMAGE, (received + (hooked.finalDamageAdd ?? 0)) * (hooked.damageResultFactor ?? 1));
  emitHit(ctx, source, target, kind, crit, fury)

  const damage = { kind, origin, silent, cannotKill: input.cannotKill, percentageDamage: input.percentageDamage };
  let targetAmount = amount
  if (protector) {
    const keep = ctx.rules.protectionTargetRatio ?? 0
    settleDamage(ctx, source, protector, Math.floor(amount * (1 - keep)), { ...damage, route: 'protection' }, receipts);
    targetAmount = Math.floor(amount * keep * (1 + modifierValue(modifiers, 'protectedDamageBonus', source, target, skill, ctx)))
  }
  const barrierFactor = 1 + modifierValue(modifiers, 'barrierDamageBonus', source, target, skill, ctx)
  const barrierDrainBonus = modifierValue(modifiers, 'barrierDrainBonus', source, target, skill, ctx)
  const directPhysical = kind === DamageKind.Physical && !silent && !input.percentageDamage &&
    !ctx.invocations?.length && source.side !== target.side &&
    ctx.currentAction?.sourceId === source.id;
  if (directPhysical) {
    const hitTargets = (ctx.currentAction!.physicalHitTargets ??= []);
    if (!hitTargets.includes(target.id)) hitTargets.push(target.id);
  }
  const settlement = settleDamage(ctx, source, target, targetAmount, {
    ...damage, route: 'target', barrierFactor, barrierDrainBonus,
    directPhysicalStrike: directPhysical ? { skillId, isPrimary } : undefined,
    hitResourceFactor: modifiers.reduce((factor, modifier) => factor * (modifier.hitResourceFactor ?? 1), 1),
  }, receipts);
  const hpDamage = settlement?.hpDamage ?? 0;
  if (ctx.currentAction?.sourceId === source.id && origin === DamageOrigin.ActionDirect && !input.percentageDamage) {
    if (isPrimary) ctx.currentAction.primaryHpDamage = (ctx.currentAction.primaryHpDamage ?? 0) + hpDamage;
    if (kind !== DamageKind.Fixed && hpDamage > 0) {
      const targets = (ctx.currentAction.incomingAttackTargetIds ??= []);
      if (!targets.includes(target.id)) targets.push(target.id);
    }
  }
  if (!silent) {
    // 溅射继承本击的最终结果；不重新命中、暴击、减防或递归触发溅射。
    const derived: DamagePacket = { kind, origin: DamageOrigin.HookDerived, route: 'splash' };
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
          settleDamage(ctx, source, recipient, Math.floor(amount * modifier.splash.factor), derived, receipts);
        }
      }
      if (modifier.mirrorToTargetPet && target.kind === 'player') {
        for (const pet of ctx.state.units.filter(u => u.ownerId === target.id && u.kind === 'pet' && isStanding(u)))
          settleDamage(ctx, source, pet, amount, derived, receipts);
      }
    }
  }
  if (input.mpDamageRatio !== undefined && hpDamage > 0) {
    changeResource(ctx, source, target, { kind: 'mp', operation: 'drain', amount: hpDamage * input.mpDamageRatio, allowDowned: true });
  }
  if (!silent) {
    const hit = { ...strikeContext, damage: amount, unprotectedDamage: targetAmount, crit, hpDamage,
      percentageDamage: input.percentageDamage };
    ctx.hooks.emit(HookName.AfterStrike, { ...hit })
    if (hpDamage > 0) ctx.hooks.emit(HookName.AfterHit, hit)
  }
  return { outcome: 'hit', targetDamage: settlement, dispelledBeforeImpact, impactDispelLimit };
}

function emitHit(ctx: BattleContext, source: Unit, target: Unit, kind: DamageKindType, crit: boolean, fury: boolean): void {
  ctx.emit({ type: EventType.Hit, sourceId: source.id, targetId: target.id, kind, crit, fury });
}

/** A guard stops one landed segment; an effect returned by it cannot trigger another guard. */
function guardPhysicalSegment(ctx: BattleContext, input: StrikeInput): boolean {
  const action = ctx.currentAction;
  if (!action) return false;
  const { source: attacker, target: defender } = input;
  const guards = statusesOf(defender).flatMap(status => {
    const def = ctx.statusDefs.get(status.id);
    return def?.physicalGuard ? [{ def, guard: def.physicalGuard }] : [];
  }).sort((a, b) => Number(Boolean(b.guard.barrierId)) - Number(Boolean(a.guard.barrierId)));
  if (!guards.length) return false;
  const modifiers = combatModifiers(ctx, defender, { target: attacker, kind: DamageKind.Physical });
  for (const { def, guard } of guards) {
    const key = 'physicalGuard:' + def.id;
    if (readMemory(defender, key) === ctx.state.round) continue;
    if (guard.barrierId) {
      if (!barriersOf(defender).some(barrier => barrier.id === guard.barrierId && barrier.current > 0)) continue;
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
    storeMemory(defender, key, ctx.state.round, ctx.state.round, 1);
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
  const followUp = statusesOf(source).flatMap(status => {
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
    (ally) => (ally.flags.protecting === target.id || statusesOf(target).some(s => s.sourceId === ally.id && ctx.statusDefs.get(s.id)?.protectsTarget)) && isStanding(ally) && ally.id !== target.id,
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
  const physicalDef = input.kind === DamageKind.Physical
    ? Math.max(0, dst.physicalDef - Math.max(0, input.defenseSubtract ?? 0)) : dst.physicalDef;
  const effectiveTarget = withAttrs(target, {
    ...dst,
    physicalDef: input.kind === DamageKind.Physical && defenseIgnore > 0
      ? Math.floor(physicalDef * (1 - defenseIgnore)) : physicalDef,
    magicDef: input.kind === DamageKind.Spell && defenseIgnore > 0
      ? Math.floor(dst.magicDef * (1 - defenseIgnore)) : dst.magicDef,
  });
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
  for (const status of statusesOf(target)) {
    const candidate = ctx.statusDefs.get(status.id)?.mpShieldRatio ?? 0
    if (candidate > ratio) { ratio = Math.min(1, candidate); statusId = status.id }
  }
  const absorbed = Math.min(Math.floor(Math.max(0, amount) * ratio), Math.max(0, Math.floor(target.attrs.mp)))
  if (absorbed > 0)
    changeResource(ctx, target, target, { kind: 'mp', operation: 'pay', amount: absorbed, absorption: { statusId } });
  return amount - absorbed
}

/** Settle periodic fixed damage with optional ordinary barrier absorption. */
export function applyDotDamage(ctx: BattleContext, source: Unit, target: Unit, amount: number, affectsBarriers: boolean): void {
  settleDamage(ctx, source, target, amount, { kind: DamageKind.Fixed, origin: DamageOrigin.Status, dotAffectsBarriers: affectsBarriers });
}

function sourceBoundDamageTakenFactor(ctx: BattleContext, target: Unit, source: Unit): number {
  return statusesOf(target).reduce((factor, status) => factor *
    (status.sourceId === source.id ? ctx.statusDefs.get(status.id)?.damageTakenFromSource ?? 1 : 1), 1)
}

function incomingDamage(ctx: BattleContext, source: Unit, target: Unit, skill: SkillDef | undefined,
  modifiers: CombatModifier[], damage: number): number {
  const factor = Math.max(0, 1 + modifierValue(modifiers, 'damageTakenBonus', target, source, skill, ctx));
  return damage * factor + modifierValue(modifiers, 'damageTakenAdd', target, source, skill, ctx);
}

/** Apply an already rolled result with the recipient's own damage reductions and absorption. */
export function applySplashDamage(ctx: BattleContext, source: Unit, target: Unit, amount: number, kind: DamageKindType): void {
  const origin = DamageOrigin.HookDerived
  const skillId = ctx.currentAction?.skillId
  const skill = skillId ? skillOf(ctx.skills, source, skillId) : undefined
  const modifiers = combatModifiers(ctx, target, { target: source, skill, skillId, kind, origin })
  const typedDamage = Math.floor(amount * damageTakenFactor(target, kind))
  const reduced = Math.floor(incomingDamage(ctx, source, target, skill, modifiers,
    typedDamage * sourceBoundDamageTakenFactor(ctx, target, source)));
  if (reduced <= 0) return;
  settleDamage(ctx, source, target, reduced, { kind, origin, notifyDamageReceived: true });
}

function settleDamage(
  ctx: BattleContext, source: Unit, target: Unit, amount: number, packet: DamagePacket, receipts?: DamageReceipt[],
): TargetDamage | undefined {
  if (!isStanding(target)) return;
  const { kind, origin, percentageDamage = false } = packet;
  const skill = ctx.currentAction?.skillId ? skillOf(ctx.skills, source, ctx.currentAction.skillId) : undefined
  const finalModifiers = combatModifiers(ctx, target, { target: source, skill, skillId: skill?.id, kind, origin, percentageDamage })
  const received = Math.max(0, Math.floor(amount * Math.max(0, 1 + modifierValue(finalModifiers, 'allDamageTakenBonus', target, source, skill, ctx))))
  const kept = redirectOverflow(ctx, source, target, received, kind, origin, receipts)
  return settleDamagePortion(ctx, source, target, kept, packet, receipts, finalModifiers.some(modifier => modifier.deferFatalRetaliation));
}

/** Apply an allocated amount once. Status sharing starts here, after allocation and recipient modifiers. */
function settleDamagePortion(
  ctx: BattleContext, source: Unit, target: Unit, amount: number, packet: DamagePacket,
  receipts?: DamageReceipt[], mayDeferFatal = false,
): TargetDamage | undefined {
  const { kind, origin, silent = origin !== DamageOrigin.ActionDirect, cannotKill,
    barrierFactor, barrierDrainBonus, dotAffectsBarriers, directPhysicalStrike,
    percentageDamage = false, hitResourceFactor = 1, notifyDamageReceived, route } = packet;
  const redirected = route === 'status-share' || route === 'quiet-share';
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
  const hpBefore = target.attrs.hp;
  const appliedToHp = deferFatal || cannotKill
    ? Math.min(enteringHp, Math.max(0, hpBefore - MIN_HP))
    : enteringHp
  const hpAfter = Math.max(0, hpBefore - appliedToHp);
  const hpDamage = hpBefore - hpAfter;
  if (action) {
    if (absorbedBeforeHp > 0 || appliedToHp > 0) {
      if (kind !== DamageKind.Fixed) action.hasPhysicalOrSpellImpact = true;
      if (!ctx.invocations?.length && source.side !== target.side)
        storeMemory(source, 'lastDamagingActionRound', ctx.state.round, ctx.state.round, 2);
    }
    const impact = absorbedBeforeHp + hpBefore - hpAfter;
    if (impact > 0 || spellHit) {
      const total = action.impacts[target.id] ??= { amount: 0, spellHits: 0 };
      if (impact > 0) total.amount += impact;
      if (spellHit) total.spellHits++;
    }
  }
  const defeated = appliedToHp <= 0 ? false : commitHpDamage(ctx, source, target, hpAfter, enteringHp, kind, route === 'quiet-share' ? undefined : () => {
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
  if (directPhysicalStrike && defeated) {
    storeMemory(source, 'lastDirectPhysicalKillRound', ctx.state.round, ctx.state.round, 6);
    ctx.hooks.emit(HookName.OnDirectPhysicalKill, { source, target, kind, origin, ...directPhysicalStrike });
  }
  if (route !== 'target' && !receipts) return;
  const result = { hpDamage: appliedToHp <= 0 ? 0 : hpDamage, defeated,
    overkill: defeated ? Math.max(0, enteringHp - hpBefore) : 0 };
  receipts?.push({
    ...result,
    targetId: target.id,
    route: redirected ? 'status-share' : route ?? 'target',
    origin,
    enteringHp,
    ordinaryBarrierAbsorbed: amount - afterBarriers,
    mpAbsorbed: afterBarriers - afterMp,
    controlBarrierAbsorbed: afterMp - enteringHp,
  });
  return result;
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
  kind: DamageKindType, onDamage?: () => void, fatal?: Omit<FatalHit, 'source'>,
): boolean {
  const hpDamage = target.attrs.hp - hpAfter;
  target.attrs.hp = hpAfter;
  recordHpDamage(ctx, target, hpDamage, source);
  if (source) ctx.emit({ type: EventType.Damage, sourceId: source.id, targetId: target.id, amount: enteringHp, hpAfter, kind });
  onDamage?.();
  if (!(hpAfter <= 0) || target.flags.downed || target.flags.dead) return false;
  const skillId = fatal && 'skillId' in fatal ? fatal.skillId : ctx.currentAction?.skillId;
  const defeat = ctx.applyHpZero(target, { ...fatal, source, skillId });
  const defeated = target.flags.downed || target.flags.dead;
  if (fatal?.directPhysical && defeated && defeat?.outcome === 'defeated') defeat.outcome = 'directPhysical';
  return defeated;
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
  receipts?: DamageReceipt[],
): number {
  const inst = statusesOf(target).find((s) => ctx.statusDefs.get(s.id)?.redirectTaken)
  const spec = inst ? ctx.statusDefs.get(inst.id)?.redirectTaken : undefined
  if (!inst || !spec) return amount
  const caster = tryUnit(ctx.state, inst.sourceId)
  if (spec.activeHostileOnly &&
    (origin !== DamageOrigin.ActionDirect || source.side === target.side ||
      !caster || !isStanding(caster) || caster.id === target.id)) return amount
  const kept = atLeast(0, Math.floor(amount * spec.keep))
  const bounced = atLeast(0, Math.floor(amount * spec.toCaster))
  if (caster && isStanding(caster) && caster.id !== target.id && bounced > 0)
    settleDamagePortion(ctx, source, caster, bounced, { kind, origin, route: spec.activeHostileOnly ? 'quiet-share' : 'status-share' }, receipts);
  return kept
}

type HealPolicy = { mode: 'heal'; fixedBase?: boolean; includeHealPower?: boolean; origin?: DamageOriginType };
type RecoveryPolicy = HealPolicy | { mode: 'restore'; revive?: boolean; clearStatuses?: boolean } | { mode: 'revive'; natural?: boolean };
type RecoveryResult = Readonly<{ accepted: boolean; restored: number; netHpGain: number; revived: boolean }>;
const noRecovery: RecoveryResult = Object.freeze({ accepted: false, restored: 0, netHpGain: 0, revived: false });

function healingPower(ctx: BattleContext, source: Unit, target: Unit, power: number, policy: HealPolicy, isPrimary: boolean): number {
  // 独立治疗公式可自行计入治疗能力，同时仍接受通用施疗与受疗修正。
  const rawAmount = floorAtLeast(MIN_DAMAGE, power + (policy.fixedBase || policy.includeHealPower === false ? 0 : effectiveAttrs(source).healPower))
  const calculationOrigin = effectOrigin(ctx);
  const dealtAdd = calculationOrigin === DamageOrigin.HookDerived
    ? 0
    : passiveSkills(ctx.skills, source).reduce((sum, skill) => sum + (skill.innate?.healDealtAdd ?? 0), 0)
  const amount = rawAmount * (1 + dealtAdd)
  const taken = healTakenFactor(target) * (policy.fixedBase ? 1 : healDealtFactor(source))
  const hooked = ctx.hooks.emit(HookName.OnHealCalc, {
    origin: calculationOrigin,
    source,
    target,
    heal: amount * taken,
    healBase: amount,
    skillId: ctx.currentAction?.skillId,
    isPrimary,
  })
  return policy.fixedBase ? amount * taken : hooked.heal ?? amount * taken;
}

function allowsRecovery(ctx: BattleContext, target: Unit, natural = false): boolean {
  return !target.flags.escaped && (natural || !passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery));
}

function needsRevive(target: Unit): boolean {
  return target.flags.downed || target.flags.dead || target.attrs.hp <= 0;
}

export function canRevive(ctx: BattleContext, target: Unit, natural = false): boolean {
  return allowsRecovery(ctx, target, natural) && needsRevive(target) && !isReviveBlocked(ctx, target);
}

/** Compute the policy-specific input, then settle one recovery and its ordered events. */
export function recoverHp(ctx: BattleContext, source: Unit, target: Unit, power: number, policy: RecoveryPolicy): RecoveryResult {
  const { mode } = policy;
  if ((mode === 'heal' && (target.flags.dead || target.flags.downed)) ||
    !allowsRecovery(ctx, target, mode === 'revive' && policy.natural)) return noRecovery;
  const hpBefore = target.attrs.hp;
  const revived = mode === 'revive' ? needsRevive(target) : mode === 'restore' && !!policy.revive && hpBefore <= 0;
  if (mode === 'revive' && !revived) return noRecovery;

  const isPrimary = mode === 'heal' ? ctx.currentAction?.primaryTargetId === target.id : undefined;
  const healOrigin = mode === 'heal' ? policy.origin ?? effectOrigin(ctx) : undefined;
  let amount = mode === 'heal' ? healingPower(ctx, source, target, power, policy, isPrimary === true) : power;
  if (mode !== 'revive') amount *= ctx.rules.hpRecoveryMultiplier?.(ctx.state) ?? 1;
  if (revived) {
    if (isReviveBlocked(ctx, target)) {
      failAction(ctx, source.id, FailReason.ReviveBlocked);
      return noRecovery;
    }
    if (mode === 'restore' && policy.clearStatuses) clearCombatStatuses(ctx, target);
    if (mode === 'revive') amount *= ctx.rules.hpRecoveryMultiplier?.(ctx.state) ?? 1;
  }
  if (mode === 'restore' && !revived && !isStanding(target)) return noRecovery;
  const finalHeal = mode === 'heal' ? floorAtLeast(0, amount) : Math.floor(amount);
  const available = mode === 'heal' ? absorbControlBarrier(ctx, target, finalHeal, StatusRemoveReason.BarrierMelted) : finalHeal;
  const hp = target.attrs.hp;
  const cap = recoverableHp(target);
  const hpAfter = revived ? Math.max(MIN_HP, Math.min(cap, available))
    : mode === 'heal' ? Math.min(cap, hp + available) : hp + Math.max(0, Math.min(cap - hp, available));
  const restored = revived ? hpAfter : Math.max(0, hpAfter - hp);
  if (mode === 'restore' && restored <= 0) return noRecovery;
  target.attrs.hp = hpAfter;
  if (revived) {
    target.flags.downed = false;
    target.flags.dead = false;
    target.flags.revivedRound = ctx.state.round;
    ctx.emit({ type: EventType.UnitRevived, unitId: target.id, hp: restored });
  }
  if (revived || restored > 0) {
    ctx.emit({ type: EventType.Heal, sourceId: source.id, targetId: target.id, amount: restored, hpAfter });
    if (!revived) ctx.hooks.emit(HookName.AfterHeal, {
      source, target, heal: restored, skillId: ctx.currentAction?.skillId, origin: healOrigin ?? effectOrigin(ctx), isPrimary,
    });
  }
  return { accepted: mode === 'heal' ? finalHeal > 0 : restored > 0, restored, netHpGain: target.attrs.hp - hpBefore, revived };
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
): Unit | undefined {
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
  if (fallback && targetId && targetId !== fallback.id)
    ctx.emit({ type: EventType.Retarget, unitId: source.id, from: targetId, to: fallback.id })
  return fallback
}
