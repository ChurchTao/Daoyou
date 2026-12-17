import { skillCooldownRemaining } from './cooldown.js';
import { barriersOf } from './effect-instances.js';
import type { BattleContext } from './context.js';
import { FailReason, SkillTag, failDetail } from './enums.js';
import { evalExpr } from './expr.js';
import { atLeast } from './math.js';
import { passiveIds, invokesAttackSkills, isInvokableAttackSkill, skillOf } from './skills.js';
import { commandRestrictions, envFor } from './status.js';
import type { BarrierState, ExprEnv, SkillDef, SkillPayment, Unit } from './types.js';
import { combatModifiers } from './modifiers.js';
import { resourceBalance, resourceOf } from './units.js';

export type SkillRequirementCheck = {
  mpCost: number;
  hpCost: number;
  barrierCost?: BarrierState;
  hpRange?: readonly [number, number];
  resourceCosts: Array<{ resourceId: string; amount: number }>;
  reasons: string[];
  missingResource?: { resourceId: string; type: 'requirement' | 'cost' };
};

/** 只读技能预检；查询与实际执行共用，不消费 RNG，也不写事件。 */
export function checkSkillRequirements(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  targets: Unit[],
  payment?: SkillPayment,
): SkillRequirementCheck {
  const check = skillCostsAndConditions(ctx, unit, skill, targets, payment);
  const restriction = commandRestrictions(ctx, unit, 'skill', skill).current;
  if (restriction) check.reasons.unshift(restriction);
  return check;
}

export function skillCostsAndConditions(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  targets: Unit[],
  lockedPayment?: SkillPayment,
): SkillRequirementCheck {
  const env = { ...envFor(unit, skill.id, targets.length, targets[0]), state: ctx.state };
  const mpCost = quoteSkillMpCost(ctx, skill, env);
  const modifiers = combatModifiers(ctx, unit, { skill, skillId: skill.id });
  const waivedHp = modifiers.some(m => m.waiveHpCostAndRequirement);
  const hpRequirement = modifiers.find(m => m.hpRequirement)?.hpRequirement;
  const randomCost = !waivedHp ? skill.randomHpCost : undefined;
  const hpRange = randomCost ? [
    randomHpSpend(unit, randomCost.basis, randomCost.minPercent),
    randomHpSpend(unit, randomCost.basis, randomCost.maxPercent),
  ] as const : undefined;
  const payment = skill.barrierAlternativeCost ? lockedPayment ?? quoteSkillPayment(ctx, unit, skill) : undefined;
  const barrier = payment?.type === 'barrier' ? barriersOf(unit).find(candidate =>
    candidate.id === payment.id && candidate.sourceId === unit.id &&
    candidate.instance === payment.instance && candidate.current > 0) : undefined;
  const hpCost = payment
    ? payment.type === 'hp' ? payment.amount : 0
    : hpRange?.[1] ?? (waivedHp ? 0 : atLeast(0, Math.floor(evalExpr(skill.costHp ?? 0, env))));
  const resourceCosts = resolveResourceCosts(skill, env);
  const reasons: string[] = [];
  if (skill.requirement !== undefined && !evalExpr(skill.requirement, env)) reasons.push(skill.requirementReason ?? 'skill-condition');
  if (invokesAttackSkills(skill) && !unit.skills.some(id => {
    const known = skillOf(ctx.skills, unit, id);
    return known && isInvokableAttackSkill(known);
  })) reasons.push('skill-condition');

  if (payment?.type === 'barrier' && !barrier) reasons.push(FailReason.BarrierCostLost);
  if (targets.length === 0) reasons.push(FailReason.NoTarget);
  if (skill.requireFullHpCost && hpCost >= unit.attrs.hp) reasons.push(FailReason.HpRequirement);
  if (!waivedHp && !hpRequirement && skill.requireHpAboveRatio !== undefined && unit.attrs.hp / unit.attrs.maxHp <= skill.requireHpAboveRatio)
    reasons.push(FailReason.HpRequirement);
  if (
    !waivedHp && !hpRequirement && !lowHpBarrier(ctx, unit, skill) && skill.requireHpRatio !== undefined &&
    unit.attrs.hp / unit.attrs.maxHp < skill.requireHpRatio
  )
    reasons.push(FailReason.HpRequirement);

  if (!waivedHp && !hpRequirement && skill.requireHpBelowRatio !== undefined && unit.attrs.hp / unit.attrs.maxHp >= skill.requireHpBelowRatio)
    reasons.push(FailReason.HpRequirement);
  if (!waivedHp && hpRequirement && unit.attrs.hp / unit.attrs.maxHp < hpRequirement.min) reasons.push(FailReason.HpRequirement);
  if (skillCooldownRemaining(unit, skill.id, ctx.state.round) > 0) reasons.push('cooldown');
  if (skill.forbidRevivedRound && unit.flags.revivedRound === ctx.state.round)
    reasons.push(FailReason.RevivedThisRound);

  const missingRequirement = skill.resourceRequirements?.find(
    (requirement) =>
      resourceBalance(resourceOf(unit, requirement.resourceId)) <
      requirement.min,
  );
  if (missingRequirement)
    reasons.push(
      failDetail(FailReason.ResourceRequirement, missingRequirement.resourceId),
    );
  const missingCost = resourceCosts.find(
    cost => {
      const resource = resourceOf(unit, cost.resourceId);
      return resource?.positions !== undefined || resourceBalance(resource) < cost.amount;
    },
  );
  if (missingCost)
    reasons.push(
      failDetail(FailReason.ResourceRequirement, missingCost.resourceId),
    );
  if (unit.attrs.mp < mpCost) reasons.push(FailReason.InsufficientMp);

  const missingResource: SkillRequirementCheck['missingResource'] = missingRequirement
    ? { resourceId: missingRequirement.resourceId, type: 'requirement' }
    : missingCost && { resourceId: missingCost.resourceId, type: 'cost' };
  return { mpCost, hpCost, ...(hpRange ? { hpRange } : {}),
    ...(barrier ? { barrierCost: barrier } : {}),
    ...(missingResource && { missingResource }),
    resourceCosts, reasons: [...new Set(reasons)] };
}

export function quoteSkillPayment(ctx: BattleContext, unit: Unit, skill: SkillDef): SkillPayment | undefined {
  if (!skill.barrierAlternativeCost) return;
  const barrier = barriersOf(unit).find(candidate =>
    candidate.id === skill.barrierAlternativeCost && candidate.sourceId === unit.id && candidate.current > 0);
  if (barrier) return { type: 'barrier', id: barrier.id, instance: barrier.instance };
  const amount = evalExpr(skill.costHp ?? 0, {
    state: ctx.state, source: unit, skillLevel: unit.skillLevels[skill.id] ?? unit.level, targets: 0,
  });
  return { type: 'hp', amount: Math.max(0, Math.floor(amount)) };
}

function resolveResourceCosts(
  skill: SkillDef,
  env: Parameters<typeof evalExpr>[1],
): Array<{ resourceId: string; amount: number }> {
  const totals = new Map<string, number>();
  for (const cost of skill.resourceCosts ?? []) {
    const amount = atLeast(0, Math.floor(evalExpr(cost.amount, env)));
    totals.set(cost.resourceId, (totals.get(cost.resourceId) ?? 0) + amount);
  }
  return [...totals].map(([resourceId, amount]) => ({ resourceId, amount }));
}

export function quoteSkillMpCost(ctx: BattleContext, skill: SkillDef, env: ExprEnv): number {
  if (skill.capture) return skill.capture.targetMpCosts[env.target?.id ?? ''] ?? 0;
  const base = evalExpr(skill.costMp ?? 0, env);
  let factor = 1;
  for (const id of passiveIds(env.source)) {
    const innate = skillOf(ctx.skills, env.source, id)?.innate;
    factor *= innate?.mpCostFactor ?? 1;
    if (skill.tags.includes(SkillTag.Spell)) factor *= innate?.spellMpCostFactor ?? 1;
  }
  return atLeast(0, Math.floor(base * factor));
}

export function lowHpBarrier(ctx: BattleContext, unit: Unit, skill: SkillDef): BarrierState | undefined {
  const ids = combatModifiers(ctx, unit, { skill, skillId: skill.id }).flatMap(modifier =>
    modifier.lowHpBarrierId ? [modifier.lowHpBarrierId] : []);
  return barriersOf(unit).find(barrier => ids.includes(barrier.id) && barrier.sourceId === unit.id && barrier.current > 0);
}

export function randomHpSpend(unit: Unit, basis: 'current' | 'max', percent: number): number {
  return Math.min(Math.max(0, unit.attrs.hp - 1),
    Math.floor((basis === 'current' ? unit.attrs.hp : unit.attrs.maxHp) * percent / 100));
}
