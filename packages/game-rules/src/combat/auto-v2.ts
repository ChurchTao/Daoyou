import {
  acceptsHpRecovery,
  isStanding,
  passiveSkills,
  resourceBalance,
  resourceOf,
  skillOf,
  statusCandidates,
} from '@daoyou/combat-core';
import type {
  BattleState,
  CombatV6CommandOptions,
  SkillDef,
  StatusDef,
  StatusInstance,
  Unit,
} from '@daoyou/combat-core/types';
import {
  barriersOf,
  recoverableHp,
  statusesOf,
} from '@daoyou/combat-core/units';
import type {
  AutoConditionV2,
  AutoNumberTestV2,
  AutoPlanV2,
  AutoPredicateV2,
  AutoRuleV2,
  AutoScopeV2,
  AutoStatusV2,
  AutoTargetV2,
} from '@daoyou/game-domain/combat/auto';
import { iceBarrierByKind } from './auto-guanghan.js';
import { observeAutoBattle } from './auto-observation.js';
import { rankAutoActions } from './auto-utility.js';
import { autoSkillV2, selectedEffects } from './auto-v2-catalog.js';

type Group = Extract<AutoConditionV2, { type: 'units' }>;

type Priority = AutoTargetV2['order'][number];
type Origin = 'self' | 'owner' | 'ownPet';
type Policy = AutoPlanV2['character'] | AutoPlanV2['beasts']['common'];
export type AutoV2Input = {
  state: BattleState;
  mode: 'pve' | 'pvp';
  /** Result of queryCommands(actor, 'current'), never a manual preselection. */
  options: CombatV6CommandOptions;
  skills: readonly SkillDef[];
  statusDefs: readonly StatusDef[];
};

function compare(value: number, t: AutoNumberTestV2, denominator = 1) {
  if (t.op === 'between')
    return t.min * denominator <= value && value <= t.max * denominator;
  const threshold = t.value * denominator;
  switch (t.op) {
    case 'lt':
      return value < threshold;
    case 'lte':
      return value <= threshold;
    case 'eq':
      return value === threshold;
    case 'gte':
      return value >= threshold;
    case 'gt':
      return value > threshold;
  }
}
function hasKind(unit: Unit, kind: AutoScopeV2['kind']) {
  return (
    kind === 'any' ||
    (kind === 'nonPet' ? unit.kind !== 'pet' : unit.kind === kind)
  );
}
function matchesCategory(
  status: StatusInstance,
  def: StatusDef | undefined,
  ref: AutoStatusV2,
) {
  if (ref.by === 'id') return ref.statusId === status.id;
  if (ref.by === 'kind') return ref.kind === status.kind;
  switch (ref.category) {
    case 'ice':
      return iceBarrierByKind.has(status.kind);
    case 'seal':
      return !!def?.isSeal;
    case 'immuneToSeal':
      return !!def?.immuneToSeal;
    case 'blocksRevive':
      return !!def?.blocksRevive;
    case 'revival':
      return !!def?.onOwnerDowned?.effects.length;
    default:
      return def?.category === ref.category;
  }
}

/** One actor and one immutable command window. Raw state is used only for the
 * actor's private reserve and facts omitted by the common observation. */
export function createAutoV2Evaluator(input: AutoV2Input) {
  const { state, options, mode } = input;
  const actor = state.units.find((u) => u.id === options.unitId);
  if (
    !actor ||
    actor.kind === 'npc' ||
    actor.flags.benched ||
    actor.flags.escaped
  )
    throw new Error('自动战术主体无效');
  const ownerId = actor.kind === 'pet' ? actor.ownerId : actor.id;
  if (
    !ownerId ||
    !state.units.some(
      (u) => u.id === ownerId && u.side === actor.side && u.kind === 'player',
    )
  )
    throw new Error('自动战术缺少所属人物');
  const observation = observeAutoBattle(state, ownerId, input.statusDefs);
  const visible = observation.units.filter((u) => !u.flags.escaped);
  const units = new Map(visible.map((u) => [u.id, u]));
  const source = units.get(actor.id)!;
  const waiting = new Set(
    state.units
      .filter(
        (u) => u.side === source.side && u.flags.reviveAtRound !== undefined,
      )
      .map((u) => u.id),
  );
  const noMana = new Set(
    state.units
      .filter((u) => u.side === source.side && u.attrs.maxMp <= 0)
      .map((u) => u.id),
  );
  const ownPet = visible.find(
    (u) =>
      u.kind === 'pet' &&
      u.ownerId === ownerId &&
      (isStanding(u) || waiting.has(u.id)),
  );
  const nextPet =
    source.kind === 'player' &&
    !ownPet &&
    state.units.find(
      (u) =>
        u.kind === 'pet' &&
        u.ownerId === ownerId &&
        !u.marks.includes('battle:deployed') &&
        options.summonablePets?.some((p) => p.id === u.id),
    );
  const canSummon = !!nextPet;
  const skills = new Map(input.skills.map((s) => [s.id, s]));
  const statusDefs = new Map(input.statusDefs.map((s) => [s.id, s]));
  const context = { state: observation, skills, statusDefs };
  const actions = new Map(
    options.skills.flatMap((option) => {
      const skill = skillOf(
        skills,
        source,
        option.resolvedSkillId ?? option.skillId,
      );
      if (!skill || skill.capture || skill.tags.includes('passive')) return [];
      const cap = autoSkillV2(skill);
      const pool = new Set(
        option.selectableTargetIds.filter((id) => {
          const u = units.get(id);
          return (
            u &&
            ((isStanding(u) && cap.standing) ||
              (u.flags.downed && cap.downed) ||
              (u.flags.dead && cap.dead))
          );
        }),
      );
      return [[option.skillId, { option, skill, cap, pool }] as const];
    }),
  );
  function related(u: Unit, relation: AutoScopeV2['relation']) {
    switch (relation) {
      case 'self':
        return u.id === source.id;
      case 'owner':
        return u.id === source.ownerId;
      case 'ownPet':
        return u.kind === 'pet' && u.ownerId === source.id;
      case 'ally':
        return u.side === source.side;
      case 'otherAlly':
        return u.side === source.side && u.id !== source.id;
      case 'enemy':
        return u.side !== source.side;
    }
  }
  function scoped(u: Unit, scope: AutoScopeV2) {
    if (!related(u, scope.relation) || !hasKind(u, scope.kind)) return false;
    switch (scope.life) {
      case 'standing':
        return isStanding(u);
      case 'downed':
        return u.flags.downed;
      case 'dead':
        return u.flags.dead;
      case 'waiting':
        return waiting.has(u.id);
      case 'onField':
        return true;
    }
  }
  function statuses(u: Unit, ref: AutoStatusV2, origin?: Origin) {
    const id =
      origin === 'ownPet'
        ? ownPet?.id
        : origin === 'owner'
          ? source.ownerId
          : source.id;
    if (origin && !id) return undefined;
    return statusesOf(u).filter(
      (s) =>
        (!origin || id === s.sourceId) &&
        matchesCategory(s, statusDefs.get(s.id), ref),
    );
  }
  const statusCache = new Map<string, Map<string, Set<StatusInstance>>>();
  function eligibleStatuses(u: Unit, skillId: string) {
    const action = actions.get(skillId);
    if (!action?.cap.changeStatuses || !action.pool.has(u.id)) return undefined;
    let cache = statusCache.get(skillId);
    if (!cache) {
      cache = new Map();
      statusCache.set(skillId, cache);
    }
    const found = cache.get(u.id);
    if (found !== undefined) return found;
    const selected = new Set<StatusInstance>();
    for (const e of selectedEffects(action.skill)) {
      if (e.type !== 'changeStatuses' || e.change?.operation === 'copy')
        continue;
      for (const s of statusCandidates(context, u, e.selection, {
        source,
        skill: action.skill,
        mode: 'eligible',
        transfer: e.change?.operation === 'transfer',
      }))
        selected.add(s);
    }
    cache.set(u.id, selected);
    return selected;
  }
  function eligibleCount(u: Unit, skillId: string) {
    return eligibleStatuses(u, skillId)?.size;
  }
  function eligible(u: Unit, e: Group['eligible']) {
    if (!e) return true;
    if (e.type === 'attack') return options.attackTargetIds.includes(u.id);
    if (e.type === 'protect') return options.protectTargetIds.includes(u.id);
    if (!('skillId' in e)) return false;
    const action = actions.get(e.skillId);
    if (!action?.pool.has(u.id)) return false;
    switch (e.type) {
      case 'skill':
        return true;
      case 'heal':
        return (
          action.cap.heal &&
          isStanding(u) &&
          u.attrs.hp < recoverableHp(u) &&
          acceptsHpRecovery(u, skills)
        );
      case 'revive':
        return (
          action.cap.revive &&
          (u.flags.dead || u.flags.downed) &&
          !waiting.has(u.id) &&
          !passiveSkills(skills, u).some(
            (skill) => skill.innate?.rejectHpRecovery,
          ) &&
          (action.skill.targeting.requireRevivable ||
            !statusesOf(u).some((s) => statusDefs.get(s.id)?.blocksRevive))
        );
      case 'changeStatuses':
        return (eligibleCount(u, e.skillId) ?? 0) > 0;
    }
  }
  // Undefined is not false: a missing observation must not satisfy 'none'.
  function predicate(u: Unit, p: AutoPredicateV2): boolean | undefined {
    const a = u.attrs;
    switch (p.type) {
      case 'hpRatio':
        return a.maxHp > 0 ? compare(a.hp * 100, p.test, a.maxHp) : undefined;
      case 'mpRatio':
        return noMana.has(u.id)
          ? undefined
          : compare(a.mp * 100, p.test, a.maxMp);
      case 'hp':
      case 'mp':
        return u.side === source.side ? compare(a[p.type], p.test) : undefined;
      case 'barrier':
        return compare(
          barriersOf(u).reduce((n, b) => n + b.current, 0),
          p.test,
        );
      case 'resource': {
        const value = resourceOf(u, p.resourceId);
        return value ? compare(resourceBalance(value), p.test) : undefined;
      }
      case 'healingBlocked':
        return u.side === source.side
          ? !acceptsHpRecovery(u, skills) === p.present
          : undefined;
      case 'eligibleStatuses': {
        const n = eligibleCount(u, p.skillId);
        return n === undefined ? undefined : compare(n, p.test);
      }
      case 'statusCount':
      case 'status': {
        const matches = statuses(u, p.status, p.source);
        if (!matches) return undefined;
        if (p.type === 'statusCount') return compare(matches.length, p.test);
        const eligible = p.eligibleFor
          ? eligibleStatuses(u, p.eligibleFor)
          : undefined;
        if (p.eligibleFor && !eligible) return undefined;
        return (
          matches.some((s) => {
            if (eligible && !eligible.has(s)) return false;
            const permanent = !!statusDefs.get(s.id)?.untilBattleEnd;
            return (
              (p.permanent === undefined || permanent === p.permanent) &&
              (!p.stacks || compare(s.stacks, p.stacks)) &&
              (!p.remaining ||
                (!permanent && compare(s.remainingRounds, p.remaining))) &&
              (!p.iceAmount ||
                barriersOf(u).some(
                  (b) =>
                    b.id === iceBarrierByKind.get(s.kind) &&
                    compare(b.current, p.iceAmount!),
                ))
            );
          }) === p.present
        );
      }
    }
  }
  function group(c: Group) {
    if (c.scope.relation === 'owner' && !source.ownerId) return false;
    if (c.scope.life === 'waiting' && c.scope.relation === 'enemy')
      return false;
    if (
      c.eligible &&
      'skillId' in c.eligible &&
      !actions.has(c.eligible.skillId)
    )
      return false;
    let total = 0,
      hits = 0,
      unknown = 0;
    for (const u of visible) {
      if (!scoped(u, c.scope) || !eligible(u, c.eligible)) continue;
      total++;
      const results = c.where.map((p) => predicate(u, p));
      if (results.includes(false)) continue;
      if (results.includes(undefined)) unknown++;
      else hits++;
    }
    switch (c.quantifier) {
      case 'exists':
        return hits > 0;
      case 'none':
        return !unknown && !hits;
      case 'all':
        return total > 0 && total === hits;
      default:
        return !unknown && compare(hits, c.quantifier.count);
    }
  }
  function condition(c: AutoConditionV2) {
    switch (c.type) {
      case 'battle':
        return mode === c.mode;
      case 'round':
        return compare(observation.round, c.test);
      case 'period':
        return (
          observation.round >= c.start &&
          (observation.round - c.start) % c.every === 0
        );
      case 'canSummon':
        return source.kind === 'player' && canSummon === c.expected;
      case 'units':
        return group(c);
      case 'skill': {
        const a = actions.get(c.skillId);
        if (!a) return false;
        return c.test === 'hasTarget'
          ? a.pool.size > 0
          : a.option.canExecuteNow === (c.test === 'available');
      }
      case 'reserveMp': {
        const cost = (id: string) => {
          const costs = actions.get(id)?.option.costs;
          return costs?.mpRange?.[1] ?? costs?.mp ?? Infinity;
        };
        return (
          source.attrs.mp >=
          cost(c.skillId) +
            (c.afterSkillId ? cost(c.afterSkillId) : 0) +
            c.minimum
        );
      }
    }
  }
  function matches(when: AutoRuleV2['when']) {
    return 'always' in when || when.any.some((g) => g.all.every(condition));
  }
  function sortValue(
    u: Unit,
    k: Priority,
    score: (id: string) => number | undefined,
  ) {
    switch (k.key) {
      case 'kindFirst':
        return Number(u.kind !== k.kind);
      case 'relationFirst':
        return Number(!related(u, k.relation));
      case 'hpRatio':
      case 'mpRatio': {
        if (k.key === 'mpRatio' && noMana.has(u.id)) return undefined;
        const ratio =
          k.key === 'hpRatio'
            ? u.attrs.hp / u.attrs.maxHp
            : u.attrs.mp / u.attrs.maxMp;
        return k.direction === 'asc' ? ratio : -ratio;
      }
      case 'statusFirst': {
        const s = statuses(u, k.status, k.source);
        return s ? Number(!!s.length !== k.present) : undefined;
      }
      case 'expiresFirst': {
        const times = statuses(u, k.status, k.source)
          ?.filter((s) => !statusDefs.get(s.id)?.untilBattleEnd)
          .map((s) => s.remainingRounds);
        return times?.length ? Math.min(...times) : undefined;
      }
      case 'eligibleStatuses': {
        const n = eligibleCount(u, k.skillId);
        return n === undefined ? undefined : -n;
      }
      case 'smart': {
        const n = score(u.id);
        return n === undefined ? undefined : -n;
      }
    }
  }
  function ranked(
    ids: Iterable<string>,
    target: AutoTargetV2 | undefined,
    score: (id: string) => number | undefined,
  ) {
    const order: Priority[] = target?.order.length
      ? target.order
      : [{ key: 'smart' }];
    return Array.from(new Set(ids))
      .flatMap((id) => {
        const u = units.get(id);
        if (
          !u ||
          (target &&
            (!scoped(u, target.scope) ||
              !target.where.every((p) => predicate(u, p))))
        )
          return [];
        return [{ u, values: order.map((k) => sortValue(u, k, score)) }];
      })
      .sort((a, b) => {
        for (const [i, v] of a.values.entries()) {
          const w = b.values[i];
          if (v === w) continue;
          if (v === undefined) return 1;
          if (w === undefined) return -1;
          return v - w;
        }
        return a.u.slot - b.u.slot || (a.u.id < b.u.id ? -1 : 1);
      })
      .map((entry) => entry.u.id);
  }
  const scores = new Map<string, Map<string, number>>();
  function smart(id: string, skillId?: string) {
    // Score only the selectable primary. Never let a pre-ranked multi-target
    // group silently eliminate a manual choice before hard filters run.
    const key = skillId ?? '';
    let cache = scores.get(key);
    if (!cache) {
      cache = new Map();
      scores.set(key, cache);
    }
    if (!cache.has(id)) {
      const option = skillId ? actions.get(skillId)?.option : undefined;
      const [best] = rankAutoActions(
        observation,
        source.id,
        input.skills,
        input.statusDefs,
        {
          ...options,
          canDefend: false,
          attackTargetIds: option ? [] : [id],
          skills: option
            ? [{ ...option, selectableTargetIds: [id], targetCount: 1 }]
            : [],
        },
      );
      if (best) cache.set(id, best.score);
    }
    return cache.get(id);
  }
  function select(rule: AutoRuleV2, permissions: Policy['permissions'] = {}) {
    const { action, target } = rule;
    if (!rule.enabled) return { reason: 'disabled' } as const;
    if (!options.canSubmit) return { reason: 'cannotSubmit' } as const;
    if (!matches(rule.when)) return { reason: 'condition' } as const;
    if (action.type === 'defend' || action.type === 'summonNext')
      return (action.type === 'defend' ? options.canDefend : canSummon)
        ? ({ reason: 'matched', targets: [] } as const)
        : ({ reason: 'unavailable' } as const);
    if (action.type === 'attack' || action.type === 'protect') {
      const attack = action.type === 'attack';
      const [id] = ranked(
        attack ? options.attackTargetIds : options.protectTargetIds,
        target,
        (id) =>
          attack
            ? smart(id)
            : 1 - units.get(id)!.attrs.hp / units.get(id)!.attrs.maxHp,
      );
      return id
        ? ({ reason: 'matched', targets: [id] } as const)
        : ({ reason: 'noTarget' } as const);
    }
    const choices = [];
    let available = false;
    for (const [id, a] of actions) {
      if (action.type === 'skill' && action.skillId !== id) continue;
      if (
        action.type === 'category' &&
        (source.kind !== 'pet' ||
          (action.category !== 'active' && !a.cap[action.category]))
      )
        continue;
      if (
        !a.option.canExecuteNow ||
        [id, a.skill.id].some(
          (key) =>
            permissions[key] === 'forbidden' ||
            (permissions[key] === 'namedOnly' && action.type !== 'skill'),
        )
      )
        continue;
      available = true;
      if (!a.pool.size || a.option.targetCount < 1 || (target && !a.cap.manual))
        continue;
      let count = Math.min(
        a.option.targetCount,
        a.skill.targeting.maxSelected ??
          (a.cap.mode === 'fill' ? 1 : a.option.targetCount),
      );
      // 只为仍站立的其他修士保留救援费用。危急治疗可以动用预留。
      if (target?.reserveForRevive) {
        const revive = actions.get(target.reserveForRevive)?.option;
        const allies = observation.units.filter(
          (u) => related(u, 'ally') && u.kind === 'player' && isStanding(u),
        );
        const urgent =
          a.cap.heal &&
          allies.some(
            (u) => a.pool.has(u.id) && u.attrs.hp * 10 <= u.attrs.maxHp * 3,
          );
        if (
          revive &&
          !revive.cooldownRemaining &&
          source.attrs.hp > revive.costs.hp &&
          allies.length > 1 &&
          !urgent
        ) {
          const budget = source.attrs.mp - revive.costs.mp;
          if (budget < a.option.costs.mp) {
            // 显式多选治疗按实际选中人数支付，保留最危急的可支付目标。
            if (a.cap.mode !== 'explicit' || typeof a.skill.costMp !== 'string')
              continue;
            const perTarget = /^(\d+) \* targets$/.exec(a.skill.costMp);
            if (!perTarget || budget < Number(perTarget[1])) continue;
            count = Math.min(count, Math.floor(budget / Number(perTarget[1])));
          }
        }
      }
      const targets = a.cap.manual
        ? ranked(a.pool, target, (u) => smart(u, id)).slice(0, count)
        : [];
      if (a.cap.manual && !targets.length) continue;
      choices.push({ skillId: id, targets, engineSelected: !a.cap.manual });
    }
    if (!choices.length)
      return available
        ? ({ reason: 'noTarget' } as const)
        : ({ reason: 'unavailable' } as const);
    // A category may yield several legal skills. The actor policy owns the final
    // utility comparison and command encoding, including engine-selected modes.
    return { reason: 'matched', choices } as const;
  }
  function firstMatch(
    rules: readonly AutoRuleV2[],
    permissions: Policy['permissions'],
  ) {
    const skipped: {
      ruleId: string;
      reason: Exclude<ReturnType<typeof select>['reason'], 'matched'>;
    }[] = [];
    for (const rule of rules) {
      const result = select(rule, permissions);
      if (result.reason === 'matched')
        return {
          skipped,
          match: { ruleId: rule.id, action: rule.action, result },
        };
      skipped.push({ ruleId: rule.id, reason: result.reason });
    }
    return { skipped, match: null };
  }
  return {
    condition,
    matches,
    select,
    firstMatch,
    nextPetId: nextPet ? nextPet.id : undefined,
  };
}
