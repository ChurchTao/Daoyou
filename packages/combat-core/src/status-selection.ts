import type { BattleContext, BattleReadContext } from './context.js';
import { barriersOf, statusesOf } from './effect-instances.js';
import { evalExpr } from './expr.js';
import { resolveChance } from './chance.js';
import { StatusRemoveReason } from './enums.js';
import { canTransferStatus, changeStatusInstances, envFor, isCleansableStatus, isOrdinarySchoolSeal } from './status.js';
import type { BuffDispelSelector, Expr, ExprEnv, SkillDef, SkillEffect, SpellImpactStatusEffects, StatusChangeEffect, StatusDef, StatusInstance, Unit } from './types.js';

type NamedChange = Extract<SkillEffect, { type: 'removeStatus' | 'copyStatus' }>;
type Dispel = Extract<SkillEffect, { type: 'dispel' }>;
type Impact = NonNullable<SpellImpactStatusEffects['dispel']>;
type SelectionInput = Dispel | StatusChangeEffect | NamedChange | (BuffDispelSelector & Partial<Impact>);
type SelectionContext = Pick<BattleReadContext, 'statusDefs'> & Partial<BattleReadContext>;
type Scope = { source?: Unit; skill?: SkillDef; env?: ExprEnv };
type ReadOptions = Scope & { mode?: 'eligible' | 'ordered' };
type ResolveOptions = Scope & { source: Unit; beforeChange?: (defensiveCandidate: boolean) => void };
type Rule = {
  matches: (status: StatusInstance, def: StatusDef | undefined, ctx: SelectionContext, target: Unit) => boolean;
  order?: (a: StatusInstance, b: StatusInstance, defs: SelectionContext['statusDefs']) => number;
  reverse?: boolean;
};
type Choice = { rules: Rule[]; when?: Expr; after?: SkillEffect[] };
type Plan = {
  choices: Choice[];
  maxCount?: Expr;
  when?: Expr;
  random?: boolean;
  onePerRule?: boolean;
  transfer?: boolean;
  dispel?: Dispel;
  consumed?: boolean;
  ownedOnly?: boolean;
  attributeToCaster?: boolean;
};

const byAge = (a: StatusInstance, b: StatusInstance) => a.appliedRound - b.appliedRound;
const byId = (a: StatusInstance, b: StatusInstance) => a.id.localeCompare(b.id);
const longest = (a: StatusInstance, b: StatusInstance) => b.remainingRounds - a.remainingRounds || byAge(a, b);
const defaultCategories = ['control', 'debuff', 'dot', 'buff'] as const;

function hostile(ctx: SelectionContext, status: StatusInstance, target: Unit): boolean {
  return !!ctx.state?.units.some(unit => unit.id === status.sourceId && unit.side !== target.side);
}

function providesDefense(status: StatusInstance, def: StatusDef | undefined): boolean {
  return (status.attrMods.magicDef ?? 0) > 0 || (status.attrMods.physicalDef ?? 0) > 0 ||
    status.damageTakenSpell < 1 || status.damageTakenPhysical < 1 ||
    !!def?.modifiers?.some(modifier => modifier.damageTakenBonus !== undefined);
}

function compile(input: SelectionInput): Plan {
  const single = (rule: Rule): Choice[] => [{ rules: [rule] }];
  if (!('type' in input)) return {
    maxCount: input.maxCount,
    choices: single({
      matches: (status, def, _ctx, target) => def?.category === 'buff' && def.dispellable !== false && !def.blocksRevive &&
        !def.untilBattleEnd && !def.selfRestriction && (!def.dispelClass || !input.excludedClasses?.includes(def.dispelClass)) &&
        !input.excludedPrefixes?.some(prefix => def.id.startsWith(prefix) || def.kind.startsWith(prefix)) &&
        (!input.preserveLinkedBarriers || (!def.physicalGuard?.barrierId && !barriersOf(target).some(barrier =>
          barrier.linkedStatusId === status.id && barrier.sourceId === status.sourceId))),
      order: input.defensiveFirst ? (a, b, defs) =>
        Number(providesDefense(b, defs.get(b.id))) - Number(providesDefense(a, defs.get(a.id))) || longest(a, b) : longest,
    }),
  };
  if (input.type === 'removeStatus' || input.type === 'copyStatus') return {
    maxCount: input.maxCount,
    ...(input.type === 'removeStatus' && { consumed: true, ownedOnly: input.ownedOnly, attributeToCaster: input.attributeToCaster }),
    choices: single({
      matches: status => !!(input.statusIds?.includes(status.id) || input.kinds?.includes(status.kind)),
      order: (a, b) => byAge(a, b) || byId(a, b),
    }),
  };
  if (input.type === 'dispel') {
    const categories: readonly string[] = input.categoryPriority ?? defaultCategories;
    const rank = (def?: StatusDef) => def?.category === undefined ? categories.length : categories.indexOf(def.category);
    const lower = (status: StatusInstance) => Number(input.deprioritizeStatusIds?.includes(status.id) ?? false);
    const order: Rule['order'] = input.order === 'application' ? undefined : input.order === 'longest' ? longest :
      input.order === 'newest' ? (a, b) => byAge(b, a) :
      (a, b, defs) => rank(defs.get(a.id)) - rank(defs.get(b.id)) || byAge(a, b) || byId(a, b);
    return {
      dispel: input, maxCount: input.maxCount, random: input.random, attributeToCaster: input.attributeToCaster,
      choices: single({
        matches: (status, def, ctx, target) => def?.dispellable !== false &&
          (!input.enemyAppliedOnly || hostile(ctx, status, target)) && (!input.schoolOnly || !!def?.school) &&
          (!input.requireCategories || !!def?.category && input.requireCategories.includes(def.category)) &&
          (!input.includeStatusFlags?.length || input.includeStatusFlags.some(flag => def?.[flag])) &&
          !input.excludeStatusFlags?.some(flag => def?.[flag]) &&
          !!(input.statusIds?.includes(status.id) || input.kinds?.includes(status.kind) ||
            def?.dispelClass && input.dispelClasses?.includes(def.dispelClass) ||
            def?.category && input.categories?.includes(def.category)),
        reverse: input.order === 'newest',
        order: input.deprioritizeStatusIds ? (a, b, defs) => lower(a) - lower(b) || (order?.(a, b, defs) ?? 0) : order,
      }),
    };
  }
  const transfer = input.operation === 'transferToSource';
  const groups = input.operation === 'dispel' ? input.firstMatching : undefined;
  const rank = (def: StatusDef) => isOrdinarySchoolSeal(def) || (transfer && def.transferable && def.isSeal) ? 0 :
    def.category === 'debuff' ? 1 : def.category === 'dot' ? 2 : -1;
  return {
    transfer, when: input.targetCondition, maxCount: input.maxCount, onePerRule: !!groups,
    choices: groups ? groups.map(group => ({
      when: group.targetCondition, after: group.afterChanged ?? input.afterChanged,
      rules: group.take.map(selector => ({
        matches: (_status, def) => !!def && def.dispellable !== false && ('category' in selector
          ? def.category === selector.category && !def.isSeal && !def.sealScope
          : 'ordinarySeal' in selector
            ? isOrdinarySchoolSeal(def) && (!selector.sealScope || def.sealScope === selector.sealScope)
            : def.sealScope === selector.sealScope && !def.blocksRevive),
        order: 'category' in selector ? longest : 'ordinarySeal' in selector ? byAge : undefined,
      })),
    })) : [{
      after: input.afterChanged,
      rules: [{
        matches: (status, def, ctx, target) => !!def && (isCleansableStatus(def) || transfer && !!def.transferable) &&
          !def.blocksRevive && !def.selfRestriction && !def.untilBattleEnd && rank(def) >= 0 && hostile(ctx, status, target) &&
          (!input.category || def.category === input.category) && (!input.excludeSeals || !def.isSeal),
        order: (a, b, defs) => rank(defs.get(a.id)!) - rank(defs.get(b.id)!) || byAge(a, b) || byId(a, b) || a.sourceId.localeCompare(b.sourceId),
      }],
    }],
  };
}

const compiled = new WeakMap<SelectionInput, Plan>();

export function prepareStatusSelection(input: SelectionInput): void {
  if (!compiled.has(input)) compiled.set(input, compile(input));
}

function select(ctx: SelectionContext, target: Unit, input: SelectionInput, options: ReadOptions & Partial<ResolveOptions>,
  rng?: BattleContext['rng']) {
  const plan = compiled.get(input) ?? compile(input);
  const { source, mode } = options;
  const env = options.env ?? (source && options.skill ? statusSelectionEnv(ctx, source, target, options.skill) : undefined);
  const limit = plan.maxCount === undefined ? Infinity : env ? Math.max(0, Math.floor(evalExpr(plan.maxCount, env))) :
    typeof plan.maxCount === 'number' ? plan.maxCount : Infinity;
  const passes = (when: Expr | undefined) => when === undefined || !!(env && evalExpr(when, env));
  const result: { plan: Plan; statuses: StatusInstance[]; limit: number; after?: SkillEffect[] } = { plan, statuses: [], limit };
  if (!passes(plan.when) || plan.transfer && (!source || source === target || !ctx.state || !ctx.skills)) return result;

  const entries = statusesOf(target);
  if (!entries.length) return result;
  const transferContext = plan.transfer ? ctx as BattleReadContext : undefined;
  for (const choice of plan.choices) {
    if (!passes(choice.when)) continue;
    const selected: StatusInstance[] = [];
    for (const rule of choice.rules) {
      const candidates = entries.filter(status => !selected.includes(status) &&
        (!plan.ownedOnly || status.sourceId === source?.id) && rule.matches(status, ctx.statusDefs.get(status.id), ctx, target));
      if (mode !== 'eligible') {
        if (rule.reverse) candidates.reverse();
        if (rule.order) candidates.sort((a, b) => rule.order!(a, b, ctx.statusDefs));
      }
      if (plan.random && rng) rng.shuffle(candidates);
      options.beforeChange?.(candidates.some(status => providesDefense(status, ctx.statusDefs.get(status.id))));
      if (!plan.onePerRule && !transferContext)
        return { ...result, statuses: mode ? candidates : candidates.slice(0, limit), after: choice.after };
      for (const status of candidates) {
        if (transferContext && (selected.some(entry => entry.kind === status.kind) || !canTransferStatus(transferContext, source!, status))) continue;
        selected.push(status);
        if (plan.onePerRule || (!mode && selected.length >= limit)) break;
      }
      if (!mode && selected.length && selected.length >= limit) break;
    }
    if (selected.length) return { ...result, statuses: selected, after: choice.after };
  }
  return result;
}

export function statusSelectionEnv(ctx: SelectionContext, source: Unit, target: Unit, skill: SkillDef): ExprEnv {
  return { ...envFor(source, skill.id, 1, target), ...(ctx.state && { state: ctx.state }),
    targetPendingAction: ctx.pendingActionIds?.has(target.id) ?? true };
}

/** Read candidates without drawing random numbers or changing the target. */
export function statusCandidates(ctx: SelectionContext, target: Unit, input: SelectionInput, options: ReadOptions = {}): StatusInstance[] {
  return select(ctx, target, input, options).statuses;
}

export function resolveSelectedStatuses(ctx: BattleContext, target: Unit, input: SelectionInput,
  options: ResolveOptions) {
  const selection = select(ctx, target, input, options, ctx.rng);
  const { plan, statuses } = selection;
  const { source, skill, env } = options;
  const dispel = plan.dispel;
  const changed = changeStatusInstances(ctx, target, statuses, plan.transfer ? { operation: 'transfer', to: source } : {
    operation: 'remove',
    reason: plan.consumed ? StatusRemoveReason.Consumed : StatusRemoveReason.Dispel,
    matchReplacement: plan.consumed || (dispel ? !dispel.resolvePerTarget : !('type' in input)),
    source: plan.attributeToCaster === false ? undefined : source,
    immunityRounds: dispel?.preventReapplyThisRound || dispel?.immunityRounds ? dispel.immunityRounds ?? 0 : undefined,
    succeeds: dispel && (dispel.chance !== undefined || dispel.chanceByClass) ? status => {
      const category = ctx.statusDefs.get(status.id)?.dispelClass;
      const rate = (category ? dispel.chanceByClass?.[category] : undefined) ?? dispel.chance;
      if (rate === undefined) return true;
      const branch = dispel.chanceBranch;
      const id = branch && 'branchId' in branch ? branch.branchId : (branch?.branchIdPrefix ?? `${skill!.id}.dispel.`) + status.id;
      return resolveChance(ctx, id, source, evalExpr(rate, env!), branch?.omitTarget ? undefined : target);
    } : undefined,
  });
  return { changed, selected: statuses.length, limit: selection.limit, after: selection.after };
}
