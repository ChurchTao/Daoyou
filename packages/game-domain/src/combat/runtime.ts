import type { CompiledCombatV6TrainingEncounterV1, CombatV6TrainingRuntimeSnapshotV1 } from './encounter.js';


export type CompiledPveEncounter = Pick<
  CompiledCombatV6TrainingEncounterV1,
  | 'playerId'
  | 'battleInput'
  | 'enemyPlans'
  | 'sourceProjectionVersions'
  | 'playerAutoStrategy'
> & {
  /** 自动行动的归属 ID，未指定策略时使用默认逻辑。 */
  automaticOwners?: Record<string, import('./auto-v2.js').FrozenAutoV2 | undefined>;
};

export type PveRestoredState = Pick<
  CombatV6TrainingRuntimeSnapshotV1,
  'state' | 'events' | 'rounds' | 'timeline'
>;
