import { clearMemory, copyMemory, expireMemory, memoryValue, snapshotUnitMemory, storeMemory } from '@daoyou/combat-core/memory';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { combatSkillLabel } from './seal-description.js';
import type { ActionImpact, AttackOutcome, CombatV6CommandOptions, Command, ExprEnv, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { captureTargetGroup, evalExpr, fixedHitPower, healingBase, resolveSpellStrike, sampleCountEnv, sampleCountParameters, skillLevelOf, strikeCoefficient } from '@daoyou/combat-core/expr';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import { expandTargetSelection, isActiveAttackSkill, isInvokableAttackSkill, isStrikeEffect,
  poolFor, quoteEffectTargets, selectEffectBranch, statusCandidates } from '@daoyou/combat-core';
import { FailReason, HookName } from '@daoyou/combat-core/enums';
import { matchesWhen, targetStatusStacks } from '@daoyou/combat-core/when';
import { daoyouFormulasV3 } from './daoyou/formulas.js';
import { linkedBarrierEffect, linkedBarrierProfile } from './barrier-estimates.js';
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
  const models = new Map<SkillDef, ReturnType<typeof skillReadModel>>();
  const read = (skill: SkillDef) => {
    let model = models.get(skill);
    if (!model) {
      model = skillReadModel(skill);
      models.set(skill, model);
    }
    return model;
  };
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
      ...statusesOf(target).map(status => ({ definition: definitions.get(status.id), rounds: status.remainingRounds })),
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
    statusesOf(target).reduce(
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
    const model = read(skill);
    // Evaluate preparatory facts on a private actor copy, never on the observation.
    const actor = observation.units.find(unit => unit.id === sourceId)!;
    const source = { ...actor, memory: copyMemory(actor.memory) };
    const skillLevel = skillLevelOf(source, skill.id);
    const initialSourceFacts = snapshotUnitMemory(actor);
    const nativeSpell = {
      impacts: {} as Record<string, ActionImpact>,
      defeatedIds: [], resourceBalances: {},
    };
    let resolvingAction = false;
    const action = {
      sourceId: source.id, skillId: skill.id, primaryTargetId: selected[0]?.id,
      targetIds: selected.map(target => target.id),
      resourceGains: {}, hpRestoreGains: {}, impacts: {},
      initialTargetStatuses: Object.fromEntries(selected.map(target => [target.id, statusesOf(target).map(status => status.kind)])),
      beforeSpellRepeat: nativeSpell,
      marks: {} as Record<string, number | boolean>,
      failed: false,
    };
    const candidateContext = { ...context, skills: skillDefinitions, currentAction: action,
      state: { ...context.state, units: observation.units.map(unit => unit.id === source.id ? source : unit) } };
    function expressionEnv(target?: Unit, targets = selected.length): ExprEnv {
      return { state: candidateContext.state, skills: skillDefinitions, statusDefs: definitions,
        source, target, skillLevel, targets, actionTargetIds: action.targetIds, nativeSpell,
        initialSourceAttrs: actor.attrs, initialSourceFacts, actionFacts: action.marks };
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
      if (statusesOf(target).some(status => definitions.get(status.id)?.immuneToSeal)) return 0;
      if (forced) return 1;
      const scope = { source, target, skill, skillId: skill.id, statusKind: def?.kind, statusHit: 'seal' as const };
      const applicable = [
        ...(skill.modifiers ?? []),
        ...source.passives.flatMap(id => (source.skillOverrides[id] ?? skills.find(entry => entry.id === id))?.modifiers ?? []),
        ...statusesOf(source).flatMap(status => definitions.get(status.id)?.modifiers ?? []),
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
      const targetFactor = statusesOf(target).reduce((factor, status) => factor * (definitions.get(status.id)?.sealHitTakenFactor ?? 1), 1);
      return Math.min(ceiling, Math.max(0, base * ownFactor * targetFactor)) * Math.max(0, Math.min(1, chanceFactor));
    }
    const benefits = empty();
    const wakingPenalties = new Map<string, number>();
    const intentions: AutoIntent[] = [];
    const notes = new Set<string>(['不可见的对方面板不进入估分；不推演被动连锁']);
    const skipsNextAction = model.action.all('skipNextAction').some(
      effect => matchesWhen(candidateContext, effect.when, { source, skill, skillId: skill.id }),
    );
    function effects(
      phase: ReturnType<typeof model.list>,
      initial: Unit[],
      probability = 1,
      inheritedTargets = selected.length,
      sample?: ExprEnv['sample'],
      scope: Pick<ExprEnv, 'attackOutcome' | 'targetGroupValues' | 'targetGroupMemberValues' | 'targetGroupIds' | 'strike'> = {},
    ) {
      const effectEnv = (target?: Unit, targets?: number) => ({ ...expressionEnv(target, targets), ...scope, sample });
      for (const effect of phase.ordered) {
        let targets = initial;
        if (effect.type === 'applyStatus' && effect.self) targets = [source];
        if (effect.expandTargets) {
          targets = expandTargetSelection(targets, poolFor(candidateContext, source, skill),
            model.number(effect.expandTargets.count, effectEnv(targets[0], inheritedTargets)));
        } else if (effect.targeting) {
          targets = quoteEffectTargets(candidateContext, { ...skill, targeting: effect.targeting, effects: [effect] },
            initial.map(target => target.id), effectEnv(initial[0], inheritedTargets));
        }
        targets = targets.filter((target) =>
          matchesWhen(candidateContext, effect.when, {
            source,
            target,
            skill,
            skillId: skill.id,
            isPrimary: target.id === selected[0]?.id,
            sample,
            ...scope,
          }),
        );
        if (targets.length && effect.expandTargets?.recordActionTargets) action.targetIds = targets.map(target => target.id);
        const effectTargetCount = effect.targeting || effect.expandTargets ? targets.length : inheritedTargets;
        if (effect.type === 'chooseEffects') {
          const choice = selectEffectBranch(candidateContext, source, skill, effect, targets[0], effectEnv(targets[0], effectTargetCount));
          if (choice) effects(model.list(choice.effects), targets, probability, effectTargetCount, sample, scope);
          continue;
        }
        if (effect.type === 'withTargets') {
          if (!targets.length) continue;
          const targetIds = targets.map(target => target.id);
          const env = effectEnv(targets[0], effectTargetCount);
          const group = (targeting: SkillDef['targeting'], excludeIds: string[]) =>
            quoteEffectTargets(candidateContext, { ...skill, targeting, effects: [] }, targetIds, env, excludeIds);
          const excluded = [
            ...(effect.excludeInherited ? targetIds : []),
            ...(effect.excludeHitTargets ? scope.attackOutcome?.hitTargetIds ?? [] : []),
          ];
          const picked = effect.select === 'primary' ? selected.slice(0, 1) :
            effect.select === 'groupPrimary' ? targets.slice(0, 1) :
            effect.select === 'directPhysicalDefeats' ? [] :
            effect.select ? group(effect.select, excluded) : targets.slice();
          if (picked.length && effect.additional) picked.push(...group(effect.additional, picked.map(target => target.id)));
          if (!picked.length && effect.fallback === 'self') picked.push(source);
          const { targetGroupIds, targetGroupValues, targetGroupMemberValues } = captureTargetGroup(effect, env, picked);
          const groupScope = { ...scope, targetGroupIds, targetGroupValues, targetGroupMemberValues };
          if (effect.beforeEffects) effects(model.list(effect.beforeEffects), targets, probability, effectTargetCount, sample, groupScope);
          const child = model.list(effect.effects);
          if (effect.perTarget) {
            for (const target of picked) effects(child, [target], probability, 1, sample, groupScope);
          } else if (picked.length) effects(child, picked, probability, picked.length, sample, groupScope);
          continue;
        }
        if (effect.type === 'modifyFact') {
          if (!targets.length) continue;
          const value = effect.mode === 'clear' ? undefined :
            memoryValue(model.number(effect.value, effectEnv(targets[0], effectTargetCount)), effect.valueType);
          if (effect.scope === 'action') {
            if (value === undefined) delete action.marks[effect.key];
            else action.marks[effect.key] = value;
          } else if (value === undefined) clearMemory(source, effect.key);
          else storeMemory(source, effect.key, value, observation.round,
            typeof effect.lifetime === 'number' ? effect.lifetime : 'battle');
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
            effects(model.list(effect.effects), targets, probability, effectTargetCount, sample, scope);
          continue;
        }
        if (effect.type === 'sampleCount') {
          const env = effectEnv(targets[0], effectTargetCount);
          const { total, chance } = sampleCountParameters(effect, env);
          const sampled = sampleCountEnv(effect, env, Math.round(total * chance), total);
          effects(model.list(effect.effects), targets, probability, effectTargetCount, sampled.sample, scope);
          continue;
        }
        if (effect.type === 'sampleEffects') {
          for (const group of effect.perTarget ? targets.map(target => [target]) : [targets]) {
            const before = copyMemory(source.memory);
            for (const choice of effect.choices) {
              source.memory = copyMemory(before);
              effects(model.list(choice), group, probability / effect.choices.length, group.length, sample, scope);
            }
            source.memory = before;
          }
          continue;
        }
        if (effect.type === 'randomBranch') {
          const chance = Math.max(
            0,
            Math.min(
              1,
              model.number(effect.chance, effectEnv(targets[0], effectTargetCount)),
            ),
          );
          const before = copyMemory(source.memory);
          effects(model.list(effect.successEffects), targets, probability * chance, effectTargetCount, sample, scope);
          const success = source.memory;
          source.memory = copyMemory(before);
          effects(model.list(effect.failureEffects), targets, probability * (1 - chance), effectTargetCount, sample, scope);
          if (chance >= 0.5) source.memory = success;
          continue;
        }
        const strike = isStrikeEffect(effect) ? effect : undefined;
        if (targets.length && strike?.beforeAttack?.length)
          effects(model.list(strike.beforeAttack), targets, probability, effectTargetCount, sample, scope);
        const outcome: AttackOutcome | undefined = strike?.afterAttack?.length || strike?.afterAttempt?.length
          ? { hitCount: 0, defeatCount: 0, primaryHit: false, primaryDefeated: false, primaryHpDamage: 0, hitTargetIds: [] } : undefined;
        const healBase = effect.type === 'heal' ? healingBase(effect, effectEnv(targets[0], effectTargetCount)) : undefined;
        for (const target of targets) {
          const env = {
            ...effectEnv(target, effectTargetCount),
            healBase,
            targetStatusStacks: targetStatusStacks(
              candidateContext,
              effect.when,
              target,
            ),
          };
          const value = (expr: number | string | undefined) => model.number(expr, env);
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
          if (isStrikeEffect(effect)) {
            const kind = effect.kind;
            const declared = modifiers(target, kind);
            const physical = effect.kind === 'physical' ? effect : undefined;
            const spell = effect.kind === 'spell' ? effect : undefined;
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
            const fraction = effect.kind === 'fixed' && effect.targetHpFraction;
            const formulaTargets = effect.kind === 'spell' && effect.formulaTargets !== undefined
              ? Math.max(1, Math.floor(value(effect.formulaTargets))) : selected.length;
            const percentageDamage = effect.kind === 'fixed' ? Boolean(fraction || effect.percentageDamage) : undefined;
            const powerExpr = profile ? profile.power : effect.power;
            const power = effect.kind === 'fixed' && fraction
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
            const defenseSubtract = friendly && effect.kind === 'physical' ? Math.max(0, value(effect.defenseSubtract)) : 0;
            const defender = { ...target, attrs: { ...target.attrs,
              physicalDef: kind === 'physical' ? Math.max(0, target.attrs.physicalDef - defenseSubtract) * (1 - ignore) : target.attrs.physicalDef,
              magicDef: kind === 'spell' ? target.attrs.magicDef * (1 - ignore) : target.attrs.magicDef,
            } };
            let damage = 0;
            const strikeDamage: number[] = [];
            const coeffExpr = profile ? profile.coeff : effect.coeff;
            const perStrikeFactor = value(physical?.resultFactor ?? profile?.resultFactor ?? 1);
            const resultPercentFactor = value(profile?.resultPercent ?? 100) / 100;
            const groupFactor = skill.school === 'wuxiang' ? declared.reduce((factor, modifier) =>
              factor * (modifier.damageResultFactor === undefined ? 1 : value(modifier.damageResultFactor)), 1) : 1;
            const adjustsAttack = attackFactors || attackAdd || spell;
            const magicAttack = adjustsAttack ? source.attrs.magicAtk + value(profile?.magicAttackAdd) + modifier('magicAttackAdd') : source.attrs.magicAtk;
            const postSplashPower = value(profile?.postSplashPower);
            const finalSpellDamage = value(spell?.finalDamageAdd);
            const finalPhysicalDamage = value(physical?.finalDamageAdd);
            for (let hit = 0; hit < hits; hit++) {
              const coeff = strikeCoefficient(coeffExpr, hit, env);
              const resultFactor = (effect.resultFactors?.[hit] ?? 1) *
                perStrikeFactor * resultPercentFactor * targetFactor * groupFactor;
              const attacker = adjustsAttack ? {
                ...source, attrs: { ...source.attrs, physicalAtk: source.attrs.physicalAtk * (attackFactors?.[hit] ?? 1) + attackAdd,
                  magicAtk: magicAttack },
              } : source;
              const amount = (friendly
                ? formulas.baseDamage({
                    percentageDamage,
                    origin: effect.kind === 'fixed' ? effect.origin : undefined,
                    source: attacker,
                    target: defender,
                    kind,
                    family,
                    coeff,
                    power,
                    postSplashPower,
                    fury: false,
                    skillLevel: env.skillLevel,
                    schoolTerm: skill.schoolTerm,
                    splash: skill.splash,
                    targetCount: formulaTargets,
                  })
                : visibleOutgoingDamage({
                    percentageDamage,
                    origin: effect.kind === 'fixed' ? effect.origin : undefined,
                    source: attacker,
                    family,
                    coeff,
                    power,
                    postSplashPower,
                    skillLevel: env.skillLevel,
                    schoolTerm: skill.schoolTerm,
                    splash: skill.splash,
                    targetCount: formulaTargets,
                  })) * resultFactor * hitChance + finalSpellDamage + finalPhysicalDamage * hitChance;
              damage += amount;
              strikeDamage.push(amount);
            }
            if (effect.kind === 'physical' && effect.healInstead) {
              const pool = friendly ? target.attrs.maxHp : source.attrs.maxHp;
              const healing = friendly
                ? Math.min(Math.max(0, target.attrs.maxHp - target.wound - target.attrs.hp), damage * recoveryFactor)
                : damage * recoveryFactor;
              benefits.survival += probability * (friendly ? 1 : -1) * healing / Math.max(1, pool) * 100;
              intentions.push({ ...intent, healing: healing * probability });
              continue;
            }
            if (friendly && effect.kind === 'physical' && target.flags.defending)
              damage *= effect.defendFactor ?? formulas.defendPhysicalFactor;
            damage *=
              kind === 'physical'
                ? taken(target, 'damageTakenPhysical')
                : kind === 'spell'
                  ? taken(target, 'damageTakenSpell')
                  : 1;
            damage *= Math.max(0, 1 + modifier('damageBonus'));
            const barrier = barriersOf(target).reduce((sum, b) =>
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
            if (!resolvingAction && effect.kind === 'spell' && (!effect.origin || effect.origin === 'action-direct')) {
              const impact = nativeSpell.impacts[target.id] ??= { amount: 0, spellHits: 0 };
              impact.spellHits += effectiveSpellHits * probability;
              impact.amount += (hpDamage + removedBarrier) * probability;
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
              const impact = spell?.beforeImpact;
              const dispel = (!impact?.primaryOnly || target.id === action.primaryTargetId) && impact?.changes.find(change => change.report);
              const strikeDispelLimit = dispel ? (dispel.selection.maxCount === undefined ? Infinity :
                Math.max(0, Math.floor(value(dispel.selection.maxCount)))) : undefined;
              const strikeDispelCount = dispel ? Math.min(strikeDispelLimit ?? 0,
                statusCandidates(candidateContext, target, dispel.selection, { source, mode: 'ordered' }).length) : undefined;
              effects(model.list(effect.afterStrike), [target], probability, effectTargetCount, sample, {
                ...scope, strike: {
                  dispelledBeforeImpact: strikeDispelCount, impactDispelLimit: strikeDispelLimit,
                  targetDamage: { hpDamage, defeated, overkill: defeated ? Math.max(0, hpDamage - target.attrs.hp) : 0 },
                },
              });
            }
          } else if (effect.type === 'splashDamage') {
            const reduced = effect.kind === 'fixed' ? 1 : effect.kind === 'spell' ? taken(target, 'damageTakenSpell') : taken(target, 'damageTakenPhysical');
            const amount = Math.max(0, value(effect.power) * reduced);
            const barrier = barriersOf(target).reduce((sum, layer) =>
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
              !statusesOf(target).some((s) => definitions.get(s.id)?.blocksRevive)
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
              const power =
                value(effect.power) +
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
            const def = definitions.get(effect.statusId);
            const linkedBarrier = linkedBarrierEffect(model, effect);
            if (friendly && linkedBarrier) {
              const prior = barriersOf(target).find(barrier => barrier.id === linkedBarrier.id)?.current ?? 0;
              const { amount, duration } = linkedBarrierProfile(model, effect, linkedBarrier, def, env);
              const points = Math.max(0, amount - prior);
              benefits.survival += points / Math.max(1, target.attrs.maxHp) * 90 * probability * duration / 3;
              continue;
            }
            const duplicate = statusesOf(target).some(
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
                  !statusesOf(unit).some(status => {
                    const other = definitions.get(status.id);
                    return other?.sealScope === 'all' && other.breakOnDamage;
                  }) && !planned(unit).some(intent => intent.statuses.some(id => {
                    const other = definitions.get(id);
                    return other?.sealScope === 'all' && other.breakOnDamage;
                  })))) control = 0;
              if (def?.interceptHostileAction && friendly) {
                const threats = observation.units.filter(unit => unit.side !== source.side && alive(unit) &&
                  !statusesOf(unit).some(status => definitions.get(status.id)?.sealScope === 'all')).length;
                const rounds = Math.max(0, duration - Number(target.flags.hostileActionGuardRound === observation.round));
                survival += rounds * (1 - ratio(target)) * Math.min(2, threats) * 10;
              }
              // A buff's future benefit is less certain than damage or healing now.
              if (def?.category === 'buff' && friendly && !harmful)
                control *= 0.1;
              if (probability * chance >= 0.5)
                intent.statuses.push(effect.statusId);
              if (def && probability * chance >= 0.5 && effect.afterApplied)
                effects(model.list(model.list(effect.afterApplied).all('modifyFact').filter(child => child.scope === 'action')),
                  [target], probability, effectTargetCount, sample, scope);
              if (!def)
                notes.add(`状态 ${effect.statusId} 缺少定义，使用低置信估值`);
            }
          } else if (effect.type === 'changeStatuses' && effect.selection.choices && friendly) {
            if (options.skills.find(option => option.skillId === skill.id)?.targetNotes?.[target.id])
              control += statusesOf(target).some(status => definitions.get(status.id)?.sealScope) ? 12 : 4;
          } else if (effect.type === 'changeStatuses' && effect.change?.operation === 'remove' &&
            (effect.change.reason === 'consumed' || effect.guard === 'group' || effect.guard === 'target')) {
            const { selection, change } = effect;
            const candidates = statusCandidates(candidateContext, target, selection, { source, mode: 'eligible' });
            const matched = selection.maxCount === undefined ? candidates : candidates.slice(0, Math.max(0, value(selection.maxCount)));
            for (const status of matched) {
              const def = definitions.get(status.id);
              const harmful = def?.category === 'control' || def?.category === 'debuff' || def?.category === 'dot';
              const rate = (def?.dispelClass ? change.chanceByClass?.[def.dispelClass] : undefined) ?? change.chance;
              const chance = rate === undefined ? 1 : Math.min(1, Math.max(0, value(rate)));
              control += (harmful === friendly ? 1 : -1) * 20 * chance;
            }
          } else if (effect.type === 'applyBarrier') {
            const existing =
              barriersOf(target).find((barrier) => barrier.id === effect.id)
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
            const eligible = barriersOf(target).filter(barrier => !barrier.absorbsHealing &&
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
            if (effect.type === 'damageMp' && scope.strike && !friendly) {
              const estimatedTarget = estimateVisibleResources(source, target);
              const lost = Math.min(estimatedTarget.attrs.mp, model.number(effect.power, { ...env, target: estimatedTarget }));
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
        if (strike && outcome) {
          const settlement = { ...scope, attackOutcome: outcome };
          if (outcome.hitCount && strike.afterAttack?.length)
            effects(model.list(strike.afterAttack), targets, probability, effectTargetCount, sample, settlement);
          if (strike.afterAttempt?.length)
            effects(model.list(strike.afterAttempt), targets, probability, effectTargetCount, sample, settlement);
        }
      }
    }
    if (model.prepareTargetCount !== undefined) {
      effects(model.preparation, selected);
      const count = Math.max(1, Math.floor(model.number(model.prepareTargetCount, expressionEnv(selected[0]))));
      selected = selected.slice(0, count);
      action.targetIds = selected.map(target => target.id);
      action.primaryTargetId = selected[0]?.id;
    }
    effects(model.action, selected);
    effects(model.success, selected);
    resolvingAction = true;
    effects(model.resolution, selected);
    // One direct-hit layer only: value the authored on-hit statuses without
    // recursively simulating attacks, deaths, retaliation or random outcomes.
    const hit = model.action.first('strike', effect => effect.kind !== 'fixed');
    if (hit) for (const id of [...source.passives, skill.id]) {
      const ownerSkill = source.skillOverrides[id] ?? skills.find(s => s.id === id);
      if (!ownerSkill) continue;
      const ownerModel = read(ownerSkill);
      for (const hook of ownerModel.hooks) {
        if (hook.on !== 'afterStrike' || !hook.sourceIsSelf || hook.targeting || (hook.aim && hook.aim !== 'hookTarget')) continue;
        const phases = ownerModel.list(hook.effects.filter(effect =>
          effect.type === 'applyStatus' || effect.type === 'randomBranch' ||
          (effect.type === 'changeStatuses' && effect.change?.operation === 'remove' && effect.change.reason === 'consumed')));
        for (const target of selected) {
          const kind = hit.kind === 'physical' ? 'physical' : 'spell';
          if (hook.requireKind && hook.requireKind !== kind) continue;
          if (!matchesWhen(candidateContext, hook.when, { source, target, skill, skillId: skill.id, kind, isPrimary: target.id === action.primaryTargetId })) continue;
          const chance = Math.min(1, Math.max(0, ownerModel.number(hook.chance ?? 1, expressionEnv(target))));
          effects(phases, [target], chance);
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
    const removedBarrier = Math.min(damage, barriersOf(target).reduce((sum, barrier) => sum + barrier.current, 0));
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
    const { targeting } = read(skill);
    const pool = option.selectableTargetIds
      .flatMap((id) => observation.units.filter((u) => u.id === id))
      // The query also offers prospective targets for manual coordination
      // after a revival. AUTO only plans targets this skill can affect now.
      .filter(unit => alive(unit) ||
        (unit.flags.downed && targeting.includeDowned) ||
        (unit.flags.dead && targeting.includeDead))
      .sort(stable);
    if (!pool.length) continue;
    const count = Math.min(pool.length, option.targetCount);
    const limitedFill = option.targetMode === 'fill' && targeting.maxSelected !== undefined;
    let singles: Map<Unit, Benefits> | undefined;
    const singleTargetScores = () => singles ??= new Map(pool.map(unit => [unit, evaluate(skill, [unit]).benefits]));
    const ranked = () => [...singleTargetScores()].sort(([a, left], [b, right]) =>
      (right.offense - left.offense) * weights.offense +
        (right.survival - left.survival) * weights.survival +
        (right.control - left.control) * weights.control || stable(a, b)).map(([unit]) => unit);
    const fillOrder = limitedFill && count > 1 && skill.school !== 'jiujie' ? ranked() : pool;
    // Engine-selected modes cannot be optimized by naming a different first target.
    const groups =
      limitedFill
        ? pool.map(primary => [primary,
            ...fillOrder.filter(target => target.id !== primary.id)].slice(0, count))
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
              : [ranked().slice(0, count)];
    for (const targets of groups) {
      const { benefits, notes, intentions } = evaluate(skill, targets);
      if (limitedFill && count > 1) {
        const primary = targets[0];
        const known = new Set([primary.id]);
        if (known.size < count) {
          let risk = 0;
          for (const [target, value] of singleTargetScores())
            if (!known.has(target.id)) risk = Math.min(risk, value.control);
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
          targets: targets.slice(0, Math.min(count, targeting.maxSelected ?? count)).map((target) => target.id),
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
    const barriers = new Map(barriersOf(source).map(barrier => [barrier.kind, barrier.current]));
    const maxHp = Math.max(1, source.attrs.maxHp);
    let uncovered = Math.max(0, maxHp - source.attrs.hp - barriersOf(source).reduce((sum, barrier) => sum + barrier.current, 0));
    let barrierValue = 0;
    const preparations = new Map<string, number>();
    const recentDamage = [source.hpDamageThisRound, source.hpLossThisRound].find(
      ledger => ledger && ledger.round >= observation.round - 1 && ledger.round <= observation.round,
    )?.amount ?? 0;
    for (const id of new Set(source.passives)) {
      const passive = source.skillOverrides[id] ?? skills.find(skill => skill.id === id);
      if (!passive || passive.conflicts?.some(other => source.passives.includes(other) || source.skills.includes(other))) continue;
      const passiveModel = read(passive);
      for (const [hookIndex, hook] of passiveModel.hooks.entries()) {
        if (hook.on !== HookName.AfterDefend || !hook.sourceIsSelf || hook.sourceIsEnemy || hook.sourceIsOwnedPet || hook.requireKind || hook.aim === 'others' || (hook.targeting && hook.targeting.side !== 'self')) continue;
        const scope = { source: defender, target: defender, markKey: `${id}:${hookIndex}` };
        if (!matchesWhen(context, hook.when, scope)) continue;
        const env = { state: context.state, source: defender, target: defender, skillLevel: skillLevelOf(source, id), targets: 1 };
        const chance = Math.max(0, Math.min(1, passiveModel.number(hook.chance ?? 1, env)));
        const phase = passiveModel.list(hook.effects);
        for (const [effectIndex, effect] of phase.ordered.entries()) {
          if (effect.type === 'applyStatus' && (!effect.targeting || effect.targeting.side === 'self') && recentDamage > 0 && uncovered > 0 && !source.flags.skipNextAction && matchesWhen(context, effect.when, scope)) {
            const ready = definitions.get(effect.statusId);
            if (!ready || ready.category !== 'buff' || passiveModel.number(effect.duration, env) < 1 || statusesOf(source).some(status => status.id === ready.id || status.kind === ready.kind)) continue;
            const prepared = { ...defender, flags: { ...defender.flags, defending: false }, memory: copyMemory(defender.memory), effectInstances: [...defender.effectInstances, { status: {
              id: ready.id, kind: ready.kind, remainingRounds: 1, stacks: 1, sourceId: source.id,
              appliedRound: observation.round, speedMod: 0, attrMods: {},
              damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
            } }] };
            // Only the direct preparation hook's declared facts are copied.
            for (const fact of phase.all('modifyFact')) {
              if (fact.scope === 'action' || !matchesWhen(context, fact.when, scope)) continue;
              const fromSource = fact.scope === 'targetFromSource' ? source.id : undefined;
              if (fact.mode === 'clear') clearMemory(prepared, fact.key, fromSource);
              else storeMemory(prepared, fact.key, memoryValue(passiveModel.number(fact.value, { ...env, source: prepared }), fact.valueType),
                observation.round, typeof fact.lifetime === 'number' ? fact.lifetime : 'battle', fromSource);
            }
            const futureRound = observation.round + 1;
            expireMemory(prepared, futureRound);
            const future = { ...context, state: { ...context.state, round: futureRound } };
            let value = 0;
            for (const followupOption of options.skills) {
              const followup = source.skillOverrides[followupOption.skillId] ?? skills.find(entry => entry.id === followupOption.skillId);
              if (!followup || !followupOption.canExecuteNow || followup.preparation || !isActiveAttackSkill(followup)) continue;
              const hit = read(followup).action.first('strike', entry => entry.kind === 'spell' || (entry.kind === 'physical' && !entry.healInstead));
              if (!hit) continue;
              const kind = hit.kind === 'physical' ? 'physical' : 'spell';
              for (const targetId of followupOption.selectableTargetIds) {
                const target = observation.units.find(unit => unit.id === targetId);
                if (!target || target.side === source.side || !alive(target) || !evaluate(followup, [target]).intentions.some(intent => intent.targetId === target.id && intent.damage > 0)) continue;
                for (const [followupIndex, followupHook] of passiveModel.hooks.entries()) {
                  if (followupHook.on !== HookName.AfterHit || !followupHook.sourceIsSelf || followupHook.targeting || (followupHook.aim && followupHook.aim !== 'hookTarget') ||
                    (followupHook.requireKind && followupHook.requireKind !== kind) || !followupHook.when?.requireStatusIds?.includes(ready.id)) continue;
                  const hitScope: Parameters<typeof matchesWhen>[2] = { source: prepared, target, skill: followup, skillId: followup.id, kind, origin: 'action-direct', isPrimary: true, markKey: `${id}:${followupIndex}` };
                  if ((typeof followupHook.when.expression === 'string' && expressionReadsHiddenTarget(followupHook.when.expression)) ||
                    (typeof followupHook.chance === 'string' && expressionReadsHiddenTarget(followupHook.chance)) || !matchesWhen(future, followupHook.when, hitScope)) continue;
                  const followupEnv = { state: future.state, source: prepared, target, skillLevel: skillLevelOf(source, id), targets: 1 };
                  const followupChance = Math.max(0, Math.min(1, passiveModel.number(followupHook.chance ?? 1, followupEnv)));
                  for (const debuff of passiveModel.list(followupHook.effects).all('applyStatus')) {
                    if (debuff.self || debuff.hit || debuff.targeting ||
                      (typeof debuff.when?.expression === 'string' && expressionReadsHiddenTarget(debuff.when.expression)) ||
                      (typeof debuff.duration === 'string' && expressionReadsHiddenTarget(debuff.duration)) || !matchesWhen(future, debuff.when, hitScope)) continue;
                    const def = definitions.get(debuff.statusId);
                    if (!def?.consumeAfterDamagingAction || passiveModel.number(debuff.duration, followupEnv) < 1 || statusesOf(target).some(status => status.id === def.id || status.kind === def.kind)) continue;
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
          const amount = Math.max(0, Math.min(Math.floor(passiveModel.number(effect.power, env)), effect.maxPower === undefined ? Infinity : Math.floor(passiveModel.number(effect.maxPower, env))));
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
