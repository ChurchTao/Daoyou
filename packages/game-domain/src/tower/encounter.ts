import type { CreateBattleInput, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { CombatV6UnitAppearance } from '../combat/display.js';
import type { EnemyPlan, CompiledEnemy } from '../combat/enemies.js';

/** Frozen, compiled encounter data shared by hosts and protocol views. */
export interface CompiledTowerEncounter {
  units: CreateBattleInput['units'];
  unitAppearances: Record<string, CombatV6UnitAppearance>;
  sources: Record<string, CompiledEnemy['source']>;
  plans: Record<string, EnemyPlan>;
  skills: SkillDef[];
  statusDefs: StatusDef[];
}
