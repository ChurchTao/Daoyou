import { effectiveAttrs, effectiveSpeed, isStanding, skillLevelOf } from '@daoyou/combat-core';
import { CommandType, DamageKind, FormulaFamily, SealScope, UnitKind } from '@daoyou/combat-core/enums';
import type { BattleState, CombatV6CommandOptions, Command, StatusDef, Unit } from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { jiujieDispellableBuffs, jiujieOrdinarySeals } from './daoyou/jiujie.js';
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

export function chooseJiujieDefault(
  state: BattleState,
  source: Unit,
  path: string,
  options: CombatV6CommandOptions,
  statuses: ReadonlyMap<string, StatusDef>,
  pending?: ReadonlySet<string>,
): DefaultCommand {
  const isLaw = path === Path.Law;
  const pvp = state.versions.rulesetVersion === PVP_FATIGUE_RULESET_VERSION ||
    state.units.some(unit => unit.side !== source.side && unit.kind === UnitKind.Player);
  const units = pvp ? observeAutoBattle(state, source.id, [...statuses.values()]).units : state.units;
  const standing = units.filter(isStanding);
  const choices = new Map(options.skills.filter(skill => skill.canExecuteNow).map(skill => [skill.skillId, skill]));
  const pool = (id: string) => standing.filter(unit => choices.get(id)?.selectableTargetIds.includes(unit.id));
  const cast = (skillId: string, unit: Unit): DefaultCommand => ({ type: CommandType.Skill, skillId, targets: [unit.id] });
  const seal = pool(Skill.Calm).filter(target =>
    !target.flags.skipNextAction && (pending?.has(target.id) ?? true) &&
    jiujieOrdinarySeals(statuses, target).some(status => {
      const scope = statuses.get(status.id)?.sealScope;
      return scope === SealScope.All || scope === SealScope.AttackAndSkills;
    })).sort((a, b) =>
    Number(b.kind === UnitKind.Player) - Number(a.kind === UnitKind.Player) ||
    effectiveSpeed(b) - effectiveSpeed(a) || a.slot - b.slot)[0];
  if (seal) return cast(Skill.Calm, seal);

  const self = { ...source, attrs: effectiveAttrs(source) };
  const enemyHp = (target: Unit) => pvp
    ? hpRatio(target) * Math.max(1, self.attrs.maxHp) * Math.max(0.5, Math.min(2, target.level / self.level))
    : target.attrs.hp;
  const ownedMark = (target: Unit) => target.statuses.some(status =>
    status.id === Status.Electric && status.sourceId === source.id);
  const ward = choices.get(Skill.Tribulation)?.costs.barrier?.id === Status.Ward;
  const damage = (target: Unit, level: number, physical: boolean, power: number, coeff = 1, postSplashPower = 0, ignore = 0) => {
    // PvP compares public HP bands against an estimate built from our own stats.
    const attrs = pvp
      ? { ...target.attrs, physicalDef: self.attrs.physicalDef, magicDef: self.attrs.magicDef }
      : effectiveAttrs(target);
    return daoyouFormulasV3.baseDamage({
      family: physical ? FormulaFamily.Physical : FormulaFamily.Spell,
      kind: physical ? DamageKind.Physical : DamageKind.Spell,
      source: self, target: { ...target, attrs: { ...attrs, physicalDef: Math.floor(attrs.physicalDef * (1 - ignore)) } },
      skillLevel: level, coeff, power, postSplashPower, fury: false,
    });
  };
  const value = (target: Unit, amount: number, physical: boolean) => {
    const barrier = target.barriers.filter(entry => entry.id !== Status.Ward || !physical).reduce((total, entry) => total + entry.current, 0);
    const hp = Math.max(1, enemyHp(target));
    const expected = Math.max(0, amount - barrier);
    return Math.min(hp, expected) + Math.min(barrier, amount) * 0.25 + (expected >= hp ? hp * 0.35 + 40 : 0);
  };
  const canBreak = (target: Unit, amount: number) =>
    amount >= enemyHp(target) + target.barriers.filter(entry => entry.id !== Status.Ward).reduce((sum, entry) => sum + entry.current, 0);
  const candidates: Candidate[] = [];
  const add = (skillId: string, score: (target: Unit, pool: Unit[], level: number) => number, min = 1) => {
    const eligible = pool(skillId);
    if (eligible.length < min) return;
    for (const unit of eligible) candidates.push({
      skillId, unit,
      score: score(unit, eligible, skillLevelOf(source, skillId)),
    });
  };
  const group = (skillId: string, ultimate: boolean) => add(skillId, (first, legal, level) => {
    const targets = [first, ...legal.filter(unit => unit !== first).sort((a, b) => a.slot - b.slot)].slice(0, 3);
    const terminal = source.passives.includes('jiujie.passive.mobile.law.7.2');
    const ignore = isLaw && ultimate && terminal ? 0.15 : 0;
    const head = isLaw ? damage(first, level, true, level, 1, 0, ignore) * (ultimate ? 1.50 : 1) : 0;
    const broke = isLaw && canBreak(first, head);
    if (ultimate && isLaw && !broke) return 0;
    return targets.reduce((total, target, index) => {
      const marked = ownedMark(target);
      if (isLaw) {
        const factor = ultimate ? [1.5, 0.9, terminal && broke ? 0.9 : 0.6][index]
          : index === 0 ? 1 : broke && source.passives.includes('jiujie.passive.mobile.law.6.1') ? 0.85
            : index === 1 || broke ? 0.75 : 0.50;
        return total + value(target, damage(target, level, true, level, 1, 0, index === 0 ? ignore : 0) * factor, true);
      }
      const coeff = (10 - (ultimate ? 3 : targets.length)) / 10;
      const attack = damage(target, level, false, 0.70 * level, coeff, 0.40 * level);
      const markValue = !marked && (!ultimate || source.passives.includes('jiujie.passive.mobile.thunder.4.1'))
        ? Math.min(attack * 0.12, enemyHp(target) / 5) : 0;
      return total + value(target, attack * (ultimate ? [1.6, 1.2, 1][index] : 1), false) + markValue;
    }, 0);
  }, ultimate || isLaw ? 2 : 1);
  if (isLaw) {
    group(Skill.Sweep, false);
    add(Skill.ThunderSlash, (target, _, level) =>
      value(target, damage(target, level, true, level, 1, 0, level < 30 ? 0.06 : 0.10), true));
  } else {
    group(Skill.Thunderstorm, false);
    add(Skill.Absorb, (target, _, level) => {
      const marked = ownedMark(target);
      const attack = damage(target, level, false, 1.80 * level);
      // A single-target cast competes with coverage when it collects an
      // existing mark, strips a buff or can finish the lone survivor.
      if (!marked && enemyHp(target) > attack && choices.has(Skill.Thunderstorm)) return 0;
      const dispelValue = marked && jiujieDispellableBuffs(statuses, target).length
        ? attack * 0.30 : 0;
      return value(target, attack * (marked ? source.passives.includes('jiujie.passive.mobile.thunder.5.2') ? 1.18 : 1.12 : 1), false) + dispelValue;
    });
  }
  add(Skill.FiveThunder, (target, _, level) => {
    const fixed = Math.min(enemyHp(target) - 1, Math.floor(enemyHp(target) / 10), 15 * level);
    const singleId = isLaw ? Skill.ThunderSlash : Skill.Absorb;
    const singleLevel = skillLevelOf(source, singleId);
    const standard = damage(target, singleLevel, isLaw, singleLevel * (isLaw ? 1 : 1.8), 1, 0,
      isLaw ? singleLevel < 30 ? 0.06 : 0.10 : 0);
    if (fixed <= standard) return 0;
    const mana = !isLaw && source.passives.includes('jiujie.passive.mobile.thunder.3.2')
      ? Math.min(Math.floor(target.attrs.mp / 20), Math.floor(level / 2)) : 0;
    return value(target, fixed, false) + 0.25 * mana;
  });
  if (ward) group(Skill.Tribulation, true);
  const pressured = standing.some(unit => unit.side !== source.side &&
    (source.combatFacts?.[`spellAttackedRound:${unit.id}`] ?? 0) >= state.round - 1 && state.round > 1);
  if (pressured && hpRatio(source) <= 0.55 && !source.barriers.some(entry => entry.id === Status.Ward)) {
    add(Skill.DivineGuardian, (_, __, level) =>
      Math.min(level * 9, self.attrs.maxHp * 0.30) * (hpRatio(source) <= 0.30 ? 1.25 : 0.70));
  }
  const best = candidates.filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || hpRatio(a.unit) - hpRatio(b.unit) || a.unit.slot - b.unit.slot)[0];
  if (best) return cast(best.skillId, best.unit);
  const enemy = standing.filter(unit => options.attackTargetIds.includes(unit.id))
    .sort((a, b) => hpRatio(a) - hpRatio(b) || a.slot - b.slot)[0];
  return enemy ? { type: CommandType.Attack, target: enemy.id } : { type: CommandType.Defend };
}
