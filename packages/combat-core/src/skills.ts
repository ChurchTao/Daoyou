import { statusesOf } from './effect-instances.js';
/**
 * 技能表按单位解析。底表是整场一份；经脉等补丁挂在单位的 skillOverrides 上。
 * 查找不要直接 ctx.skills.get，否则两个单位会抢同一条技能定义。
 */
import { prepareBattleDefinition } from './definitions.js'
import { skillDomain } from './seal.js';
import { EffectType, SkillTag } from './enums.js';
import type { PassiveBorrowing, SkillDef, SkillEffect, SkillId, StrikeEffect, Unit } from "./types.js"

export function passiveIds(unit: Unit): readonly SkillId[] {
  return unit.passiveGrants?.length ? [...unit.passives, ...unit.passiveGrants.map(grant => grant.skillId)] : unit.passives;
}

export function knowsSkill(unit: Unit, skillId: SkillId): boolean {
  return unit.skills.includes(skillId) || passiveIds(unit).includes(skillId);
}

export function hasBorrowedPassive(unit: Unit, poolKey: string, skillId: SkillId): boolean {
  return unit.passiveGrants?.some(grant => grant.poolKey === poolKey && grant.skillId === skillId) ?? false;
}

export function borrowedPassiveIds(unit: Unit, pool: PassiveBorrowing | undefined) {
  return pool?.candidates.flatMap(({ skillId }) => hasBorrowedPassive(unit, pool.factKey, skillId) ? [skillId] : []) ?? [];
}

export function isStrikeEffect(effect: SkillEffect): effect is StrikeEffect {
  return effect.type === EffectType.Strike;
}

/** Active damage declarations, including conditional branches, without recursive invocation. */
export function isActiveAttackSkill(skill: SkillDef): boolean {
  if (skill.countsAsAttack === false || skill.tags.includes(SkillTag.Passive)) return false
  const effects = [...skill.effects, ...(skill.successEffects ?? []), ...(skill.preparation?.effects ?? [])]
  return hasEffect(effects, effect => isStrikeEffect(effect) && (effect.kind !== 'physical' || !effect.healInstead)) &&
    !hasEffect(effects, effect => effect.type === EffectType.InvokeAttackSkills)
}

export function isInvokableAttackSkill(skill: SkillDef): boolean {
  return skillDomain(skill) === 'skill' && isActiveAttackSkill(skill)
}

export function invokesAttackSkills(skill: SkillDef): boolean {
  return hasEffect([...skill.effects, ...(skill.successEffects ?? []), ...(skill.preparation?.effects ?? [])], effect => effect.type === EffectType.InvokeAttackSkills)
}

function hasEffect(effects: SkillEffect[], matches: (effect: SkillEffect) => boolean): boolean {
  return effects.some(effect => matches(effect) ||
    (effect.type === EffectType.ChooseEffects && effect.choices.some(choice => hasEffect(choice.effects, matches))) ||
    (effect.type === EffectType.SampleEffects && effect.choices.some(choice => hasEffect(choice, matches))) ||
    ((effect.type === EffectType.Repeat || effect.type === EffectType.SampleCount || effect.type === EffectType.WithTargets) && hasEffect(effect.effects, matches)) ||
    (effect.type === EffectType.WithTargets && !!effect.beforeEffects && hasEffect(effect.beforeEffects, matches)) ||
    (effect.type === EffectType.RandomBranch &&
      (hasEffect(effect.successEffects, matches) || hasEffect(effect.failureEffects, matches))))
}

export function skillOf(
  skills: ReadonlyMap<SkillId, SkillDef>,
  unit: Unit,
  id: SkillId,
): SkillDef | undefined {
  return unit.skillOverrides[id] ?? skills.get(id)
}

export function commandSkill(skills: ReadonlyMap<SkillId, SkillDef>, unit: Unit, id: SkillId): SkillDef | undefined {
  const skill = skillOf(skills, unit, id)
  const fallback = skill?.fallbackWithoutStatus
  if (!fallback || !unit.skills.includes(id) || !unit.skills.includes(fallback.skillId) ||
      statusesOf(unit).some(status => status.kind === fallback.kind)) return skill
  return skillOf(skills, unit, fallback.skillId) ?? skill
}

export function overridesFrom(defs: SkillDef[] | undefined): Record<SkillId, SkillDef> {
  if (!defs?.length) return {}
  const out: Record<SkillId, SkillDef> = {}
  for (const def of defs) out[def.id] = prepareBattleDefinition(def)
  return out
}

/** Resolve active passive definitions consistently, including declared conflicts. */
export function passiveSkills(skills: ReadonlyMap<SkillId, SkillDef>, unit: Unit): SkillDef[] {
  const passives = passiveIds(unit);
  return passives.flatMap(id => {
    const skill = skillOf(skills, unit, id)
    return skill && !skill.conflicts?.some(other => passives.includes(other) || unit.skills.includes(other)) ? [skill] : []
  })
}
