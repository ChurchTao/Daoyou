import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import type { LineupUnit, SkillDef } from '@daoyou/combat-core/types';

/** Compiled skills may contain path/meridian patches. Freeze every character's
 * effective definitions on the unit so an unpatched character never inherits
 * another participant's patch from the battle-wide lookup table. */
export function characterBattleSkills(
  unit: LineupUnit,
  skills: SkillDef[],
  battleSkills: Map<string, SkillDef>,
): LineupUnit {
  const own = new Map(skills.map((skill) => [skill.id, skill]));
  for (const skill of unit.skillOverrides ?? []) own.set(skill.id, skill);
  for (const skill of own.values()) {
    const definition = prepareBattleDefinition(skill);
    own.set(skill.id, definition);
    if (!battleSkills.has(skill.id)) battleSkills.set(skill.id, definition);
  }
  return {
    ...unit,
    skillOverrides: [...own.values()],
  };
}
