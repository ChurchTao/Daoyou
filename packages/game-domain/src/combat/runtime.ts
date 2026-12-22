import type { CompiledCombatV6TrainingEncounterV1, CombatV6TrainingRuntimeSnapshotV1 } from './encounter.js';


export type CompiledPveEncounter = Pick<
  CompiledCombatV6TrainingEncounterV1,
  | 'playerId'
  | 'battleInput'
  | 'enemyPlans'
  | 'sourceProjectionVersions'
  | 'playerAutoStrategy'
> & Pick<import('./battle-input.js').EnemyBattleInput, 'assistantStrategies'> & {
  automaticOwners?: string[];
};

export type PveRestoredState = Pick<
  CombatV6TrainingRuntimeSnapshotV1,
  'state' | 'events' | 'rounds' | 'timeline'
>;
