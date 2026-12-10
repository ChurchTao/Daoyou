import { combatSkillLabel } from './seal-description.js';
import type { CombatV6CommandOptions, Command, ExprEnv, SkillDef, SkillEffect, StatusDef, Unit } from '@daoyou/combat-core/types';
import { captureTargetGroup, evalExpr, fixedHitPower, resolveSpellStrike, sampleCountEnv, sampleCountParameters, skillLevelOf } from '@daoyou/combat-core/expr';
import { acceptsHpRecovery, compareLowestHp, dispelCandidates, effectTargetCount as configuredTargetCount, expandTargetSelection, injuredAllyTargets, isActiveAttackSkill,
  isInvokableAttackSkill, isStanding, isUntargetableBy, ordinaryBuffsForDispel, rankTargets, selectEffectBranch, selectableAllyTargets } from '@daoyou/combat-core';
import { FailReason, HookName } from '@daoyou/combat-core/enums';
import { matchesWhen, targetStatusStacks } from '@daoyou/combat-core/when';
import { daoyouFormulasV3 } from './daoyou/formulas.js';
import { pvpRecoveryMultiplier } from './pvp.js';
import type { AutoObservation } from './auto-observation.js';
import {
  ENEMY_EXECUTE_BONUS,
  ENEMY_EXECUTE_HP_RATIO,
  estimateVisibleResources,
  expressionReadsHiddenTarget,
  visibleOutgoingDamage,
  visiblePhysicalHitChance,
  visibleSealHitChance,
} from './auto-scoring.js';

type Benefits = {
  offense: number;
  survival: number;
  control: number;
  economy: number;
};
const sealValues = { skills: 8, attack: 4, attackAndSkills: 12, arts: 2, all: 14 };

export type AutoCandidate = {
  command: Command;
  score: number;
  benefits: Benefits;
  notes: string[];
  intents: AutoIntent[];
};
export type AutoIntent = {
  targetId: string;
  damage: number;
  healing: number;
  statuses: string[];
  revive: boolean;
};
const empty = (): Benefits => ({
  offense: 0,
  survival: 0,
  control: 0,
  economy: 0,
});
const ratio = (unit: Unit) => unit.attrs.hp / Math.max(1, unit.attrs.maxHp);
const stable = (a: Unit, b: Unit) =>
  a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const alive = (unit: Unit) =>
  !unit.flags.dead && !unit.flags.downed && !unit.flags.escaped;

/** Pure, bounded one-action estimates. No battle state, command queue or RNG enters here. */
export function rankAutoActions(
  observation: AutoObservation,
  sourceId: string,
  skills: readonly SkillDef[],
  statusDefs: readonly StatusDef[],
  options: CombatV6CommandOptions,
  intents: readonly AutoIntent[] = [],
): AutoCandidate[] {
  const source = observation.units.find((unit) => unit.id === sourceId)!;
  const definitions = new Map(statusDefs.map((status) => [status.id, status]));
  const skillDefinitions = new Map(skills.map((skill) => [skill.id, skill]));
  const weights = { offense: 1, survival: 1.2, control: 1, economy: 0.5 };
  const candidates: AutoCandidate[] = [];
  const formulas = daoyouFormulasV3;
  const recoveryFactor = pvpRecoveryMultiplier(observation);
  // matchesWhen only reads the round, visible units and definitions; never a live context.
  const context = {
    statusDefs: definitions,
    state: { round: observation.round, units: observation.units },
  };
  const planned = (target: Unit) =>
    intents.filter((intent) => intent.targetId === target.id);
  function wakePenalty(target: Unit, largestHpHit: number): number {
    if (target.side === source.side || largestHpHit <= 0 ||
      !observation.units.some(unit => unit.id !== target.id && unit.side !== source.side && alive(unit))) return 0;
    const sleeping = [
      ...target.statuses.map(status => ({ definition: definitions.get(status.id), rounds: status.remainingRounds })),
      ...planned(target).flatMap(intent => intent.statuses.map(id => ({ definition: definitions.get(id), rounds: 1 }))),
    ];
    const lostRounds = sleeping.reduce((rounds, { definition, rounds: remaining }) =>
      definition?.sealScope === 'all' && definition.breakOnDamage && largestHpHit > (definition.breakOnDamageAbove ?? 0)
        ? Math.max(rounds, Math.min(3, remaining)) : rounds, 0);
    return lostRounds * 14;
  }
  const taken = (
    target: Unit,
    key: 'damageTakenPhysical' | 'damageTakenSpell' | 'healTaken' | 'healDealt',
  ) =>
    target.statuses.reduce(
      (factor, status) => factor * (definitions.get(status.id)?.[key] ?? 1),
      1,
    );
  function damageValue(target: Unit, amount: number, cannotKill = false) {
    if (!alive(target)) return 0;
    const dealt = Math.max(0, amount);
    if (target.side !== source.side) {
      const ratio = target.attrs.hp / Math.max(1, target.attrs.maxHp);
      return (
        (dealt / Math.max(1, source.attrs.maxHp)) * 100 +
        (!cannotKill && ratio < ENEMY_EXECUTE_HP_RATIO ? ENEMY_EXECUTE_BONUS : 0)
      );
    }
    const hp = Math.max(
      1,
      target.attrs.hp - planned(target).reduce((n, i) => n + i.damage * 0.5, 0),
    );
    const effective = Math.min(hp, dealt);
    return (effective / Math.max(1, target.attrs.maxHp)) * 100;
  }
  function evaluate(
    skill: SkillDef,
    selected: Unit[],
  ): { benefits: Benefits; notes: string[]; intentions: AutoIntent[] } {
    // Evaluate preparatory facts on a private actor copy, never on the observation.
    const actor = observation.units.find(unit => unit.id === sourceId)!;
    const source = { ...actor, combatFacts: { ...actor.combatFacts } };
    const nativeSpell = {
      effectiveHits: {} as Record<string, number>, impactDamage: {} as Record<string, number>,
      defeatedIds: [], resourceBalances: {},
    };
    let resolvingAction = false;
    const action = {
      sourceId: source.id, skillId: skill.id, primaryTargetId: selected[0]?.id,
      targetIds: selected.map(target => target.id),
      resourceGains: {}, hpRestoreGains: {}, impactDamageByTarget: {},
      initialStatusIdsByTarget: {},
      initialStatusKindsByTarget: Object.fromEntries(selected.map(target => [target.id, target.statuses.map(status => status.kind)])),
      beforeSpellRepeat: nativeSpell,
      marks: {} as Record<string, number | boolean>,
      failed: false,
    };
    const candidateContext = { ...context, skills: skillDefinitions, currentAction: action,
      state: { ...context.state, units: observation.units.map(unit => unit.id === source.id ? source : unit) } };
    function expressionEnv(target?: Unit, targets = selected.length): ExprEnv {
      return { state: candidateContext.state, skills: skillDefinitions, statusDefs: definitions,
        source, target, skillLevel: skillLevelOf(source, skill.id), targets, actionTargetIds: action.targetIds, nativeSpell,
        initialSourceAttrs: actor.attrs, initialSourceFacts: actor.combatFacts, actionFacts: action.marks };
    }
    const ownPassives = source.passives.flatMap(id =>
      (source.skillOverrides[id] ?? skillDefinitions.get(id))?.modifiers ?? []);
    // Approximate local segment and shield changes without simulating hook chains.
    const segmentModifiers = ownPassives.filter(modifier => modifier.physicalAttackFactors ||
      modifier.secondaryResultFactorAdd || modifier.barrierPowerAdd || modifier.recoverySkipChance ||
      (skill.school === 'wuxiang' && (modifier.damageResultFactor !== undefined || modifier.magicAttackAdd !== undefined)));
    function modifiers(target: Unit, kind: 'physical' | 'spell' | 'fixed') {
      return [...(skill.modifiers ?? []), ...segmentModifiers].filter(m => {
        if (target.side !== source.side && typeof m.when?.expression === 'string' && expressionReadsHiddenTarget(m.when.expression)) return false;
        return matchesWhen(candidateContext, m.when, { source, target, skill, skillId: skill.id, kind, origin: 'action-direct', isPrimary: target.id === action.primaryTargetId });
      });
    }
    function sealChance(target: Unit, def: StatusDef | undefined, chanceFactor: number, sealBase = skill.sealBase, forced = false) {
      if (target.statuses.some(status => definitions.get(status.id)?.immuneToSeal)) return 0;
      if (forced) return 1;
      const scope = { source, target, skill, skillId: skill.id, statusKind: def?.kind, statusHit: 'seal' as const };
      const applicable = [
        ...(skill.modifiers ?? []),
        ...source.passives.flatMap(id => (source.skillOverrides[id] ?? skills.find(entry => entry.id === id))?.modifiers ?? []),
        ...source.statuses.flatMap(status => definitions.get(status.id)?.modifiers ?? []),
      ].filter(modifier => {
        const when = modifier.when;
        if (target.side !== source.side &&
          ((typeof when?.expression === 'string' && expressionReadsHiddenTarget(when.expression)) ||
            when?.targetSkillIds || when?.targetAbsentSkillIds || when?.targetHasNegativeSpellResistance !== undefined)) return false;
        return matchesWhen(candidateContext, when, scope);
      });
      if (applicable.some(modifier => modifier.sealAlwaysHit)) return 1;
      const env = expressionEnv(target);
      const sum = (key: 'sealChanceCeilAdd' | 'sealChanceAdd' | 'sealHitAdd') => applicable.reduce((total, modifier) => total + evalExpr(modifier[key] ?? 0, env), 0);
      const ceiling = Math.max(0, Math.min(1, (skill.sealChanceCeil ?? formulas.sealChanceCeil ?? 1) + sum('sealChanceCeilAdd')));
      const actor = { ...source, attrs: { ...source.attrs, sealHit: source.attrs.sealHit + sum('sealHitAdd') } };
      const base = target.side === source.side
        ? formulas.sealHitChance(actor, target, env.skillLevel, sealBase, sum('sealChanceAdd'), ceiling)
        : visibleSealHitChance(actor, target.level, env.skillLevel, sealBase, sum('sealChanceAdd'), ceiling);
      const ownFactor = applicable.reduce((factor, modifier) => factor * evalExpr(modifier.sealChanceFactor ?? 1, env), 1);
      const targetFactor = target.statuses.reduce((factor, status) => factor * (definitions.get(status.id)?.sealHitTakenFactor ?? 1), 1);
      return Math.min(ceiling, Math.max(0, base * ownFactor * targetFactor)) * Math.max(0, Math.min(1, chanceFactor));
    }
    const benefits = empty();
    const wakingPenalties = new Map<string, number>();
    const intentions: AutoIntent[] = [];
    const notes = new Set<string>(['不可见的对方面板不进入估分；不推演被动连锁']);
    const skipsNextAction = skill.effects.some(
      effect => effect.type === 'skipNextAction' && matchesWhen(candidateContext, effect.when, { source, skill, skillId: skill.id }),
    );
    function effects(
      values: readonly SkillEffect[],
      initial: Unit[],
      probability = 1,
      inheritedTargets = selected.length,
      strikeHpDamage?: number,
      sample?: ExprEnv['sample'],
      scope: Pick<ExprEnv, 'attackOutcome' | 'targetGroupValues' | 'targetGroupMemberValues' | 'targetGroupIds' |
        'strikeDispelCount' | 'strikeDispelLimit' | 'strikeOverkill' | 'strikeDefeated'> = {},
    ) {
      const effectEnv = (target?: Unit, targets?: number) => ({ ...expressionEnv(target, targets), ...scope, sample });
      for (const effect of values) {
        let targets = initial;
        if (effect.type === 'applyStatus' && effect.self) targets = [source];
        if (effect.targeting) {
          const spec = effect.targeting;
          targets = observation.units.filter(
            (target) =>
              !target.flags.escaped &&
              !target.flags.dead &&
              (!target.flags.downed || spec.includeDowned) &&
              (spec.side === 'self'
                ? target.id === source.id
                : spec.side === 'ally'
                  ? target.side === source.side
                  : spec.side === 'enemy'
                    ? target.side !== source.side
                    : true),
          );
          if (spec.recoveryTarget === 'injured') targets = injuredAllyTargets(source, targets, skillDefinitions, definitions);
          else if (spec.preferInjured) {
            const legalAllies = new Set(selectableAllyTargets(source, candidateContext.state.units, skillDefinitions, definitions).map(target => target.id));
            targets = targets.filter(target =>
              (target.side !== source.side || legalAllies.has(target.id)) &&
              (!spec.excludeSelf || target.id !== source.id) &&
              (!spec.requireKind || target.kind === spec.requireKind) &&
              (!spec.requireKinds || spec.requireKinds.includes(target.kind)) &&
              (!spec.requireOwnedPet || (target.kind === 'pet' && target.ownerId === source.id)) &&
              (!spec.requireStatusIds?.length || target.statuses.some(status => spec.requireStatusIds!.includes(status.id))) &&
              (!spec.requireStatusKinds?.length || target.statuses.some(status => spec.requireStatusKinds!.includes(status.kind))));
            const injured = injuredAllyTargets(source, targets, skillDefinitions, definitions);
            if (injured.length) targets = injured;
          }
          if (spec.mode !== 'all' && spec.side !== 'self') {
            targets = targets
              .sort(
                (a, b) =>
                  (spec.mode === 'lowestHp' ? compareLowestHp(a, b, spec.preferGreaterHpDeficit) : Number(selected.includes(b)) - Number(selected.includes(a))) ||
                  stable(a, b),
              )
              .slice(
                0,
                Math.max(
                  1,
                  evalExpr(spec.count ?? 1, effectEnv(undefined, initial.length)),
                ),
              );
          }
        }
        if (effect.expandTargets) {
          const side = skill.targeting.side;
          const pool = observation.units.filter(target => alive(target) && !target.flags.benched && !target.flags.capturedBy &&
            (side === 'enemy' ? target.side !== source.side : side === 'ally' ? target.side === source.side : side !== 'self' || target.id === source.id))
            .sort(stable);
          targets = expandTargetSelection(targets, pool, Math.round(evalExpr(effect.expandTargets.count, effectEnv(targets[0], inheritedTargets))));
        }
        targets = targets.filter((target) =>
          matchesWhen(candidateContext, effect.when, {
            source,
            target,
            skill,
            skillId: skill.id,
            isPrimary: target.id === selected[0]?.id,
            hpDamage: strikeHpDamage,
            sample,
            ...scope,
          }),
        );
        if (targets.length && effect.expandTargets?.recordActionTargets) action.targetIds = targets.map(target => target.id);
        const effectTargetCount = effect.targeting || effect.expandTargets ? targets.length : inheritedTargets;
        if (effect.type === 'chooseEffects') {
          const choice = selectEffectBranch(candidateContext, source, skill, effect, targets[0], effectEnv(targets[0], effectTargetCount));
          if (choice) effects(choice.effects, targets, probability, effectTargetCount, strikeHpDamage, sample, scope);
          continue;
        }
        if (effect.type === 'withTargets') {
          if (!targets.length) continue;
          const group = (spec: SkillDef['targeting'], exclude: Unit[] = []) => {
            const pool = spec.side === 'enemy' || spec.includeUntargetable
              ? observation.units.filter(unit => (unit.side === source.side) === (spec.side === 'ally') &&
                isStanding(unit) && !unit.flags.capturedBy &&
                (spec.includeUntargetable || !isUntargetableBy({ skills: skillDefinitions, statusDefs: definitions }, source, unit)))
              : spec.recoveryTarget === 'injured'
                ? injuredAllyTargets(source, observation.units, skillDefinitions, definitions)
                : selectableAllyTargets(source, observation.units, skillDefinitions, definitions);
            const eligible = pool.filter(unit => !exclude.includes(unit) &&
              (!effect.excludeHitTargets || !scope.attackOutcome?.hitTargetIds.includes(unit.id)) &&
              (spec.excludeSelf !== true || unit.id !== source.id) &&
              (!spec.requireKind || unit.kind === spec.requireKind) &&
              (!spec.requireOwnedPet || (unit.kind === 'pet' && unit.ownerId === source.id)) &&
              (!spec.excludeSealed || !unit.statuses.some(status => definitions.get(status.id)?.isSeal)) &&
              (spec.recoveryTarget !== 'healable' || acceptsHpRecovery(unit, skillDefinitions)) &&
              (!spec.requireStatusKinds?.length || unit.statuses.some(status => spec.requireStatusKinds!.includes(status.kind))) &&
              !unit.statuses.some(status => spec.excludeStatusKinds?.includes(status.kind) ||
                (status.sourceId === source.id && spec.excludeOwnedStatusKinds?.includes(status.kind))));
            const env = effectEnv(targets[0], effectTargetCount);
            const ranked = spec.rankBy !== undefined ? rankTargets(eligible, spec.rankBy, env) :
              spec.mode === 'lowestHp' ? eligible.sort((a, b) => compareLowestHp(a, b, spec.preferGreaterHpDeficit)) :
              spec.order === 'lineup' ? eligible : eligible.sort(stable);
            return spec.mode === 'all' && spec.count === undefined ? ranked : ranked.slice(0, configuredTargetCount(spec, env));
          };
          const picked = effect.select === 'primary' ? selected.slice(0, 1) :
            effect.select === 'groupPrimary' ? targets.slice(0, 1) :
            effect.select === 'directPhysicalDefeats' ? [] :
            effect.select ? group(effect.select, effect.excludeInherited ? targets : []) : targets.slice();
          if (picked.length && effect.additional) picked.push(...group(effect.additional, picked));
          if (!picked.length && effect.fallback === 'self') picked.push(source);
          const { targetGroupIds, targetGroupValues, targetGroupMemberValues } = captureTargetGroup(effect, effectEnv(targets[0], effectTargetCount), picked);
          const groupScope = { ...scope, targetGroupIds, targetGroupValues, targetGroupMemberValues };
          if (effect.beforeEffects) effects(effect.beforeEffects, targets, probability, effectTargetCount, strikeHpDamage, sample, groupScope);
          if (effect.perTarget) {
            for (const target of picked) effects(effect.effects, [target], probability, 1, strikeHpDamage, sample, groupScope);
          } else if (picked.length) effects(effect.effects, picked, probability, picked.length, strikeHpDamage, sample, groupScope);
          continue;
        }
        if (effect.type === 'modifyFact') {
          if (!targets.length) continue;
          const facts = effect.scope === 'action' ? action.marks : source.combatFacts;
          if (effect.mode === 'clear') delete facts[effect.key];
          else facts[effect.key] = evalExpr(effect.value, effectEnv(targets[0], effectTargetCount));
          continue;
        }
        if (effect.type === 'invokeAttackSkills') {
          const children = [...new Set(source.skills)].flatMap(id => {
            const child = source.skillOverrides[id] ?? skills.find(entry => entry.id === id);
            const option = options.skills.find(entry => entry.skillId === id);
            if (!child || !isInvokableAttackSkill(child) || !option) return [];
            if (option.executionReasons.length && option.executionReasons.every(reason => reason === 'cooldown' || reason === 'skill-condition')) return [];
            return [{ child, option }];
          });
          const parentMp = options.skills.find(option => option.skillId === skill.id)?.costs.mp ?? 0;
          // Any unaffordable child can be shuffled first and stop the entire sequence.
          if (children.some(({ option }) => option.executionReasons.some(reason => reason !== FailReason.InsufficientMp)) ||
            parentMp + children.reduce((sum, { option }) => sum + option.costs.mp, 0) > source.attrs.mp) {
            notes.add('连续施法可能因资源不足或控制中断，优先可靠的单项攻击');
            continue;
          }
          for (const { child, option } of children) {
            const pool = option.selectableTargetIds.flatMap(id => observation.units.filter(unit => unit.id === id));
            const childTargets = [...targets.filter(target => pool.includes(target)), ...pool.filter(target => !targets.includes(target))].slice(0, option.targetCount);
            if (!childTargets.length) continue;
            const result = evaluate(child, childTargets);
            benefits.offense += probability * result.benefits.offense;
            benefits.survival += probability * result.benefits.survival;
            benefits.control += probability * result.benefits.control;
            benefits.economy += probability * (result.benefits.economy + option.costs.mp / Math.max(1, source.attrs.maxMp) * 40 * (2 - source.attrs.mp / Math.max(1, source.attrs.maxMp)));
            intentions.push(...result.intentions.map(intent => ({ ...intent, damage: intent.damage * probability, healing: intent.healing * probability })));
          }
          notes.add(`连续施法按当前${combatSkillLabel(source.kind)}及法力估算；实际顺序随机`);
          continue;
        }
        if (effect.type === 'repeat') {
          // Deterministic midpoint estimate; no RNG or actual damage is performed.
          for (let i = 0; i < Math.round((effect.min + effect.max) / 2); i++)
            effects(effect.effects, targets, probability, effectTargetCount, strikeHpDamage, sample, scope);
          continue;
        }
        if (effect.type === 'sampleCount') {
          const env = effectEnv(targets[0], effectTargetCount);
          const { total, chance } = sampleCountParameters(effect, env);
          const sampled = sampleCountEnv(effect, env, Math.round(total * chance), total);
          effects(effect.effects, targets, probability, effectTargetCount, strikeHpDamage, sampled.sample, scope);
          continue;
        }
        if (effect.type === 'sampleEffects') {
          for (const group of effect.perTarget ? targets.map(target => [target]) : [targets]) {
            const before = { ...source.combatFacts };
            for (const choice of effect.choices) {
              source.combatFacts = { ...before };
              effects(choice, group, probability / effect.choices.length, group.length, strikeHpDamage, sample, scope);
            }
            source.combatFacts = before;
          }
          continue;
        }
        if (effect.type === 'randomBranch') {
          const chance = Math.max(
            0,
            Math.min(
              1,
              evalExpr(effect.chance, effectEnv(targets[0], effectTargetCount)),
            ),
          );
          const before = { ...source.combatFacts };
          effects(effect.successEffects, targets, probability * chance, effectTargetCount, strikeHpDamage, sample, scope);
          const success = source.combatFacts;
          source.combatFacts = { ...before };
          effects(effect.failureEffects, targets, probability * (1 - chance), effectTargetCount, strikeHpDamage, sample, scope);
          if (chance >= 0.5) source.combatFacts = success;
          continue;
        }
        if (effect.type === 'spellHit' && targets.length && effect.beforeAttack?.length)
          effects(effect.beforeAttack, targets, probability, effectTargetCount, strikeHpDamage, sample, scope);
        const outcome = effect.type === 'spellHit' && (effect.afterAttack?.length || effect.afterAttempt?.length)
          ? { hitCount: 0, defeatCount: 0, primaryHit: false, primaryDefeated: false, primaryHpDamage: 0, hitTargetIds: [] as string[] } : undefined;
        const healBase = effect.type === 'heal' ? evalExpr(effect.basePower, effectEnv(targets[0], effectTargetCount)) : undefined;
        for (const target of targets) {
          const env = {
            ...effectEnv(target, effectTargetCount),
            healBase,
            hpDamage: strikeHpDamage,
            targetStatusStacks: targetStatusStacks(
              candidateContext,
              effect.when,
              target,
            ),
          };
          const value = (expr: number | string | undefined) =>
            evalExpr(expr, env);
          const friendly = target.side === source.side;
          let offense = 0,
            survival = 0,
            control = 0;
          const intent: AutoIntent = {
            targetId: target.id,
            damage: 0,
            healing: 0,
            statuses: [],
            revive: false,
          };
          if (effect.type === 'modifyResource') {
            // This primitive always changes the caster, once per action.
            if (target !== targets[0]) continue;
            const resource = source.resources.find(
              (r) => r.id === effect.resourceId,
            );
            if (resource) {
              const amount =
                effect.mode === 'set'
                  ? value(effect.amount) - resource.current
                  : value(effect.amount);
              const capped =
                amount > 0 && effect.maxGainPerAction !== undefined
                  ? Math.min(amount, value(effect.maxGainPerAction))
                  : amount;
              const gain = Math.max(
                -resource.current,
                Math.min((resource.max ?? Number.MAX_SAFE_INTEGER) - resource.current, capped),
              );
              benefits.economy -=
                ((probability * gain) / Math.max(1, resource.max ?? resource.current + 1)) * 30;
            }
            continue;
          }
          if (
            effect.type === 'physicalHit' ||
            effect.type === 'spellHit' ||
            effect.type === 'fixedHit'
          ) {
            const kind =
              effect.type === 'physicalHit'
                ? 'physical'
                : effect.type === 'spellHit'
                  ? 'spell'
                  : 'fixed';
            const declared = modifiers(target, kind);
            const physical = effect.type === 'physicalHit' ? effect : undefined;
            const spell = effect.type === 'spellHit' ? effect : undefined;
            const profile = spell?.strikeOverrides?.length ? resolveSpellStrike(spell, env, when =>
              matchesWhen(candidateContext, when, { source, target, skill, skillId: skill.id, kind })) : spell;
            const attackAdd = value(physical?.attackAdd);
            const attackFactors = physical && (declared.find(m => m.physicalAttackFactors)?.physicalAttackFactors ?? physical.attackFactors);
            const hits = attackFactors?.length ?? Math.max(1, Math.floor(Math.min(20, value(effect.hits ?? 1))));
            const index = selected.indexOf(target);
            const targetFactor = Math.min(1, (physical?.targetResultFactors?.[index] ?? 1) +
              (index > 0 ? declared.reduce((sum, m) => sum + (m.secondaryResultFactorAdd ?? 0), 0) : 0));
            const hitChance = physical?.checkHit ? (friendly
              ? formulas.physicalHitChance(source, target)
              : visiblePhysicalHitChance(source, target.level)) : 1;
            const modifier = (key: 'damageBonus' | 'defenseIgnoreAdd' | 'barrierDamageBonus' | 'barrierDrainBonus' | 'magicAttackAdd') => declared.reduce((sum, m) => sum + value(m[key]), 0);
            const family =
              effect.formula ??
              skill.formula ??
              ('trueDamage' in effect && effect.trueDamage ? 'fixed' : kind);
            const fraction = effect.type === 'fixedHit' && effect.targetHpFraction;
            const formulaTargets = effect.type === 'spellHit' && effect.formulaTargets !== undefined
              ? Math.max(1, Math.floor(value(effect.formulaTargets))) : selected.length;
            const percentageDamage = effect.type === 'fixedHit' ? Boolean(fraction || effect.percentageDamage) : undefined;
            const powerExpr = profile ? profile.power : effect.power;
            const power = effect.type === 'fixedHit' && fraction
              ? fixedHitPower(effect, { ...env, target: friendly ? target : estimateVisibleResources(source, target) })
              : typeof powerExpr === 'string' &&
              !friendly &&
              expressionReadsHiddenTarget(powerExpr)
                ? 0
                : value(powerExpr);
            if (fraction && power <= 0) continue;
            const ignore = friendly
              ? Math.max(0, Math.min(1, value(profile?.defenseIgnore ?? physical?.defenseIgnore) + modifier('defenseIgnoreAdd')))
              : 0;
            const defenseSubtract = friendly && effect.type === 'physicalHit' ? Math.max(0, value(effect.defenseSubtract)) : 0;
            const defender = { ...target, attrs: { ...target.attrs,
              physicalDef: kind === 'physical' ? Math.max(0, target.attrs.physicalDef - defenseSubtract) * (1 - ignore) : target.attrs.physicalDef,
              magicDef: kind === 'spell' ? target.attrs.magicDef * (1 - ignore) : target.attrs.magicDef,
            } };
            let damage = 0;
            const strikeDamage: number[] = [];
            const resultPercentFactor = value(profile?.resultPercent ?? 100) / 100;
            for (let hit = 0; hit < hits; hit++) {
              const coeffExpr = profile ? profile.coeff : effect.coeff;
              const coeff = Array.isArray(coeffExpr)
                ? (coeffExpr[Math.min(hit, coeffExpr.length - 1)] ?? 1)
                : value(coeffExpr ?? 1);
              const resultFactor = (effect.resultFactors?.[hit] ?? 1) *
                value(physical?.resultFactor ?? profile?.resultFactor ?? 1) * resultPercentFactor * targetFactor *
                (skill.school === 'wuxiang' ? declared.reduce((factor, modifier) => factor * (modifier.damageResultFactor === undefined ? 1 : value(modifier.damageResultFactor)), 1) : 1);
              const attacker = attackFactors || attackAdd || spell ? {
                ...source, attrs: { ...source.attrs, physicalAtk: source.attrs.physicalAtk * (attackFactors?.[hit] ?? 1) + attackAdd,
                  magicAtk: source.attrs.magicAtk + value(profile?.magicAttackAdd) + modifier('magicAttackAdd') },
              } : source;
              const amount = (friendly
                ? formulas.baseDamage({
                    percentageDamage,
                    origin: effect.type === 'fixedHit' ? effect.origin : undefined,
                    source: attacker,
                    target: defender,
                    kind,
                    family,
                    coeff,
                    power,
                    postSplashPower: value(profile?.postSplashPower),
                    fury: false,
                    skillLevel: env.skillLevel,
                    schoolTerm: skill.schoolTerm,
                    splash: skill.splash,
                    targetCount: formulaTargets,
                  })
                : visibleOutgoingDamage({
                    percentageDamage,
                    origin: effect.type === 'fixedHit' ? effect.origin : undefined,
                    source: attacker,
                    family,
                    coeff,
                    power,
                    postSplashPower: value(profile?.postSplashPower),
                    skillLevel: env.skillLevel,
                    schoolTerm: skill.schoolTerm,
                    splash: skill.splash,
                    targetCount: formulaTargets,
                  })) * resultFactor * hitChance + value(spell?.finalDamageAdd) + value(physical?.finalDamageAdd) * hitChance;
              damage += amount;
              strikeDamage.push(amount);
            }
            if (effect.type === 'physicalHit' && effect.healInstead) {
              const pool = friendly ? target.attrs.maxHp : source.attrs.maxHp;
              const healing = friendly
                ? Math.min(Math.max(0, target.attrs.maxHp - target.wound - target.attrs.hp), damage * recoveryFactor)
                : damage * recoveryFactor;
              benefits.survival += probability * (friendly ? 1 : -1) * healing / Math.max(1, pool) * 100;
              intentions.push({ ...intent, healing: healing * probability });
              continue;
            }
            if (friendly && effect.type === 'physicalHit' && target.flags.defending)
              damage *= effect.defendFactor ?? formulas.defendPhysicalFactor;
            damage *=
              kind === 'physical'
                ? taken(target, 'damageTakenPhysical')
                : kind === 'spell'
                  ? taken(target, 'damageTakenSpell')
                  : 1;
            damage *= Math.max(0, 1 + modifier('damageBonus'));
            const barrier = target.barriers.reduce((sum, b) =>
              sum + (b.damageKinds && !b.damageKinds.includes(kind) ? 0 : b.current), 0);
            const barrierFactor = Math.max(1, 1 + modifier('barrierDamageBonus'));
            const absorbedBarrier = Math.min(barrier, damage * barrierFactor);
            const absorbedDamage = absorbedBarrier / barrierFactor;
            const removedBarrier = Math.min(barrier, absorbedBarrier + absorbedDamage * Math.max(0, modifier('barrierDrainBonus')));
            const hpDamage = Math.max(0, damage - absorbedDamage);
            const scale = damage / Math.max(1, strikeDamage.reduce((sum, amount) => sum + amount, 0));
            let remainingBarrier = barrier;
            let largestHpHit = 0;
            let effectiveSpellHits = 0;
            for (const amount of strikeDamage) {
              const scaled = amount * scale;
              const absorbed = Math.min(remainingBarrier, scaled * barrierFactor);
              remainingBarrier -= absorbed;
              const enteringHp = scaled - absorbed / barrierFactor;
              largestHpHit = Math.max(largestHpHit, enteringHp);
              if (enteringHp >= 1) effectiveSpellHits++;
            }
            if (!resolvingAction && effect.type === 'spellHit' && (!effect.origin || effect.origin === 'action-direct')) {
              nativeSpell.effectiveHits[target.id] = (nativeSpell.effectiveHits[target.id] ?? 0) + effectiveSpellHits * probability;
              nativeSpell.impactDamage[target.id] = (nativeSpell.impactDamage[target.id] ?? 0) + (hpDamage + removedBarrier) * probability;
            }
            const pool = friendly ? target.attrs.maxHp : source.attrs.maxHp;
            offense = (friendly ? -1 : 1) * (damageValue(target, hpDamage, effect.cannotKill) + removedBarrier / Math.max(1, pool) * 60);
            wakingPenalties.set(target.id, Math.max(wakingPenalties.get(target.id) ?? 0,
              wakePenalty(target, largestHpHit) * probability));
            intent.damage = hpDamage * probability;
            const defeated = hitChance > 0 && !effect.cannotKill && hpDamage >= target.attrs.hp;
            if (outcome && hitChance > 0) {
              outcome.hitCount += hits;
              outcome.hitTargetIds.push(target.id);
              if (defeated) outcome.defeatCount++;
              if (spell?.primaryInGroup ? target.id === targets[0]?.id : target.id === action.primaryTargetId) {
                outcome.primaryHit = true;
                outcome.primaryDefeated = defeated;
                outcome.primaryHpDamage += hpDamage;
              }
            }
            if (effect.afterStrike?.length) {
              const dispel = !spell?.beforeImpact?.primaryOnly || target.id === action.primaryTargetId ? spell?.beforeImpact?.dispel : undefined;
              const strikeDispelLimit = dispel && Math.max(0, Math.floor(value(dispel.maxCount)));
              const strikeDispelCount = dispel && Math.min(strikeDispelLimit ?? 0, ordinaryBuffsForDispel(definitions, target, dispel).length);
              effects(effect.afterStrike, [target], probability, effectTargetCount, hpDamage, sample, {
                ...scope, strikeDispelCount, strikeDispelLimit, strikeDefeated: defeated,
                strikeOverkill: defeated ? Math.max(0, hpDamage - target.attrs.hp) : 0,
              });
            }
          } else if (effect.type === 'splashDamage') {
            const reduced = effect.kind === 'fixed' ? 1 : effect.kind === 'spell' ? taken(target, 'damageTakenSpell') : taken(target, 'damageTakenPhysical');
            const amount = Math.max(0, value(effect.power) * reduced);
            const barrier = target.barriers.reduce((sum, layer) =>
              sum + (layer.damageKinds && !layer.damageKinds.includes(effect.kind) ? 0 : layer.current), 0);
            const hpDamage = Math.max(0, amount - barrier);
            offense = (friendly ? -1 : 1) * damageValue(target, hpDamage);
            intent.damage = hpDamage * probability;
          } else if (
            effect.type === 'revive' ||
            (effect.type === 'restoreHp' && effect.revive && !alive(target))
          ) {
            if (
              (target.flags.downed || target.flags.dead) &&
              !target.flags.escaped &&
              !target.statuses.some((s) => definitions.get(s.id)?.blocksRevive)
            ) {
              const hp =
                effect.type === 'restoreHp'
                  ? value(effect.power) / Math.max(1, target.attrs.maxHp)
                  : effect.hpRatio === undefined
                    ? value(effect.hp) / Math.max(1, target.attrs.maxHp)
                    : value(effect.hpRatio);
              survival =
                (friendly ? 1 : -1) *
                (25 + Math.min(1, Math.max(0, hp * recoveryFactor)) * 60) *
                (planned(target).some((i) => i.revive) ? 0.25 : 1);
              intent.revive = probability >= 0.5;
            }
          } else if (effect.type === 'heal' || effect.type === 'restoreHp') {
            if (alive(target)) {
              const incoming = planned(target).reduce(
                (n, i) => n + i.healing * 0.5,
                0,
              );
              const available = Math.max(
                0,
                target.attrs.maxHp - target.wound - target.attrs.hp - incoming,
              );
              const healBase = effect.type === 'heal' ? evalExpr(effect.basePower, effectEnv(targets[0], effectTargetCount)) : undefined;
              const power =
                evalExpr(effect.power, { ...env, healBase }) +
                (effect.type === 'heal' && effect.includeHealPower !== false ? source.attrs.healPower : 0);
              const adjustedPower = recoveryFactor * (
                effect.type === 'heal'
                  ? power *
                    taken(target, 'healTaken') *
                    taken(source, 'healDealt')
                  : power);
              const healing = friendly
                ? Math.min(available, Math.max(0, adjustedPower))
                : Math.max(0, adjustedPower);
              survival = friendly
                ? (healing / Math.max(1, target.attrs.maxHp)) *
                  100 *
                  (1 + 3 * (1 - ratio(target)))
                : (-healing / Math.max(1, source.attrs.maxHp)) * 100;
              intent.healing = healing * probability;
            }
          } else if (effect.type === 'removeWound') {
            survival =
              (((friendly ? 1 : -1) *
                Math.min(target.wound, Math.max(0, value(effect.power)))) /
                Math.max(1, target.attrs.maxHp)) *
              50;
          } else if (effect.type === 'applyStatus') {
            const linkedBarrier = effect.afterApplied?.find(child => child.type === 'applyBarrier' && child.linkedStatusId === effect.statusId);
            if (friendly && linkedBarrier?.type === 'applyBarrier') {
              const prior = target.barriers.find(barrier => barrier.id === linkedBarrier.id)?.current ?? 0;
              benefits.survival += Math.max(0, value(linkedBarrier.power) - prior) / Math.max(1, target.attrs.maxHp) * 90 * probability;
              continue;
            }
            const def = definitions.get(effect.statusId);
            const duplicate = target.statuses.some(
              (s) => s.id === effect.statusId || (def && s.kind === def.kind),
            );
            if (!duplicate && alive(target)) {
              const duration = Math.max(0, Math.min(3, value(effect.duration)));
              const configuredBase = effect.sealBase === undefined ? (effect.statusSkill?.sealBase ?? skill.sealBase) : value(effect.sealBase);
              const sealBase = effect.sealBaseAdd === undefined ? configuredBase : (configuredBase ?? 0) + value(effect.sealBaseAdd);
              const chance =
                effect.hit === 'seal'
                  ? sealChance(target, def, value(effect.chanceFactor ?? 1), sealBase, Boolean(value(effect.forceSeal)))
                  : 1;
              const harmful =
                def?.category === 'control' ||
                def?.category === 'debuff' ||
                def?.category === 'dot' ||
                Boolean(def?.sealScope || def?.selfRestriction);
              const sign = harmful ? (friendly ? -1 : 1) : friendly ? 1 : -1;
              const coordination = planned(target).some(intent => intent.statuses.some(id =>
                id === effect.statusId || (def && definitions.get(id)?.kind === def.kind))) ? 0.25 : 1;
              // A small panel buff is not worth the same as a full control turn.
              // Estimate its relative contribution using the recipient's panel.
              if (def?.periodicHeal) {
                const amount = evalExpr(def.periodicHeal.power, { ...env, skillLevel: effect.applicationLevel === undefined ? env.skillLevel : value(effect.applicationLevel) }) *
                  duration * taken(source, 'healDealt') * taken(target, 'healTaken') * recoveryFactor;
                const healing = friendly
                  ? Math.min(Math.max(0, target.attrs.maxHp - target.wound - target.attrs.hp), amount)
                  : amount;
                const pool = friendly ? target.attrs.maxHp : source.attrs.maxHp;
                survival += (friendly ? 1 : -1) * healing / Math.max(1, pool) * 100;
                intent.healing = healing * probability;
              }
              const inert = def?.category === 'buff' && def.untilBattleEnd && def.dispellable === false && !def.sealScope && !def.selfRestriction && !def.attrMods && !def.speedMod && !def.modifiers?.length && !def.onTick && !def.periodicHeal && !def.damageDealtPhysical && !def.damageDealtSpell && !def.damageTakenPhysical && !def.damageTakenSpell && !def.protectsTarget;
              const attributeValue = inert
                ? 0
                : def?.attrMods && friendly
                  ? Math.min(8, Object.entries(def.attrMods).reduce((sum, [attr, amount]) =>
                      sum + Math.abs(value(amount)) / Math.max(1, Math.abs(target.attrs[attr as keyof typeof target.attrs])) * 20, 0))
                  : 8;
              const controlDuration = def?.consumeOnSkippedAction ? Math.min(duration, 1) :
                def?.selfRestriction === 'rest' && target.id === source.id && skipsNextAction
                  ? Math.max(0, duration - 1)
                  : duration;
              control =
                sign *
                controlDuration *
                (def?.interceptHostileAction ? 0 : def?.protectsTarget ? Math.max(0, 1 - ratio(target)) * 8 : def?.selfRestriction === 'rest' ? 14 : def?.sealScope ? sealValues[def.sealScope] : attributeValue) *
                chance * coordination;
              if (!friendly && def?.sealScope === 'all' && def.breakOnDamage &&
                !observation.units.some(unit => unit.id !== target.id && unit.side !== source.side && alive(unit) &&
                  !unit.statuses.some(status => {
                    const other = definitions.get(status.id);
                    return other?.sealScope === 'all' && other.breakOnDamage;
                  }) && !planned(unit).some(intent => intent.statuses.some(id => {
                    const other = definitions.get(id);
                    return other?.sealScope === 'all' && other.breakOnDamage;
                  })))) control = 0;
              if (def?.interceptHostileAction && friendly) {
                const threats = observation.units.filter(unit => unit.side !== source.side && alive(unit) &&
                  !unit.statuses.some(status => definitions.get(status.id)?.sealScope === 'all')).length;
                const rounds = Math.max(0, duration - Number(target.flags.hostileActionGuardRound === observation.round));
                survival += rounds * (1 - ratio(target)) * Math.min(2, threats) * 10;
              }
              // A buff's future benefit is less certain than damage or healing now.
              if (def?.category === 'buff' && friendly && !harmful)
                control *= 0.1;
              if (probability * chance >= 0.5)
                intent.statuses.push(effect.statusId);
              if (def && probability * chance >= 0.5 && effect.afterApplied)
                effects(effect.afterApplied.filter(child => child.type === 'modifyFact' && child.scope === 'action'),
                  [target], probability, effectTargetCount, strikeHpDamage, sample, scope);
              if (!def)
                notes.add(`状态 ${effect.statusId} 缺少定义，使用低置信估值`);
            }
          } else if (effect.type === 'changeStatuses' && effect.operation === 'dispel' && effect.firstMatching && friendly) {
            if (options.skills.find(option => option.skillId === skill.id)?.targetNotes?.[target.id])
              control += target.statuses.some(status => definitions.get(status.id)?.sealScope) ? 12 : 4;
          } else if (
            effect.type === 'dispel' ||
            effect.type === 'removeStatus'
          ) {
            const candidates = effect.type === 'dispel' ? dispelCandidates(definitions, target, effect, observation.units) :
              target.statuses.filter(status => (!effect.ownedOnly || status.sourceId === source.id) &&
                (effect.statusIds?.includes(status.id) || effect.kinds?.includes(status.kind)));
            const matched = candidates.slice(
                0,
                effect.maxCount === undefined
                  ? target.statuses.length
                  : Math.max(0, value(effect.maxCount)),
              );
            for (const status of matched) {
              const def = definitions.get(status.id);
              const harmful =
                def?.category === 'control' ||
                def?.category === 'debuff' ||
                def?.category === 'dot';
              const rate = effect.type === 'dispel' ? (def?.dispelClass ? effect.chanceByClass?.[def.dispelClass] : undefined) ?? effect.chance : undefined;
              const chance = rate === undefined ? 1 : Math.min(1, Math.max(0, value(rate)));
              control += (harmful === friendly ? 1 : -1) * 20 * chance;
            }
          } else if (effect.type === 'applyBarrier') {
            const existing =
              target.barriers.find((barrier) => barrier.id === effect.id)
                ?.current ?? 0;
            const pool = friendly ? target.attrs.maxHp : source.attrs.maxHp;
            const bonus = modifiers(target, 'physical').reduce((sum, mod) => sum + value(mod.barrierPowerAdd), 0);
            survival =
              (friendly ? 1 : -1) *
              Math.min(
                0.4,
                Math.max(0, value(effect.power) + bonus - existing) /
                  Math.max(1, pool),
              ) *
              60;
          } else if (effect.type === 'damageBarrier') {
            const eligible = target.barriers.filter(barrier => !barrier.absorbsHealing &&
              (!barrier.damageKinds || barrier.damageKinds.includes(effect.damageKind)));
            const removed = Math.min(Math.max(0, value(effect.power)), eligible.reduce((sum, barrier) => sum + barrier.current, 0));
            offense = (friendly ? -1 : 1) * removed / Math.max(1, source.attrs.maxHp) * 60;
          } else if (effect.type === 'restoreMp') {
            if (friendly || effect.self) {
              if (effect.self && target !== targets[0]) continue;
              const recipient = effect.self ? source : target;
              survival =
                (Math.min(
                  recipient.attrs.maxMp - recipient.attrs.mp,
                  Math.max(0, value(effect.power)),
                ) /
                  Math.max(1, recipient.attrs.maxMp)) *
                30;
            }
          } else if (effect.type === 'damageMp' || effect.type === 'wound') {
            if (effect.type === 'damageMp' && strikeHpDamage !== undefined && !friendly) {
              const estimatedTarget = estimateVisibleResources(source, target);
              const lost = Math.min(estimatedTarget.attrs.mp, evalExpr(effect.power, { ...env, target: estimatedTarget }));
              offense = Math.max(0, lost) / Math.max(1, estimatedTarget.attrs.maxMp) * 30;
            } else if (friendly)
              offense =
                -Math.min(
                  1,
                  Math.max(0, value(effect.power)) /
                    Math.max(
                      1,
                      effect.type === 'damageMp'
                        ? target.attrs.maxMp
                        : target.attrs.maxHp,
                    ),
                ) *
                30;
          } else if (effect.type === 'loseHp') {
            survival = -(Math.min(1, value(effect.power) / Math.max(1, source.attrs.hp)) * 100);
          } else if (effect.type === 'skipNextAction') {
            survival = -15 / Math.max(1, targets.length);
          } else if (effect.type !== 'emitMechanic') {
            notes.add(`效果 ${effect.type} 暂不计额外收益`);
          }
          benefits.offense += probability * offense;
          benefits.survival += probability * survival;
          benefits.control += probability * control;
          intentions.push(intent);
        }
        if (effect.type === 'spellHit' && outcome) {
          const settlement = { ...scope, attackOutcome: outcome };
          if (outcome.hitCount && effect.afterAttack?.length)
            effects(effect.afterAttack, targets, probability, effectTargetCount, strikeHpDamage, sample, settlement);
          if (effect.afterAttempt?.length)
            effects(effect.afterAttempt, targets, probability, effectTargetCount, strikeHpDamage, sample, settlement);
        }
      }
    }
    if (skill.preparation) {
      effects(skill.preparation.effects, selected);
      const count = Math.max(1, Math.floor(evalExpr(skill.preparation.targetCount, expressionEnv(selected[0]))));
      selected = selected.slice(0, count);
      action.targetIds = selected.map(target => target.id);
      action.primaryTargetId = selected[0]?.id;
    }
    effects(skill.effects, selected);
    effects(skill.successEffects ?? [], selected);
    resolvingAction = true;
    effects(skill.resolutionEffects ?? [], selected);
    // One direct-hit layer only: value the authored on-hit statuses without
    // recursively simulating attacks, deaths, retaliation or random outcomes.
    const hit = skill.effects.find(effect => effect.type === 'physicalHit' || effect.type === 'spellHit');
    if (hit) for (const id of [...source.passives, skill.id]) {
      const ownerSkill = source.skillOverrides[id] ?? skills.find(s => s.id === id);
      for (const hook of ownerSkill?.hooks ?? []) {
        if (hook.on !== 'afterStrike' || !hook.sourceIsSelf || hook.targeting || (hook.aim && hook.aim !== 'hookTarget')) continue;
        for (const target of selected) {
          const kind = hit.type === 'physicalHit' ? 'physical' : 'spell';
          if (hook.requireKind && hook.requireKind !== kind) continue;
          if (!matchesWhen(candidateContext, hook.when, { source, target, skill, skillId: skill.id, kind, isPrimary: target.id === action.primaryTargetId })) continue;
          const chance = Math.min(1, Math.max(0, evalExpr(hook.chance ?? 1, expressionEnv(target))));
          effects(hook.effects.filter(e => ['applyStatus', 'removeStatus', 'randomBranch'].includes(e.type)), [target], chance);
        }
      }
    }
    benefits.control -= [...wakingPenalties.values()].reduce((sum, penalty) => sum + penalty, 0);
    return { benefits, notes: [...notes], intentions };
  }
  function add(
    command: Command,
    benefits: Benefits,
    notes: string[] = [],
    intentions: AutoIntent[] = [],
  ) {
    const score =
      benefits.offense * weights.offense +
      benefits.survival * weights.survival +
      benefits.control * weights.control -
      benefits.economy * weights.economy;
    candidates.push({ command, benefits, score, notes, intents: intentions });
  }
  for (const id of options.attackTargetIds) {
    const target = observation.units.find((u) => u.id === id);
    if (!target) continue;
    const chance = target.side === source.side
      ? formulas.physicalHitChance(source, target)
      : visiblePhysicalHitChance(source, target.level);
    const damage =
      (target.side === source.side
        ? formulas.baseDamage({
            source,
            target,
            kind: 'physical',
            family: 'physical',
            coeff: 1,
            power: 0,
            fury: false,
          })
        : visibleOutgoingDamage({
            source,
            family: 'physical',
            coeff: 1,
            power: 0,
            skillLevel: source.level,
            targetCount: 1,
          })) *
      taken(target, 'damageTakenPhysical');
    const removedBarrier = Math.min(damage, target.barriers.reduce((sum, barrier) => sum + barrier.current, 0));
    const hpDamage = Math.max(0, damage - removedBarrier);
    add(
      { type: 'attack', target: id },
      { ...empty(), offense: damageValue(target, hpDamage * chance) + removedBarrier / Math.max(1, source.attrs.maxHp) * 60 * chance,
        control: 0 - wakePenalty(target, hpDamage) * chance },
      [],
      [{ targetId: id, damage: hpDamage * chance, healing: 0, statuses: [], revive: false }],
    );
  }
  for (const option of options.skills) {
    const resolved = option.resolvedSkillId ?? option.skillId;
    const skill =
      source.skillOverrides[resolved] ??
      skills.find((s) => s.id === resolved);
    if (!skill || skill.capture || !option.canExecuteNow)
      continue;
    const pool = option.selectableTargetIds
      .flatMap((id) => observation.units.filter((u) => u.id === id))
      // The query also offers prospective targets for manual coordination
      // after a revival. AUTO only plans targets this skill can affect now.
      .filter(unit => alive(unit) ||
        (unit.flags.downed && skill.targeting.includeDowned) ||
        (unit.flags.dead && skill.targeting.includeDead))
      .sort(stable);
    if (!pool.length) continue;
    const count = Math.min(pool.length, option.targetCount);
    const limitedFill = option.targetMode === 'fill' && skill.targeting.maxSelected !== undefined;
    const marked = skill.targeting.secondaryOwnedStatusKind
      ? pool.filter(target => target.statuses.some(status =>
          status.kind === skill.targeting.secondaryOwnedStatusKind && status.sourceId === source.id))
      : [];
    const ranked = pool
      .map((unit) => ({ unit, value: evaluate(skill, [unit]).benefits }))
      .sort(
        (a, b) =>
          (b.value.offense - a.value.offense) * weights.offense +
            (b.value.survival - a.value.survival) * weights.survival +
            (b.value.control - a.value.control) * weights.control ||
          stable(a.unit, b.unit),
      );
    // Engine-selected modes cannot be optimized by naming a different first target.
    const groups =
      limitedFill
        ? pool.map(primary => [primary, ...marked.filter(target => target.id !== primary.id),
            ...(skill.school === 'jiujie' ? pool : ranked.map(entry => entry.unit))
              .filter(target => target.id !== primary.id && !marked.includes(target))].slice(0, count))
        : option.targetMode === 'all'
        ? [pool]
        : option.targetMode === 'random' || option.targetMode === 'lowestDef'
          ? [pool]
          : option.targetMode === 'lowestHp'
            ? [
                [...pool]
                  .sort((a, b) => ratio(a) - ratio(b) || stable(a, b))
                  .slice(0, count),
              ]
            : count === 1
              ? pool.map((target) => [target])
              : [ranked.slice(0, count).map((item) => item.unit)];
    for (const targets of groups) {
      const { benefits, notes, intentions } = evaluate(skill, targets);
      if (limitedFill && count > 1) {
        const primary = targets[0];
        const known = new Set([primary.id, ...marked.filter(target => target.id !== primary.id).slice(0, count - 1).map(target => target.id)]);
        if (known.size < count) {
          const risk = pool.filter(target => !known.has(target.id)).reduce((worst, target) =>
            Math.min(worst, evaluate(skill, [target]).benefits.control), 0);
          benefits.control = Math.min(benefits.control, risk);
          notes.push('补选按引擎规则处理；不读取敌方速度，以可见候选的唤醒风险保守估值');
        }
        for (let index = intentions.length - 1; index >= 0; index--) {
          const target = observation.units.find(unit => unit.id === intentions[index].targetId);
          if (target?.side !== source.side && !known.has(intentions[index].targetId)) intentions.splice(index, 1);
        }
      }
      if (option.targetMode === 'random' || option.targetMode === 'lowestDef') {
        const factor = count / pool.length;
        benefits.offense *= factor;
        benefits.survival *= factor;
        benefits.control *= factor;
        for (const intent of intentions) {
          intent.damage *= factor;
          intent.healing *= factor;
          intent.statuses = [];
          intent.revive = false;
        }
        notes.push('引擎选目标，按候选池平均估算');
      }
      benefits.economy +=
        (option.costs.mp / Math.max(1, source.attrs.maxMp)) *
          40 *
          (2 - source.attrs.mp / Math.max(1, source.attrs.maxMp)) +
        (option.costs.hp / Math.max(1, source.attrs.hp)) * 60;
      for (const cost of option.costs.resources) {
        const resource = source.resources.find((r) => r.id === cost.resourceId);
        benefits.economy +=
          (cost.amount / Math.max(1, resource?.max ?? cost.amount)) * 30;
      }
      add(
        {
          type: 'skill',
          skillId: option.skillId,
          targets: targets.slice(0, Math.min(count, skill.targeting.maxSelected ?? count)).map((target) => target.id),
        },
        benefits,
        notes,
        intentions,
      );
    }
  }
  if (options.canDefend) {
    // Value immediate barriers and one explicit prepare -> attack -> weaken
    // structure; no arbitrary passive chain or enemy panel is simulated.
    const defender = { ...source, flags: { ...source.flags, defending: true } };
    const barriers = new Map(source.barriers.map(barrier => [barrier.kind, barrier.current]));
    const maxHp = Math.max(1, source.attrs.maxHp);
    let uncovered = Math.max(0, maxHp - source.attrs.hp - source.barriers.reduce((sum, barrier) => sum + barrier.current, 0));
    let barrierValue = 0;
    const preparations = new Map<string, number>();
    const recentDamage = [source.hpDamageThisRound, source.hpLossThisRound].find(
      ledger => ledger && ledger.round >= observation.round - 1 && ledger.round <= observation.round,
    )?.amount ?? 0;
    for (const id of new Set(source.passives)) {
      const passive = source.skillOverrides[id] ?? skills.find(skill => skill.id === id);
      if (!passive || passive.conflicts?.some(other => source.passives.includes(other) || source.skills.includes(other))) continue;
      for (const [hookIndex, hook] of (passive.hooks ?? []).entries()) {
        if (hook.on !== HookName.AfterDefend || !hook.sourceIsSelf || hook.sourceIsEnemy || hook.sourceIsOwnedPet || hook.requireKind || hook.aim === 'others' || (hook.targeting && hook.targeting.side !== 'self')) continue;
        const scope = { source: defender, target: defender, markKey: `${id}:${hookIndex}` };
        if (!matchesWhen(context, hook.when, scope)) continue;
        const env = { state: context.state, source: defender, target: defender, skillLevel: skillLevelOf(source, id), targets: 1 };
        const chance = Math.max(0, Math.min(1, evalExpr(hook.chance ?? 1, env)));
        for (const [effectIndex, effect] of hook.effects.entries()) {
          if (effect.type === 'applyStatus' && (!effect.targeting || effect.targeting.side === 'self') && recentDamage > 0 && uncovered > 0 && !source.flags.skipNextAction && matchesWhen(context, effect.when, scope)) {
            const ready = definitions.get(effect.statusId);
            if (!ready || ready.category !== 'buff' || evalExpr(effect.duration, env) < 1 || source.statuses.some(status => status.id === ready.id || status.kind === ready.kind)) continue;
            const prepared = { ...defender, flags: { ...defender.flags, defending: false }, combatFacts: { ...defender.combatFacts }, statuses: [...defender.statuses, {
              id: ready.id, kind: ready.kind, remainingRounds: 1, stacks: 1, sourceId: source.id,
              appliedRound: observation.round, speedMod: 0, attrMods: {},
              damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
            }] };
            // Only the direct preparation hook's declared facts are copied.
            for (const fact of hook.effects) if (fact.type === 'modifyFact' && matchesWhen(context, fact.when, scope)) {
              prepared.combatFacts[fact.key] = evalExpr(fact.value, { ...env, source: prepared });
            }
            const future = { ...context, state: { ...context.state, round: observation.round + 1 } };
            let value = 0;
            for (const followupOption of options.skills) {
              const followup = source.skillOverrides[followupOption.skillId] ?? skills.find(entry => entry.id === followupOption.skillId);
              if (!followup || !followupOption.canExecuteNow || followup.preparation || !isActiveAttackSkill(followup)) continue;
              const hit = followup.effects.find(entry => entry.type === 'spellHit' || (entry.type === 'physicalHit' && !entry.healInstead));
              if (!hit) continue;
              const kind = hit.type === 'physicalHit' ? 'physical' : 'spell';
              for (const targetId of followupOption.selectableTargetIds) {
                const target = observation.units.find(unit => unit.id === targetId);
                if (!target || target.side === source.side || !alive(target) || !evaluate(followup, [target]).intentions.some(intent => intent.targetId === target.id && intent.damage > 0)) continue;
                for (const [followupIndex, followupHook] of (passive.hooks ?? []).entries()) {
                  if (followupHook.on !== HookName.AfterHit || !followupHook.sourceIsSelf || followupHook.targeting || (followupHook.aim && followupHook.aim !== 'hookTarget') ||
                    (followupHook.requireKind && followupHook.requireKind !== kind) || !followupHook.when?.requireStatusIds?.includes(ready.id)) continue;
                  const hitScope: Parameters<typeof matchesWhen>[2] = { source: prepared, target, skill: followup, skillId: followup.id, kind, origin: 'action-direct', isPrimary: true, markKey: `${id}:${followupIndex}` };
                  if ((typeof followupHook.when.expression === 'string' && expressionReadsHiddenTarget(followupHook.when.expression)) ||
                    (typeof followupHook.chance === 'string' && expressionReadsHiddenTarget(followupHook.chance)) || !matchesWhen(future, followupHook.when, hitScope)) continue;
                  const followupChance = Math.max(0, Math.min(1, evalExpr(followupHook.chance ?? 1, { state: future.state, source: prepared, target, skillLevel: skillLevelOf(source, id), targets: 1 })));
                  for (const debuff of followupHook.effects) {
                    if (debuff.type !== 'applyStatus' || debuff.self || debuff.hit || debuff.targeting ||
                      (typeof debuff.when?.expression === 'string' && expressionReadsHiddenTarget(debuff.when.expression)) ||
                      (typeof debuff.duration === 'string' && expressionReadsHiddenTarget(debuff.duration)) || !matchesWhen(future, debuff.when, hitScope)) continue;
                    const def = definitions.get(debuff.statusId);
                    if (!def?.consumeAfterDamagingAction || evalExpr(debuff.duration, { state: future.state, source: prepared, target, skillLevel: skillLevelOf(source, id), targets: 1 }) < 1 || target.statuses.some(status => status.id === def.id || status.kind === def.kind)) continue;
                    const reduction = Math.max(0, Math.min(1, 1 - Math.max(def.damageDealtPhysical ?? 1, def.damageDealtSpell ?? 1)));
                    // The delayed status may be dispelled or affect a different attacker.
                    // Credit only 35% of visible recent loss.
                    value = Math.max(value, chance * followupChance * Math.min(uncovered, recentDamage) * reduction * 0.35 / maxHp * 100);
                  }
                }
              }
            }
            preparations.set(ready.id, Math.max(preparations.get(ready.id) ?? 0, value));
            continue;
          }
          if (effect.type !== 'applyBarrier' || effect.stack || (effect.targeting && effect.targeting.side !== 'self') || !matchesWhen(context, effect.when, { ...scope, markKey: `${scope.markKey}:${effectIndex}` })) continue;
          const amount = Math.max(0, Math.min(Math.floor(evalExpr(effect.power, env)), effect.maxPower === undefined ? Infinity : Math.floor(evalExpr(effect.maxPower, env))));
          const previous = barriers.get(effect.kind) ?? 0;
          const gain = chance * Math.min(uncovered, Math.max(0, amount - previous));
          barriers.set(effect.kind, Math.max(previous, amount));
          uncovered -= gain;
          barrierValue += gain / maxHp * 60 * Math.max(0, 1 - ratio(source));
        }
      }
    }
    add(
      { type: 'defend' },
      { ...empty(), survival: 0.001 + Math.max(0, 0.25 - ratio(source)) * 20 + barrierValue + [...preparations.values()].reduce((sum, value) => sum + value, 0) },
      [
        ...(barrierValue > 0 ? ['防御附盾只按缺血、现盾与本次新增量估算，不推演后续连锁'] : []),
        ...([...preparations.values()].some(value => value > 0) ? ['防御准备仅按可用攻击、近期可见承伤和下次出手减伤作保守估值'] : []),
      ],
    );
  }
  return candidates.sort((a, b) => b.score - a.score);
}
