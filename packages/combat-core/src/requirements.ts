import { barriersOf } from './effect-instances.js';
import type { BattleContext } from './context.js';
import { FailReason, SkillTag, failDetail } from './enums.js';
import { evalExpr } from './expr.js';
import { atLeast } from './math.js';
import { invokesAttackSkills, isInvokableAttackSkill, skillOf } from './skills.js';
import { commandRestrictions } from './status.js';
import type { SkillDef, SkillPayment, Unit } from './types.js';
import { combatModifiers } from './modifiers.js';
import { resourceOf } from './units.js';

export type SkillRequirementCheck = {
  mpCost: number;
  hpCost: number;
  barrierCost?: { id: string; name: string };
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
  const env = {
    state: ctx.state,
    skillLevel: unit.skillLevels[skill.id] ?? unit.level,
    targets: targets.length,
    source: unit,
    target: targets[0],
  };
  const mpCost = skill.capture
    ? (skill.capture.targetMpCosts[targets[0]?.id] ?? 0)
    : atLeast(
        0,
        Math.floor(evalExpr(skill.costMp ?? 0, env) * mpCostFactor(ctx, unit, skill)),
      );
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
  if ((unit.cooldowns?.[skill.id] ?? 0) > ctx.state.round) reasons.push('cooldown');
  if (skill.forbidRevivedRound && unit.flags.revivedRound === ctx.state.round)
    reasons.push(FailReason.RevivedThisRound);

  const missingRequirement = skill.resourceRequirements?.find(
    (requirement) =>
      (resourceOf(unit, requirement.resourceId)?.current ?? 0) <
      requirement.min,
  );
  if (missingRequirement)
    reasons.push(
      failDetail(FailReason.ResourceRequirement, missingRequirement.resourceId),
    );
  const missingCost = resourceCosts.find(
    (cost) => (resourceOf(unit, cost.resourceId)?.current ?? 0) < cost.amount,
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
    ...(barrier ? { barrierCost: { id: barrier.id, name: barrier.name } } : {}),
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

function mpCostFactor(ctx: BattleContext, unit: Unit, skill: SkillDef): number {
  let factor = 1;
  for (const id of unit.passives) {
    const innate = skillOf(ctx.skills, unit, id)?.innate;
    factor *= innate?.mpCostFactor ?? 1;
    if (skill.tags.includes(SkillTag.Spell)) factor *= innate?.spellMpCostFactor ?? 1;
  }
  return factor;
}

export function lowHpBarrier(ctx: BattleContext, unit: Unit, skill: SkillDef): string | undefined {
  const ids = combatModifiers(ctx, unit, { skill, skillId: skill.id }).flatMap(modifier =>
    modifier.lowHpBarrierId ? [modifier.lowHpBarrierId] : []);
  return barriersOf(unit).find(barrier => ids.includes(barrier.id) && barrier.sourceId === unit.id && barrier.current > 0)?.id;
}

export function randomHpSpend(unit: Unit, basis: 'current' | 'max', percent: number): number {
  return Math.min(Math.max(0, unit.attrs.hp - 1),
    Math.floor((basis === 'current' ? unit.attrs.hp : unit.attrs.maxHp) * percent / 100));
}
