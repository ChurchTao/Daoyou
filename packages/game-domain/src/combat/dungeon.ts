import type { PveRestoredState } from './runtime.js';
import type { EnemyBattleInput } from './battle-input.js';

export type DungeonTemplate = 'normal' | 'elite' | 'boss';

export interface DungeonBattleSnapshot extends PveRestoredState {
  version: 'dungeon-v6-v2';
  playerId: string;
  input: EnemyBattleInput;
}
