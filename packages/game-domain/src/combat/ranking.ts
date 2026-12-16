import type { PresentedBattleInput } from './battle-input.js';
import type { FrozenAutoV2 } from './auto-v2.js';


export type RankingBattleInput = PresentedBattleInput & {
  seed: number;
  autoStrategies?: Record<string, FrozenAutoV2>;
};
