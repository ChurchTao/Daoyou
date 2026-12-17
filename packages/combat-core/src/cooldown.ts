import type { BattleContext } from './context.js';
import type { SkillDef, Unit } from './types.js';

// 两类冷却都保存最早可用的绝对回合，随战局推进，不参与状态计时。
function remaining(ready: number | undefined, round: number): number {
  return Math.max(0, (ready ?? 0) - round);
}

export function skillCooldownRemaining(source: Unit, skillId: string, round: number): number {
  return remaining(source.cooldowns?.[skillId], round);
}

export function startSkillCooldown(source: Unit, skillId: string, round: number, duration: number): void {
  (source.cooldowns ??= {})[skillId] = round + duration;
}

export function modifySkillCooldown(source: Unit, skillId: string, round: number, amount: number): void {
  const left = skillCooldownRemaining(source, skillId, round);
  if (left) startSkillCooldown(source, skillId, round, Math.max(0, left + Math.floor(amount)));
}

export function targetCooldownRemaining(target: Unit, skill: SkillDef, round: number): number {
  return skill.targetCooldownRounds ? remaining(target.targetCooldowns?.[skill.id], round) : 0;
}

/** 只收集本次施法实际命中的受术者。附带的自身效果和其他技能的反应不能占用名额。 */
export function recordRecipient(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit): void {
  if (!skill.targetCooldownRounds) return;
  const action = ctx.currentAction;
  if (action?.sourceId !== source.id || action.skillId !== skill.id || !action.targetIds.includes(target.id)) return;
  (action.recipients ??= new Set()).add(target);
}

/** 整次施法结束后统一写入，避免前一段效果阻断后续段或连击。 */
export function startTargetCooldowns(skill: SkillDef, recipients: Set<Unit> | undefined, round: number): void {
  if (!skill.targetCooldownRounds || !recipients) return;
  for (const target of recipients) (target.targetCooldowns ??= {})[skill.id] = round + skill.targetCooldownRounds;
}
