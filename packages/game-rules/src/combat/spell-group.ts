import { evalExpr, strikeCoefficient } from '@daoyou/combat-core/expr';
import type { ExprEnv, SkillDef } from '@daoyou/combat-core/types';

/** Find a spell that operates on the command's complete target group. */
export function commandGroupSpell(skill: SkillDef) {
  if (skill.effects.length !== 1) return undefined;
  const root = skill.effects[0];
  if (root.when || root.targeting || root.expandTargets) return undefined;
  if ((root.type === 'strike' && root.kind === 'spell')) return root;
  if (root.type !== 'withTargets' || root.select || root.additional || root.perTarget ||
      root.fallback || root.beforeEffects || root.effects.length !== 1) return undefined;
  const hit = root.effects[0];
  return (hit.type === 'strike' && hit.kind === 'spell') && !hit.when && !hit.targeting && !hit.expandTargets ? hit : undefined;
}

export function spellGroupParameters(hit: NonNullable<ReturnType<typeof commandGroupSpell>>, env: ExprEnv) {
  return {
    coefficient: strikeCoefficient(hit.coeff, 0, env),
    power: evalExpr(hit.power, env),
    postSplashPower: evalExpr(hit.postSplashPower, env),
  };
}
