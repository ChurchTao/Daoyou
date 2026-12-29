import { copyMemory, readMemory, storeMemory } from '@daoyou/combat-core/memory';
import { pvpRecoveryMultiplier } from './pvp.js';
import { barriersOf, healingAmounts } from '@daoyou/combat-core/units';
import {
  effectiveAttrs,
  effectTargetCount,
  passiveIds,
  statusCandidates,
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
import {
  TIANYAN_SKILL_ID as Skill,
  TIANYAN_FACT as Fact,
  TIANYAN_MARK_KIND,
  tianyanElementOf,
  tianyanMarkId,
  tianyanMarkOf,
  tianyanNodePassive,
  tianyanReactionOf,
  type TianyanElement,
} from '@daoyou/game-content/sects/tianyan';
import { observeAutoBattle } from './auto-observation.js';
import { daoyouFormulas } from './daoyou/formulas.js';
import {
  tianyanAfterAttackHealing,
  tianyanAttack,
  tianyanFollowUp,
  tianyanSpellValues,
} from './tianyan-estimates.js';


type AutoCommand = Extract<Command, { type: 'skill' | 'attack' | 'defend' }>;
const ratio = (unit: Unit) => unit.attrs.hp / unit.attrs.maxHp;

function estimateTianyanHit(
  caster: Unit,
  target: Unit,
  level: number,
  hit: ReturnType<typeof tianyanSpellValues>,
  drain: number,
  publicOnly: boolean,
  followUp?: ReturnType<typeof tianyanFollowUp>,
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
  const damageOf = (strike: typeof hit) => Math.floor(
    daoyouFormulas.baseDamage({
      family: FormulaFamily.Spell,
      kind: DamageKind.Spell,
      source: caster,
      target: {
        ...target,
        attrs: {
          ...attrs,
          magicDef: Math.floor(attrs.magicDef * (1 - (strike.ignore ?? 0))),
        },
      },
      coeff: strike.coeff,
      power: strike.power,
      skillLevel: level,
      fury: false,
    }) * (strike.result ?? 1),
  );
  const direct = damageOf(hit);
  const drained = Math.min(shield, direct * (1 + drain));
  const remainingHp = Math.max(0, hp - Math.max(0, direct - shield));
  const extra = followUp && remainingHp > 0 ? damageOf(followUp) : 0;
  const absorbed = Math.min(shield - drained, extra);
  const hpDamage = hp - Math.max(0, remainingHp - (extra - absorbed));
  const lethal = hpDamage >= hp;
  const value = hpDamage + (drained + absorbed) * 0.45;
  return { lethal, value, score: value + (lethal ? hp * 0.35 + 40 : 0) };
}

// Branch only the caster’s mark and action facts. Never write to the live observation.
function afterCast(caster: Unit, mark: TianyanElement, round: number, generated: boolean): Unit {
  const next: Unit = {
    ...caster,
    memory: copyMemory(caster.memory),
    effectInstances: [
      ...caster.effectInstances.filter(entry => !('status' in entry) || entry.status.kind !== TIANYAN_MARK_KIND),
      { status: {
        id: tianyanMarkId(mark), kind: TIANYAN_MARK_KIND, sourceId: caster.id,
        appliedRound: round, remainingRounds: 1, stacks: 1, speedMod: 0, attrMods: {},
        damageTakenPhysical: 1, damageTakenSpell: 1, healTaken: 1, healDealt: 1,
      } },
    ],
  };
  storeMemory(next, Fact.Started, true, round, 'battle');
  if (generated) {
    if (readMemory(caster, Fact.Generate) === round - 1) storeMemory(next, 'tianyan_chain', round, round, 2);
    storeMemory(next, Fact.Generate, round, round, 2);
  }
  return next;
}

export function chooseTianyanDefault(
  state: BattleState,
  source: Unit,
  options: CombatV6CommandOptions,
  skills: ReadonlyMap<string, SkillDef>,
  statuses: ReadonlyMap<string, StatusDef>,
  pendingActionIds?: ReadonlySet<string>,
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
  const mark = tianyanMarkOf(caster);
  const passives = passiveIds(caster);
  const control = passives.includes(tianyanNodePassive('control')) && (readMemory(caster, Fact.ControlReady) ?? 0) <= state.round;
  const retain = passives.includes(tianyanNodePassive('retain')) && !readMemory(caster, 'tianyan_retain');
  // Only price the extra damage unlocked by the mark. An ordinary next turn is
  // available either way, and should never be a reason to keep an enemy alive.
  const forecast = new Map<string, number>();
  function nextBonus(nextMark: TianyanElement, generated: boolean, alive: Unit[], mp: number) {
    if (!alive.length || mp <= 0) return 0;
    const key = JSON.stringify([nextMark, generated, alive.map(unit => unit.id), mp]);
    const cached = forecast.get(key);
    if (cached !== undefined) return cached;
    const next = afterCast(caster, nextMark, state.round, generated);
    const neutral = { ...next, effectInstances: next.effectInstances.slice(0, -1) };
    const future = { ...publicState, round: state.round + 1 };
    let plain = 0;
    let combo = 0;
    for (const option of commands) {
      const element = tianyanElementOf(option.skillId);
      if (!element) continue;
      const skill = skillOf(skills, caster, option.skillId);
      if (!skill) continue;
      const legal = alive.filter(t => option.selectableTargetIds.includes(t.id));
      if (!legal.length) continue;
      const model = skillReadModel(skill);
      const level = skillLevelOf(caster, skill.id);
      const estimate = (actor: Unit) => {
        const attack = tianyanAttack(actor, skill, model, future.round, statuses);
        if (!attack) return 0;
        const base = { source: actor, skillLevel: level, state: future, targets: legal.length };
        const targets = legal.slice(0, effectTargetCount(skill.targeting, base));
        const env = { ...base, target: targets[0], targets: targets.length, actionTargetIds: targets.map(t => t.id) };
        if (model.number(skill.costMp, env) > mp) return 0;
        const follow = tianyanFollowUp(model, attack, env);
        return targets.reduce((total, target, index) => {
          const hit = tianyanSpellValues(model, attack, { ...env, target });
          return total + estimateTianyanHit(actor, target, level, hit, 0, pvp, index === 0 ? follow : undefined).value;
        }, 0);
      };
      plain = Math.max(plain, estimate(neutral));
      if (tianyanReactionOf(next, element)) combo = Math.max(combo, estimate(next));
    }
    const bonus = Math.max(0, combo - plain);
    forecast.set(key, bonus);
    return bonus;
  }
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
      const reaction = element && tianyanReactionOf(caster, element);
      const healing = model.list(attack.afterAttack).all('heal');
      const recovery = tianyanAfterAttackHealing(healing, wounded, {
        source, skillLevel: level, targets: 0, initialSourceAttrs: caster.attrs, state: publicState,
      })
        .reduce((sum, { target, effect, amount }) => {
          const { heal } = healingAmounts(skills, source, target, amount, effect);
          const recovered = Math.min(recoverableHp(target) - target.attrs.hp, Math.floor(heal * pvpRecoveryMultiplier(state)));
          // In danger, count the attack turn that a timely heal can preserve.
          const urgency = ratio(target) < 0.35 ? 2.2 : ratio(target) < 0.45 ? 1.4 : 0.75;
          return sum + recovered * urgency;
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
        const followUp = tianyanFollowUp(model, attack, env);
        const defeated = new Set<string>();
        const immediate = targets.reduce((sum, target) => {
          const hit = tianyanSpellValues(model, attack, { ...env, target });
          const result = estimateTianyanHit(caster, target, level, hit, drain, pvp,
            target === first ? followUp : undefined);
          if (result.lethal) defeated.add(target.id);
          return sum + result.score;
        }, recovery);
        const kept = reaction?.kind === 'overcome' && (defeated.has(first.id) ? retain : control);
        const nextMark = kept ? mark : element;
        const alive = enemies.filter(enemy => !defeated.has(enemy.id));
        const bonus = nextMark ? nextBonus(nextMark, reaction?.kind === 'generate', alive,
          caster.attrs.mp - option.costs.mp) : 0;
        // Opponent defences are hidden in PvP, so rely less on the second estimate.
        const score = immediate + (pvp ? 0.35 : 0.75) * bonus;
        return { skillId, first, score, immediate, absolute, clears: !alive.length, heals: recovery > 0 };
      });
    })
    .sort(
      (a, b) =>
        Number(b.clears) - Number(a.clears) ||
        b.score - a.score ||
        ratio(a.first) - ratio(b.first) ||
        a.first.slot - b.first.slot,
    );
  const ordinary = candidates.find((candidate) => !candidate.absolute);
  const absolute = candidates.find((candidate) => candidate.absolute);
  // Price the recovery round against another ordinary action. First-action value and timely healing still count in full.
  const best = absolute && !ordinary?.clears && (absolute.clears || absolute.score > (ordinary?.immediate ?? 0) * 1.75)
    ? absolute : ordinary;
  const clarity = commands.find(option => option.skillId === Skill.Clarity);
  const cleanseSkill = clarity && skillOf(skills, caster, Skill.Clarity);
  const cleanse = cleanseSkill?.effects.find(effect => effect.type === 'changeStatuses');
  if (!best?.clears && clarity && cleanseSkill && cleanse?.type === 'changeStatuses') {
    const pending = pendingActionIds && new Set(pendingActionIds);
    const urgent = state.units.flatMap(target => {
      if (target.side !== source.side || !clarity.selectableTargetIds.includes(target.id)) return [];
      const removable = statusCandidates({ state, statusDefs: statuses, pendingActionIds: pending }, target, cleanse.selection,
        { source, skill: cleanseSkill, mode: 'ordered' }).map(entry => statuses.get(entry.id));
      const sealed = removable.some(def => def?.sealScope === 'skills');
      const danger = ratio(target) < 0.5 && removable.some(def => def?.category === 'dot');
      return sealed || (danger && !best?.heals) ? [{ target, sealed }] : [];
    }).sort((a, b) => Number(b.sealed) - Number(a.sealed) || ratio(a.target) - ratio(b.target))[0];
    if (urgent) return { type: 'skill', skillId: Skill.Clarity, targets: [urgent.target.id] };
  }
  if (best)
    return { type: 'skill', skillId: best.skillId, targets: [best.first.id] };
  const enemy = enemies
    .filter((target) => options.attackTargetIds.includes(target.id))
    .sort((a, b) => ratio(a) - ratio(b))[0];
  return enemy ? { type: 'attack', target: enemy.id } : { type: 'defend' };
}
