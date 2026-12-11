import { readMemory } from '@daoyou/combat-core/memory';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { effectiveAttrs, isStanding, skillLevelOf, skillOf, statusCandidates } from '@daoyou/combat-core';
import { fixedHitPower } from '@daoyou/combat-core/expr';
import { CommandType, DamageKind, FormulaFamily, UnitKind } from '@daoyou/combat-core/enums';
import type { BattleState, CombatV6CommandOptions, Command, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { matchesWhen } from '@daoyou/combat-core/when';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { estimateVisibleResources } from './auto-scoring.js';
import { jiujieImpactDispel, jiujieSlashIgnorePercent, jiujieSweepFactors } from './jiujie-estimates.js';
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
  return barriersOf(target).reduce((sum, barrier) =>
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
    target: { ...target, attrs: { ...attrs, physicalDef: Math.floor(attrs.physicalDef * (1 - ignore)) } },
    skillLevel: level, coeff, power, postSplashPower, fury: false,
  });
}

type EstimatedImpact = { target: Unit; hpDamage: number; score: number; defeated: boolean };

function impact(source: Unit, target: Unit, amount: number, kind: DamageKind, publicOnly: boolean, cannotKill = false): EstimatedImpact {
  const hp = Math.max(1, estimateEnemyHp(source, target, publicOnly));
  const barrier = barrierPoints(target, kind);
  const afterBarrier = Math.max(0, amount - barrier);
  const hpDamage = Math.min(cannotKill ? hp - 1 : hp, afterBarrier);
  const defeated = !cannotKill && afterBarrier >= hp;
  return { target, hpDamage, defeated,
    score: hpDamage + Math.min(barrier, amount) * 0.25 + (defeated ? hp * 0.35 + 40 : 0),
  };
}

/** 两种战术共用伤害、击破及收印估分。公共观察只含对手公开战斗信息。 */
export function estimateJiujieAttack(source: Unit, skillId: string, targets: readonly Unit[],
  statuses: ReadonlyMap<string, StatusDef>, publicOnly: boolean, skill?: SkillDef): EstimatedImpact[] {
  const first = targets[0];
  if (!first) return [];
  const level = skillLevelOf(source, skillId);
  const thunder = source.tags.includes('sect.jiujie.thunder');
  const ultimate = skillId === Skill.Tribulation;
  const marked = (target: Unit) => statusesOf(target).some(status =>
    status.id === Status.Electric && status.sourceId === source.id);

  if (skillId === Skill.ThunderSlash) {
    const ignore = jiujieSlashIgnorePercent(source, skill) / 100;
    return [impact(source, first, damageBudget(source, first, level, publicOnly, DamageKind.Physical, level, 1, 0, ignore),
      DamageKind.Physical, publicOnly)];
  }
  if (skillId === Skill.Sweep || (ultimate && !thunder)) {
    const sweep = ultimate ? undefined : jiujieSweepFactors(source, skill);
    if (!ultimate && !sweep) return [];
    const terminal = ultimate && source.passives.includes('jiujie.passive.mobile.law.7.2');
    const ignore = terminal ? 0.15 + (source.passives.includes('jiujie.passive.mobile.law.6.3') ? 0.04 : 0) : 0;
    const head = impact(source, first, damageBudget(source, first, level, publicOnly, DamageKind.Physical, level, 1, 0, ignore)
      * (sweep?.main ?? 1.50), DamageKind.Physical, publicOnly);
    return [head, ...targets.slice(1).map((target, index) => {
      const factor = sweep ? head.defeated ? sweep.afterDefeat : index === 0 ? sweep.second : sweep.third
        : index === 0 || (terminal && head.defeated) ? 0.90 : 0.60;
      return impact(source, target, damageBudget(source, target, level, publicOnly, DamageKind.Physical, level) * factor,
        DamageKind.Physical, publicOnly);
    })];
  }
  if (skillId === Skill.Thunderstorm || ultimate) {
    const model = !ultimate && skill ? skillReadModel(skill) : undefined;
    const groupSpell = model?.commandGroupSpell;
    if (!ultimate && !groupSpell) return [];
    const parameters = model && groupSpell
      ? model.spellGroupParameters(groupSpell, { source, skillLevel: level, targets: targets.length })
      : { coefficient: 0.70, power: 0.70 * level, postSplashPower: 0.40 * level };
    const addsMark = groupSpell ? groupSpell.afterStrike?.some(effect =>
      effect.type === 'applyStatus' && effect.statusId === Status.Electric)
      : source.passives.includes('jiujie.passive.mobile.thunder.4.1');
    return targets.map((target, index) => {
      const base = damageBudget(source, target, level, publicOnly, DamageKind.Spell,
        parameters.power, parameters.coefficient, parameters.postSplashPower);
      const hit = impact(source, target, base * (ultimate ? [1.60, 1.20, 1][index] : 1), DamageKind.Spell, publicOnly);
      if (addsMark && !hit.defeated && !marked(target)) hit.score += Math.min(base * 0.12, estimateEnemyHp(source, target, publicOnly) / 5);
      return hit;
    });
  }
  if (skillId === Skill.Absorb) {
    const base = damageBudget(source, first, level, publicOnly, DamageKind.Spell, 1.80 * level);
    const hasMark = marked(first);
    const boost = hasMark ? source.passives.includes('jiujie.passive.mobile.thunder.5.2') ? 1.18 : 1.12 : 1;
    const hit = impact(source, first, base * boost, DamageKind.Spell, publicOnly);
    const dispel = hasMark && jiujieImpactDispel(skill);
    if (dispel && statusCandidates({ statusDefs: statuses }, first, dispel.selection, { source, mode: 'ordered' }).length)
      hit.score += base * 0.30;
    return [hit];
  }
  return [];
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
  const attacks = (id: string, targets: Unit[]) => estimateJiujieAttack(self, id, targets, statuses, pvp, skillOf(skills, source, id));
  const group = (id: string, ultimate: boolean) => add(id, (first, legal) => {
    const targets = [first, ...legal.filter(unit => unit !== first).sort((a, b) => a.slot - b.slot)].slice(0, 3);
    const hits = attacks(id, targets);
    return ultimate && isLaw && !hits[0]?.defeated ? 0 : hits.reduce((total, hit) => total + hit.score, 0);
  }, ultimate || isLaw ? 2 : 1);

  if (isLaw) {
    group(Skill.Sweep, false);
    add(Skill.ThunderSlash, target => attacks(Skill.ThunderSlash, [target])[0].score);
  } else {
    group(Skill.Thunderstorm, false);
    add(Skill.Absorb, (target, _, level) => {
      const marked = statusesOf(target).some(status => status.id === Status.Electric && status.sourceId === source.id);
      const base = damageBudget(self, target, level, pvp, DamageKind.Spell, 1.80 * level);
      if (!marked && estimateEnemyHp(self, target, pvp) > base && choices.has(Skill.Thunderstorm)) return 0;
      return attacks(Skill.Absorb, [target])[0].score;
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
      const singleLevel = skillLevelOf(source, isLaw ? Skill.ThunderSlash : Skill.Absorb);
      const standard = damageBudget(self, target, singleLevel, pvp, isLaw ? DamageKind.Physical : DamageKind.Spell,
        singleLevel * (isLaw ? 1 : 1.8), 1, 0, isLaw ? jiujieSlashIgnorePercent(self) / 100 : 0);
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
  if (ward) group(Skill.Tribulation, true);
  const pressured = standing.some(unit => unit.side !== source.side &&
    (readMemory(source, 'spellAttackedRound', unit.id) ?? 0) >= state.round - 1 && state.round > 1);
  if (pressured && hpRatio(source) <= 0.55 && !barriersOf(source).some(entry => entry.id === Status.Ward)) {
    const profile = selfSpellWardProfile(self, skillOf(skills, source, Skill.DivineGuardian), statuses);
    if (profile) {
      // Normalize shield coverage to the three-turn horizon of the defensive scoring policy.
      const coverage = Math.min(profile.amount, self.attrs.maxHp * 0.30) * profile.duration / 3;
      add(Skill.DivineGuardian, () => coverage * (hpRatio(source) <= 0.30 ? 1.25 : 0.70));
    }
  }
  const best = candidates.filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || hpRatio(a.unit) - hpRatio(b.unit) || a.unit.slot - b.unit.slot)[0];
  if (best) return cast(best.skillId, best.unit);
  const enemy = standing.filter(unit => options.attackTargetIds.includes(unit.id))
    .sort((a, b) => hpRatio(a) - hpRatio(b) || a.slot - b.slot)[0];
  return enemy ? { type: CommandType.Attack, target: enemy.id } : { type: CommandType.Defend };
}
