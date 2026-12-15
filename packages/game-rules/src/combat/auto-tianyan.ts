import { readMemory } from '@daoyou/combat-core/memory';
import { pvpRecoveryMultiplier } from './pvp.js';
import { barriersOf, healingAmounts } from '@daoyou/combat-core/units';
import { passiveIds,
  effectiveAttrs,
  injuredAllyTargets,
  isStanding,
  recoverableHp,
  skillLevelOf,
  skillOf,
} from '@daoyou/combat-core';
import { DamageKind, FormulaFamily } from '@daoyou/combat-core/enums';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type {
  BattleState,
  CombatV6CommandOptions,
  Command,
  SkillDef,
  StatusDef,
  Unit,
} from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import {
  TIANYAN_FACT as Fact,
  TIANYAN_PATH_ID as Path,
  TIANYAN_SKILL_ID as Skill,
  tianyanElementOf,
  tianyanNodePassive,
  tianyanReactionOf,
} from '@daoyou/game-content/sects/tianyan';
import {
  AutoStrategySchema,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { daoyouFormulas } from './daoyou/formulas.js';
import {
  tianyanAfterAttackHealing,
  tianyanAttack,
  tianyanSpellValues,
} from './tianyan-estimates.js';

export function tianyanDefaultPolicy(
  unit: Unit,
  strategy: AutoStrategy | undefined,
) {
  if (
    unit.kind !== 'player' ||
    !strategy ||
    !unit.tags.includes('sect.tianyan')
  )
    return;
  const normalized = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(Path).find(
    (id) => JSON.stringify(defaultAutoStrategy(id)) === normalized,
  );
}

type AutoCommand = Extract<Command, { type: 'skill' | 'attack' | 'defend' }>;
const ratio = (unit: Unit) => unit.attrs.hp / unit.attrs.maxHp;

function estimateTianyanHit(
  caster: Unit,
  target: Unit,
  level: number,
  hit: { coeff: number; power: number; ignore?: number; result?: number },
  drain: number,
  publicOnly: boolean,
) {
  // PvP decisions estimate defence from the caster's own panel and use only the opponent's public health/barriers.
  const attrs = publicOnly
    ? {
        ...target.attrs,
        magicDef: caster.attrs.magicDef,
        resistSpellCultivate: caster.attrs.spellCultivate,
      }
    : target.attrs;
  const hp = publicOnly
    ? ratio(target) *
      caster.attrs.maxHp *
      Math.max(0.5, Math.min(2, target.level / caster.level))
    : attrs.hp;
  const shield = barriersOf(target)
    .filter(
      (barrier) =>
        !barrier.absorbsHealing &&
        (!barrier.damageKinds || barrier.damageKinds.includes('spell')),
    )
    .reduce((sum, barrier) => sum + barrier.current, 0);
  const damage = Math.floor(
    daoyouFormulas.baseDamage({
      family: FormulaFamily.Spell,
      kind: DamageKind.Spell,
      source: caster,
      target: {
        ...target,
        attrs: {
          ...attrs,
          magicDef: Math.floor(attrs.magicDef * (1 - (hit.ignore ?? 0))),
        },
      },
      coeff: hit.coeff,
      power: hit.power,
      skillLevel: level,
      fury: false,
    }) * (hit.result ?? 1),
  );
  const absorbed = Math.min(shield, damage);
  const hpDamage = Math.min(hp, damage - absorbed);
  const score =
    hpDamage +
    Math.min(shield, absorbed * (1 + drain)) * 0.45 +
    (damage - absorbed >= hp ? hp * 0.35 + 40 : 0);
  return { score, hpDamage };
}

export function chooseTianyanDefault(
  state: BattleState,
  source: Unit,
  options: CombatV6CommandOptions,
  skills: ReadonlyMap<string, SkillDef>,
  statuses: ReadonlyMap<string, StatusDef>,
): AutoCommand {
  const pvp = state.units.some(
    (unit) => unit.side !== source.side && unit.kind === 'player',
  );
  const observed = pvp
    ? observeAutoBattle(state, source.id, [...statuses.values()]).units
    : state.units.map((unit) => ({ ...unit, attrs: effectiveAttrs(unit) }));
  const enemies = observed
    .filter((unit) => unit.side !== source.side && isStanding(unit))
    .sort((a, b) => a.slot - b.slot);
  const caster = { ...source, attrs: effectiveAttrs(source) };
  const wounded = injuredAllyTargets(
    source,
    state.units,
    skills,
    statuses,
  );
  const commands = options.skills.filter((option) => option.canExecuteNow);
  const publicState = { round: state.round, units: observed };
  const candidates = commands
    .flatMap((option) => {
      const { skillId } = option;
      const skill = skillOf(skills, source, skillId);
      if (!skill) return [];
      const model = skillReadModel(skill);
      const element = tianyanElementOf(skillId);
      const absolute = skillId === Skill.Ultimate;
      if (!element && !absolute) return [];
      const attack = tianyanAttack(source, skill, model, state.round, statuses);
      if (!attack) return [];
      const legal = enemies.filter((enemy) =>
        option.selectableTargetIds.includes(enemy.id),
      );
      const level = skillLevelOf(caster, skillId);
      const reaction = element ? tianyanReactionOf(caster, element) : undefined;
      const healing = model.list(attack.afterAttack).all('heal');
      const recovery = tianyanAfterAttackHealing(healing, wounded, {
        source, skillLevel: level, targets: 0, initialSourceAttrs: caster.attrs, state: publicState,
      })
        .reduce((sum, { target, effect, amount }) => {
          const { heal } = healingAmounts(skills, source, target, amount, effect);
          const recovered = Math.min(recoverableHp(target) - target.attrs.hp, Math.floor(heal * pvpRecoveryMultiplier(state)));
          return sum + recovered * (ratio(target) < 0.45 ? 1.4 : 0.75);
        }, 0);
      return legal.map((first) => {
        const targets = [
          first,
          ...legal.filter((enemy) => enemy !== first),
        ].slice(0, option.targetCount);
        const actionTargetIds = targets.map(recipient => recipient.id);
        const env = { source: caster, target: first, skillLevel: level, targets: targets.length, actionTargetIds, state: publicState };
        const drain = (skill.modifiers ?? []).reduce((sum, modifier) => modifier.when?.expression === undefined || model.number(modifier.when.expression, env)
          ? sum + model.number(modifier.barrierDrainBonus, env) : sum, 0);
        let score = targets.reduce((sum, target) => {
          const strikeEnv = { ...env, target };
          const hit = tianyanSpellValues(model, attack, strikeEnv);
          return (
            sum +
            estimateTianyanHit(caster, target, level, hit, drain, pvp).score
          );
        }, 0);
        score += recovery;
        if (
          reaction?.kind === 'overcome' &&
          passiveIds(caster).includes(tianyanNodePassive('control')) &&
          (readMemory(caster, Fact.ControlReady) ?? 0) <= state.round
        ) {
          // A surviving primary lets the same counter be cast again next round.
          score += score * 0.15 * Math.min(1, ratio(first) * 2);
        }
        return { skillId, first, score, absolute, heals: healing.length > 0 };
      });
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        ratio(a.first) - ratio(b.first) ||
        a.first.slot - b.first.slot,
    );
  const ordinary = candidates.find((candidate) => !candidate.absolute);
  const absolute = candidates.find((candidate) => candidate.absolute);
  // Price the recovery round against another ordinary action. First-action value and timely healing still count in full.
  const best =
    absolute && absolute.score > (ordinary?.score ?? 0) * 1.75
      ? absolute
      : ordinary;
  const clarity = commands.find((option) => option.skillId === Skill.Clarity);
  const cleanse = wounded.find(
    (target) =>
      ratio(target) < 0.5 && clarity?.selectableTargetIds.includes(target.id),
  );
  if (cleanse && !(best?.absolute && best.heals))
    return { type: 'skill', skillId: Skill.Clarity, targets: [cleanse.id] };
  if (best)
    return { type: 'skill', skillId: best.skillId, targets: [best.first.id] };
  const enemy = enemies
    .filter((target) => options.attackTargetIds.includes(target.id))
    .sort((a, b) => ratio(a) - ratio(b))[0];
  return enemy ? { type: 'attack', target: enemy.id } : { type: 'defend' };
}
