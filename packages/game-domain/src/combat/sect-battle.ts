import type { CreateBattleInput, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { PveRestoredState } from './runtime.js';
import type { EnemyBattleInput } from './battle-input.js';

export type SectBattleResourcePolicy = 'full' | 'persistent';


/** Enrollment freezes native enemy units, including only the eligible lead pet. */
export interface SectBattleOpponent {
  enemySources: NonNullable<EnemyBattleInput['enemySources']>;
  enemyPlans: NonNullable<EnemyBattleInput['enemyPlans']>;
  unitAppearances?: EnemyBattleInput['unitAppearances'];
  version: 'sect-v6-opponent-v4';
  units: CreateBattleInput['units'];
  skills: SkillDef[];
  statusDefs: StatusDef[];
}


export interface SectBattleSnapshot extends PveRestoredState {
  version: 'sect-v6-battle-v2';
  playerId: string;
  resourcePolicy: SectBattleResourcePolicy;
  input: EnemyBattleInput;
}
