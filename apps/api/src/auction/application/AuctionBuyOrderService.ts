import type {
  AuctionBuyOrderCreateRequest,
  AuctionBuyOrderView,
  AuctionSupplyItems,
  AuctionSupplyMarketQuote,
  AuctionSupplyQuote,
  AuctionSupplyQuoteRequest,
  AuctionSupplyRequest,
} from '@daoyou/contracts/auction';
import {
  AUCTION_MAX_ACTIVE_BUY_ORDERS,
  AUCTION_MAX_TRANSACTION_TOTAL,
  AuctionMaterialConditionSchema,
  auctionMaterialConditionLabel,
  type AuctionBuyOrderItemType,
} from '@daoyou/game-domain/auction';
import {
  MaterialFactsSchema,
  SeedFactsSchema,
  type InventoryItem,
} from '@daoyou/game-domain/inventory';
import {
  AuctionSnapshotSchema,
  auctionBuyOrderMatchesItem,
  auctionBuyOrderTargetBlockReason,
  auctionBuyOrderTargetStackKey,
  auctionItemCategory,
  auctionItemPriceCap,
  auctionItemQuality,
  auctionListingStackLimit,
  auctionMaterialConditionBlockReason,
  auctionMaterialConditionMatches,
  auctionSellerReceiptAllows,
  getAuctionUnitPriceCap,
  planAuctionSupply,
} from '@daoyou/game-rules/auction';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import {
  InventoryError,
  assertInventoryIdle,
  inventoryItemOf,
  saveInventoryPlan,
} from '@server/inventory/operations.js';
import type {
  DbClient,
  DbExecutor,
  DbTransaction,
} from '@server/lib/drizzle/db.js';
import * as schema from '@server/lib/drizzle/schema.js';
import * as auctionBuyOrderRepository from '@server/lib/repositories/auctionBuyOrderRepository.js';
import { findById as findListingById } from '@server/lib/repositories/auctionRepository.js';
import { publicMailAttachment } from '@server/mail/attachments.js';
import type { MailDeliveryService } from '@server/mail/mail-delivery.service.js';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { AuctionMutationOptions } from './AuctionService.js';
import { AuctionServiceError } from './AuctionService.js';

type AuctionBuyOrder = auctionBuyOrderRepository.AuctionBuyOrder;
type SupplyActor = { cultivatorId: string; userId: string };
type SupplyTarget = auctionBuyOrderRepository.AuctionSupplyTarget;

const AUCTION_BUY_ORDER_TTL_MS = 48 * 60 * 60 * 1000;
const AUCTION_SUPPLY_BUY_LEVEL_LIMIT = 10;

function supplyTarget(item: InventoryItem): SupplyTarget | null {
  if (auctionBuyOrderTargetBlockReason(item)) return null;
  if (item.definitionId === 'material.v1') {
    return {
      targetDefinitionId: item.definitionId,
      itemQuality: MaterialFactsSchema.parse(item.instanceData).rank,
      targetStackKey: null,
    };
  }
  const stackKey = auctionBuyOrderTargetStackKey(item);
  return stackKey
    ? {
        targetDefinitionId: item.definitionId,
        itemQuality: '',
        targetStackKey: stackKey,
      }
    : null;
}

function matchesSupply(order: AuctionBuyOrder, item: InventoryItem) {
  if (order.targetMode === 'condition') {
    const condition = AuctionMaterialConditionSchema.safeParse(
      order.targetConditions,
    );
    return (
      condition.success && auctionMaterialConditionMatches(condition.data, item)
    );
  }
  return (
    item.definitionId !== 'material.v1' &&
    !!order.targetStackKey &&
    auctionBuyOrderMatchesItem(
      {
        definitionId: order.targetDefinitionId,
        stackKey: order.targetStackKey,
      },
      item,
    )
  );
}

function supplyQuote(
  plan: ReturnType<typeof planAuctionSupply>,
): AuctionSupplyQuote {
  const levels: AuctionSupplyQuote['levels'] = [];
  for (const { settlement } of plan.fills) {
    const level = levels.at(-1);
    if (level?.unitPrice === settlement.unitPrice)
      level.quantity += settlement.quantity;
    else
      levels.push({
        unitPrice: settlement.unitPrice,
        quantity: settlement.quantity,
      });
  }
  return {
    quantity: plan.quantity,
    grossAmount: plan.grossAmount,
    feeAmount: plan.feeAmount,
    netAmount: plan.netAmount,
    levels,
  };
}

async function lockBook(
  tx: DbTransaction,
  book: auctionBuyOrderRepository.AuctionBook,
) {
  if (!(await auctionBuyOrderRepository.tryLockAuctionBook(tx, book))) {
    throw new AuctionServiceError('BOOK_BUSY', '此类收购正在结算，请稍后重试');
  }
}

function targetName(definitionId: string, instanceData: unknown) {
  const definition = itemDefinition(definitionId);
  if (definition.kind === 'seed')
    return SeedFactsSchema.parse(instanceData).name;
  return (instanceData as { name?: string } | null)?.name ?? definition.name;
}

function targetSnapshotOf(definitionId: string, instanceData: unknown) {
  return {
    version: 'inventory_v1' as const,
    item: {
      definitionId,
      quantity: 1,
      ...(instanceData === null || instanceData === undefined
        ? {}
        : { instanceData }),
    },
  };
}

function auctionBuyOrderView(
  order: AuctionBuyOrder,
  owned: boolean,
): AuctionBuyOrderView {
  const base = {
    id: order.id,
    owned,
    itemType: order.itemType as AuctionBuyOrderItemType,
    itemName: order.itemName,
    itemQuality: order.itemQuality,
    itemCategory: order.itemCategory,
    price: order.price,
    initialQuantity: order.initialQuantity,
    remainingQuantity: order.remainingQuantity,
    expiresAt: order.expiresAt.toISOString(),
    createdAt: order.createdAt.toISOString(),
    status:
      order.status === 'filled' ? ('filled' as const) : ('active' as const),
  };
  if (order.targetMode === 'condition') {
    const condition = AuctionMaterialConditionSchema.safeParse(
      order.targetConditions,
    );
    if (!condition.success)
      throw new AuctionServiceError('INVALID_TARGET', '收购条件无效');
    return {
      ...base,
      targetMode: 'condition',
      condition: condition.data,
      item: null,
    };
  }
  const snapshot = AuctionSnapshotSchema.safeParse(order.targetSnapshot);
  if (!snapshot.success || snapshot.data.version !== 'inventory_v1')
    throw new AuctionServiceError('INVALID_TARGET', '收购单快照无效');
  const attachment = publicMailAttachment({
    type: 'inventory_v1',
    name: order.itemName,
    quantity: 1,
    inventory: { ...snapshot.data.item, quantity: 1 },
  });
  if (!attachment.inventory)
    throw new AuctionServiceError('INVALID_TARGET', '收购单快照无效');
  return {
    ...base,
    targetMode: 'exact',
    condition: null,
    item: {
      name: order.itemName,
      definitionId: attachment.inventory.definitionId,
      instanceData: attachment.inventory.instanceData ?? null,
      quantity: order.remainingQuantity,
    },
  };
}

export interface AuctionBuyOrderListOptions {
  scope?: 'all' | 'mine';
  itemType?: AuctionBuyOrderItemType;
  itemCategory?: string;
  itemQuality?: string;
  itemName?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: 'price_desc' | 'latest';
  page?: number;
  limit?: number;
}

export class AuctionBuyOrderOperations {
  constructor(
    private readonly database: DbClient,
    private readonly mail: MailDeliveryService,
  ) {}

  private bagRows(db: DbExecutor, owner: string, filter?: SQL) {
    return db
      .select()
      .from(schema.inventoryItems)
      .where(
        and(
          eq(schema.inventoryItems.cultivatorId, owner),
          eq(schema.inventoryItems.location, 'bag'),
          filter,
        ),
      );
  }

  private validateStock(
    row: typeof schema.inventoryItems.$inferSelect | undefined,
    input: AuctionSupplyQuoteRequest,
  ) {
    if (!row || row.revision !== input.revision)
      throw new InventoryError('物品已变化，请刷新');
    const item = inventoryItemOf(row);
    const target = supplyTarget(item);
    if (!target)
      throw new AuctionServiceError('INVALID_TARGET', '该物品不支持供货');
    if (input.quantity > item.quantity)
      throw new InventoryError('物品数量不足');
    return { item, target };
  }

  async supplyItems(
    actor: SupplyActor,
    orderId: string,
  ): Promise<AuctionSupplyItems> {
    const order = await auctionBuyOrderRepository.findSupplyOrder(
      this.database,
      actor.userId,
      orderId,
    );
    if (!order)
      throw new AuctionServiceError(
        'BUY_ORDER_NOT_FOUND',
        '此收购单已结束或由你的账号发布',
      );
    const rows = await this.bagRows(
      this.database,
      actor.cultivatorId,
      eq(schema.inventoryItems.definitionId, order.targetDefinitionId),
    );
    return {
      items: rows.flatMap((row) => {
        try {
          const item = inventoryItemOf(row);
          return supplyTarget(item) && matchesSupply(order, item)
            ? [{ id: item.id, revision: item.revision }]
            : [];
        } catch {
          return [];
        }
      }),
    };
  }

  async quoteSupply(
    actor: SupplyActor,
    input: AuctionSupplyQuoteRequest,
  ): Promise<AuctionSupplyMarketQuote> {
    const [row] = await this.bagRows(
      this.database,
      actor.cultivatorId,
      eq(schema.inventoryItems.id, input.itemId),
    );
    const { item, target } = this.validateStock(row, input);
    const orders = await auctionBuyOrderRepository.findSupplyOrders(
      this.database,
      actor.userId,
      target,
      new Date(),
    );
    const matchingOrders = orders.filter((order) => matchesSupply(order, item));
    const quantityByPrice = new Map<number, number>();
    for (const { price, remainingQuantity } of matchingOrders) {
      quantityByPrice.set(
        price,
        (quantityByPrice.get(price) ?? 0) + remainingQuantity,
      );
    }
    const buyLevels = [...quantityByPrice.entries()]
      .sort(([leftPrice], [rightPrice]) => rightPrice - leftPrice)
      .slice(0, AUCTION_SUPPLY_BUY_LEVEL_LIMIT)
      .map(([unitPrice, quantity]) => ({ unitPrice, quantity }));

    return {
      ...supplyQuote(planAuctionSupply(matchingOrders, input.quantity)),
      buyLevels,
      hasMoreBuyLevels: quantityByPrice.size > buyLevels.length,
    };
  }

  async listBuyOrders(actor: SupplyActor, options: AuctionBuyOrderListOptions) {
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    if (options.scope === 'mine') {
      const orders = await auctionBuyOrderRepository.findMyBuyOrders(
        this.database,
        actor.cultivatorId,
        limit,
      );
      const used = await auctionBuyOrderRepository.countActiveByBuyer(
        actor.cultivatorId,
        this.database,
      );
      return {
        orders: orders.map((order) => auctionBuyOrderView(order, true)),
        slots: { used, limit: AUCTION_MAX_ACTIVE_BUY_ORDERS },
      };
    }

    const { orders, total } =
      await auctionBuyOrderRepository.findPublicBuyOrders(
        this.database,
        actor.userId,
        options,
        page,
        limit,
      );
    const totalPages = Math.ceil(total / limit);
    return {
      orders: orders.map(({ order, owned }) =>
        auctionBuyOrderView(order, owned),
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
    };
  }

  private async resolveTarget(
    source: NonNullable<AuctionBuyOrderCreateRequest['source']>,
    buyerCultivatorId: string,
    tx: DbTransaction,
  ): Promise<{ definitionId: string; instanceData: unknown }> {
    if (source.kind === 'bag') {
      const [row] = await tx
        .select()
        .from(schema.inventoryItems)
        .where(
          and(
            eq(schema.inventoryItems.id, source.itemId),
            eq(schema.inventoryItems.cultivatorId, buyerCultivatorId),
            eq(schema.inventoryItems.location, 'bag'),
          ),
        )
        .limit(1);
      if (!row || row.revision !== source.revision)
        throw new AuctionServiceError(
          'ITEM_CHANGED',
          '物品已变化，请重新选择收购目标',
        );
      const item = inventoryItemOf(row);
      return {
        definitionId: item.definitionId,
        instanceData: item.instanceData ?? null,
      };
    }
    const listing = await findListingById(source.listingId, tx);
    if (
      !listing ||
      listing.status !== 'active' ||
      listing.expiresAt.getTime() <= Date.now()
    )
      throw new AuctionServiceError('LISTING_NOT_FOUND', '货单已下架或售出');
    if (
      listing.visibility === 'private' &&
      listing.targetCultivatorId !== buyerCultivatorId &&
      listing.sellerId !== buyerCultivatorId
    )
      throw new AuctionServiceError('LISTING_NOT_FOUND', '货单不可见');
    const snapshot = AuctionSnapshotSchema.parse(listing.itemSnapshot);
    if (snapshot.version !== 'inventory_v1')
      throw new AuctionServiceError('INVALID_TARGET', '该货单不支持收购同款');
    return {
      definitionId: snapshot.item.definitionId,
      instanceData: snapshot.item.instanceData ?? null,
    };
  }

  async createBuyOrder(
    input: AuctionBuyOrderCreateRequest & {
      buyerCultivatorId: string;
      buyerCultivatorName: string;
    },
    options: AuctionMutationOptions = {},
  ) {
    const persist = async (tx: DbTransaction) => {
      if (
        (await auctionBuyOrderRepository.countActiveByBuyer(
          input.buyerCultivatorId,
          tx,
        )) >= AUCTION_MAX_ACTIVE_BUY_ORDERS
      )
        throw new AuctionServiceError(
          'MAX_BUY_ORDERS',
          `收购位已满（最多${AUCTION_MAX_ACTIVE_BUY_ORDERS}个）`,
        );
      const targetMode = input.targetMode;
      let targetDefinitionId: string;
      let targetStackKey: string | null;
      let targetSnapshot: unknown | null;
      let targetConditions: unknown | null;
      let itemName: string;
      let itemQuality: string;
      let itemCategory: string;
      let quantityLimit: number;
      let priceCap: number;
      if (targetMode === 'condition') {
        if (!input.condition)
          throw new AuctionServiceError(
            'INVALID_TARGET',
            '条件收购必须提供收购条件',
          );
        const blocked = auctionMaterialConditionBlockReason(input.condition);
        if (blocked) throw new AuctionServiceError('INVALID_TARGET', blocked);
        targetDefinitionId = 'material.v1';
        targetStackKey = null;
        targetSnapshot = null;
        targetConditions = input.condition;
        itemName = auctionMaterialConditionLabel(input.condition);
        itemQuality = input.condition.quality;
        itemCategory = input.condition.type ?? 'material';
        quantityLimit = auctionListingStackLimit(targetDefinitionId);
        priceCap = getAuctionUnitPriceCap(input.condition.quality);
      } else {
        if (!input.source)
          throw new AuctionServiceError(
            'INVALID_TARGET',
            '直接收购必须选择收购目标',
          );
        const target = await this.resolveTarget(
          input.source,
          input.buyerCultivatorId,
          tx,
        );
        if (target.definitionId === 'material.v1')
          throw new AuctionServiceError(
            'INVALID_TARGET',
            '材料请按品质、类型和五行发布条件收购',
          );
        const blocked = auctionBuyOrderTargetBlockReason(target);
        if (blocked) throw new AuctionServiceError('INVALID_TARGET', blocked);
        const stackKey = auctionBuyOrderTargetStackKey(target);
        if (!stackKey)
          throw new AuctionServiceError('INVALID_TARGET', '该物品不支持收购');
        targetDefinitionId = target.definitionId;
        targetStackKey = stackKey;
        targetSnapshot = targetSnapshotOf(
          target.definitionId,
          target.instanceData,
        );
        targetConditions = null;
        itemName = targetName(target.definitionId, target.instanceData);
        itemQuality = auctionItemQuality(target) ?? '';
        itemCategory = auctionItemCategory(target);
        quantityLimit = auctionListingStackLimit(target.definitionId);
        priceCap = auctionItemPriceCap(target);
      }
      const definition = itemDefinition(targetDefinitionId);
      if (input.quantity > quantityLimit)
        throw new AuctionServiceError(
          'INVALID_QUANTITY',
          targetMode === 'condition'
            ? '收购数量不能超过材料堆叠上限'
            : '收购数量不能超过该物品的堆叠上限',
        );
      if (input.price > priceCap)
        throw new AuctionServiceError(
          'INVALID_PRICE',
          '该收购单价不得超过 ' + priceCap.toLocaleString() + ' 灵石',
        );
      const grossAmount = input.price * input.quantity;
      if (grossAmount > AUCTION_MAX_TRANSACTION_TOTAL)
        throw new AuctionServiceError(
          'INVALID_PRICE',
          '单笔收购总额不得超过 ' +
            AUCTION_MAX_TRANSACTION_TOTAL.toLocaleString() +
            ' 灵石',
        );
      if (!auctionSellerReceiptAllows(input.price, input.quantity))
        throw new AuctionServiceError(
          'INVALID_QUANTITY',
          '收购数量过多，请分单发布',
        );
      await lockBook(tx, { targetDefinitionId, itemQuality });
      const [paid] = await tx
        .update(schema.cultivators)
        .set({
          spirit_stones: sql`${schema.cultivators.spirit_stones} - ${grossAmount}`,
        })
        .where(
          and(
            eq(schema.cultivators.id, input.buyerCultivatorId),
            sql`${schema.cultivators.spirit_stones} >= ${grossAmount}`,
          ),
        )
        .returning({ id: schema.cultivators.id });
      if (!paid)
        throw new AuctionServiceError('INSUFFICIENT_FUNDS', '灵石不足');
      const order = await auctionBuyOrderRepository.createBuyOrder(
        {
          buyerId: input.buyerCultivatorId,
          buyerName: input.buyerCultivatorName,
          targetMode,
          itemType: definition.kind as AuctionBuyOrderItemType,
          itemName,
          itemQuality,
          itemCategory,
          targetDefinitionId,
          targetStackKey,
          targetSnapshot,
          targetConditions,
          price: input.price,
          quantity: input.quantity,
          expiresAt: new Date(Date.now() + AUCTION_BUY_ORDER_TTL_MS),
        },
        tx,
      );
      return {
        buyOrderId: order.id,
        frozenAmount: grossAmount,
        message: '收购单已发布',
      };
    };
    if (options.tx) return persist(options.tx);
    return this.database.transaction(persist);
  }

  async supply(
    actor: SupplyActor,
    input: AuctionSupplyRequest,
    tx: DbTransaction,
  ) {
    await assertInventoryIdle(actor.cultivatorId, tx);
    const rows = await this.bagRows(tx, actor.cultivatorId);
    const { item, target } = this.validateStock(
      rows.find((row) => row.id === input.itemId),
      input,
    );
    await lockBook(tx, target);
    const matchedAt = new Date();
    const orders = await auctionBuyOrderRepository.findSupplyOrders(
      tx,
      actor.userId,
      target,
      matchedAt,
    );
    const plan = planAuctionSupply(
      orders.filter((order) => matchesSupply(order, item)),
      input.quantity,
    );
    if (
      plan.quantity !== input.quantity ||
      plan.netAmount < input.minNetAmount
    ) {
      throw new AuctionServiceError(
        'QUOTE_CHANGED',
        '收购行情已变化，请重新确认报价',
      );
    }

    const deliveredName = targetName(item.definitionId, item.instanceData);
    const instanceData =
      item.definitionId === 'material.v1'
        ? MaterialFactsSchema.parse(item.instanceData)
        : item.definitionId === 'seed.v1'
          ? SeedFactsSchema.parse(item.instanceData)
          : undefined;
    const fills = [];
    for (const { order, settlement } of plan.fills) {
      const consumed = await auctionBuyOrderRepository.consumeBuyOrderQuantity(
        tx,
        order.id,
        settlement.quantity,
        matchedAt,
      );
      if (!consumed)
        throw new AuctionServiceError(
          'QUOTE_CHANGED',
          '收购行情已变化，请重新确认报价',
        );

      const delivered = {
        definitionId: item.definitionId,
        ...(instanceData ? { instanceData } : {}),
        quantity: settlement.quantity,
      };
      fills.push({
        requestId: input.requestId,
        buyOrderId: order.id,
        buyerId: order.buyerId,
        sellerId: actor.cultivatorId,
        item: delivered,
        unitPrice: settlement.unitPrice,
        feeAmount: settlement.feeAmount,
        sellerAmount: settlement.sellerAmount,
      });
      await this.mail.send(
        order.buyerId,
        '拍卖行收购成交',
        `已收到【${deliveredName}】${settlement.quantity}件，请领取附件。`,
        [
          {
            type: 'inventory_v1',
            name: deliveredName,
            quantity: settlement.quantity,
            inventory: delivered,
          },
        ],
        'reward',
        tx,
      );
    }

    const before = rows.map(inventoryItemOf);
    const remaining = item.quantity - plan.quantity;
    await saveInventoryPlan(
      actor.cultivatorId,
      before,
      before.flatMap((row) =>
        row.id !== item.id
          ? [row]
          : remaining > 0
            ? [{ ...row, quantity: remaining, revision: row.revision + 1 }]
            : [],
      ),
      tx,
    );
    await auctionBuyOrderRepository.insertBuyOrderFills(tx, fills);
    await this.mail.send(
      actor.cultivatorId,
      '拍卖行收购交付',
      `【${deliveredName}】交付${plan.quantity}件，成交额${plan.grossAmount}灵石，税费${plan.feeAmount}灵石，实得${plan.netAmount}灵石。`,
      [{ type: 'spirit_stones', name: '灵石', quantity: plan.netAmount }],
      'reward',
      tx,
    );
    return { ...supplyQuote(plan), message: '供货成功，请查收邮件' };
  }

  private async refundOrder(
    order: AuctionBuyOrder,
    reason: '取消' | '过期',
    tx: DbTransaction,
  ) {
    const refund = order.remainingQuantity * order.price;
    if (refund <= 0) return;
    await this.mail.send(
      order.buyerId,
      `拍卖行收购${reason}`,
      `【${order.itemName}】收购单已${reason}，剩余冻结灵石随附件退回。`,
      [{ type: 'spirit_stones', name: '灵石', quantity: refund }],
      'reward',
      tx,
    );
  }

  async cancelBuyOrder(
    input: { buyOrderId: string; buyerCultivatorId: string },
    tx: DbTransaction,
  ) {
    const book = await auctionBuyOrderRepository.findOwnedOrderBook(
      tx,
      input.buyOrderId,
      input.buyerCultivatorId,
    );
    if (book) {
      await lockBook(tx, book);
      const cancelled = await auctionBuyOrderRepository.cancelBuyOrder(
        tx,
        input.buyOrderId,
        input.buyerCultivatorId,
      );
      if (cancelled) {
        await this.refundOrder(cancelled, '取消', tx);
        return { message: '收购单已取消，冻结灵石将通过邮件退回' };
      }
    }
    throw new AuctionServiceError(
      'BUY_ORDER_NOT_FOUND',
      '收购单不存在、已结束或不属于你',
    );
  }

  async expireBuyOrders() {
    const now = new Date();
    const books = await auctionBuyOrderRepository.findExpiredBooks(
      this.database,
      now,
    );
    let expiredCount = 0;
    for (const book of books) {
      expiredCount += await this.database.transaction(async (tx) => {
        if (!(await auctionBuyOrderRepository.tryLockAuctionBook(tx, book)))
          return 0;
        const expired = await auctionBuyOrderRepository.markExpiredBuyOrders(
          tx,
          book,
          now,
        );
        for (const order of expired) await this.refundOrder(order, '过期', tx);
        return expired.length;
      });
    }
    return expiredCount;
  }
}
