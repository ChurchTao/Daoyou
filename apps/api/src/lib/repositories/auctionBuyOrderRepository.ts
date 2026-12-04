import type { AuctionBuyOrderItemType } from '@daoyou/game-domain/auction';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DbExecutor, DbTransaction } from '../drizzle/db.js';
import {
  auctionBuyOrderFills,
  auctionBuyOrders,
  cultivators,
} from '../drizzle/schema.js';

export type AuctionBuyOrder = typeof auctionBuyOrders.$inferSelect;

const MATCHING_BOOK_VERSION = 2;
const AUCTION_BOOK_LOCK_NAMESPACE = 1_730_241_911;

export type AuctionBook = Pick<
  AuctionBuyOrder,
  'targetDefinitionId' | 'itemQuality'
>;
export type AuctionSupplyTarget = AuctionBook & {
  targetStackKey: string | null;
};

function auctionBookKey(book: AuctionBook) {
  return book.targetDefinitionId === 'material.v1'
    ? `material.v1:${book.itemQuality}`
    : book.targetDefinitionId;
}

export async function tryLockAuctionBook(tx: DbTransaction, book: AuctionBook) {
  const result = await tx.execute<{ locked: boolean }>(sql`
    select pg_try_advisory_xact_lock(${AUCTION_BOOK_LOCK_NAMESPACE}, hashtext(${auctionBookKey(book)})) as locked
  `);
  return result.rows[0]?.locked === true;
}

function matchingBook() {
  return eq(auctionBuyOrders.bookVersion, MATCHING_BOOK_VERSION);
}

function activeOrders(now: Date) {
  return and(
    matchingBook(),
    eq(auctionBuyOrders.status, 'active'),
    gt(auctionBuyOrders.expiresAt, now),
    gt(auctionBuyOrders.remainingQuantity, 0),
  );
}

export async function createBuyOrder(
  data: Pick<
    AuctionBuyOrder,
    | 'buyerId'
    | 'buyerName'
    | 'targetMode'
    | 'itemType'
    | 'itemName'
    | 'itemQuality'
    | 'itemCategory'
    | 'targetDefinitionId'
    | 'targetStackKey'
    | 'targetSnapshot'
    | 'targetConditions'
    | 'price'
    | 'expiresAt'
  > & { quantity: number },
  tx: DbTransaction,
): Promise<AuctionBuyOrder> {
  const { quantity, ...fields } = data;
  const [order] = await tx
    .insert(auctionBuyOrders)
    .values({
      ...fields,
      bookVersion: MATCHING_BOOK_VERSION,
      initialQuantity: quantity,
      remainingQuantity: quantity,
    })
    .returning();
  return order;
}

export async function findOwnedOrderBook(
  tx: DbTransaction,
  id: string,
  owner: string,
) {
  const [order] = await tx
    .select({
      targetDefinitionId: auctionBuyOrders.targetDefinitionId,
      itemQuality: auctionBuyOrders.itemQuality,
    })
    .from(auctionBuyOrders)
    .where(
      and(
        matchingBook(),
        eq(auctionBuyOrders.id, id),
        eq(auctionBuyOrders.buyerId, owner),
      ),
    );
  return order;
}

export async function findMyBuyOrders(
  db: DbExecutor,
  owner: string,
  limit: number,
) {
  const now = new Date();
  return db
    .select()
    .from(auctionBuyOrders)
    .where(
      and(
        matchingBook(),
        eq(auctionBuyOrders.buyerId, owner),
        or(
          activeOrders(now),
          and(
            eq(auctionBuyOrders.status, 'filled'),
            gt(auctionBuyOrders.expiresAt, now),
          ),
        ),
      ),
    )
    .orderBy(asc(auctionBuyOrders.status), desc(auctionBuyOrders.priority))
    .limit(limit);
}

export interface AuctionPublicBuyOrderOptions {
  itemType?: AuctionBuyOrderItemType;
  itemCategory?: string;
  itemQuality?: string;
  itemName?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: 'price_desc' | 'latest';
}

export async function findPublicBuyOrders(
  db: DbExecutor,
  viewerUserId: string,
  options: AuctionPublicBuyOrderOptions,
  page: number,
  limit: number,
) {
  const {
    itemType,
    itemCategory,
    itemQuality,
    itemName,
    minPrice,
    maxPrice,
    sortBy,
  } = options;
  const conditions: (SQL | undefined)[] = [activeOrders(new Date())];
  if (itemType) conditions.push(eq(auctionBuyOrders.itemType, itemType));
  if (itemCategory)
    conditions.push(
      or(
        eq(auctionBuyOrders.itemCategory, itemCategory),
        eq(auctionBuyOrders.itemCategory, 'material'),
      ),
    );
  if (itemQuality)
    conditions.push(eq(auctionBuyOrders.itemQuality, itemQuality));
  if (itemName) conditions.push(eq(auctionBuyOrders.itemName, itemName));
  if (minPrice !== undefined)
    conditions.push(gte(auctionBuyOrders.price, minPrice));
  if (maxPrice !== undefined)
    conditions.push(lte(auctionBuyOrders.price, maxPrice));

  const where = and(...conditions);
  const orders = await db
    .select({
      order: auctionBuyOrders,
      owned: sql<boolean>`${cultivators.userId} = ${viewerUserId}`,
    })
    .from(auctionBuyOrders)
    .innerJoin(cultivators, eq(auctionBuyOrders.buyerId, cultivators.id))
    .where(where)
    .orderBy(
      ...(sortBy === 'latest'
        ? [desc(auctionBuyOrders.priority)]
        : [desc(auctionBuyOrders.price), asc(auctionBuyOrders.priority)]),
    )
    .limit(limit)
    .offset((page - 1) * limit);
  const [count] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(auctionBuyOrders)
    .where(where);
  return { orders, total: count.total };
}

export async function findSupplyOrder(
  db: DbExecutor,
  sellerUserId: string,
  id: string,
) {
  const [row] = await db
    .select({ order: auctionBuyOrders })
    .from(auctionBuyOrders)
    .innerJoin(cultivators, eq(auctionBuyOrders.buyerId, cultivators.id))
    .where(
      and(
        activeOrders(new Date()),
        eq(auctionBuyOrders.id, id),
        ne(cultivators.userId, sellerUserId),
      ),
    );
  return row?.order;
}

export async function findSupplyOrders(
  db: DbExecutor,
  sellerUserId: string,
  target: AuctionSupplyTarget,
  now: Date,
) {
  const conditions =
    target.targetStackKey === null
      ? and(
          eq(auctionBuyOrders.targetMode, 'condition'),
          eq(auctionBuyOrders.itemQuality, target.itemQuality),
        )
      : and(
          eq(auctionBuyOrders.targetMode, 'exact'),
          eq(auctionBuyOrders.targetStackKey, target.targetStackKey),
        );

  const rows = await db
    .select({ order: auctionBuyOrders })
    .from(auctionBuyOrders)
    .innerJoin(cultivators, eq(auctionBuyOrders.buyerId, cultivators.id))
    .where(
      and(
        activeOrders(now),
        ne(cultivators.userId, sellerUserId),
        eq(auctionBuyOrders.targetDefinitionId, target.targetDefinitionId),
        conditions,
      ),
    );
  return rows.map(({ order }) => order);
}

export async function countActiveByBuyer(
  buyerId: string,
  db: DbExecutor,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(auctionBuyOrders)
    .where(
      and(activeOrders(new Date()), eq(auctionBuyOrders.buyerId, buyerId)),
    );
  return row.count;
}

export async function consumeBuyOrderQuantity(
  tx: DbTransaction,
  id: string,
  quantity: number,
  matchedAt: Date,
) {
  const [order] = await tx
    .update(auctionBuyOrders)
    .set({
      remainingQuantity: sql`${auctionBuyOrders.remainingQuantity} - ${quantity}`,
      status: sql`case when ${auctionBuyOrders.remainingQuantity} = ${quantity} then 'filled' else 'active' end`,
      filledAt: sql`case when ${auctionBuyOrders.remainingQuantity} = ${quantity} then now() else null end`,
    })
    .where(
      and(
        activeOrders(matchedAt),
        eq(auctionBuyOrders.id, id),
        gte(auctionBuyOrders.remainingQuantity, quantity),
      ),
    )
    .returning({ id: auctionBuyOrders.id });
  return order;
}

export async function insertBuyOrderFills(
  tx: DbTransaction,
  fills: (typeof auctionBuyOrderFills.$inferInsert)[],
) {
  await tx.insert(auctionBuyOrderFills).values(fills);
}

export async function cancelBuyOrder(
  tx: DbTransaction,
  id: string,
  buyerId: string,
) {
  const [order] = await tx
    .update(auctionBuyOrders)
    .set({ status: 'cancelled' })
    .where(
      and(
        activeOrders(new Date()),
        eq(auctionBuyOrders.id, id),
        eq(auctionBuyOrders.buyerId, buyerId),
      ),
    )
    .returning();
  return order;
}

export async function findExpiredBooks(db: DbExecutor, now: Date) {
  return db
    .selectDistinct({
      targetDefinitionId: auctionBuyOrders.targetDefinitionId,
      itemQuality: sql<string>`case when ${auctionBuyOrders.targetDefinitionId} = 'material.v1' then ${auctionBuyOrders.itemQuality} else '' end`,
    })
    .from(auctionBuyOrders)
    .where(
      and(
        matchingBook(),
        eq(auctionBuyOrders.status, 'active'),
        lte(auctionBuyOrders.expiresAt, now),
      ),
    );
}

export async function markExpiredBuyOrders(
  tx: DbTransaction,
  book: AuctionBook,
  now: Date,
) {
  return tx
    .update(auctionBuyOrders)
    .set({ status: 'expired' })
    .where(
      and(
        matchingBook(),
        eq(auctionBuyOrders.status, 'active'),
        lte(auctionBuyOrders.expiresAt, now),
        eq(auctionBuyOrders.targetDefinitionId, book.targetDefinitionId),
        book.targetDefinitionId === 'material.v1'
          ? eq(auctionBuyOrders.itemQuality, book.itemQuality)
          : undefined,
      ),
    )
    .returning();
}
