import type {
  Consumable,
} from '@daoyou/game-domain/character';
import {
  getExecutor,
  type DbExecutor,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import { consumeBagConsumable, getBagConsumable } from '@server/inventory/application/BagConsumables.js';
import { assertCultivatorOwnership } from '@server/cultivator/application/readers/CultivatorStateRepository.js';

export async function getCultivatorConsumableById(
  cultivatorId: string,
  consumableId: string,
  executor?: DbExecutor | DbTransaction,
): Promise<Consumable | null> {
  return getBagConsumable(cultivatorId, consumableId, executor);
}

export async function consumeConsumableById(
  userId: string,
  cultivatorId: string,
  consumableId: string,
  quantity: number,
  tx?: DbTransaction,
  options: { includeInvasion?: boolean } = {},
): Promise<{
  remainingQuantity: number;
  removed: boolean;
  remaining: Consumable | null;
}> {
  const dbInstance = getExecutor(tx);
  await assertCultivatorOwnership(userId, cultivatorId, dbInstance);
  return consumeBagConsumable(cultivatorId, consumableId, quantity, dbInstance, options);
}
