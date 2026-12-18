import {
  shopPeriods,
  shopSorts,
  type ShopKind,
  type ShopPage,
  type ShopWeekly,
} from '@daoyou/contracts/admin/shop-analytics';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { db } from '@server/lib/drizzle/db.js';
import {
  shopItemSnapshots as sales,
  shopSnapshots as snapshots,
} from '@server/lib/drizzle/schema.js';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

const overviewQuery = z.object({
  period: z.enum(shopPeriods).default('this_week'),
});
const versionQuery = overviewQuery.extend({ version: z.uuid() });
const pageQuery = versionQuery.extend({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  sort: z.enum(shopSorts).default('purchases'),
  order: z.enum(['asc', 'desc']).default('desc'),
  status: z.enum(['all', 'active', 'archived']).default('all'),
  q: z.string().trim().max(100).default(''),
});

export async function weeklySales(shop: ShopKind): Promise<ShopWeekly> {
  const rows = await db
    .select({
      item: sales.item,
      purchases: sales.purchases,
      buyers: sales.buyers,
      spent: sales.spent,
    })
    .from(sales)
    .where(and(eq(sales.shop, shop), eq(sales.period, 'this_week')));
  return Object.fromEntries(rows.map(({ item, ...stats }) => [item, stats]));
}
export async function shopOverview(shop: ShopKind, query: unknown) {
  const { period } = overviewQuery.parse(query);
  const [result] = await db
    .select({ overview: snapshots.overview })
    .from(snapshots)
    .where(and(eq(snapshots.shop, shop), eq(snapshots.period, period)));
  return result?.overview ?? null;
}
async function checkVersion(shop: ShopKind, period: string, version: string) {
  const [current] = await db
    .select({ version: snapshots.version })
    .from(snapshots)
    .where(and(eq(snapshots.shop, shop), eq(snapshots.period, period)));
  if (current?.version !== version)
    throw new ConflictException({ error: '统计已更新，请刷新数据。' });
}
export async function shopPage(
  shop: ShopKind,
  query: unknown,
): Promise<ShopPage> {
  const { period, version, page, status, sort, order, q } =
    pageQuery.parse(query);
  const direction = order === 'desc' ? desc : asc;
  const column =
    sort === 'purchases' ||
    sort === 'spent' ||
    sort === 'buyers' ||
    sort === 'quantity'
      ? sales[sort]
      : sql`(${sales.summary}->>${sort}::text)::numeric`;
  const rows = await db
    .select({ summary: sales.summary })
    .from(sales)
    .where(
      and(
        eq(sales.shop, shop),
        eq(sales.period, period),
        eq(sales.version, version),
        status === 'all' ? undefined : eq(sales.status, status),
        q ? sql`strpos(lower(${sales.name}),lower(${q})) > 0` : undefined,
      ),
    )
    .orderBy(
      sort === 'purchases' || sort === 'buyers' || sort === 'spent'
        ? direction(column)
        : sql`${direction(column)} nulls last`,
      direction(sales.item),
    )
    .limit(21)
    .offset((page - 1) * 20);
  if (!rows.length) await checkVersion(shop, period, version);
  return {
    rows: rows.slice(0, 20).map((r) => r.summary),
    hasNext: rows.length > 20,
  };
}
export async function shopDetail(shop: ShopKind, id: string, query: unknown) {
  const { period, version } = versionQuery.parse(query);
  const [result] = await db
    .select({ detail: sales.detail })
    .from(sales)
    .where(
      and(
        eq(sales.shop, shop),
        eq(sales.period, period),
        eq(sales.version, version),
        eq(sales.item, z.uuid().parse(id)),
      ),
    );
  if (!result) {
    await checkVersion(shop, period, version);
    throw new NotFoundException({ error: '该商品尚无统计快照' });
  }
  return result.detail;
}
