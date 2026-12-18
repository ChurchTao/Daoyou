import {
  shopPeriods,
  shopRefreshSlot,
  type ShopKind,
  type ShopOverview,
  type ShopPeriod,
  type ShopPoint,
  type ShopSalesDetail,
  type ShopSalesRow,
  type ShopTotals,
} from '@daoyou/contracts/admin/shop-analytics';
import { getItemExchangePurchaseWeek } from '@daoyou/game-rules/shops/purchase';
import { db } from '@server/lib/drizzle/db.js';
import {
  shopBuyerDaily,
  shopItemDaily,
  shopItemSnapshots,
  shopSnapshots,
} from '@server/lib/drizzle/schema.js';
import { getSectDateKey } from '@server/sects/organization/SectOrganizationClock.js';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  catalog,
  drainShop,
  midnight,
  shift,
  sources,
  type Catalog,
} from './shopRollup.js';

function windowFor(period: ShopPeriod, now: Date) {
  const today = getSectDateKey(now),
    monday = getItemExchangePurchaseWeek(now);
  const ranges = {
    today: [today, today, 1],
    yesterday: [shift(today, -1), shift(today, -1), 1],
    this_week: [monday, today, 7],
    last_week: [shift(monday, -7), shift(monday, -1), 7],
    last_7_days: [shift(today, -6), today, 7],
    last_30_days: [shift(today, -29), today, 30],
    last_90_days: [shift(today, -89), today, 90],
  } as const satisfies Record<ShopPeriod, readonly [string, string, number]>;
  const [start, end, offset] = ranges[period];
  return { start, end, offset, live: end === today };
}
const zero: ShopTotals = { purchases: 0, quantity: 0, spent: 0, buyers: 0 };
const ratio = (n: number, d: number) => (d ? n / d : null);

// Only the trailing partial day of the comparison needs the time index on receipts.
// All complete dates (including the current snapshot) use compact buyer-day rows.
async function previousTotals(
  shop: ShopKind,
  period: ShopPeriod,
  now: Date,
  coveredFrom: string,
) {
  const { start, end, offset, live } = windowFor(period, now);
  const from = shift(start, -offset),
    last = shift(end, -offset);
  if (from < coveredFrom || from < shift(getSectDateKey(now), -89)) return null;
  const { purchases, cost } = sources[shop];
  const until = new Date(now.getTime() - offset * 86400000).toISOString();
  const rows = await db.execute<{
    item: string | null;
    buyers: number;
    spent: number;
    quantity: number;
    purchases: number;
  }>(sql`
    with prior as (
      select item,buyer,purchases,quantity,spent from ${shopBuyerDaily}
        where shop=${shop} and day>=${from} and day<${live ? last : shift(last, 1)}
      ${
        live
          ? sql`union all select shop_item_id,cultivator_id,purchase_count,
          quantity::bigint * purchase_count,${cost}::bigint * purchase_count from ${purchases}
        where created_at>=${midnight(last)} and created_at<${until}::timestamptz::timestamp`
          : sql``
      }
    ) select item,count(distinct buyer)::int buyers, coalesce(sum(purchases),0)::float8 purchases,
      coalesce(sum(quantity),0)::float8 quantity,coalesce(sum(spent),0)::float8 spent
      from prior group by grouping sets ((item),())`);
  return new Map(rows.rows.map(({ item, ...totals }) => [item, totals]));
}

async function summarize(
  shop: ShopKind,
  period: ShopPeriod,
  now: Date,
  coveredFrom: string,
  items: Catalog,
) {
  const { start, end } = windowFor(period, now);
  const week = period === 'this_week' || period === 'last_week';
  const previous = await previousTotals(shop, period, now, coveredFrom);
  const limits = JSON.stringify(
    Object.fromEntries(items.map((i) => [i.id, i.limit])),
  );
  // Group inside PostgreSQL. The worker receives at most eleven bins per product.
  const bins = await db.execute<{
    item: string;
    bin: number;
    buyers: number;
    full: number;
  }>(sql`
    with counts as (select item,buyer,sum(purchases) n from ${shopBuyerDaily}
      where shop=${shop} and day between ${start} and ${end} group by item,buyer)
    select item, least(n,11)::int bin,count(*)::int buyers,
      count(*) filter(where n>=(${limits}::jsonb ->> item::text)::int)::int as full
    from counts group by item,bin order by bin`);
  const grouped = new Map<string, typeof bins.rows>();
  for (const b of bins.rows) {
    const group = grouped.get(b.item) ?? [];
    group.push(b);
    grouped.set(b.item, group);
  }
  const reach = await db.execute<{ day: string | null; buyers: number }>(sql`
    select day::text as day,count(distinct buyer)::int as buyers from ${shopBuyerDaily}
    where shop=${shop} and day between ${start} and ${end} group by grouping sets ((day),())`);
  const buyers = new Map(reach.rows.map((r) => [r.day, r.buyers]));
  const byItem = new Map<string, Map<string, ShopPoint>>();
  const days = new Map<string, ShopPoint>();
  for (let day = start; day <= end; day = shift(day, 1))
    days.set(day, { day, ...zero, buyers: buyers.get(day) ?? 0 });
  const totals = { ...zero, buyers: buyers.get(null) ?? 0 };
  const daily = await db
    .select()
    .from(shopItemDaily)
    .where(
      and(eq(shopItemDaily.shop, shop), sql`day between ${start} and ${end}`),
    );
  for (const {
    item,
    day,
    purchases,
    spent,
    quantity,
    buyers: count,
  } of daily) {
    const points = byItem.get(item) ?? new Map<string, ShopPoint>();
    points.set(day, { day, purchases, spent, quantity, buyers: count });
    byItem.set(item, points);
    for (const target of [totals, days.get(day)!]) {
      target.purchases += purchases;
      target.quantity += quantity;
      target.spent += spent;
    }
  }
  const details: ShopSalesDetail[] = items.map(
    ({ id: item, name, price, status, limit }) => {
      const trend = [...days.keys()].map(
        (day) => byItem.get(item)?.get(day) ?? { day, ...zero },
      );
      const groups = grouped.get(item) ?? [];
      const count = groups.reduce((n, g) => n + g.buyers, 0);
      const purchases = trend.reduce((n, p) => n + p.purchases, 0),
        spent = trend.reduce((n, p) => n + p.spent, 0);
      const row: ShopSalesRow = {
        item,
        name,
        status,
        price,
        limit,
        buyers: count,
        purchases,
        spent,
        quantity: trend.reduce((n, p) => n + p.quantity, 0),
        average: ratio(purchases, count),
        reach: ratio(count, totals.buyers),
        share: ratio(spent, totals.spent),
        limitRate:
          week && limit && limit > 1 && start >= coveredFrom
            ? ratio(
                groups.reduce((n, g) => n + g.full, 0),
                count,
              )
            : null,
        previous: previous ? (previous.get(item) ?? zero) : null,
      };
      return {
        row,
        trend,
        distribution: groups.map((g) => ({
          label: g.bin === 11 ? '11+' : String(g.bin),
          buyers: g.buyers,
        })),
      };
    },
  );
  const rows = details.map((d) => d.row);
  const rank = (key: 'purchases' | 'spent') =>
    rows
      .filter((r) => r[key] > 0)
      .sort((a, b) => b[key] - a[key])
      .slice(0, 10)
      .map(({ item, name, purchases, spent }) => ({
        item,
        name,
        purchases,
        spent,
      }));
  const insights: ShopOverview['insights'] = [];
  for (const r of rows) {
    if (r.buyers >= 20 && (r.limitRate ?? 0) >= 0.9)
      insights.push({
        item: r.item,
        message: `${r.name} · 至少九成买家达到当前周限购`,
      });
    if (totals.buyers >= 20 && (r.share ?? 0) >= 0.5)
      insights.push({
        item: r.item,
        message: `${r.name} · 占全店消耗的 ${Math.round(r.share! * 100)}%`,
      });
    if (
      r.previous &&
      r.previous.buyers >= 20 &&
      r.buyers <= r.previous.buyers * 0.6
    )
      insights.push({
        item: r.item,
        message: `${r.name} · 兑换人数较同期下降至少 40%`,
      });
  }
  const overview: ShopOverview = {
    version: randomUUID(),
    through: now.toISOString(),
    start,
    end,
    period,
    coveredFrom,
    totals,
    previous: previous?.get(null) ?? null,
    trend: [...days.values()],
    rankings: { purchases: rank('purchases'), spent: rank('spent') },
    insights: insights.slice(0, 8),
  };
  return { overview, details };
}

// A moving comparison cutoff can change even when no new checkout occurred.
// Probe only the newly visible time slice, not the entire comparison period.
async function comparisonMoved(
  shop: ShopKind,
  period: ShopPeriod,
  last: Date,
  now: Date,
  coveredFrom: string,
) {
  const { start, offset, live } = windowFor(period, now);
  if (!live || offset === 90 || shift(start, -offset) < coveredFrom)
    return false;
  const table = sources[shop].purchases;
  const previousTime = (at: Date) =>
    new Date(at.getTime() - offset * 86400000).toISOString();
  const [hit] = await db
    .select({ id: table.id })
    .from(table)
    .where(
      sql`${table.createdAt}>=${previousTime(last)}::timestamptz::timestamp and ${table.createdAt}<${previousTime(now)}::timestamptz::timestamp`,
    )
    .limit(1);
  return !!hit;
}

export async function refreshShopAnalytics(check: () => void) {
  let processed = 0;
  for (const shop of ['reputation', 'sect'] as const) {
    const now = new Date();
    const existing = await db
      .select({ period: shopSnapshots.period, through: shopSnapshots.through })
      .from(shopSnapshots)
      .where(eq(shopSnapshots.shop, shop));
    const due = shopPeriods.filter((period) => {
      const last = existing.find((r) => r.period === period)?.through;
      // Bootstrap missing snapshots once. Otherwise wait for the scheduled slot,
      // even if the date, catalog or underlying sales have already changed.
      if (!last) return true;
      const slot = shopRefreshSlot(period, now);
      return slot !== null && last.getTime() < slot;
    });
    if (!due.length) continue;
    const items = await catalog(shop);
    const state = await drainShop(shop, getSectDateKey(now), items, check);
    for (const period of due) {
      check();
      const last = existing.find((r) => r.period === period)?.through;
      if (last) {
        const range = windowFor(period, now),
          old = windowFor(period, last);
        const unchanged = range.start === old.start && range.end === old.end;
        if (unchanged && !items.some((i) => i.updatedAt > last)) {
          if (
            state.changedAt <= last &&
            !(await comparisonMoved(shop, period, last, now, state.coveredFrom))
          ) {
            // Keep the data watermark current without replacing the version or item rows.
            await db
              .update(shopSnapshots)
              .set({
                through: now,
                overview: sql`jsonb_set(${shopSnapshots.overview},'{through}',to_jsonb(${now.toISOString()}::text))`,
              })
              .where(
                and(
                  eq(shopSnapshots.shop, shop),
                  eq(shopSnapshots.period, period),
                  eq(shopSnapshots.through, last),
                ),
              );
            continue;
          }
        }
      }
      const { overview, details } = await summarize(
        shop,
        period,
        now,
        state.coveredFrom,
        items,
      );
      const version = overview.version;
      await db.transaction(async (tx) => {
        await tx
          .delete(shopItemSnapshots)
          .where(
            and(
              eq(shopItemSnapshots.shop, shop),
              eq(shopItemSnapshots.period, period),
            ),
          );
        for (let i = 0; i < details.length; i += 100) {
          await tx.insert(shopItemSnapshots).values(
            details.slice(i, i + 100).map((detail) => {
              const { item, name, status, buyers, purchases, quantity, spent } =
                detail.row;
              return {
                shop,
                period,
                version,
                item,
                name,
                status,
                buyers,
                purchases,
                quantity,
                spent,
                summary: detail.row,
                detail,
              };
            }),
          );
        }
        await tx
          .insert(shopSnapshots)
          .values({ shop, period, version, through: now, overview })
          .onConflictDoUpdate({
            target: [shopSnapshots.shop, shopSnapshots.period],
            set: { version, through: now, overview },
          });
        check();
      });
      processed++;
    }
  }
  return processed;
}
