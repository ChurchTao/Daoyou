import { isCharacterEdible } from '@daoyou/game-domain/consumables';
import type { Consumable } from '@daoyou/game-domain/character';

export function canUseDungeonFood(
  run: { mode: 'mystery' | 'exorcism'; status: string; activeBattleId?: string | null },
  item: Pick<Consumable, 'spec'>,
) {
  return (
    !run.activeBattleId &&
    (run.status === 'EXPLORING' ||
      run.status === (run.mode === 'exorcism' ? 'WAITING_BATTLE' : 'LOOTING')) &&
    isCharacterEdible(item)
  );
}
