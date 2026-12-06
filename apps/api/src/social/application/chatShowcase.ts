import type {
  ChatShowcase,
  WorldChatCreateMessageRequest,
} from '@daoyou/contracts/world-chat';
import { beastTradePreview } from '@daoyou/game-domain/beasts';
import { inventoryShowcaseSnapshot } from '@daoyou/game-domain/items/catalog';
import { readInventory } from '@server/inventory/operations.js';
import type { DbExecutor } from '@server/lib/drizzle/db.js';
import { readBeastRoster } from '@server/lib/repositories/combatV6BeastRepository.js';
import { ChatError } from './chatError.js';
import { textFilter } from './textFilter.js';

export async function buildChatShowcase(
  cultivatorId: string,
  request: Extract<
    WorldChatCreateMessageRequest,
    { messageType: 'item_showcase' | 'beast_showcase' }
  >,
  database: DbExecutor,
  filter = textFilter,
): Promise<ChatShowcase> {
  const caption = request.textContent?.trim() ?? '';
  if (Array.from(caption).length > 100)
    throw new ChatError('附言长度需在 100 字以内');
  const text = filter.mask(caption).text || undefined;
  if (request.messageType === 'beast_showcase') {
    const roster = await readBeastRoster(cultivatorId, database);
    const beast = roster.beasts.find((entry) => entry.id === request.beastId);
    if (!beast) throw new ChatError('灵兽不属于当前角色', 404);
    if (beast.revision !== request.revision)
      throw new ChatError('灵兽已有变化，请重新选择', 409);
    return {
      messageType: request.messageType,
      payload: { version: 1, beast: beastTradePreview(beast), text },
    };
  }
  const bag = await readInventory(
    cultivatorId,
    { location: 'bag', page: 0, search: '', kind: 'all' },
    database,
  );
  const item = [...bag.items, ...bag.equippedItems].find(
    (entry) => entry.id === request.itemId,
  );
  if (!item) throw new ChatError('道具不在当前角色背包或装备栏中', 404);
  if (item.revision !== request.revision)
    throw new ChatError('物品已变化，请刷新后重新选择', 409);
  return {
    messageType: request.messageType,
    payload: { version: 1, snapshot: inventoryShowcaseSnapshot(item), text },
  };
}
