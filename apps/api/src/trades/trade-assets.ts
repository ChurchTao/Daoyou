import { collectGrowth } from '@server/growth/collection.js';
import type { ResourceChangeDescriptor } from '@daoyou/contracts/resources';
import {
  TradeOfferSchema,
  type TradeOffer,
  type TradeSide,
} from '@daoyou/contracts/trades';
import { beastTradePreview } from '@daoyou/game-domain/beasts';
import { InventoryRuleError } from '@daoyou/game-domain/inventory';
import { BEAST_BAG_CAPACITY } from '@daoyou/game-rules/beasts/growth';
import {
  itemDefinition,
  tradeBeastBlockReason,
  tradeItemBlockReason,
} from '@daoyou/game-rules/inventory';
import { MailInventoryGrantSchema } from '@daoyou/game-rules/mail';
import { ConflictException } from '@nestjs/common';
import {
  assertInventoryIdle,
  grantInventory,
  inventoryItemOf,
  saveInventoryPlan,
} from '@server/inventory/operations.js';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivatorBeasts,
  cultivatorEquipmentSlots,
  cultivators,
  inventoryItems,
} from '@server/lib/drizzle/schema.js';
import {
  beastIndividualData,
  readBeastRoster,
  saveBeastLineup,
} from '@server/lib/repositories/combatV6BeastRepository.js';
import { publicMailAttachment } from '@server/mail/attachments.js';
import { and, eq, inArray } from 'drizzle-orm';

export function assertTradeOfferLimits(offer: TradeOffer) {
  if (!TradeOfferSchema.safeParse(offer).success)
    throw new ConflictException(
      '报价超限：每方最多 3 格道具和 1 只灵兽，每格道具最多 99 个',
    );
}

export async function readOffer(
  tx: DbTransaction,
  owner: string,
  offer: TradeOffer,
) {
  assertTradeOfferLimits(offer);
  const rows = offer.items.length
    ? await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.cultivatorId, owner),
            inArray(
              inventoryItems.id,
              offer.items.map((i) => i.id),
            ),
          ),
        )
    : [];
  const equipped = rows.length
    ? await tx
        .select({ id: cultivatorEquipmentSlots.equipmentInstanceId })
        .from(cultivatorEquipmentSlots)
        .where(
          inArray(
            cultivatorEquipmentSlots.equipmentInstanceId,
            rows.map((i) => i.id),
          ),
        )
    : [];
  const items = offer.items.map((entry) => {
    const row = rows.find((r) => r.id === entry.id);
    if (
      !row ||
      row.revision !== entry.revision ||
      row.quantity < entry.quantity
    )
      throw new ConflictException('所选物品已变化，请移除后重新选择');
    const item = inventoryItemOf(row);
    const reason = tradeItemBlockReason({
      ...item,
      equipped: equipped.some((e) => e.id === item.id),
    });
    if (reason) throw new ConflictException(reason);
    const grant = MailInventoryGrantSchema.parse({
      definitionId: item.definitionId,
      quantity: entry.quantity,
      instanceData: item.instanceData ?? undefined,
    });
    const facts = grant.instanceData;
    const name =
      facts && 'name' in facts
        ? facts.name
        : itemDefinition(item.definitionId).name;
    const display = publicMailAttachment({
      type: 'inventory_v1',
      name,
      quantity: grant.quantity,
      inventory: grant,
    });
    return {
      item,
      grant,
      preview: {
        id: item.id,
        definitionId: item.definitionId,
        name: display.name,
        quantity: grant.quantity,
        instanceData: display.inventory?.instanceData ?? null,
      },
    };
  });
  const roster = await readBeastRoster(owner, tx);
  if (offer.stones > roster.spiritStones)
    throw new ConflictException('给出的灵石超过当前余额');
  const beasts = offer.beasts.map((entry) => {
    const beast = roster.beasts.find((b) => b.id === entry.id);
    if (!beast || beast.revision !== entry.revision)
      throw new ConflictException('灵兽已变化，请移除后重新选择');
    const reason = tradeBeastBlockReason(beast, roster.lineup);
    if (reason) throw new ConflictException(reason);
    return beast;
  });
  return { owner, offer, items, roster, beasts };
}

export async function previewOffer(
  tx: DbTransaction,
  owner: string,
  offer: TradeOffer,
) {
  const assets = await readOffer(tx, owner, offer);
  return {
    offer,
    items: assets.items.map((i) => i.preview),
    beasts: assets.beasts.map((b) => ({ ...beastTradePreview(b), id: b.id })),
  };
}

/** Both character mutation leases and SQL character locks are held. Remove both
 * outgoing sets before admitting incoming assets, including equipment with a stable ID. */
export async function settleTrade(tx: DbTransaction, sides: TradeSide[]) {
  const assets = [];
  for (const side of sides) {
    await assertInventoryIdle(side.id, tx);
    assets.push(await readOffer(tx, side.id, side.offer));
  }
  for (const { owner, items } of assets) {
    await saveInventoryPlan(
      owner,
      items.map((i) => i.item),
      items.flatMap(({ item, grant }) =>
        grant.quantity === item.quantity
          ? []
          : [
              {
                ...item,
                quantity: item.quantity - grant.quantity,
                revision: item.revision + 1,
              },
            ],
      ),
      tx,
    );
  }
  const changes: ResourceChangeDescriptor[] = [];
  for (const [index, mine] of assets.entries()) {
    const peer = assets[1 - index];
    const scope = { kind: 'cultivator' as const, id: mine.owner };
    const balance =
      mine.roster.spiritStones - mine.offer.stones + peer.offer.stones;
    if (balance > 1_000_000_000 && balance > mine.roster.spiritStones)
      throw new ConflictException('收取灵石后余额将超出上限');
    if (balance !== mine.roster.spiritStones) {
      await tx
        .update(cultivators)
        .set({ spirit_stones: balance })
        .where(eq(cultivators.id, mine.owner));
      changes.push({
        scope,
        resourceTopic: 'player.currency',
        eventType: 'currency.trade.settled',
        operation: 'merge',
        payload: { spiritStones: balance },
      });
    }
    if (mine.items.length || peer.items.length) {
      try {
        await grantInventory(
          mine.owner,
          peer.items.map((i) => i.grant),
          tx,
          false,
        );
      } catch (error) {
        if (error instanceof InventoryRuleError)
          throw new ConflictException(sides[index].name + '：' + error.message);
        throw error;
      }
      for (const { item } of peer.items) {
        if (item.definitionId === 'equipment.v6')
          await tx
            .update(inventoryItems)
            .set({ revision: item.revision + 1 })
            .where(
              and(
                eq(inventoryItems.id, item.id),
                eq(inventoryItems.cultivatorId, mine.owner),
              ),
            );
      }
      changes.push({
        scope,
        resourceTopic: 'inventory.bag',
        eventType: 'inventory.trade.settled',
        operation: 'invalidate',
      });
    }
    if (!mine.beasts.length && !peer.beasts.length) continue;
    const lineup = mine.roster.lineup;
    const carriedBeastIds = [
      ...lineup.carriedBeastIds.filter(
        (id) => !mine.beasts.some((b) => b.id === id),
      ),
      ...peer.beasts.map((b) => b.id),
    ];
    if (carriedBeastIds.length > BEAST_BAG_CAPACITY)
      throw new ConflictException(sides[index].name + '的灵兽袋空间不足');
    for (const beast of peer.beasts) {
      const moved = await tx
        .update(cultivatorBeasts)
        .set({
          cultivatorId: mine.owner,
          individual: {
            ...beastIndividualData(beast),
            revision: beast.revision + 1,
          },
        })
        .where(
          and(
            eq(cultivatorBeasts.id, beast.id),
            eq(cultivatorBeasts.cultivatorId, peer.owner),
          ),
        )
        .returning({ id: cultivatorBeasts.id });
      if (!moved.length) throw new ConflictException('灵兽归属已改变');
    }
    await saveBeastLineup(
      mine.owner,
      { ...lineup, carriedBeastIds, revision: lineup.revision + 1 },
      tx,
    );
  }
  for (const [i, mine] of assets.entries()) {
    await collectGrowth(tx, { cultivatorId: mine.owner }, {
      activity: 'friend_trade',
      milestone: assets[1 - i].beasts.length ? 'first_beast' : undefined,
    });
  }
  return changes;
}
