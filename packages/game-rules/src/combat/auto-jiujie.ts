import { readMemory } from '@daoyou/combat-core/memory';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { BUILTIN_SKILL_ID, effectiveAttrs, isStanding, passiveSkills, skillLevelOf, skillOf, statusCandidates } from '@daoyou/combat-core';
import { captureTargetGroup, fixedHitPower, resolveSpellStrike, strikeCoefficient } from '@daoyou/combat-core/expr';
import { CommandType, DamageKind, DamageOrigin, FormulaFamily, UnitKind } from '@daoyou/combat-core/enums';
import type { BattleState, CombatV6CommandOptions, Command, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { matchesWhen } from '@daoyou/combat-core/when';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { estimateVisibleResources } from './auto-scoring.js';
import { jiujieBranchStrike, jiujiePhysicalStrike, jiujieWardPhysicalReduction } from './jiujie-estimates.js';
import { selfSpellWardProfile } from './barrier-estimates.js';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import { daoyouFormulasV3 } from './daoyou/formulas.js';
import { PVP_FATIGUE_RULESET_VERSION } from './pvp.js';

export function jiujieDefaultPolicy(unit: Unit, strategy: AutoStrategy | undefined) {
  if (unit.kind !== UnitKind.Player || !unit.tags.includes('sect.jiujie') || !strategy) return;
  const encoded = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(Path).find(id => unit.tags.includes(`sect.${id.replace(".path.", ".")}`) &&
    JSON.stringify(defaultAutoStrategy(id)) === encoded);
}

type DefaultCommand = Extract<Command, { type: 'attack' | 'skill' | 'defend' }>;
type Candidate = { skillId: string; unit: Unit; score: number };
const hpRatio = (unit: Unit) => unit.attrs.hp / Math.max(1, unit.attrs.maxHp);

function estimateEnemyHp(source: Unit, target: Unit, publicOnly: boolean) {
  // 公共血条以自身气血量纲与双方可见等级估算气血上限。
  return publicOnly
    ? estimateVisibleResources(source, target).attrs.hp
    : target.attrs.hp;
}

function barrierPoints(target: Unit, kind: DamageKind) {
  return barriersOf(target).filter(barrier => !barrier.absorbsHealing).reduce((sum, barrier) =>
    sum + (barrier.damageKinds && !barrier.damageKinds.includes(kind) ? 0 : barrier.current), 0);
}

function damageBudget(source: Unit, target: Unit, level: number, publicOnly: boolean,
  kind: typeof DamageKind.Physical | typeof DamageKind.Spell, power: number,
  coeff = 1, postSplashPower = 0, ignore = 0) {
  const attrs = publicOnly
    ? { ...target.attrs, physicalDef: source.attrs.physicalDef, magicDef: source.attrs.magicDef }
    : effectiveAttrs(target);
  return daoyouFormulasV3.baseDamage({
    family: kind === DamageKind.Physical ? FormulaFamily.Physical : FormulaFamily.Spell,
    kind, source,
    target: { ...target, attrs: kind === DamageKind.Physical
      ? { ...attrs, physicalDef: Math.floor(attrs.physicalDef * (1 - ignore)) }
      : { ...attrs, magicDef: Math.floor(attrs.magicDef * (1 - ignore)) } },
    skillLevel: level, coeff, power, postSplashPower, fury: false,
  });
}

type EstimatedImpact = { target: Unit; baseDamage: number; hpDamage: number; score: number; defeated: boolean };

function impact(source: Unit, target: Unit, amount: number, kind: DamageKind, publicOnly: boolean, cannotKill = false, extraDrain = 0): EstimatedImpact {
  const hp = Math.max(1, estimateEnemyHp(source, target, publicOnly));
  const barrier = barrierPoints(target, kind);
  const afterBarrier = Math.max(0, amount - barrier);
  const hpDamage = Math.min(cannotKill ? hp - 1 : hp, afterBarrier);
  const defeated = !cannotKill && afterBarrier >= hp;
  const absorbed = Math.min(barrier, amount);
  const drained = Math.min(barrier - absorbed, Math.floor(absorbed * Math.max(0, extraDrain)));
  return { target, baseDamage: amount, hpDamage, defeated,
    score: hpDamage + (absorbed + drained) * 0.25 + (defeated ? hp * 0.35 + 40 : 0),
  };
}

/** 两种战术共用伤害、击破及收印估分。公共观察只含对手公开战斗信息。 */
export function estimateJiujieAttack(source: Unit, skillId: string, targets: readonly Unit[],
  statuses: ReadonlyMap<string, StatusDef>, publicOnly: boolean, skill?: SkillDef, round = 1,
  skills?: ReadonlyMap<string, SkillDef>): EstimatedImpact[] {
  const first = targets[0];
  if (!first || !skill) return [];
  const level = skillLevelOf(source, skillId);
  const state = { round, units: [source, ...targets] };
  const context = { state, statusDefs: statuses };
  const env = { source, skillLevel: level, targets: targets.length, state, statusDefs: statuses,
    target: first, targetGroupIds: targets.map(target => target.id) };

  const model = skillReadModel(skill);
  const physical = skillId === Skill.ThunderSlash || skillId === Skill.Sweep ? jiujiePhysicalStrike(skill) : undefined;
  const strike = physical?.strike ?? (skillId === Skill.Thunderstorm ? model.commandGroupSpell : jiujieBranchStrike(skill, env, context));
  if (!strike) return [];
  const group = physical?.group ?? model.action.first('withTargets');
  const groupEnv = group ? captureTargetGroup(group, env, [...targets]) : env;
  const modifiers = skills && strike.kind === DamageKind.Physical
    ? passiveSkills(skills, source).flatMap(passive => passive.modifiers ?? [])
      .filter(modifier => modifier.barrierDrainBonus !== undefined || modifier.critChanceAdd !== undefined) : [];
  const hits: EstimatedImpact[] = [];
  for (const [index, target] of targets.entries()) {
    const values = { ...groupEnv, target, actionFacts: { jiujie_broke_primary: !!hits[0]?.defeated } };
    const scope = { source, target, skill, skillId, values, isPrimary: index === 0, kind: strike.kind, origin: strike.origin ?? DamageOrigin.ActionDirect };
    const matches = (when: Parameters<typeof matchesWhen>[1]) => matchesWhen(context, when, scope);
    const spell = strike.kind === DamageKind.Spell ? resolveSpellStrike(strike, values, matches) : undefined;
    const profile = spell ?? strike;
    const base = damageBudget(source, target, level, publicOnly, strike.kind, model.number(profile.power, values),
      strikeCoefficient(profile.coeff, 0, values), model.number(spell?.postSplashPower, values),
      model.number(profile.defenseIgnore, values));
    const applicable = modifiers.filter(modifier => matches(modifier.when));
    const extraDrain = applicable.reduce((sum, modifier) => sum + model.number(modifier.barrierDrainBonus, values), 0);
    const critBonus = applicable.reduce((sum, modifier) => sum + model.number(modifier.critChanceAdd, values), 0);
    const scaled = base * model.number(profile.resultFactor ?? 1, values);
    const amount = strike.kind === DamageKind.Physical ? Math.floor(scaled) : scaled;
    const hit = impact(source, target, amount, strike.kind, publicOnly, false, extraDrain);
    if (critBonus > 0) {
      const chance = Math.max(0, Math.min(1 - source.attrs.critRate, critBonus));
      const critical = impact(source, target, Math.floor(scaled * daoyouFormulasV3.critMultiplier), strike.kind, publicOnly, false, extraDrain);
      hit.score += (critical.score - hit.score) * chance;
    }
    if (strike.kind === DamageKind.Spell) hit.baseDamage = base;
    const appliesMark = !hit.defeated && model.list(strike.afterStrike).all('applyStatus')
      .some(effect => effect.statusId === Status.Electric && matches(effect.when));
    if (appliesMark && !statusesOf(target).some(status => status.id === Status.Electric && status.sourceId === source.id))
      hit.score += Math.min(base * 0.12, estimateEnemyHp(source, target, publicOnly) / 5);
    if (skillId === Skill.Absorb && strike.kind === DamageKind.Spell) {
      const dispel = strike.beforeImpact?.changes.find(change => change.report);
      if (dispel && statusCandidates(context, target, dispel.selection, { source, mode: 'ordered' }).length)
        hit.score += base * 0.30;
    }
    hits.push(hit);
  }
  return hits;
}

export function chooseJiujieDefault(
  state: BattleState,
  source: Unit,
  path: string,
  options: CombatV6CommandOptions,
  statuses: ReadonlyMap<string, StatusDef>,
  skills: ReadonlyMap<string, SkillDef>,
): DefaultCommand {
  const isLaw = path === Path.Law;
  const pvp = state.versions.rulesetVersion === PVP_FATIGUE_RULESET_VERSION ||
    state.units.some(unit => unit.side !== source.side && unit.kind === UnitKind.Player);
  const units = pvp ? observeAutoBattle(state, source.id, [...statuses.values()]).units : state.units;
  const standing = units.filter(isStanding);
  const choices = new Map(options.skills.filter(skill => skill.canExecuteNow).map(skill => [skill.skillId, skill]));
  const pool = (id: string) => standing.filter(unit => choices.get(id)?.selectableTargetIds.includes(unit.id));
  const cast = (skillId: string, unit: Unit): DefaultCommand => ({ type: CommandType.Skill, skillId, targets: [unit.id] });
  const self = { ...source, attrs: effectiveAttrs(source) };
  const ward = choices.get(Skill.Tribulation)?.costs.barrier?.id === Status.Ward;
  const candidates: Candidate[] = [];
  const add = (skillId: string, score: (target: Unit, pool: Unit[], level: number) => number, min = 1) => {
    const eligible = pool(skillId);
    if (eligible.length < min) return;
    for (const unit of eligible) candidates.push({
      skillId, unit,
      score: score(unit, eligible, skillLevelOf(source, skillId)),
    });
  };
  const attacks = (id: string, targets: Unit[]) =>
    estimateJiujieAttack(self, id, targets, statuses, pvp, skillOf(skills, source, id), state.round, skills);
  const group = (id: string, min = 1, threshold = 0) => add(id, (first, legal) => {
    const targets = [first, ...legal.filter(unit => unit !== first).sort((a, b) => a.slot - b.slot)]
      .slice(0, choices.get(id)?.targetCount ?? 1);
    const score = attacks(id, targets).reduce((total, hit) => total + hit.score, 0);
    return score >= threshold ? score : 0;
  }, min);

  if (isLaw) {
    add(Skill.ThunderSlash, target => attacks(Skill.ThunderSlash, [target])[0]?.score ?? 0);
    group(Skill.Sweep);
  } else {
    group(Skill.Thunderstorm);
    add(Skill.Absorb, target => {
      const hit = attacks(Skill.Absorb, [target])[0];
      if (!hit) return 0;
      const marked = statusesOf(target).some(status => status.id === Status.Electric && status.sourceId === source.id);
      if (!marked && estimateEnemyHp(self, target, pvp) > hit.baseDamage && choices.has(Skill.Thunderstorm)) return 0;
      return hit.score;
    });
  }
  for (const id of choices.keys()) {
    const skill = skillOf(skills, source, id);
    if (!skill) continue;
    const model = skillReadModel(skill);
    const effect = model.action.first('strike', candidate => candidate.kind === 'fixed' && candidate.targetHpFraction !== undefined);
    if (effect?.kind !== 'fixed') continue;
    add(id, (target, _, level) => {
      const estimatedTarget = pvp ? estimateVisibleResources(self, target) : target;
      const env = { source: self, target: estimatedTarget, skillLevel: level, targets: 1 };
      const fixed = fixedHitPower(effect, env);
      const standard = attacks(isLaw ? Skill.ThunderSlash : Skill.Absorb, [target])[0]?.baseDamage ?? 0;
      if (fixed <= standard) return 0;
      const hit = impact(self, target, fixed, DamageKind.Fixed, pvp, effect.cannotKill);
      const scope = { source: self, target: estimatedTarget, skill, skillId: id, isPrimary: true, hpDamage: hit.hpDamage };
      for (const followUp of model.list(effect.afterStrike).all('damageMp')) {
        if (matchesWhen({ state: { round: state.round }, statusDefs: statuses }, followUp.when, scope))
          hit.score += Math.min(estimatedTarget.attrs.mp, model.number(followUp.power, { ...env, hpDamage: hit.hpDamage })) * 0.25;
      }
      return hit.score;
    });
  }
  if (ward) {
    const bestRegular = candidates.reduce((best, candidate) => Math.max(best, candidate.score), 0);
    group(Skill.Tribulation, isLaw ? 1 : 2, isLaw ? bestRegular * 1.20 : 0);
  }
  const pressured = standing.some(unit => unit.side !== source.side &&
    (readMemory(source, 'spellAttackedRound', unit.id) ?? 0) >= state.round - 1 && state.round > 1);
  if (pressured && hpRatio(source) <= 0.55 && !barriersOf(source).some(entry => entry.id === Status.Ward)) {
    const profile = selfSpellWardProfile(self, skillOf(skills, source, Skill.DivineGuardian), statuses);
    if (profile) {
      // Normalize shield coverage to the three-turn horizon of the defensive scoring policy.
      const coverage = Math.min(profile.amount, self.attrs.maxHp * 0.30) * profile.duration / 3;
      const recentHit = source.actionHistory?.lastIncomingAttack?.skillId;
      const physicalPressure = recentHit === BUILTIN_SKILL_ID.Attack ||
        (recentHit !== undefined && skills.get(recentHit)?.tags.includes('physical'));
      const mitigation = physicalPressure ? jiujieWardPhysicalReduction(self, skills) * self.attrs.maxHp : 0;
      add(Skill.DivineGuardian, () => (coverage + mitigation) * (hpRatio(source) <= 0.30 ? 1.25 : 0.70));
    }
  }
  const best = candidates.filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || hpRatio(a.unit) - hpRatio(b.unit) || a.unit.slot - b.unit.slot)[0];
  if (best) return cast(best.skillId, best.unit);
  const enemy = standing.filter(unit => options.attackTargetIds.includes(unit.id))
    .sort((a, b) => hpRatio(a) - hpRatio(b) || a.slot - b.slot)[0];
  return enemy ? { type: CommandType.Attack, target: enemy.id } : { type: CommandType.Defend };
}
