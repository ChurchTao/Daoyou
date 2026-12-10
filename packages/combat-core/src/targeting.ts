import { combatModifiers, modifierValue, isReviveBlocked } from './modifiers.js';
import { DEFAULT_TARGET_COUNT } from './constants.js';
import type { BattleContext } from './context.js';
import { EventType, TargetMode, TargetSide, UnitKind } from './enums.js';
import { evalExpr, skillLevelOf } from './expr.js';
import { acceptsHpRecovery, alliesOf, enemiesOf, injuredAllyTargets, isUntargetableBy } from './unit-query.js';
import { passiveSkills } from './skills.js';
import { checkSkillRequirements } from './requirements.js';
import { allowsSelfCleanseTarget, statusChangeCandidates } from './status.js';
import type { Expr, ExprEnv, SkillDef, Unit } from './types.js';
import { effectiveSpeed, isStanding, recoverableHp, resourceOf } from './units.js';

export { injuredAllyTargets, selectableAllyTargets, isUntargetableBy, sourceRevealsStealth } from './unit-query.js';

export function compareLowestHp(a: Unit, b: Unit, preferGreaterHpDeficit = false): number {
  return a.attrs.hp / Math.max(1, a.attrs.maxHp) - b.attrs.hp / Math.max(1, b.attrs.maxHp) ||
    (preferGreaterHpDeficit ? recoverableHp(b) - b.attrs.hp - (recoverableHp(a) - a.attrs.hp) : 0) || a.slot - b.slot;
}

export function rankTargets(targets: readonly Unit[], rankBy: Expr, env: ExprEnv): Unit[] {
  return targets.map(target => ({ target, score: evalExpr(rankBy, { ...env, target }) }))
    .sort((a, b) => b.score - a.score || a.target.slot - b.target.slot)
    .map(entry => entry.target);
}

export function canSelect(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  skill: SkillDef,
): boolean {
  if (skill.targeting.excludeSelf && source.id === target.id) return false;
  if (target.statuses.some(status => skill.targeting.excludeStatusKinds?.includes(status.kind))) return false;
  if (target.statuses.some(status => status.sourceId === source.id && skill.targeting.excludeOwnedStatusKinds?.includes(status.kind))) return false;
  if (skill.targeting.excludeSealed && target.statuses.some(status => ctx.statusDefs.get(status.id)?.isSeal)) return false;
  if (skill.targeting.requireKind && target.kind !== skill.targeting.requireKind) return false;
  if (skill.targeting.requireKinds && !skill.targeting.requireKinds.includes(target.kind)) return false;
  if (skill.targeting.requireOwnedPet && (target.kind !== 'pet' || target.ownerId !== source.id)) return false;
  if (target.flags.capturedBy || target.flags.benched) return false;
  if (skill.targeting.requireRevivable &&
    (isReviveBlocked(ctx, target) ||
      passiveSkills(ctx.skills, target).some(s => s.innate?.rejectHpRecovery))) return false;
  if (skill.targeting.onlyDowned && !target.flags.downed && !target.flags.dead) return false;
  if (
    skill.capture &&
    (skill.capture.targetMpCosts[target.id] === undefined ||
      ctx.state.units.filter((u) => u.flags.capturedBy === source.id).length >=
        skill.capture.capacity)
  )
    return false;
  if (target.flags.escaped) return false;
  if (target.flags.dead && !skill.targeting.includeDead) return false;
  if (target.flags.downed && !skill.targeting.includeDowned) return false;
  const recovery = skill.targeting.recoveryTarget;
  if (recovery) {
    if (recovery === 'healable' && !acceptsHpRecovery(target, ctx.skills)) return false;
    const injured = () => injuredAllyTargets(source, [target], ctx.skills, ctx.statusDefs).length > 0;
    const canReviveNow = () => target.flags.downed && target.flags.reviveAtRound === undefined &&
      !isReviveBlocked(ctx, target) && !passiveSkills(ctx.skills, target).some(passive => passive.innate?.rejectHpRecovery);
    if (recovery === 'injured' && !injured()) return false;
    if (recovery === 'reviveNow' && !canReviveNow()) return false;
    if (recovery === 'injuredOrReviveNow' && !(target.flags.downed ? canReviveNow() : injured())) return false;
  }
  if (
    !target.flags.downed &&
    !target.flags.dead &&
    !isStanding(target) &&
    !skill.targeting.includeDowned
  ) {
    return false;
  }
  const side = skill.targeting.side;
  if (side === TargetSide.Self) return target.id === source.id;
  if (side === TargetSide.Enemy && target.side === source.side) return false;
  if (side === TargetSide.Ally && target.side !== source.side) return false;
  if (!skill.targeting.includeUntargetable && isUntargetableBy(ctx, source, target)) return false;
  if (
    skill.targeting.requireStatusIds?.length &&
    !skill.targeting.requireStatusIds.some((id) =>
      target.statuses.some((status) => status.id === id),
    )
  )
    return false;
  if (
    skill.targeting.requireStatusKinds?.length &&
    !skill.targeting.requireStatusKinds.some((kind) =>
      target.statuses.some((status) => status.kind === kind),
    )
  )
    return false;
  if (skill.effects.some(effect => effect.type === 'changeStatuses' && effect.requireCandidates &&
      !statusChangeCandidates(ctx, source, target, skill, effect).length)) return false;
  return allowsSelfCleanseTarget(ctx, source, target, skill);
}

export function poolFor(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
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
    .filter((u) => canSelect(ctx, source, u, skill))
    .sort((a, b) => a.slot - b.slot);
  if (skill.targeting.preferInjured) {
    const injured = injuredAllyTargets(source, legal, ctx.skills, ctx.statusDefs);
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
  const resourceCount = skill.targeting.countByResource
    ?.filter(
      (entry) =>
        (resourceOf(source, entry.resourceId)?.current ?? 0) >= entry.min,
    )
    .slice(-1)[0]?.count;
  const raw = evalExpr(
    resourceCount ?? skill.targeting.count ?? DEFAULT_TARGET_COUNT,
    {
      state: ctx?.state,
      skillLevel: skillLevelOf(source, skill.id),
      targets: fallbackTargets,
      source,
    },
  );
  const bonus = ctx ? modifierValue(combatModifiers(ctx, source, { skill, skillId: skill.id }), 'targetCountAdd', source, undefined, skill, ctx) : 0;
  return Math.max(1, Math.floor(raw + bonus));
}

/** Deterministic cost preflight; never rolls a random target-count bonus. */
export function costTargets(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  pool = poolFor(ctx, source, skill),
  includeOptionalExtras = false,
): Unit[] {
  const base = targetCount(source, skill, 1, ctx);
  const env = { state: ctx.state, skillLevel: skillLevelOf(source, skill.id), source, targets: Math.min(base, pool.length) };
  const extra = (skill.targeting.reserveExtraCost || includeOptionalExtras) &&
    (skill.targeting.extraChance === undefined || evalExpr(skill.targeting.extraChance, env) > 0)
    ? Math.max(0, Math.floor(evalExpr(skill.targeting.extraCount, env)))
    : 0;
  return pool.slice(0, base + extra);
}

/**
 * fill：指令目标优先，再按站位补满人数（破釜、龙卷）。
 * lowestHp：按气血比例从低到高取（推气过宫）。
 */
export function resolveSkillTargets(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targetIds: string[],
  forcedPrimaryId?: string,
  normalTargetIds?: string[],
  effectEnv?: ExprEnv,
  excludeIds?: readonly string[],
): Unit[] {
  const mode = skill.targeting.mode ?? TargetMode.Explicit;
  if (skill.targeting.side === TargetSide.Self) return excludeIds?.includes(source.id) ? [] : [source];

  const count = effectEnv ? effectTargetCount(skill.targeting, effectEnv) : targetCount(source, skill, targetIds.length || 1, ctx);
  const candidates = poolFor(ctx, source, skill);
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
  } else if (fillPriority) {
    const priority = (unit: Unit) => {
      if (fillPriority === 'speed') return 0;
      const groups = skill.targeting.fillPriorityPassives;
      if (groups) {
        const index = groups.findIndex(ids => ids.some(id => unit.passives.includes(id)));
        return index < 0 ? groups.length : index;
      }
      return passiveSkills(ctx.skills, unit).some(def => def.innate?.delayedRevivalRounds) ? 0 : 1;
    };
    pool.sort((a, b) => priority(a) - priority(b) || effectiveSpeed(b) - effectiveSpeed(a) || a.slot - b.slot);
  }

  if (mode === TargetMode.All) {
    const picked =
      skill.targeting.count === undefined ? pool : pool.slice(0, count);
    return addExtra(ctx, source, skill, picked, pool, normalTargetIds);
  }
  if (mode === TargetMode.Random)
    return addExtra(ctx, source, skill, shuffleTake(ctx, pool, count), pool, normalTargetIds);
  if (mode === TargetMode.LowestHp) {
    return addExtra(
      ctx,
      source,
      skill,
      pool
        .slice()
        .sort((a, b) => compareLowestHp(a, b, skill.targeting.preferGreaterHpDeficit))
        .slice(0, count),
      pool,
      normalTargetIds,
    );
  }
  if (mode === TargetMode.LowestDef) {
    return addExtra(
      ctx,
      source,
      skill,
      pool
        .slice()
        .sort(
          (a, b) =>
            a.attrs.physicalDef - b.attrs.physicalDef || a.slot - b.slot,
        )
        .slice(0, count),
      pool,
      normalTargetIds,
    );
  }

  const picked: Unit[] = [];
  const seen = new Set<string>();
  if (skill.targeting.requireSelectedPrimary && targetIds[0] && !forcedPrimaryId &&
      !pool.some(unit => unit.id === targetIds[0])) return [];
  if (forcedPrimaryId) {
    const forced = ctx.state.units.find((unit) => unit.id === forcedPrimaryId);
    if (forced && forced.id !== source.id && !excludeIds?.includes(forced.id) && isStanding(forced) &&
      (!skill.targeting.requireKind || forced.kind === skill.targeting.requireKind) &&
      (!skill.targeting.requireKinds || skill.targeting.requireKinds.includes(forced.kind)) &&
      (!skill.targeting.requireOwnedPet || (forced.kind === 'pet' && forced.ownerId === source.id))) {
      picked.push(forced);
      seen.add(forced.id);
    }
  }
  for (const id of targetIds.slice(0, skill.targeting.maxSelected ?? targetIds.length)) {
    if (picked.length >= count) break;
    const unit = ctx.state.units.find((u) => u.id === id);
    if (!unit || seen.has(unit.id) || excludeIds?.includes(unit.id)) continue;
    if (!canSelect(ctx, source, unit, skill) || (skill.targeting.preferInjured && !pool.includes(unit))) continue;
    picked.push(unit);
    seen.add(unit.id);
    if (picked.length >= count) break;
  }

  if (mode === TargetMode.Explicit)
    return addExtra(ctx, source, skill, picked, pool, normalTargetIds);

  const remaining = pool.filter(unit => !seen.has(unit.id) &&
    !unit.statuses.some(status => skill.targeting.excludeFillStatusKinds?.includes(status.kind)));
  const preferredMissingKind = skill.targeting.fillWithoutStatusKind;
  if (preferredMissingKind) {
    const covered = (unit: Unit) => Number(unit.statuses.some(status => status.kind === preferredMissingKind));
    remaining.sort((a, b) => covered(a) - covered(b));
  }
  if (skill.targeting.secondaryOwnedStatusKind && picked.length === 1 && count > 1) {
    const index = remaining.findIndex(unit => unit.statuses.some(status =>
      status.kind === skill.targeting.secondaryOwnedStatusKind && status.sourceId === source.id,
    ));
    if (index >= 0) {
      const [secondary] = remaining.splice(index, 1);
      picked.push(secondary);
      seen.add(secondary.id);
    }
  }
  const fill = skill.targeting.randomFill ? shuffleTake(ctx, remaining, Math.max(0, count - picked.length)) : remaining;
  for (const unit of fill) {
    if (picked.length >= count) break;
    if (seen.has(unit.id)) continue;
    picked.push(unit);
    seen.add(unit.id);
    if (picked.length >= count) break;
  }
  return addExtra(ctx, source, skill, picked, pool, normalTargetIds);
}

export function effectTargetCount(targeting: SkillDef['targeting'], env: ExprEnv): number {
  const resourceCount = targeting.countByResource?.findLast(entry =>
    (resourceOf(env.source, entry.resourceId)?.current ?? 0) >= entry.min)?.count;
  return Math.max(0, Math.floor(evalExpr(resourceCount ?? targeting.count ?? DEFAULT_TARGET_COUNT, env)));
}

function addExtra(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  picked: Unit[],
  pool: Unit[],
  normalTargetIds?: string[],
): Unit[] {
  normalTargetIds?.push(...picked.map(u => u.id));
  const extraCount = skill.targeting.extraCount;
  const extraChance = skill.targeting.extraChance;
  if (extraCount === undefined && extraChance === undefined) return picked;
  const env = {
    state: ctx.state,
    skillLevel: skillLevelOf(source, skill.id),
    targets: picked.length,
    source,
  };
  if (skill.targeting.extraWhenAffordable) {
    const limit = Math.max(0, Math.floor(evalExpr(extraCount, env)));
    const candidates = pool.filter(unit => !picked.includes(unit)).slice(0, limit);
    if (!picked.length || !candidates.length || checkSkillRequirements(ctx, source, skill, [...picked, ...candidates]).reasons.length)
      return picked;
    const chance = Math.max(0, Math.min(1, evalExpr(extraChance ?? 1, env)));
    if (chance <= 0) return picked;
    const success = ctx.rng.chance(chance);
    ctx.emit({ type: EventType.ChanceResolved, branchId: `${skill.id}.extra_targets`, sourceId: source.id, chance, success });
    return success ? [...picked, ...candidates] : picked;
  }
  if (extraChance !== undefined && !ctx.rng.chance(evalExpr(extraChance, env)))
    return picked;
  const n =
    extraCount === undefined
      ? 0
      : Math.max(0, Math.floor(evalExpr(extraCount, env)));
  if (n <= 0) return picked;
  const seen = new Set(picked.map((u) => u.id));
  const more: Unit[] = [];
  for (const unit of pool) {
    if (seen.has(unit.id)) continue;
    more.push(unit);
    seen.add(unit.id);
    if (more.length >= n) break;
  }
  return [...picked, ...more];
}

function shuffleTake(ctx: BattleContext, pool: Unit[], count: number): Unit[] {
  const copy = pool.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng.next() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, count);
}
