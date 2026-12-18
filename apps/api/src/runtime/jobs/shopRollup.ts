import type { ShopKind } from '@daoyou/contracts/admin/shop-analytics';
import { rewardDisplayItem } from '@daoyou/game-rules/rewards/materials';
import { db, type DbTransaction } from '@server/lib/drizzle/db.js';
import {
  shopAnalyticsQueue as queue,
  reputationShopItems,
  reputationShopPurchases,
  sectShopItems,
  sectShopPurchases,
  shopBuyerDaily,
  shopItemDaily,
  shopAnalyticsState as state,
} from '@server/lib/drizzle/schema.js';
import { and, eq, inArray, lte, max, sql } from 'drizzle-orm';

export const sources = {
  reputation: {
    items: reputationShopItems,
    purchases: reputationShopPurchases,
    cost: reputationShopPurchases.reputationCost,
  },
  sect: {
    items: sectShopItems,
    purchases: sectShopPurchases,
    cost: sectShopPurchases.contributionCost,
  },
};
export async function catalog(shop: ShopKind) {
  const items = await db.select().from(sources[shop].items);
  return items.map((row) => ({
    id: row.id,
    name: row.itemSnapshot
      ? rewardDisplayItem({ ...row.itemSnapshot, quantity: row.quantity }).name
      : (row.itemLibraryItemId ?? '旧商品'),
    status: row.status,
    price: row.price,
    limit: row.perUserLimit,
    updatedAt: row.updatedAt,
  }));
}
export type Catalog = Awaited<ReturnType<typeof catalog>>;

// The existing timestamp-without-zone columns use PostgreSQL's session clock.
export const midnight = (day: string) =>
  sql`(${day}::date::timestamp at time zone 'Asia/Shanghai')::timestamp`;
export function shift(day: string, n: number) {
  return new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
}

async function rebuild(
  tx: DbTransaction,
  shop: ShopKind,
  day: string,
  keys: (typeof queue.$inferSelect)[],
  items: Catalog,
) {
  const { purchases, cost } = sources[shop];
  const wholeDay = keys.some((k) => !k.item);
  const affected = [...new Set(keys.flatMap((k) => (k.item ? [k.item] : [])))];
  const changed = sql`(select distinct item,buyer from ${queue} where ${inArray(
    queue.id,
    keys.map((k) => k.id),
  )})`;
  const match = wholeDay
    ? sql``
    : sql`join ${changed} dirty on dirty.item = ${purchases.shopItemId} and dirty.buyer = ${purchases.cultivatorId}`;
  // Replace (never increment) the claimed keys. A concurrent checkout appends a new key.
  await tx.execute(sql`delete from ${shopBuyerDaily} where shop=${shop} and day=${day}
    ${wholeDay ? sql`` : sql`and (item,buyer) in ${changed}`}`);
  await tx.execute(sql`insert into ${shopBuyerDaily} (shop,day,item,buyer,purchases,quantity,spent)
    select ${shop},${day}::date,shop_item_id,cultivator_id,
      sum(purchase_count),sum(quantity::bigint * purchase_count),sum(${cost}::bigint * purchase_count)
    from ${purchases} ${match}
    where created_at >= ${midnight(day)} and created_at < ${midnight(shift(day, 1))}
    group by shop_item_id,cultivator_id`);
  await tx
    .delete(shopItemDaily)
    .where(
      and(
        eq(shopItemDaily.shop, shop),
        eq(shopItemDaily.day, day),
        wholeDay ? undefined : inArray(shopItemDaily.item, affected),
      ),
    );
  const names = JSON.stringify(
    Object.fromEntries(items.map((i) => [i.id, i.name])),
  );
  await tx.execute(sql`insert into ${shopItemDaily} (shop,day,item,name,buyers,purchases,quantity,spent)
    select shop, day, item, coalesce(${names}::jsonb ->> item::text,'旧商品'), count(*),sum(purchases),sum(quantity),sum(spent)
    from ${shopBuyerDaily} where shop=${shop} and day=${day} ${wholeDay ? sql`` : sql`and ${inArray(shopBuyerDaily.item, affected)}`}
    group by shop,day,item`);
}

export async function drainShop(
  shop: ShopKind,
  today: string,
  items: Catalog,
  check: () => void,
) {
  const yesterday = shift(today, -1);
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(state)
      .where(eq(state.shop, shop))
      .for('update');
    if (row.calibrated === yesterday) return;
    // Initial migration already queued the previous 90 dates. Catch up missed midnights.
    if (row.calibrated) {
      await tx.execute(sql`insert into ${queue} (shop,day)
        select ${shop}, d::date from generate_series(greatest(${row.calibrated}::date+1,${today}::date-89),${yesterday}::date, interval '1 day') d`);
    } else await tx.insert(queue).values({ shop, day: yesterday });
    await tx
      .update(state)
      .set({ calibrated: yesterday })
      .where(eq(state.shop, shop));
  });
  const oldest = shift(today, -89);
  // Bound each run even if carts are arriving faster than this worker can drain.
  // This is not a persisted cursor: later commits with lower IDs remain queued.
  const [{ last }] = await db
    .select({ last: max(queue.id) })
    .from(queue)
    .where(eq(queue.shop, shop));
  while (last !== null) {
    check();
    const count = await db.transaction(async (tx) => {
      const batch = await tx
        .select()
        .from(queue)
        .where(and(eq(queue.shop, shop), lte(queue.id, last)))
        .orderBy(queue.id)
        .limit(2000)
        .for('update');
      if (!batch.length) return 0;
      // Backfill commits one date at a time. Live batches can contain multiple dates.
      const keys = batch[0].item ? batch : batch.slice(0, 1);
      for (const day of new Set(keys.map((k) => k.day))) {
        const group = keys.filter((k) => k.day === day);
        if (day >= oldest) await rebuild(tx, shop, day, group, items);
      }
      await tx.delete(queue).where(
        inArray(
          queue.id,
          keys.map((k) => k.id),
        ),
      );
      await tx
        .update(state)
        .set({ changedAt: sql`clock_timestamp()` })
        .where(eq(state.shop, shop));
      check();
      return keys.length;
    });
    if (!count) break;
  }
  const [row] = await db.select().from(state).where(eq(state.shop, shop));
  return row;
}
