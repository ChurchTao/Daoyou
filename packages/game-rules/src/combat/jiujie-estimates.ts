import { passiveSkills, selectEffectBranch } from '@daoyou/combat-core';
import { evalExpr, skillLevelOf } from '@daoyou/combat-core/expr';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type { ExprEnv, SkillDef, Unit } from '@daoyou/combat-core/types';
import { JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';

function jiujieSkill(skillId: string) {
  return JIUJIE_V6_DEFINITION.skills.find(entry => entry.definition.id === skillId)?.definition;
}

export function jiujieBranchStrike(skill: SkillDef, env: ExprEnv, context: Parameters<typeof selectEffectBranch>[0]) {
  const model = skillReadModel(skill);
  const group = model.action.first('withTargets');
  const branch = (group ? model.list(group.effects) : model.action).first('chooseEffects');
  if (!branch) return;
  const chosen = selectEffectBranch(context, env.source, skill, branch, env.target, env);
  const strike = model.list(chosen?.effects).first('strike', effect => effect.kind !== 'fixed');
  return strike?.kind === 'fixed' ? undefined : strike;
}

export function jiujieImpactDispel(skill = jiujieSkill(Skill.Absorb)) {
  if (!skill) return;
  const model = skillReadModel(skill);
  const group = model.action.first('withTargets');
  const branch = (group ? model.list(group.effects) : model.action).first('chooseEffects');
  for (const choice of branch?.choices ?? []) {
    for (const strike of model.list(choice.effects).all('strike')) {
      const dispel = strike.kind === 'spell' && strike.beforeImpact?.changes.find(change => change.report);
      if (dispel) return { strike, selection: dispel.selection };
    }
  }
}

export function jiujieSlashIgnorePercent(source: Unit, skill = jiujieSkill(Skill.ThunderSlash)): number {
  if (!skill) return 0;
  const model = skillReadModel(skill);
  const group = model.action.first('withTargets');
  return model.number(group?.snapshots?.baseIgnorePercent, { source, skillLevel: 0, targets: 1 });
}

export function jiujiePhysicalStrike(skill: SkillDef) {
  const model = skillReadModel(skill);
  const group = model.action.first('withTargets');
  const strike = group && model.list(group.effects).first('strike', effect => effect.kind === 'physical');
  if (group && strike?.kind === 'physical') return { group, strike };
}

export function jiujieWardPhysicalReduction(source: Unit, skills: ReadonlyMap<string, SkillDef>) {
  const modifiers = passiveSkills(skills, source).flatMap(passive => passive.modifiers ?? []);
  const reduction = modifiers.find(modifier => modifier.when?.sourceBarrierId === Status.Ward &&
    modifier.when.requireKind === 'physical' && modifier.damageTakenBonus !== undefined);
  return -evalExpr(reduction?.damageTakenBonus, { source, skillLevel: source.level, targets: 1 });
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
  const enhanced = model.number(declaration.defeatBonus, env) !== 0;
  const defeatedSecond = enhanced ? model.number(declaration.defeatFactor, env) : second;
  const defeatedThird = enhanced ? defeatedSecond : model.number(declaration.defeatedBaseThird, env);
  return { main, second, third, defeatedSecond, defeatedThird,
    primaryIgnore: model.number(declaration.primaryIgnore, env),
    primaryBonus: model.number(declaration.primaryBonus, env) };
}
