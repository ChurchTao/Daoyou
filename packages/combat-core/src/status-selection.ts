import { resolveChance } from './chance.js';
import type { BattleContext, BattleReadContext } from './context.js';
import { barriersOf, barrierStatusOf, statusesOf } from './effect-instances.js';
import { StatusRemoveReason } from './enums.js';
import { evalExpr } from './expr.js';
import { canTransferStatus, changeStatusInstances, envFor, isOrdinarySchoolSeal } from './status.js';
import type { Expr, ExprEnv, SkillDef, SkillEffect, StatusChange, StatusDef, StatusFilter, StatusInstance, StatusRule, StatusSelection, Unit } from './types.js';

type MatchContext = { statusDefs?: BattleReadContext['statusDefs']; state?: { units?: readonly Unit[] } };
type SelectionContext = Pick<BattleReadContext, 'statusDefs'> & Partial<BattleReadContext>;
type Scope = { source?: Unit; skill?: SkillDef; env?: ExprEnv };
type ReadOptions = Scope & { mode?: 'eligible' | 'ordered'; transfer?: boolean };
type ResolveOptions = Scope & { source: Unit; beforeChange?: (defensiveCandidate: boolean) => void };
type StatusResolution = StatusChange & { change?: Exclude<StatusChange['change'], { operation: 'copy' }> };

export function matchesStatus(ctx: MatchContext, target: Unit, status: StatusInstance, match: StatusFilter, source?: Unit): boolean {
  if ((match.statusIds && !match.statusIds.includes(status.id)) || (match.kinds && !match.kinds.includes(status.kind)) ||
      (match.source === 'caster' && status.sourceId !== source?.id)) return false;
  const def = ctx.statusDefs?.get(status.id);
  return (!match.categories || !!def?.category && match.categories.includes(def.category)) &&
    (!match.dispelClasses || !!def?.dispelClass && match.dispelClasses.includes(def.dispelClass)) &&
    (!def?.dispelClass || !match.excludeClasses?.includes(def.dispelClass)) &&
    !match.excludePrefixes?.some(prefix => def && (def.id.startsWith(prefix) || def.kind.startsWith(prefix))) &&
    (!match.includeStatusFlags || match.includeStatusFlags.some(flag => def?.[flag])) &&
    !match.excludeStatusFlags?.some(flag => def?.[flag]) &&
    (!match.dispellable || def?.dispellable !== false) && (!match.schoolOnly || !!def?.school) &&
    (match.source !== 'enemy' || !!ctx.state?.units?.some(unit => unit.id === status.sourceId && unit.side !== target.side)) &&
    (!match.temporary || !(def?.blocksRevive || def?.selfRestriction || def?.untilBattleEnd)) &&
    (!match.unlinked || (!def?.physicalGuard?.barrierId && !barriersOf(target).some(barrier =>
      barrierStatusOf(target, barrier) === status ||
        (barrier.linkedStatusId === status.id && barrier.sourceId === status.sourceId)))) &&
    (!match.sealScope || def?.sealScope === match.sealScope) &&
    (match.seal !== 'ordinary' || isOrdinarySchoolSeal(def)) &&
    (match.seal !== 'transferable' || !!def?.isSeal && !!def.transferable) &&
    (!match.anyOf || match.anyOf.some(option => matchesStatus(ctx, target, status, option, source)));
}

export function findStatus(ctx: MatchContext, target: Unit | undefined, match: StatusFilter, source?: Unit): StatusInstance | undefined {
  return target && statusesOf(target).find(status => matchesStatus(ctx, target, status, match, source));
}

const byAge = (a: StatusInstance, b: StatusInstance) => a.appliedRound - b.appliedRound;
const byId = (a: StatusInstance, b: StatusInstance) => a.id.localeCompare(b.id);
const longest = (a: StatusInstance, b: StatusInstance) => b.remainingRounds - a.remainingRounds || byAge(a, b);
const defaultCategories = ['control', 'debuff', 'dot', 'buff'] as const;

function providesDefense(status: StatusInstance, def: StatusDef | undefined): boolean {
  return (status.attrMods.magicDef ?? 0) > 0 || (status.attrMods.physicalDef ?? 0) > 0 ||
    status.damageTakenSpell < 1 || status.damageTakenPhysical < 1 ||
    !!def?.modifiers?.some(modifier => modifier.damageTakenBonus !== undefined);
}

function orderCandidates(ctx: SelectionContext, candidates: StatusInstance[], rule: StatusRule, transfer?: boolean): void {
  if (candidates.length < 2) return;
  if (rule.order === 'newest') candidates.reverse();
  if (!rule.order && !rule.deprioritizeStatusIds) return;
  const categories = rule.categoryPriority ?? defaultCategories;
  const rank = (def?: StatusDef) => rule.order === 'cleanse'
    ? isOrdinarySchoolSeal(def) || transfer && def?.transferable && def.isSeal ? 0 : def?.category === 'debuff' ? 1 : 2
    : def?.category === undefined ? categories.length : categories.indexOf(def.category);
  candidates.sort((a, b) => {
    const lower = Number(rule.deprioritizeStatusIds?.includes(a.id) ?? false) - Number(rule.deprioritizeStatusIds?.includes(b.id) ?? false);
    if (lower) return lower;
    switch (rule.order) {
      case 'age': return byAge(a, b);
      case 'oldest': return byAge(a, b) || byId(a, b);
      case 'newest': return byAge(b, a);
      case 'longest': return longest(a, b);
      case 'defense': return Number(providesDefense(b, ctx.statusDefs.get(b.id))) -
        Number(providesDefense(a, ctx.statusDefs.get(a.id))) || longest(a, b);
      case 'category':
      case 'cleanse': return rank(ctx.statusDefs.get(a.id)) - rank(ctx.statusDefs.get(b.id)) || byAge(a, b) || byId(a, b) ||
        (rule.order === 'cleanse' ? a.sourceId.localeCompare(b.sourceId) : 0);
      default: return 0;
    }
  });
}

export function selectStatuses(ctx: SelectionContext, target: Unit, selection: StatusSelection, options: ReadOptions & Partial<ResolveOptions>,
  rng?: BattleContext['rng']) {
  const { source, mode, transfer } = options;
  const conditionEnv = source && options.skill && (!options.env || selection.targetCondition !== undefined || selection.choices)
    ? statusSelectionEnv(ctx, source, target, options.skill) : options.env;
  const env = options.env ?? conditionEnv;
  const limit = selection.maxCount === undefined ? Infinity : env ? Math.max(0, Math.floor(evalExpr(selection.maxCount, env))) :
    typeof selection.maxCount === 'number' ? selection.maxCount : Infinity;
  const passes = (when: Expr | undefined) => when === undefined || !!(conditionEnv && evalExpr(when, conditionEnv));
  const empty: { statuses: StatusInstance[]; limit: number; after?: SkillEffect[] } = { statuses: [], limit };
  if (!passes(selection.targetCondition) || transfer && (!source || source === target || !ctx.state || !ctx.skills)) return empty;
  const entries = statusesOf(target).filter(status => status.kind !== 'rest');
  if (!entries.length) return empty;
  const candidatesFor = (rule: StatusRule, selected?: StatusInstance[]) => {
    const candidates = entries.filter(status => !selected?.includes(status) && (!rule.match || matchesStatus(ctx, target, status, rule.match, source)));
    if (mode !== 'eligible') orderCandidates(ctx, candidates, rule, transfer);
    if (rule.random && rng) rng.shuffle(candidates);
    options.beforeChange?.(candidates.some(status => providesDefense(status, ctx.statusDefs.get(status.id))));
    return candidates;
  };
  if (selection.choices) {
    for (const choice of selection.choices) {
      if (!passes(choice.targetCondition)) continue;
      const selected: StatusInstance[] = [];
      for (const rule of choice.take) {
        const [first] = candidatesFor(rule, selected);
        if (first) selected.push(first);
        if (!mode && selected.length && selected.length >= limit) break;
      }
      if (selected.length) return { statuses: selected, limit, after: choice.afterChanged };
    }
    return empty;
  }
  const candidates = candidatesFor(selection);
  if (!transfer) return { statuses: mode ? candidates : candidates.slice(0, limit), limit };
  const statuses: StatusInstance[] = [];
  for (const status of candidates) {
    if (statuses.some(entry => entry.kind === status.kind) || !canTransferStatus(ctx as BattleReadContext, source!, status)) continue;
    statuses.push(status);
    if (!mode && statuses.length >= limit) break;
  }
  return { statuses, limit };
}

export function statusSelectionEnv(ctx: SelectionContext, source: Unit, target: Unit, skill: SkillDef): ExprEnv {
  return { ...envFor(source, skill.id, 1, target), ...(ctx.state && { state: ctx.state }),
    targetPendingAction: ctx.pendingActionIds?.has(target.id) ?? true };
}

/** Read candidates without drawing random numbers or changing the target. */
export function statusCandidates(ctx: SelectionContext, target: Unit, selection: StatusSelection, options: ReadOptions = {}): StatusInstance[] {
  return selectStatuses(ctx, target, selection, options).statuses;
}

export function resolveSelectedStatuses(ctx: BattleContext, target: Unit, { selection, change }: StatusResolution, options: ResolveOptions) {
  const transfer = change?.operation === 'transfer';
  const { statuses, limit, after } = selectStatuses(ctx, target, selection, { ...options, transfer }, ctx.rng);
  const { source, skill, env } = options;
  const removal = change?.operation === 'remove' ? change : undefined;
  const changed = changeStatusInstances(ctx, target, statuses, transfer ? { operation: 'transfer', to: source } : {
    operation: 'remove',
    reason: removal?.reason ?? StatusRemoveReason.Dispel,
    matchReplacement: removal?.matchReplacement,
    source: removal?.attributeToCaster === false ? undefined : source,
    immunityRounds: removal?.immunityRounds,
    succeeds: removal && (removal.chance !== undefined || removal.chanceByClass) ? status => {
      const category = ctx.statusDefs.get(status.id)?.dispelClass;
      const rate = (category ? removal.chanceByClass?.[category] : undefined) ?? removal.chance;
      if (rate === undefined) return true;
      const branch = removal.chanceBranch;
      const id = branch && 'branchId' in branch ? branch.branchId : (branch?.branchIdPrefix ?? `${skill!.id}.dispel.`) + status.id;
      return resolveChance(ctx, id, source, evalExpr(rate, env!), branch?.omitTarget ? undefined : target);
    } : undefined,
  });
  return { changed, selected: statuses.length, limit, after };
}
