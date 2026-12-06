import type { PveRestoredState } from '../combat/runtime.js';
import type { EnemyBattleInput } from '../combat/battle-input.js';
import type { TowerBlessingId } from './blessings.js';

export type TowerBlessings = Partial<Record<TowerBlessingId, number>>;

export interface TowerBattleSnapshot extends PveRestoredState {
  version: 'tower-v6-v10';
  playerId: string;
  input: EnemyBattleInput;
}
