import { ordinaryBuffsForDispel } from '@daoyou/combat-core';
import { EffectType } from '@daoyou/combat-core/enums';
import { evalExpr } from '@daoyou/combat-core/expr';
import type { StatusDef, Unit } from '@daoyou/combat-core/types';
import { JIUJIE_SKILL_ID as Skill, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';

function jiujieSkill(skillId: string) {
  return JIUJIE_V6_DEFINITION.skills.find(entry => entry.definition.id === skillId)?.definition;
}

export function jiujieDispellableBuffs(defs: ReadonlyMap<string, StatusDef>, unit: Unit) {
  const branch = jiujieSkill(Skill.Absorb)?.effects.find(effect => effect.type === EffectType.ChooseEffects);
  const selector = branch?.choices.flatMap(choice => choice.effects)
    .filter(effect => effect.type === EffectType.SpellHit)
    .find(effect => effect.beforeImpact?.dispel)?.beforeImpact?.dispel;
  return selector ? ordinaryBuffsForDispel(defs, unit, selector) : [];
}

export function jiujieSlashIgnorePercent(source: Unit, skill = jiujieSkill(Skill.ThunderSlash)): number {
  const group = skill?.effects.find(effect => effect.type === EffectType.WithTargets);
  return evalExpr(group?.snapshots?.baseIgnorePercent, { source, skillLevel: 0, targets: 1 });
}

export function jiujieWardAmount(source: Unit, level: number, skill = jiujieSkill(Skill.DivineGuardian)): number {
  const status = skill?.effects.find(effect => effect.type === EffectType.ApplyStatus);
  const shield = status?.afterApplied?.find(effect => effect.type === EffectType.ApplyBarrier);
  return evalExpr(shield?.power, { source, target: source, skillLevel: level, targets: 1 });
}
