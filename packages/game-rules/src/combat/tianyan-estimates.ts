import { compareLowestHp, effectTargetCount, makeEnv, selectEffectBranch } from '@daoyou/combat-core';
import { evalExpr, healingBase, resolveSpellStrike, strikeCoefficient } from '@daoyou/combat-core/expr';
import type { skillReadModel } from '@daoyou/combat-core/read-model';
import type { ExprEnv, SkillDef, SkillEffect, StatusDef, Unit } from '@daoyou/combat-core/types';
import { matchesWhen } from '@daoyou/combat-core/when';

type SpellEffect = Extract<SkillEffect, { type: 'strike', kind: 'spell' }>;
type HealEffect = Extract<SkillEffect, { type: 'heal' }>;
type ReadModel = ReturnType<typeof skillReadModel>;

export function tianyanAttack(source: Unit, skill: SkillDef, model: ReadModel,
  round: number, statusDefs: ReadonlyMap<string, StatusDef>): SpellEffect | undefined {
  const env = { ...makeEnv(source, skill, []), state: { round, units: [source] } };
  const context = { state: env.state, statusDefs, currentAction: undefined };
  for (const effect of model.action.ordered) {
    if (effect.type === 'chooseEffects') {
      const choice = selectEffectBranch(context, source, skill, effect, undefined, env);
      const spell = model.list(choice?.effects).first('strike', phase => phase.kind === 'spell');
      if (spell?.kind === 'spell') return spell;
    } else if ((effect.type === 'strike' && effect.kind === 'spell') && matchesWhen(context, effect.when, { source, skill, skillId: skill.id })) return effect;
  }
}

export function tianyanSpellValues(model: ReadModel, effect: SpellEffect, env: ExprEnv) {
  const profile = resolveSpellStrike(effect, env);
  return {
    coeff: strikeCoefficient(profile.coeff, 0, env),
    power: model.number(profile.power, env),
    result: model.number(profile.resultFactor ?? 1, env),
    ignore: model.number(profile.defenseIgnore, env),
  };
}

// The caller accounts for primary survival after the direct hit.
export function tianyanFollowUp(model: ReadModel, attack: SpellEffect, env: ExprEnv) {
  const onHit = model.list(attack.afterStrike).first('withTargets');
  const group = model.list(onHit?.effects).first('withTargets', effect =>
    effect.effects.some(child => child.type === 'emitMechanic' && child.mechanicId === 'tianyan.heaven'));
  if (!group?.when?.expression || !model.number(group.when.expression, env)) return;
  const strike = model.list(group.effects).first('strike');
  if (strike?.kind === 'spell') return tianyanSpellValues(model, strike, env);
}

export function tianyanAfterAttackHealing(healing: readonly HealEffect[], wounded: Unit[], env: ExprEnv) {
  return healing.flatMap(effect => {
    if (!effect.targeting) return [];
    const targeting = effect.targeting;
    const targets = wounded.slice().sort((a, b) => compareLowestHp(a, b, targeting.preferGreaterHpDeficit))
      .slice(0, effectTargetCount(targeting, env));
    return targets.map(target => ({ target, effect, amount: configuredHealAmount(effect, { ...env, target, targets: targets.length }) }));
  });
}

function configuredHealAmount(effect: HealEffect, env: ExprEnv): number {
  return evalExpr(effect.power, { ...env, healBase: healingBase(effect, env) });
}

export function tianyanUltimateHeal(source: Unit, skill: SkillDef, heal: HealEffect | undefined) {
  if (!heal) return;
  const env = makeEnv(source, skill, []);
  const count = heal.targeting ? effectTargetCount(heal.targeting, env) : 1;
  return { count, amount: configuredHealAmount(heal, { ...env, targets: count }) };
}
