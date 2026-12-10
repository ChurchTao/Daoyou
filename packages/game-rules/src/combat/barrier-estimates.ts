import { evalExpr, skillLevelOf } from '@daoyou/combat-core/expr';
import type { ExprEnv, SkillDef, SkillEffect, StatusDef, Unit } from '@daoyou/combat-core/types';

type StatusEffect = Extract<SkillEffect, { type: 'applyStatus' }>;

export function linkedBarrierEffect(effect: StatusEffect) {
  return effect.afterApplied?.find(child => child.type === 'applyBarrier' &&
    (child.linkToAppliedStatus || child.linkedStatusId === effect.statusId));
}

export function linkedBarrierProfile(effect: StatusEffect, barrier: Extract<SkillEffect, { type: 'applyBarrier' }>,
  status: StatusDef | undefined, env: ExprEnv) {
  const statusDuration = Math.min(status?.maxDuration ?? Infinity, Math.max(1, Math.floor(evalExpr(effect.duration, env))));
  const applied = { ...env, statusDuration };
  const amount = Math.max(0, Math.floor(evalExpr(barrier.power, applied)));
  const max = barrier.maxPower === undefined ? Infinity : Math.max(0, Math.floor(evalExpr(barrier.maxPower, applied)));
  return { amount: Math.min(amount, max), duration: Math.max(1, Math.floor(evalExpr(barrier.duration, applied))) };
}

export function selfSpellWardProfile(source: Unit, skill: SkillDef | undefined, statuses: ReadonlyMap<string, StatusDef>) {
  if (skill?.targeting.side !== 'self') return;
  const status = skill.effects.find(effect => effect.type === 'applyStatus');
  const barrier = status && linkedBarrierEffect(status);
  if (!status || barrier?.type !== 'applyBarrier' || barrier.absorbsHealing || !barrier.fixedBase ||
      barrier.damageKinds?.length !== 1 || barrier.damageKinds[0] !== 'spell') return;
  return linkedBarrierProfile(status, barrier, statuses.get(status.statusId), {
    source, target: source, skillLevel: skillLevelOf(source, skill.id), targets: 1,
  });
}
