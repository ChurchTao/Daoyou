import type { ShopKind } from '@daoyou/contracts/admin/shop-analytics';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import { shopAnalyticsQueue } from '@server/lib/drizzle/schema.js';
import { sql } from 'drizzle-orm';

// Both checkout paths reject duplicate listings before settlement. PostgreSQL
// now() is transaction-stable, matching the receipts' created_at across midnight.
export async function enqueueShopAnalytics(
  tx: DbTransaction,
  shop: ShopKind,
  buyer: string,
  lines: readonly { shopItemId: string }[],
) {
  await tx.insert(shopAnalyticsQueue).values(
    lines.map(({ shopItemId }) => ({
      shop,
      buyer,
      item: shopItemId,
      day: sql`(now() at time zone 'Asia/Shanghai')::date`,
    })),
  );
}
