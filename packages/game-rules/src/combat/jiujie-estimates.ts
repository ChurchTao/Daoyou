import { ordinaryBuffsForDispel } from '@daoyou/combat-core';
import { skillLevelOf } from '@daoyou/combat-core/expr';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type { StatusDef, Unit } from '@daoyou/combat-core/types';
import { JIUJIE_SKILL_ID as Skill, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';

function jiujieSkill(skillId: string) {
  return JIUJIE_V6_DEFINITION.skills.find(entry => entry.definition.id === skillId)?.definition;
}

export function jiujieDispellableBuffs(defs: ReadonlyMap<string, StatusDef>, unit: Unit) {
  const skill = jiujieSkill(Skill.Absorb);
  if (!skill) return [];
  const model = skillReadModel(skill);
  const branch = model.action.first('chooseEffects');
  const selector = branch?.choices.flatMap(choice => model.list(choice.effects).all('strike'))
    .filter(effect => effect.kind === 'spell')
    .find(effect => effect.beforeImpact?.dispel)?.beforeImpact?.dispel;
  return selector ? ordinaryBuffsForDispel(defs, unit, selector) : [];
}

export function jiujieSlashIgnorePercent(source: Unit, skill = jiujieSkill(Skill.ThunderSlash)): number {
  if (!skill) return 0;
  const model = skillReadModel(skill);
  const group = model.action.first('withTargets');
  return model.number(group?.snapshots?.baseIgnorePercent, { source, skillLevel: 0, targets: 1 });
}

export function jiujieSweepFactors(source: Unit, skill = jiujieSkill(Skill.Sweep)) {
  if (!skill) return undefined;
  const model = skillReadModel(skill);
  const declaration = model.action.first('withTargets')?.snapshots;
  if (!declaration || declaration.primaryFactor === undefined ||
      declaration.secondaryFactor === undefined || declaration.thirdFactor === undefined) return undefined;
  const env = { source, skillLevel: skillLevelOf(source, skill.id), targets: 3 };
  const main = model.number(declaration.primaryFactor, env);
  const second = model.number(declaration.secondaryFactor, env);
  const third = model.number(declaration.thirdFactor, env);
  const afterDefeat = model.number(declaration.defeatBonus, env) ? model.number(declaration.defeatFactor, env) : second;
  return { main, second, third, afterDefeat };
}
