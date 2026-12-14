import { skillLevelOf } from '@daoyou/combat-core/expr';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type { ExprEnv, SkillDef, SkillEffect, StatusDef, Unit } from '@daoyou/combat-core/types';

type StatusEffect = Extract<SkillEffect, { type: 'applyStatus' }>;
type ReadModel = ReturnType<typeof skillReadModel>;

export function linkedBarrierEffect(model: ReadModel, effect: StatusEffect) {
  return model.list(effect.afterApplied).first('applyBarrier', child =>
    !!child.linkToAppliedStatus || child.linkedStatusId === effect.statusId);
}

export function linkedBarrierProfile(model: ReadModel, effect: StatusEffect, barrier: Extract<SkillEffect, { type: 'applyBarrier' }>,
  status: StatusDef | undefined, env: ExprEnv) {
  const statusDuration = Math.min(status?.maxDuration ?? Infinity, Math.max(1, Math.floor(model.number(effect.duration, env))));
  const applied = { ...env, statusDuration };
  const amount = Math.max(0, Math.floor(model.number(barrier.power, applied)));
  const max = barrier.maxPower === undefined ? Infinity : Math.max(0, Math.floor(model.number(barrier.maxPower, applied)));
  return { amount: Math.min(amount, max), duration: Math.max(1, Math.floor(model.number(barrier.duration, applied))) };
}

export function selfSpellWardProfile(source: Unit, skill: SkillDef | undefined, statuses: ReadonlyMap<string, StatusDef>) {
  if (!skill) return;
  const model = skillReadModel(skill);
  if (model.targeting.side !== 'self') return;
  const status = model.action.first('applyStatus');
  const barrier = status && linkedBarrierEffect(model, status);
  if (!status || !barrier || barrier.absorbsHealing || !barrier.fixedBase ||
      barrier.damageKinds?.length !== 1 || barrier.damageKinds[0] !== 'spell') return;
  return linkedBarrierProfile(model, status, barrier, statuses.get(status.statusId), {
    source, target: source, skillLevel: skillLevelOf(source, skill.id), targets: 1,
  });
}
