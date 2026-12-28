import { targetCooldownRemaining } from './cooldown.js';
import { barriersOf, statusesOf } from './effect-instances.js';
import { combatModifiers, modifierValue, isReviveBlocked } from './modifiers.js';
import { DEFAULT_TARGET_COUNT } from './constants.js';
import type { BattleContext, BattleReadContext } from './context.js';
import { resolveChance } from './chance.js';
import { EventType, TargetMode, TargetSide, UnitKind } from './enums.js';
import { evalExpr, skillLevelOf } from './expr.js';
import { acceptsHpRecovery, alliesOf, canForceAttackTarget, enemiesOf, isInjuredAlly, isHiddenFrom } from './unit-query.js';
import { passiveSkills } from './skills.js';
import { checkSkillRequirements } from './requirements.js';
import { allowsSelfCleanseTarget, canReserveStatusHp } from './status.js';
import { findStatus, statusCandidates } from './status-selection.js';
import type { CommandQueryMode, Expr, ExprEnv, SkillDef, SkillPayment, Unit } from './types.js';
import { effectiveSpeed, recoverableHp, resourceBalance, resourceOf } from './units.js';

export { injuredAllyTargets, selectableAllyTargets } from './unit-query.js';

export function compareLowestHp(a: Unit, b: Unit, preferGreaterHpDeficit = false): number {
  return a.attrs.hp / Math.max(1, a.attrs.maxHp) - b.attrs.hp / Math.max(1, b.attrs.maxHp) ||
    (preferGreaterHpDeficit ? recoverableHp(b) - b.attrs.hp - (recoverableHp(a) - a.attrs.hp) : 0) || a.slot - b.slot;
}

export function rankTargets(targets: readonly Unit[], rankBy: Expr, env: ExprEnv): Unit[] {
  return targets.map(target => ({ target, score: evalExpr(rankBy, { ...env, target }) }))
    .sort((a, b) => b.score - a.score || a.target.slot - b.target.slot)
    .map(entry => entry.target);
}

/** Only presence, life state and visibility cause target loss, not tactical changes such as a new seal. */
function targetLost(ctx: BattleReadContext, source: Unit, target: Unit, targeting?: SkillDef['targeting'], mode: CommandQueryMode = 'current'): boolean {
  const { capturedBy, benched, escaped, dead, downed } = target.flags;
  if (capturedBy || benched || escaped) return true;
  if ((dead && !targeting?.includeDead) || (downed && !targeting?.includeDowned)) return true;
  if ((targeting?.onlyDowned || targeting?.recoveryTarget === 'reviveNow') && !downed && !dead) return true;
  return mode === 'current' && targeting?.side !== TargetSide.Self && isHiddenFrom(ctx, source, target);
}

export function canAttackTarget(ctx: BattleReadContext, source: Unit, target: Unit, mode: CommandQueryMode = 'current'): boolean {
  return source.side !== target.side && !targetLost(ctx, source, target, undefined, mode);
}

export function resolveAttackTarget(ctx: BattleContext, source: Unit, id?: string): Unit | undefined {
  const current = ctx.state.units.find(unit => unit.id === id);
  if (current && canAttackTarget(ctx, source, current)) return current;
  const next = enemiesOf(ctx.state, source).find(unit => canAttackTarget(ctx, source, unit));
  if (next && id) ctx.emit({ type: EventType.Retarget, unitId: source.id, from: id, to: next.id });
  return next;
}

function canSelect(
  ctx: BattleReadContext,
  source: Unit,
  target: Unit,
  skill: SkillDef,
  mode: CommandQueryMode = 'current',
  blocked?: Map<string, number>,
): boolean {
  if (skill.targeting.maxHpRatio !== undefined && target.attrs.hp > target.attrs.maxHp * skill.targeting.maxHpRatio) return false;
  if (skill.targeting.excludeBarrier && barriersOf(target).some(b => b.current > 0)) return false;
  if (skill.targeting.excludeSelf && source.id === target.id) return false;
  if (statusesOf(target).some(status => skill.targeting.excludeStatusKinds?.includes(status.kind))) return false;
  if (statusesOf(target).some(status => status.sourceId === source.id && skill.targeting.excludeOwnedStatusKinds?.includes(status.kind))) return false;
  if (skill.targeting.excludeSealed && statusesOf(target).some(status => ctx.statusDefs.get(status.id)?.isSeal)) return false;
  if (skill.targeting.requireSealAppliedThisRound && !statusesOf(target).some(status =>
    status.appliedRound === ctx.state.round && ctx.statusDefs.get(status.id)?.isSeal)) return false;
  if (skill.targeting.requireKind && target.kind !== skill.targeting.requireKind) return false;
  if (skill.targeting.requireKinds && !skill.targeting.requireKinds.includes(target.kind)) return false;
  if (skill.targeting.requireOwnedPet && (target.kind !== 'pet' || target.ownerId !== source.id)) return false;
  if (targetLost(ctx, source, target, skill.targeting, mode)) return false;
  if (skill.targeting.requireRevivable &&
    (isReviveBlocked(ctx, target) ||
      passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery))) return false;
  if (
    skill.capture &&
    (skill.capture.targetMpCosts[target.id] === undefined ||
      ctx.state.units.filter((u) => u.flags.capturedBy === source.id).length >=
        skill.capture.capacity)
  )
    return false;
  const recovery = skill.targeting.recoveryTarget;
  if (recovery) {
    if (recovery === 'healable' && !acceptsHpRecovery(target, ctx.skills)) return false;
    const injured = () => isInjuredAlly(source, target, ctx.skills);
    const canReviveNow = () => target.flags.downed && target.flags.reviveAtRound === undefined &&
      !isReviveBlocked(ctx, target) && !passiveSkills(ctx.skills, target).some(passive => passive.innate?.rejectHpRecovery);
    if (recovery === 'injured' && !injured()) return false;
    if (recovery === 'reviveNow' && !canReviveNow()) return false;
    if (recovery === 'injuredOrReviveNow' && !(target.flags.downed ? canReviveNow() : injured())) return false;
  }
  const side = skill.targeting.side;
  const left = targetCooldownRemaining(target, skill, ctx.state.round);
  if (left) {
    blocked?.set(target.id, left);
    return false;
  }
  if (side === TargetSide.Self) return target.id === source.id;
  if (side === TargetSide.Enemy && target.side === source.side) return false;
  if (side === TargetSide.Ally && target.side !== source.side) return false;
  const { requireStatusIds, requireStatusKinds } = skill.targeting;
  if (requireStatusIds?.length && !findStatus(ctx, target, { statusIds: requireStatusIds })) return false;
  if (requireStatusKinds?.length && !findStatus(ctx, target, { kinds: requireStatusKinds })) return false;
  // Attached statuses never disqualify the primary attack.
  const only = skill.effects.length === 1 ? skill.effects[0] : undefined;
  if (only?.type === 'applyStatus' && !only.self && !canReserveStatusHp(ctx, target, only)) return false;
  if (skill.effects.some(effect => effect.type === 'changeStatuses' && effect.requireCandidates &&
      !statusCandidates(ctx, target, effect.selection, { source, skill, transfer: effect.change?.operation === 'transfer' }).length)) return false;
  return allowsSelfCleanseTarget(ctx, source, target, skill);
}

export function poolFor(
  ctx: BattleReadContext,
  source: Unit,
  skill: SkillDef,
  mode: CommandQueryMode = 'current',
  blocked?: Map<string, number>,
): Unit[] {
  const side = skill.targeting.side;
  let pool: Unit[];
  if (side === TargetSide.Self) pool = [source];
  else if (side === TargetSide.Enemy) pool = enemiesOf(ctx.state, source);
  else if (side === TargetSide.Ally) pool = alliesOf(ctx.state, source);
  else pool = ctx.state.units.filter((u) => !u.flags.escaped);

  if (skill.targeting.includeDowned) {
    const extra = ctx.state.units.filter((u) => {
      if (u.flags.escaped) return false;
      if (side === TargetSide.Enemy && u.side === source.side) return false;
      if (side === TargetSide.Ally && u.side !== source.side) return false;
      if (side === TargetSide.Self) return u.id === source.id;
      return u.flags.downed || u.flags.dead;
    });
    pool = [...pool, ...extra.filter((u) => !pool.includes(u))];
  }

  const legal = pool
    .filter((u) => canSelect(ctx, source, u, skill, mode, blocked))
    .sort((a, b) => a.slot - b.slot);
  if (skill.targeting.preferInjured) {
    const injured = legal.filter(target => isInjuredAlly(source, target, ctx.skills));
    if (injured.length) return injured;
  }
  return legal;
}

/** Add pool members after the incoming seats, keeping both lists' order. */
export function expandTargetSelection(selected: readonly Unit[], pool: readonly Unit[], count: number): Unit[] {
  const seen = new Set(selected.map(target => target.id));
  return [...selected, ...pool.filter(target => !seen.has(target.id))].slice(0, Math.max(0, Math.floor(count)));
}

export function targetCount(
  source: Unit,
  skill: SkillDef,
  fallbackTargets: number,
  ctx?: BattleContext,
): number {
  const raw = rawTargetCount(skill.targeting, {
    state: ctx?.state, skillLevel: skillLevelOf(source, skill.id), targets: fallbackTargets, source,
  });
  const bonus = ctx ? modifierValue(combatModifiers(ctx, source, { skill, skillId: skill.id }), 'targetCountAdd', source, undefined, skill, ctx) : 0;
  return Math.max(1, Math.floor(raw + bonus));
}

type TargetPlan = { count: number; pool: Unit[] };
export type SkillTargets = { targets: Unit[]; ordinary: Unit[] };
type TargetSelectionOptions = {
  command?: true;
  forcedPrimaryId?: string;
  effectEnv?: ExprEnv;
  excludeIds?: readonly string[];
  payment?: SkillPayment;
};

/** A quote uses representative legal seats before the player selects a primary. */
export function quoteSkillTargets(ctx: BattleContext, source: Unit, skill: SkillDef, candidates: readonly Unit[]) {
  const count = targetCount(source, skill, 1, ctx);
  const plan = targetPlan(ctx, source, skill, count, [...candidates]);
  const ordinary = selectBaseTargets(ctx, source, skill, plan) ?? [];
  const maximum = skill.targeting.extraWhenAffordable ? addExtra(ctx, source, skill, plan, ordinary) : ordinary;
  return { count: skill.targeting.mode === TargetMode.All && skill.targeting.count === undefined
    ? ordinary.length : count, ordinary, maximum };
}

/** Only repair submitted seats at action start. Effects and repeats keep the resolved seats. */
function resolveCommandTargetIds(
  ctx: BattleContext, source: Unit, skill: SkillDef, ids: readonly string[], pool: Unit[],
): readonly string[] {
  const { side, mode = TargetMode.Explicit, maxSelected } = skill.targeting;
  if (!ids.length || (mode !== TargetMode.Explicit && mode !== TargetMode.Fill)) return ids;

  const selected = [...new Set(ids.slice(0, maxSelected))];
  const retained = selected.filter(id => {
    const unit = ctx.state.units.find(candidate => candidate.id === id);
    // Leave unknown and wrong-side IDs to the normal command validation path.
    if (!unit || (side === TargetSide.Enemy && unit.side === source.side) ||
        (side === TargetSide.Ally && unit.side !== source.side)) return true;
    return !targetLost(ctx, source, unit, skill.targeting);
  });
  if (retained.length === selected.length) return ids;

  // Preserve other submitted targets, then replace missing seats in slot order.
  const replacements = pool.filter(unit => !retained.includes(unit.id));
  return [...retained, ...replacements.slice(0, selected.length - retained.length).map(unit => unit.id)];
}

export function resolveSkillTargets(
  ctx: BattleContext, source: Unit, skill: SkillDef, targetIds: readonly string[],
  { command, forcedPrimaryId, effectEnv, excludeIds, payment }: TargetSelectionOptions = {},
): SkillTargets & { commandIds: readonly string[] } {
  if (skill.targeting.side === TargetSide.Self)
    return { targets: excludeIds?.includes(source.id) || targetCooldownRemaining(source, skill, ctx.state.round) ? [] : [source], ordinary: [], commandIds: targetIds };

  const pool = poolFor(ctx, source, skill);
  const commandIds = command && !forcedPrimaryId ? resolveCommandTargetIds(ctx, source, skill, targetIds, pool) : targetIds;
  const count = effectEnv ? effectTargetCount(skill.targeting, effectEnv) : targetCount(source, skill, commandIds.length || 1, ctx);
  const plan = targetPlan(ctx, source, skill, count, pool, effectEnv, excludeIds);
  const ordinary = selectBaseTargets(ctx, source, skill, plan, commandIds, excludeIds, forcedPrimaryId, ctx.rng);
  return { commandIds, targets: ordinary ? addExtra(ctx, source, skill, plan, ordinary, ctx.rng, payment) : [], ordinary: ordinary ?? [] };
}

/** Select within visible facts, taking the established pool order at random choices. */
export function quoteEffectTargets(
  ctx: BattleReadContext, skill: SkillDef, targetIds: readonly string[], env: ExprEnv, excludeIds?: readonly string[],
): Unit[] {
  if (skill.targeting.side === TargetSide.Self) return excludeIds?.includes(env.source.id) || targetCooldownRemaining(env.source, skill, ctx.state.round) ? [] : [env.source];
  const count = effectTargetCount(skill.targeting, env);
  const plan = targetPlan(ctx, env.source, skill, count, poolFor(ctx, env.source, skill), env, excludeIds);
  return selectBaseTargets(ctx, env.source, skill, plan, targetIds, excludeIds) ?? [];
}

function targetPlan(
  ctx: BattleReadContext, source: Unit, skill: SkillDef, count: number, candidates: Unit[],
  effectEnv?: ExprEnv, excludeIds?: readonly string[],
): TargetPlan {
  let pool = excludeIds?.length ? candidates.filter(unit => !excludeIds.includes(unit.id)) : candidates;
  const fillPriority = skill.targeting.fillPriority;
  const rankBy = skill.targeting.rankBy;
  if (rankBy !== undefined) {
    const env = effectEnv ?? { source, skillLevel: skillLevelOf(source, skill.id), targets: count, state: ctx.state };
    pool = rankTargets(pool, rankBy, env);
  } else if (skill.targeting.order === 'lineup') {
    const eligible = new Set(pool);
    pool = ctx.state.units.filter(unit => eligible.has(unit));
  } else if (fillPriority === 'recoverableHp' || fillPriority === 'playerThenRecoverableHp') {
    pool.sort((a, b) =>
      (fillPriority === 'playerThenRecoverableHp' ? Number(b.kind === UnitKind.Player) - Number(a.kind === UnitKind.Player) : 0) ||
      a.attrs.hp / recoverableHp(a) - b.attrs.hp / recoverableHp(b) || a.slot - b.slot);
  } else if (fillPriority === 'speed') {
    pool.sort((a, b) => effectiveSpeed(b) - effectiveSpeed(a) || a.slot - b.slot);
  }
  return { count, pool };
}

function selectBaseTargets(
  ctx: BattleReadContext, source: Unit, skill: SkillDef, { pool, count }: TargetPlan,
  targetIds?: readonly string[], excludeIds?: readonly string[], forcedPrimaryId?: string, rng?: BattleContext['rng'],
): Unit[] | undefined {
  const mode = skill.targeting.mode ?? TargetMode.Explicit;
  if (mode === TargetMode.All) {
    return skill.targeting.count === undefined ? pool : pool.slice(0, count);
  }
  if (mode === TargetMode.Random || mode === TargetMode.LowestHp || mode === TargetMode.LowestDef)
    return selectAutomaticTargets(rng, pool, mode, count, skill.targeting.preferGreaterHpDeficit);

  const maxSelected = skill.targeting.maxSelected ?? (mode === TargetMode.Fill ? 1 : count);
  const picked = targetIds ? [] : pool.slice(0, Math.min(count, maxSelected));
  const seen = new Set(picked.map(unit => unit.id));
  if (skill.targeting.requireSelectedPrimary && targetIds?.[0] && !forcedPrimaryId &&
      !pool.some(unit => unit.id === targetIds[0])) return undefined;
  if (forcedPrimaryId) {
    const forced = ctx.state.units.find((unit) => unit.id === forcedPrimaryId);
    if (forced && !targetCooldownRemaining(forced, skill, ctx.state.round) && !excludeIds?.includes(forced.id) && canForceAttackTarget(ctx, source, forced) &&
      (!skill.targeting.requireKind || forced.kind === skill.targeting.requireKind) &&
      (!skill.targeting.requireKinds || skill.targeting.requireKinds.includes(forced.kind)) &&
      (!skill.targeting.requireOwnedPet || (forced.kind === 'pet' && forced.ownerId === source.id))) {
      picked.push(forced);
      seen.add(forced.id);
    }
  }
  for (const id of targetIds?.slice(0, skill.targeting.maxSelected ?? targetIds.length) ?? []) {
    if (picked.length >= count) break;
    const unit = ctx.state.units.find((u) => u.id === id);
    if (!unit || seen.has(unit.id) || excludeIds?.includes(unit.id)) continue;
    // Explicit includeDead can address a corpse outside the automatic fill pool.
    if (!pool.includes(unit) && (skill.targeting.preferInjured || !canSelect(ctx, source, unit, skill))) continue;
    picked.push(unit);
    seen.add(unit.id);
    if (picked.length >= count) break;
  }

  if (mode === TargetMode.Explicit) return picked;

  const remaining = pool.filter(unit => !seen.has(unit.id) &&
    !statusesOf(unit).some(status => skill.targeting.excludeFillStatusKinds?.includes(status.kind)));
  const preferredMissingKind = skill.targeting.fillWithoutStatusKind;
  if (preferredMissingKind) {
    const covered = (unit: Unit) => Number(statusesOf(unit).some(status => status.kind === preferredMissingKind));
    remaining.sort((a, b) => covered(a) - covered(b));
  }
  const fill = skill.targeting.randomFill && rng
    ? rng.shuffle(remaining.slice()).slice(0, Math.max(0, count - picked.length)) : remaining;
  for (const unit of fill) {
    if (picked.length >= count) break;
    if (seen.has(unit.id)) continue;
    picked.push(unit);
    seen.add(unit.id);
    if (picked.length >= count) break;
  }
  return picked;
}

function rawTargetCount(targeting: SkillDef['targeting'], env: ExprEnv): number {
  const resourceCount = targeting.countByResource?.findLast(entry =>
    resourceBalance(resourceOf(env.source, entry.resourceId)) >= entry.min)?.count;
  return evalExpr(resourceCount ?? targeting.count ?? DEFAULT_TARGET_COUNT, env);
}

export function effectTargetCount(targeting: SkillDef['targeting'], env: ExprEnv): number {
  return Math.max(0, Math.floor(rawTargetCount(targeting, env)));
}

function addExtra(
  ctx: BattleContext, source: Unit, skill: SkillDef, { pool }: TargetPlan, picked: Unit[],
  rng?: BattleContext['rng'], payment?: SkillPayment,
): Unit[] {
  const { extraCount, extraChance, extraWhenAffordable } = skill.targeting;
  const env = { state: ctx.state, skillLevel: skillLevelOf(source, skill.id), targets: picked.length, source };
  if (rng && skill.targeting.extraTargetRolls && picked.length && picked.length < pool.length) {
    if (checkSkillRequirements(ctx, source, skill, picked, payment).reasons.length) return picked;
    let count = picked.length;
    for (const [index, roll] of skill.targeting.extraTargetRolls.entries()) {
      const chance = evalExpr(roll, env);
      if (chance > 0 && resolveChance(ctx, skill.id + '.extra.' + index, source, chance)) count++;
    }
    return expandTargetSelection(picked, pool, count);
  }
  if (extraCount === undefined && extraChance === undefined) return picked;
  if (!extraWhenAffordable && rng && extraChance !== undefined && !rng.chance(evalExpr(extraChance, env))) return picked;
  const limit = Math.max(0, Math.floor(evalExpr(extraCount, env)));
  if (!limit) return picked;
  const expanded = expandTargetSelection(picked, pool, picked.length + limit);
  if (!extraWhenAffordable) return expanded;
  if (!picked.length || expanded.length === picked.length) return picked;
  const chance = Math.max(0, Math.min(1, evalExpr(extraChance ?? 1, env)));
  if (chance <= 0) return picked;
  if (!rng) return expanded; // Upper quote, even if the actor cannot currently pay it.
  if (checkSkillRequirements(ctx, source, skill, expanded, payment).reasons.length) return picked;
  return resolveChance(ctx, `${skill.id}.extra_targets`, source, chance) ? expanded : picked;
}

export function selectAutomaticTargets(rng: BattleContext['rng'] | undefined, pool: Unit[], mode: TargetMode, count: number,
  preferGreaterHpDeficit?: boolean): Unit[] {
  if (mode === TargetMode.LowestHp)
    return pool.slice().sort((a, b) => compareLowestHp(a, b, preferGreaterHpDeficit)).slice(0, count);
  if (mode === TargetMode.LowestDef)
    return pool.slice().sort((a, b) => a.attrs.physicalDef - b.attrs.physicalDef || a.slot - b.slot).slice(0, count);
  return (rng ? rng.shuffle(pool.slice()) : pool).slice(0, count);
}
