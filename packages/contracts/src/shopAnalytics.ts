export const shopPeriods = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'last_7_days',
  'last_30_days',
  'last_90_days',
] as const;
export type ShopPeriod = (typeof shopPeriods)[number];
// Shared by the UTC scheduler, the snapshot worker and the admin freshness label.
export const shopHourlyMinute = 3;
export const shopDailyMinutes = {
  yesterday: 7,
  last_week: 17,
  last_7_days: 27,
  last_30_days: 37,
  last_90_days: 47,
} as const;

export function shopRefreshSlot(period: ShopPeriod, now: Date): number | null {
  const hour = 3_600_000;
  if (period === 'today' || period === 'this_week') {
    const slot =
      Math.floor(now.getTime() / hour) * hour + shopHourlyMinute * 60_000;
    return now.getTime() >= slot ? slot : null;
  }
  // 01:mm Beijing is 17:mm UTC on the preceding calendar date.
  const day = 24 * hour;
  const midnight =
    Math.floor((now.getTime() + 8 * hour) / day) * day - 8 * hour;
  const slot = midnight + hour + shopDailyMinutes[period] * 60_000;
  return now.getTime() >= slot ? slot : null;
}
export type ShopKind = 'sect' | 'reputation';
export const shopSorts = [
  'purchases',
  'buyers',
  'spent',
  'quantity',
  'price',
  'average',
  'reach',
  'share',
  'limitRate',
] as const;
export type ShopSort = (typeof shopSorts)[number];
export interface ShopTotals {
  purchases: number;
  buyers: number;
  spent: number;
  quantity: number;
}
export interface ShopPoint extends ShopTotals {
  day: string;
}
export interface ShopSalesRow extends ShopTotals {
  item: string;
  name: string;
  status: string;
  price: number;
  limit: number | null;
  average: number | null;
  reach: number | null;
  share: number | null;
  limitRate: number | null;
  previous: ShopTotals | null;
}
export interface ShopSalesDetail {
  row: ShopSalesRow;
  trend: ShopPoint[];
  distribution: { label: string; buyers: number }[];
}
export interface ShopOverview {
  version: string;
  period: ShopPeriod;
  start: string;
  end: string;
  through: string;
  coveredFrom: string;
  totals: ShopTotals;
  previous: ShopTotals | null;
  trend: ShopPoint[];
  rankings: Record<
    'purchases' | 'spent',
    Pick<ShopSalesRow, 'name' | 'item' | 'purchases' | 'spent'>[]
  >;
  insights: { item: string; message: string }[];
}
export interface ShopPage {
  rows: ShopSalesRow[];
  hasNext: boolean;
}
export type ShopWeekly = Record<
  string,
  Pick<ShopTotals, 'purchases' | 'buyers' | 'spent'>
>;
