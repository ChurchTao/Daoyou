import { ordinaryBuffsForDispel } from '@daoyou/combat-core';
import { EffectType } from '@daoyou/combat-core/enums';
import { evalExpr, skillLevelOf } from '@daoyou/combat-core/expr';
import type { StatusDef, Unit } from '@daoyou/combat-core/types';
import { JIUJIE_SKILL_ID as Skill, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';

function jiujieSkill(skillId: string) {
  return JIUJIE_V6_DEFINITION.skills.find(entry => entry.definition.id === skillId)?.definition;
}

export function jiujieDispellableBuffs(defs: ReadonlyMap<string, StatusDef>, unit: Unit) {
  const branch = jiujieSkill(Skill.Absorb)?.effects.find(effect => effect.type === EffectType.ChooseEffects);
  const selector = branch?.choices.flatMap(choice => choice.effects)
    .filter(effect => (effect.type === EffectType.Strike && effect.kind === 'spell'))
    .find(effect => effect.beforeImpact?.dispel)?.beforeImpact?.dispel;
  return selector ? ordinaryBuffsForDispel(defs, unit, selector) : [];
}

export function jiujieSlashIgnorePercent(source: Unit, skill = jiujieSkill(Skill.ThunderSlash)): number {
  const group = skill?.effects.find(effect => effect.type === EffectType.WithTargets);
  return evalExpr(group?.snapshots?.baseIgnorePercent, { source, skillLevel: 0, targets: 1 });
}

export function jiujieSweepFactors(source: Unit, skill = jiujieSkill(Skill.Sweep)) {
  const declaration = skill?.effects.find(effect => effect.type === EffectType.WithTargets)?.snapshots;
  if (!skill || !declaration || declaration.primaryFactor === undefined ||
      declaration.secondaryFactor === undefined || declaration.thirdFactor === undefined) return undefined;
  const env = { source, skillLevel: skillLevelOf(source, skill.id), targets: 3 };
  const main = evalExpr(declaration.primaryFactor, env);
  const second = evalExpr(declaration.secondaryFactor, env);
  const third = evalExpr(declaration.thirdFactor, env);
  const afterDefeat = evalExpr(declaration.defeatBonus, env) ? evalExpr(declaration.defeatFactor, env) : second;
  return { main, second, third, afterDefeat };
}
