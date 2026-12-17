import { Button } from '@app/components/design-system/button';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { Pagination } from '@app/components/design-system/pagination';
import { HorizontalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { authClient } from '@app/lib/auth/client';
import {
  fetchJsonCached,
  invalidateCachedRequest,
} from '@app/lib/client/requestCache';
import {
  shopDailyMinutes,
  shopHourlyMinute,
  shopPeriods,
  shopSorts,
  type ShopOverview,
  type ShopPage,
  type ShopPeriod,
  type ShopSalesDetail,
  type ShopSalesRow,
  type ShopSort,
  type ShopTotals,
} from '@daoyou/contracts/admin/shop-analytics';
import { useEffect, useState } from 'react';
import { ShopSalesTrend } from './ShopSalesTrend';

const labels: Record<ShopPeriod, string> = {
  today: '今日',
  yesterday: '昨日',
  this_week: '本周',
  last_week: '上周',
  last_7_days: '近 7 天',
  last_30_days: '近 30 天',
  last_90_days: '近 90 天',
};
const columns: Record<ShopSort, string> = {
  price: '单价',
  purchases: '兑换份数',
  buyers: '兑换人数',
  quantity: '发放量',
  spent: '消耗',
  average: '人均份数',
  share: '消耗占比',
  reach: '购买覆盖率',
  limitRate: '限购达成率',
};
function display(n: number | null, percent = false) {
  return n === null
    ? '—'
    : n.toLocaleString('zh-CN', {
        style: percent ? 'percent' : 'decimal',
        maximumFractionDigits: percent ? 1 : 2,
      });
}
const cell = (r: ShopSalesRow, key: ShopSort) =>
  display(r[key], ['share', 'reach', 'limitRate'].includes(key));

function useSales<T>(url: string) {
  const user = authClient.useSession().data?.user.id;
  const key = `admin:${user}:${url}`;
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetchJsonCached<T>(url, {
      key,
      ttlMs: url.includes('/items') ? 0 : 30000,
      cache: 'no-store',
    }).then(
      (data) => {
        if (active) setResult({ key, data });
      },
      () => {
        if (active)
          setResult({
            key,
            error: '无法读取统计，快照可能已更新，请刷新数据。',
          });
      },
    );
    return () => {
      active = false;
    };
  }, [url, key, user]);
  return { ...(result?.key === key ? result : {}), key };
}
function Indicators({
  totals,
  previous,
  currency,
}: {
  totals: ShopTotals;
  previous: ShopTotals | null;
  currency: string;
}) {
  const metrics = (t: ShopTotals) => [
    t.purchases,
    t.buyers,
    t.spent,
    t.buyers ? t.spent / t.buyers : null,
  ];
  const before = previous ? metrics(previous) : [];
  return (
    <dl className="border-ink/15 grid grid-cols-2 gap-5 border-y py-5 lg:grid-cols-4">
      {metrics(totals).map((n, i) => {
        const prior = before[i];
        const delta = prior && n !== null ? (n - prior) / prior : null;
        return (
          <div key={i}>
            <dt className="text-ink-secondary text-sm">
              {['兑换份数', '兑换人数', `${currency}消耗`, '人均消耗'][i]}
            </dt>
            <dd className="my-1 font-mono text-2xl font-semibold tracking-tight break-all">
              {display(n)}
            </dd>
            <dd className="text-ink-secondary text-xs">
              较上期{' '}
              <span className="font-mono">
                {delta !== null && delta > 0 ? '+' : ''}
                {display(delta, true)}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="bg-ink/5 block h-2 min-w-8 flex-1">
      <span
        className="block h-full rounded-r bg-[#007f61] dark:bg-[#26b481]"
        style={{ width: `${(value / max) * 100}%` }}
      />
    </span>
  );
}
function SalesDetail({
  url,
  overview,
  currency,
  close,
}: {
  url: string;
  overview: ShopOverview;
  currency: string;
  close: () => void;
}) {
  const { data, error } = useSales<ShopSalesDetail>(url);
  return (
    <Drawer.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Drawer.Surface
        size="lg"
        title={data?.row.name ?? '单品分析'}
        description={`${labels[overview.period]} · ${overview.start} — ${overview.end}`}
      >
        {!data ? (
          <Notice>{error ?? '正在读取单品快照…'}</Notice>
        ) : (
          <div className="space-y-5">
            <p className="text-sm">
              当前单价 {display(data.row.price)} {currency} · 周限购{' '}
              {data.row.limit ?? '不限'} · 实际发放 {display(data.row.quantity)}{' '}
              件
            </p>
            <Indicators
              totals={data.row}
              previous={data.row.previous}
              currency={currency}
            />
            <div className="flex flex-wrap gap-4 text-sm">
              {(['average', 'reach', 'share', 'limitRate'] as const).map(
                (k) => (
                  <span key={k}>
                    {columns[k]}{' '}
                    <span className="font-mono">{cell(data.row, k)}</span>
                  </span>
                ),
              )}
            </div>
            <ShopSalesTrend
              points={data.trend}
              coveredFrom={overview.coveredFrom}
            />
            <h3 className="font-semibold">每人兑换份数分布</h3>
            {!data.distribution.length ? (
              <Notice>所选周期暂无兑换。</Notice>
            ) : (
              data.distribution.map((b) => (
                <div
                  key={b.label}
                  className="flex items-center gap-3 font-mono text-sm"
                  title={`${b.label} 份：${b.buyers} 人`}
                >
                  <span className="w-14">{b.label} 份</span>
                  <Bar
                    value={b.buyers}
                    max={Math.max(...data.distribution.map((g) => g.buyers))}
                  />
                  {display(b.buyers)} 人
                </div>
              ))
            )}
          </div>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
function SalesTable({
  base,
  overview,
  open,
}: {
  base: string;
  overview: ShopOverview;
  open: (id: string) => void;
}) {
  const [filters, setFilters] = useState({
    page: 1,
    status: 'all',
    q: '',
    sort: 'purchases' as ShopSort,
    order: 'desc',
  });
  const [term, setTerm] = useState('');
  useEffect(() => {
    const id = setTimeout(
      () => setFilters((f) => (f.q === term ? f : { ...f, page: 1, q: term })),
      300,
    );
    return () => clearTimeout(id);
  }, [term]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const query = new URLSearchParams({
    ...filters,
    page: String(filters.page),
    period: overview.period,
    version: overview.version,
  });
  const url = `${base}/items?${query}`;
  const { data, error } = useSales<ShopPage>(url);
  async function exportRows() {
    setExporting(true);
    setExportError(false);
    try {
      const csv = [
        ['商品', '状态', '周限购', ...shopSorts.map((k) => columns[k])].join(
          ',',
        ),
      ];
      for (let page = 1; ; page++) {
        query.set('page', String(page));
        const path = `${base}/items?${query}`;
        const result = await fetchJsonCached<ShopPage>(path, {
          key: path,
          cache: 'no-store',
        });
        for (const r of result.rows) {
          const fields = [
            r.name.replace(/^\s*[=+@-]/, "'$&"),
            r.status === 'active' ? '上架' : '下架',
            String(r.limit ?? '不限'),
            ...shopSorts.map((k) => cell(r, k).replaceAll(',', '')),
          ];
          csv.push(fields.map((s) => `"${s.replaceAll('"', '""')}"`).join(','));
        }
        if (!result.hasNext) break;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob(['﻿', csv.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      );
      a.download = `${base.split('/').at(-2)}-${overview.start}-${overview.end}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="min-w-0 space-y-4">
      <h3 className="font-semibold">商品销售明细</h3>
      <div className="flex flex-wrap items-end gap-4">
        <InputField
          label="搜索商品"
          maxLength={100}
          value={term}
          onValueChange={setTerm}
        />
        <SelectField
          label="当前状态"
          value={filters.status}
          onValueChange={(status) =>
            setFilters({ ...filters, status, page: 1 })
          }
        >
          <SelectOption value="all">全部</SelectOption>
          <SelectOption value="active">上架中</SelectOption>
          <SelectOption value="archived">已下架</SelectOption>
        </SelectField>
        <Button
          disabled={!data?.rows.length || term !== filters.q}
          loading={exporting}
          onClick={() => void exportRows()}
        >
          导出筛选结果 CSV
        </Button>
      </div>
      {exportError && <Notice>导出失败，请刷新后重试。</Notice>}
      <HorizontalScroll ariaLabel="商品销售明细">
        <table className="w-full text-right text-sm whitespace-nowrap">
          <thead>
            <tr>
              <th className="text-left">商品 / 当前周限购</th>
              {shopSorts.map((k) => (
                <th
                  key={k}
                  aria-sort={
                    filters.sort === k
                      ? filters.order === 'desc'
                        ? 'descending'
                        : 'ascending'
                      : 'none'
                  }
                >
                  <Button
                    variant="icon"
                    className="text-sm"
                    onClick={() =>
                      setFilters({
                        ...filters,
                        page: 1,
                        sort: k,
                        order:
                          filters.sort === k && filters.order === 'desc'
                            ? 'asc'
                            : 'desc',
                      })
                    }
                  >
                    {columns[k]}
                    {filters.sort === k
                      ? filters.order === 'desc'
                        ? ' ↓'
                        : ' ↑'
                      : ''}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={r.item} className="border-ink/10 border-t">
                <td className="py-2 text-left">
                  <Button variant="icon" onClick={() => open(r.item)}>
                    {r.name}
                  </Button>{' '}
                  · {r.limit ?? '不限'}{' '}
                  {r.status === 'archived' ? '（已下架）' : ''}
                </td>
                {shopSorts.map((k) => (
                  <td key={k} className="px-2 font-mono">
                    {cell(r, k)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </HorizontalScroll>
      {!data?.rows.length && (
        <Notice>
          {error ?? (data ? '没有匹配的商品' : '正在读取销售明细…')}
        </Notice>
      )}
      <Pagination.Root>
        <Pagination.Previous
          disabled={filters.page <= 1}
          onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
        />
        <Pagination.Count>第 {filters.page} 页</Pagination.Count>
        <Pagination.Next
          disabled={!data?.hasNext}
          onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
        />
      </Pagination.Root>
      <p className="text-ink-secondary text-xs leading-relaxed">
        人数按角色去重，覆盖率以全店兑换角色为分母。发放量按实际件数，消耗按成交价。限购达成率仅在自然周按当前限购估算，不限购、限购一份或没有买家时不显示。商品名称、价格和状态取统计时的配置。
      </p>
    </section>
  );
}
function Snapshot({
  base,
  period,
  currency,
  initialItem,
  refresh,
}: {
  base: string;
  period: ShopPeriod;
  currency: string;
  initialItem?: string;
  refresh: () => void;
}) {
  const { data, error, key } = useSales<{ overview: ShopOverview | null }>(
    `${base}?period=${period}`,
  );
  const [item, setItem] = useState(initialItem);
  const o = data?.overview;
  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-ink-secondary text-sm">
          {o &&
            `${o.start} — ${o.end} · 统计至 ${new Date(o.through).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（北京时间） · ${period === 'today' || period === 'this_week' ? `每小时 ${String(shopHourlyMinute).padStart(2, '0')} 分更新` : `每日 01:${String(shopDailyMinutes[period]).padStart(2, '0')} 更新`}`}
        </span>
        <Button
          onClick={() => {
            invalidateCachedRequest(key);
            refresh();
          }}
        >
          刷新数据
        </Button>
      </div>
      {!o ? (
        <Notice>
          {error ?? (data ? '统计尚未生成，请稍后刷新。' : '正在读取统计…')}
        </Notice>
      ) : (
        <>
          {o.start < o.coveredFrom && (
            <Notice>
              历史记录可能不完整。{o.coveredFrom}{' '}
              起的记录可完整统计。此前仅展示留存记录，零值不代表没有兑换。
            </Notice>
          )}
          <Indicators
            totals={o.totals}
            previous={o.previous}
            currency={currency}
          />
          <ShopSalesTrend points={o.trend} coveredFrom={o.coveredFrom} />
          <div className="grid gap-6 md:grid-cols-2">
            {(['purchases', 'spent'] as const).map((k) => (
              <section key={k} className="min-w-0">
                <h3 className="mb-3 font-semibold">
                  {k === 'purchases' ? '兑换份数' : `${currency}消耗`} · 前 10
                </h3>
                {!o.rankings[k].length ? (
                  <Notice>该周期暂无兑换记录。</Notice>
                ) : (
                  o.rankings[k].map((r) => (
                    <Button
                      key={r.item}
                      variant="icon"
                      className="w-full gap-3 text-sm"
                      title={`${r.name} · ${display(r[k])}`}
                      onClick={() => setItem(r.item)}
                    >
                      <span className="w-1/3 truncate text-left">{r.name}</span>
                      <Bar value={r[k]} max={o.rankings[k][0][k]} />
                      <span className="font-mono">{display(r[k])}</span>
                    </Button>
                  ))
                )}
              </section>
            ))}
          </div>
          {!!o.insights.length && (
            <section>
              <h3 className="font-semibold">值得关注</h3>
              {o.insights.map((i) => (
                <Button
                  className="block whitespace-normal"
                  variant="icon"
                  key={i.message + i.item}
                  onClick={() => setItem(i.item)}
                >
                  {i.message} →
                </Button>
              ))}
            </section>
          )}
          <SalesTable base={base} overview={o} open={setItem} />
          {item && (
            <SalesDetail
              url={`${base}/items/${item}?period=${period}&version=${o.version}`}
              overview={o}
              currency={currency}
              close={() => setItem(undefined)}
            />
          )}
        </>
      )}
    </div>
  );
}
export function ShopAnalytics({
  endpoint,
  currency,
  initialItem,
}: {
  endpoint: string;
  currency: string;
  initialItem?: string;
}) {
  const [period, setPeriod] = useState<ShopPeriod>('this_week');
  const [revision, setRevision] = useState(0);
  return (
    <div className="min-w-0 space-y-4">
      <OptionStrip
        label="统计周期"
        value={period}
        onValueChange={setPeriod}
        options={shopPeriods.map((value) => ({ value, label: labels[value] }))}
      />
      <Snapshot
        key={`${period}:${revision}`}
        base={`${endpoint}/analytics`}
        currency={currency}
        period={period}
        initialItem={
          revision === 0 && period === 'this_week' ? initialItem : undefined
        }
        refresh={() => setRevision((n) => n + 1)}
      />
    </div>
  );
}
