import {
  getExecutor,
  type DbExecutor,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import { consumeBagConsumable, findBagTalisman } from '@server/inventory/application/BagConsumables.js';
import type { Consumable } from '@daoyou/game-domain/character';

export class TalismanScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TalismanScenarioError';
  }
}

export async function consumeFirstTalismanByScenario(
  cultivatorId: string,
  scenario: string,
  executor?: DbExecutor | DbTransaction,
): Promise<{
  itemId: string;
  remaining: Consumable | null;
}> {
  const q = executor ?? getExecutor();
  const row = (await findBagTalisman(cultivatorId, scenario, q))[0];
  if (!row?.id)
    throw new TalismanScenarioError('缺少随身符箓，请先从储藏室取出');
  const result = await consumeBagConsumable(cultivatorId, row.id, 1, q);
  return { itemId: row.id, remaining: result.remaining };
}
