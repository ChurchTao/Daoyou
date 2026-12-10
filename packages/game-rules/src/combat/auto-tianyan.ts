import {
  effectiveAttrs,
  injuredAllyTargets,
  isStanding,
  recoverableHp,
  skillLevelOf,
} from '@daoyou/combat-core';
import { DamageKind, FormulaFamily } from '@daoyou/combat-core/enums';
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
  tianyanUltimateForm,
} from '@daoyou/game-content/sects/tianyan';
import {
  AutoStrategySchema,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { daoyouFormulasV3 } from './daoyou/formulas.js';
import {
  tianyanElementStrike,
  tianyanUltimateHeal,
  tianyanUltimateStrike,
} from './daoyou/tianyan.js';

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
  const shield = target.barriers
    .filter(
      (barrier) =>
        !barrier.absorbsHealing &&
        (!barrier.damageKinds || barrier.damageKinds.includes('spell')),
    )
    .reduce((sum, barrier) => sum + barrier.current, 0);
  const damage = Math.floor(
    daoyouFormulasV3.baseDamage({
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
  ).sort((a, b) => ratio(a) - ratio(b) || a.slot - b.slot);
  const commands = options.skills.filter((option) => option.canExecuteNow);
  const form = tianyanUltimateForm(source, state.round);
  const recovery = (amount: number, cap: number) =>
    wounded
      .slice(0, cap)
      .reduce(
        (sum, target) =>
          sum +
          Math.min(recoverableHp(target) - target.attrs.hp, amount) *
            (ratio(target) < 0.45 ? 1.4 : 0.75),
        0,
      );
  const candidates = commands
    .flatMap((option) => {
      const { skillId } = option;
      const element = tianyanElementOf(skillId);
      const absolute = skillId === Skill.Ultimate;
      if (!element && !(absolute && form)) return [];
      const legal = enemies.filter((enemy) =>
        option.selectableTargetIds.includes(enemy.id),
      );
      const level = skillLevelOf(caster, skillId);
      const reaction = element ? tianyanReactionOf(caster, element) : undefined;
      return legal.map((first) => {
        const targets = [
          first,
          ...legal.filter((enemy) => enemy !== first),
        ].slice(0, option.targetCount);
        const drain =
          absolute && form === 'overcome'
            ? 0.75
            : element === 'metal'
              ? caster.passives.includes(tianyanNodePassive('break_wall'))
                ? 0.5
                : 0.3
              : 0;
        let score = targets.reduce((sum, target, index) => {
          const hit =
            absolute && form
              ? tianyanUltimateStrike(form, level, index)
              : tianyanElementStrike(
                  caster,
                  element!,
                  reaction?.kind,
                  level,
                  index,
                  targets.length,
                );
          return (
            sum +
            estimateTianyanHit(caster, target, level, hit, drain, pvp).score
          );
        }, 0);
        if (absolute && form === 'generate')
          score += recovery(
            tianyanUltimateHeal(level, caster.attrs.magicAtk),
            2,
          );
        if (reaction?.kind === 'generate' && element === 'water')
          score += recovery(1.6 * level + 0.16 * caster.attrs.magicAtk, 1);
        if (
          reaction?.kind === 'overcome' &&
          caster.passives.includes(tianyanNodePassive('control')) &&
          (caster.combatFacts?.[Fact.ControlReady] ?? 0) <= state.round
        ) {
          // A surviving primary lets the same counter be cast again next round.
          score += score * 0.15 * Math.min(1, ratio(first) * 2);
        }
        return { skillId, first, score, absolute };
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
  if (cleanse && !(best?.absolute && form === 'generate'))
    return { type: 'skill', skillId: Skill.Clarity, targets: [cleanse.id] };
  if (best)
    return { type: 'skill', skillId: best.skillId, targets: [best.first.id] };
  const enemy = enemies
    .filter((target) => options.attackTargetIds.includes(target.id))
    .sort((a, b) => ratio(a) - ratio(b))[0];
  return enemy ? { type: 'attack', target: enemy.id } : { type: 'defend' };
}
