import type { Consumable } from '@daoyou/game-domain/character';
import { isCharacterEdible } from '@daoyou/game-domain/consumables';

type DungeonFoodWindow = {
  mode: 'mystery' | 'exorcism';
  status: string;
  activeBattleId?: string | null;
};

export function isDungeonFoodWindow(run: DungeonFoodWindow) {
  return (
    !run.activeBattleId &&
    (run.status === 'EXPLORING' ||
      run.status === (run.mode === 'exorcism' ? 'WAITING_BATTLE' : 'LOOTING'))
  );
}

export function canUseDungeonFood(
  run: DungeonFoodWindow,
  item: Pick<Consumable, 'spec'>,
) {
  return isDungeonFoodWindow(run) && isCharacterEdible(item);
}
