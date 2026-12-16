import type {
  CombatV6CommandOptions,
  Ruleset,
  Unit,
} from '@daoyou/combat-core/types';
import type { CombatV6CommandGroup } from '@daoyou/game-domain/combat';
import type {
  AutoPlanV2,
  AutoRuleV2,
  FrozenAutoV2,
} from '@daoyou/game-domain/combat/auto';
import type { AutoObservation } from './auto-observation.js';
import {
  rankAutoActions,
  type AutoCandidate,
  type AutoIntent,
} from './auto-utility.js';
import { autoCatalogV2, validateAutoPolicyV2 } from './auto-v2-catalog.js';
import { createAutoV2Evaluator, type AutoV2Input } from './auto-v2.js';

type Command = CombatV6CommandGroup[number]['command'];
type Policy = AutoPlanV2['character'] | AutoPlanV2['beasts']['common'];
type Permissions = Policy['permissions'];
export type FrozenStrategies = Readonly<
  Record<string, FrozenAutoV2 | undefined>
>;
export type RuleTrace = {
  unitId: string;
  skipped: { ruleId: string; reason: string }[];
  matched?: string;
  fallback?: string;
};

export function actorPolicy(plan: AutoPlanV2 | undefined, unit: Unit) {
  if (!plan) return;
  if (unit.kind === 'player') return plan.character;
  if (unit.kind !== 'pet') return;
  const id = unit.id.startsWith('beast:')
    ? unit.id.slice('beast:'.length)
    : unit.id;
  return Object.hasOwn(plan.beasts.byInstance, id)
    ? plan.beasts.byInstance[id]
    : plan.beasts.common;
}

/** Smart policies can only see permitted actions, including substituted skills. */
export function smartOptions(
  options: CombatV6CommandOptions,
  permissions?: Permissions,
) {
  if (!permissions || !Object.keys(permissions).length) return options;
  const allowed = (id: string) =>
    !Object.hasOwn(permissions, id) || permissions[id] === 'allowed';
  return {
    ...options,
    skills: options.skills.filter(
      (s) => allowed(s.skillId) && allowed(s.resolvedSkillId ?? s.skillId),
    ),
  };
}

/** Keep private restrictions in the host snapshot, out of commands and public replay events. */
export function withAutoPermissions(
  ruleset: Ruleset,
  strategies?: FrozenStrategies,
): Ruleset {
  const reselect = ruleset.reselectCommand;
  if (!reselect || !strategies) return ruleset;
  return {
    ...ruleset,
    reselectCommand(view, path) {
      const frozen = strategies[view.source.id];
      if (!frozen) return reselect(view, path);
      const policy = frozen.plan?.character;
      if (path !== frozen.pathId || policy?.mode === 'custom') return;
      const options = smartOptions(view.options, policy?.permissions);
      const selected = reselect({ ...view, options }, path);
      if (
        selected?.type === 'skill' &&
        !options.skills.some((s) => s.skillId === selected.skillId)
      ) {
        const target = options.attackTargetIds[0];
        return target ? { type: 'attack', target } : { type: 'defend' };
      }
      return selected;
    },
  };
}

function shortcut(mode: Policy['mode']): AutoRuleV2 | undefined {
  const base = {
    id: 'shortcut',
    enabled: true,
    when: { always: true },
  } as const;
  switch (mode) {
    case 'protectOwner':
      return {
        ...base,
        action: { type: 'protect' },
        target: {
          scope: { relation: 'owner', kind: 'player', life: 'standing' },
          where: [],
          order: [],
        },
      };
    case 'attack':
    case 'defend':
      return { ...base, action: { type: mode } };
    case 'spell':
    case 'support':
    case 'active':
      return { ...base, action: { type: 'category', category: mode } };
  }
}

/** Undefined deliberately delegates to the actor's smart policy. */
export function chooseV2Command(
  input: AutoV2Input,
  observation: AutoObservation,
  policy: Policy,
  intents: AutoIntent[],
  explain?: (trace: RuleTrace) => void,
): Command | undefined {
  if (policy.mode === 'sect' || policy.mode === 'smart') return;
  const { options, skills, statusDefs } = input;
  const unitId = options.unitId;
  const evaluator = createAutoV2Evaluator(input);
  // Recheck references against the frozen loadout. A forgotten skill or
  // removed status must invalidate the whole rule, including negative tests.
  const userRules = policy.mode === 'custom' || policy.mode === 'customFirst';
  const source = observation.units.find((u) => u.id === unitId)!;
  const catalog = userRules
    ? autoCatalogV2(
        source.kind === 'player' ? 'character' : 'beast',
        options.skills.flatMap(
          (o) =>
            source.skillOverrides[o.skillId] ??
            skills.find((s) => s.id === o.skillId) ??
            [],
        ),
        observation.units.flatMap((u) => u.resources.map((r) => r.id)),
        statusDefs,
      )
    : undefined;
  const trace: RuleTrace = { unitId, skipped: [] };
  function attempt(rule: AutoRuleV2): Command | undefined {
    if (
      catalog &&
      rule.enabled &&
      validateAutoPolicyV2(
        {
          ...policy,
          permissions: {},
          rules: [rule],
          fallback: { type: 'defend' },
        },
        catalog,
      ).length
    ) {
      trace.skipped.push({ ruleId: rule.id, reason: 'invalidRule' });
      return;
    }
    const result = evaluator.select(rule, policy.permissions);
    if (result.reason !== 'matched') {
      trace.skipped.push({ ruleId: rule.id, reason: result.reason });
      return;
    }
    if (result.choices) {
      const ranked: AutoCandidate[] = [];
      for (const choice of result.choices) {
        const option = options.skills.find(
          (s) => s.skillId === choice.skillId,
        )!;
        const [candidate] = rankAutoActions(
          observation,
          unitId,
          skills,
          statusDefs,
          {
            ...options,
            attackTargetIds: [],
            canDefend: false,
            skills: [
              choice.engineSelected
                ? option
                : {
                    ...option,
                    selectableTargetIds: choice.targets,
                    targetCount: choice.targets.length,
                  },
            ],
          },
          intents,
        );
        if (!candidate || candidate.command.type !== 'skill') continue;
        if (
          rule.action.type === 'category' &&
          rule.action.category === 'support' &&
          candidate.benefits.survival <= 0 &&
          candidate.benefits.control <= 0 &&
          candidate.benefits.offense <= 0
        )
          continue;
        ranked.push({
          ...candidate,
          command: {
            ...candidate.command,
            targets: choice.engineSelected
              ? candidate.command.targets
              : choice.targets,
          },
        });
      }
      const best = ranked.sort(
        (a, b) =>
          b.score - a.score ||
          (a.command.type === 'skill' && b.command.type === 'skill'
            ? a.command.skillId.localeCompare(b.command.skillId)
            : 0),
      )[0];
      if (!best) {
        trace.skipped.push({ ruleId: rule.id, reason: 'noBenefit' });
        return;
      }
      intents.push(...best.intents);
      return best.command as Command;
    }
    switch (rule.action.type) {
      case 'attack': {
        const target = result.targets[0]!;
        const [candidate] = rankAutoActions(
          observation,
          unitId,
          skills,
          statusDefs,
          {
            ...options,
            attackTargetIds: [target],
            canDefend: false,
            skills: [],
          },
          intents,
        );
        if (candidate) intents.push(...candidate.intents);
        return { type: 'attack', target };
      }
      case 'protect':
        return { type: 'protect', target: result.targets[0]! };
      case 'defend':
        return { type: 'defend' };
      case 'summonNext':
        return evaluator.nextPetId
          ? { type: 'summon', petId: evaluator.nextPetId }
          : undefined;
    }
  }
  const preset = shortcut(policy.mode);
  for (const rule of preset ? [preset] : policy.rules) {
    const command = attempt(rule);
    if (command) {
      explain?.({ ...trace, matched: rule.id });
      return command;
    }
  }
  const fallback =
    policy.mode === 'custom'
      ? policy.fallback
      : policy.mode === 'spell' || policy.mode === 'active'
        ? ({ type: 'attack' } as const)
        : policy.mode === 'protectOwner' || policy.mode === 'defend'
          ? ({ type: 'defend' } as const)
          : ({ type: 'smart' } as const);
  if (fallback.type === 'smart') {
    explain?.({
      ...trace,
      fallback: policy.mode === 'customFirst' ? 'sect' : 'smart',
    });
    return;
  }
  if (fallback.type === 'attack') {
    const command = attempt({
      id: 'fallback',
      enabled: true,
      when: { always: true },
      action: { type: 'attack' },
      target: 'target' in fallback ? fallback.target : undefined,
    });
    if (command) {
      explain?.({ ...trace, fallback: 'attack' });
      return command;
    }
  }
  // Forced/confused actors may only have a basic attack. A resting or downed
  // actor still needs a group entry, which the engine will skip at execution.
  const forced = !options.canDefend && options.attackTargetIds[0];
  explain?.({
    ...trace,
    fallback: forced
      ? 'forcedAttack'
      : options.canDefend
        ? 'defend'
        : 'noCompliantAction',
  });
  return forced ? { type: 'attack', target: forced } : { type: 'defend' };
}
