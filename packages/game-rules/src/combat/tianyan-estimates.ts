import { compareLowestHp, effectTargetCount, makeEnv, selectEffectBranch } from '@daoyou/combat-core';
import { evalExpr, healingBase, resolveSpellStrike, strikeCoefficient } from '@daoyou/combat-core/expr';
import type { ExprEnv, SkillDef, SkillEffect, StatusDef, Unit } from '@daoyou/combat-core/types';
import { matchesWhen } from '@daoyou/combat-core/when';

type SpellEffect = Extract<SkillEffect, { type: 'strike', kind: 'spell' }>;
type HealEffect = Extract<SkillEffect, { type: 'heal' }>;

export function tianyanAttack(source: Unit, skill: SkillDef, round: number, statusDefs: ReadonlyMap<string, StatusDef>): SpellEffect | undefined {
  const env = { ...makeEnv(source, skill, []), state: { round, units: [source] } };
  const context = { state: env.state, statusDefs, currentAction: undefined };
  for (const effect of skill.effects) {
    if (effect.type === 'chooseEffects') {
      const choice = selectEffectBranch(context, source, skill, effect, undefined, env);
      const spell = choice?.effects.find(phase => (phase.type === 'strike' && phase.kind === 'spell'));
      if (spell) return spell;
    } else if ((effect.type === 'strike' && effect.kind === 'spell') && matchesWhen(context, effect.when, { source, skill, skillId: skill.id })) return effect;
  }
}

export function tianyanSpellValues(effect: SpellEffect, env: ExprEnv) {
  const profile = resolveSpellStrike(effect, env);
  return {
    coeff: strikeCoefficient(profile.coeff, 0, env),
    power: evalExpr(profile.power, env),
    result: evalExpr(profile.resultFactor ?? 1, env),
    ignore: evalExpr(profile.defenseIgnore, env),
  };
}

export function tianyanAfterAttackHealing(attack: SpellEffect, wounded: Unit[], env: ExprEnv) {
  return (attack.afterAttack ?? []).flatMap(effect => {
    if (effect.type !== 'heal' || !effect.targeting) return [];
    const targeting = effect.targeting;
    const targets = wounded.slice().sort((a, b) => compareLowestHp(a, b, targeting.preferGreaterHpDeficit))
      .slice(0, effectTargetCount(targeting, env));
    return targets.map(target => ({ target, amount: configuredHealAmount(effect, { ...env, target, targets: targets.length }) }));
  });
}

function configuredHealAmount(effect: HealEffect, env: ExprEnv): number {
  return evalExpr(effect.power, { ...env, healBase: healingBase(effect, env) });
}

export function tianyanUltimateHeal(source: Unit, skill: SkillDef, attack: SpellEffect) {
  const heal = attack.afterAttack?.find(effect => effect.type === 'heal');
  if (!heal) return;
  const env = makeEnv(source, skill, []);
  const count = heal.targeting ? effectTargetCount(heal.targeting, env) : 1;
  return { count, amount: configuredHealAmount(heal, { ...env, targets: count }) };
}
