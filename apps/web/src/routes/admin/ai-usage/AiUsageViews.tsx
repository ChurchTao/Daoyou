import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Disclosure,
  DisclosureButton,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import { HorizontalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { AdminList } from '../_components/AdminList';
import { AdminMetric, AdminMetrics } from '../_components/AdminMetrics';
import styles from '../_components/trend.module.css';

import type { AdminAiUsageSnapshot } from '@daoyou/contracts/admin/ai-usage';
import { useState, type PointerEvent } from 'react';

type Totals = AdminAiUsageSnapshot['overview'];
type UsageEvent = AdminAiUsageSnapshot['events'][number];
type DailyUsage = AdminAiUsageSnapshot['daily'][number];

const numbers = new Intl.NumberFormat('zh-CN');
const costNumbers = new Intl.NumberFormat('zh-CN', {
  maximumSignificantDigits: 12,
});
const axisNumbers = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumSignificantDigits: 3,
});
const beijingTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const cell = 'px-3 py-3 text-left align-top';
const numberCell = `${cell} text-right font-mono`;

function decimal(value: string) {
  if (!/^\d+(\.\d+)?(e[+-]?\d+)?$/i.test(value)) return value;
  const amount = Number(value);
  const nonzero = /[1-9]/.test(value.split(/[eE]/)[0]);
  if (Number.isFinite(amount) && (amount > 0 || !nonzero)) {
    return costNumbers.format(amount);
  }
  // Preserve positive values outside Number's range instead of showing zero.
  if (/[eE]/.test(value)) return value;
  const [whole, fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

function duration(milliseconds: number | null) {
  if (milliseconds === null) return '—';
  return milliseconds < 1_000
    ? `${numbers.format(milliseconds)} ms`
    : `${numbers.format(Math.round(milliseconds / 10) / 100)} s`;
}

function Costs({ totals }: { totals: Totals }) {
  return (
    <div className="space-y-1">
      {totals.costs.map((cost) => (
        <div key={cost.currency} className="font-mono break-all">
          {cost.currency} {decimal(cost.estimatedCost)}
        </div>
      ))}
      {totals.costs.length === 0 ? (
        <span className="text-ink-secondary">
          {totals.steps ? '未计价' : '—'}
        </span>
      ) : null}
      {totals.unpricedSteps > 0 && totals.costs.length > 0 ? (
        <p className="text-ink-secondary text-xs">
          另有{' '}
          <span className="font-mono">
            {numbers.format(totals.unpricedSteps)}
          </span>{' '}
          步未计价
        </p>
      ) : null}
    </div>
  );
}

export function UsageOverview({ totals }: { totals: Totals }) {
  return (
    <AdminMetrics
      label="用量概览"
      className="grid-cols-2 md:grid-cols-3 xl:grid-cols-5"
    >
      <AdminMetric label="已完成步骤" hint="一个模型步骤计一条记录">
        <span className="font-mono">{numbers.format(totals.steps)}</span>
      </AdminMetric>
      <AdminMetric
        label="输入 tokens"
        hint={
          <>
            含缓存读取{' '}
            <span className="font-mono">
              {numbers.format(totals.cachedInputTokens)}
            </span>
          </>
        }
      >
        <span className="font-mono">{numbers.format(totals.inputTokens)}</span>
      </AdminMetric>
      <AdminMetric
        label="输出 tokens"
        hint={
          <>
            其中推理{' '}
            <span className="font-mono">
              {numbers.format(totals.reasoningTokens)}
            </span>
          </>
        }
      >
        <span className="font-mono">{numbers.format(totals.outputTokens)}</span>
      </AdminMetric>
      <AdminMetric label="估算费用" hint="各币种分别展示，不换算汇总">
        <Costs totals={totals} />
      </AdminMetric>
      <AdminMetric
        label="计价覆盖"
        hint={
          <>
            未计价{' '}
            <span className="font-mono">
              {numbers.format(totals.unpricedSteps)}
            </span>{' '}
            步
          </>
        }
      >
        <span className="font-mono">
          {numbers.format(totals.pricedSteps)} / {numbers.format(totals.steps)}
        </span>
      </AdminMetric>
    </AdminMetrics>
  );
}

export function SceneUsageTable({
  scenes,
}: {
  scenes: AdminAiUsageSnapshot['scenes'];
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">按场景汇总</h3>
      {scenes.length === 0 ? (
        <ContentState kind="no-results">所选范围暂无场景记录。</ContentState>
      ) : (
        <HorizontalScroll
          ariaLabel="场景汇总"
          indicator="scrollbar"
          className="border-ink/15 rounded-lg border"
        >
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-paper-2 text-ink-secondary">
              <tr>
                <th className={cell}>场景 / 模型</th>
                <th className={numberCell}>步骤</th>
                <th className={numberCell}>输入 tokens</th>
                <th className={numberCell}>输出 tokens</th>
                <th className={numberCell}>平均耗时</th>
                <th className={numberCell}>估算费用</th>
              </tr>
            </thead>
            {scenes.map((scene) => {
              const open = expanded.includes(scene.sceneId);
              return (
                <tbody key={scene.sceneId} className="border-ink/10 border-t">
                  <tr>
                    <td className={cell}>
                      <p className="max-w-64 font-semibold break-words">
                        {scene.sceneId}
                      </p>
                      <DisclosureButton
                        expanded={open}
                        onClick={() =>
                          setExpanded((previous) =>
                            open
                              ? previous.filter((id) => id !== scene.sceneId)
                              : [...previous, scene.sceneId],
                          )
                        }
                      >
                        模型明细{' '}
                        <span className="font-mono">
                          ({scene.models.length})
                        </span>
                      </DisclosureButton>
                    </td>
                    <td className={numberCell}>
                      {numbers.format(scene.steps)}
                    </td>
                    <td className={numberCell}>
                      {numbers.format(scene.inputTokens)}
                    </td>
                    <td className={numberCell}>
                      {numbers.format(scene.outputTokens)}
                    </td>
                    <td className={numberCell}>
                      {duration(scene.averageDurationMs)}
                    </td>
                    <td className={`${cell} text-right`}>
                      <Costs totals={scene} />
                    </td>
                  </tr>
                  {open
                    ? scene.models.map((model) => (
                        <tr
                          key={JSON.stringify([
                            model.provider,
                            model.modelId,
                            model.modelAlias,
                          ])}
                          className="bg-ink/[0.025] border-ink/5 border-t"
                        >
                          <td className={`${cell} pl-6`}>
                            <p className="text-ink-secondary text-xs">
                              {model.provider}
                            </p>
                            <p className="max-w-64 break-all">
                              {model.modelId}
                            </p>
                            <p className="text-ink-secondary mt-1 text-xs">
                              别名：{model.modelAlias ?? '未设置'}
                            </p>
                          </td>
                          <td className={numberCell}>
                            {numbers.format(model.steps)}
                          </td>
                          <td className={numberCell}>
                            {numbers.format(model.inputTokens)}
                          </td>
                          <td className={numberCell}>
                            {numbers.format(model.outputTokens)}
                          </td>
                          <td className={numberCell}>
                            {duration(model.averageDurationMs)}
                          </td>
                          <td className={`${cell} text-right`}>
                            <Costs totals={model} />
                          </td>
                        </tr>
                      ))
                    : null}
                </tbody>
              );
            })}
          </table>
        </HorizontalScroll>
      )}
    </section>
  );
}

function DailyChart({
  daily,
  currency,
}: {
  daily: DailyUsage[];
  currency?: string;
}) {
  const series = currency
    ? [
        {
          label: currency,
          color: 'var(--series-primary)',
          values: daily.map((day) => {
            const cost = day.costs.find((item) => item.currency === currency);
            if (cost) return Number(cost.estimatedCost);
            return day.steps > 0 && day.unpricedSteps > 0 ? null : 0;
          }),
        },
      ]
    : [
        {
          label: '输入 tokens',
          color: 'var(--series-primary)',
          values: daily.map((day) => day.inputTokens),
        },
        {
          label: '输出 tokens',
          color: 'var(--series-secondary)',
          values: daily.map((day) => day.outputTokens),
        },
      ];
  const maximum = Math.max(
    0,
    ...series.flatMap((item) =>
      item.values.filter((value): value is number => value !== null),
    ),
  );
  // Round the upper tick up so compact axis labels never understate the peak.
  const unit = maximum ? 10 ** Math.floor(Math.log10(maximum)) : 1;
  const ceiling = maximum ? Math.ceil(maximum / unit) * unit : 1;
  const [hover, setHover] = useState<number | null>(null);
  const index = Math.min(hover ?? daily.length - 1, daily.length - 1);
  function inspectDate(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    setHover(
      Math.max(
        0,
        Math.round(
          ((event.clientX - box.left) / box.width) * (daily.length - 1),
        ),
      ),
    );
  }
  const day = daily[index];
  if (!day) return null;
  const x = (i: number) =>
    daily.length === 1 ? 50 : (100 * i) / (daily.length - 1);
  const y = (value: number) => 100 - (100 * value) / ceiling;
  const title = currency ? `每日估算费用 · ${currency}` : '每日 tokens';
  return (
    <div className={`${styles.plot} min-w-0 space-y-3`}>
      <h4 className="font-semibold">{title}</h4>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <time className="font-mono">{day.date}</time>
        {series.map((item, i) => {
          const value = item.values[index];
          return (
            <span key={item.label} className="inline-flex items-center gap-2">
              {!currency && (
                <span
                  aria-hidden
                  className={`w-5 border-t-2 ${i ? 'border-dashed' : ''}`}
                  style={{ borderColor: item.color }}
                />
              )}
              {item.label}{' '}
              <strong className="font-mono">
                {value === null
                  ? '—'
                  : currency
                    ? decimal(
                        day.costs.find((c) => c.currency === currency)
                          ?.estimatedCost ?? '0',
                      )
                    : numbers.format(value)}
              </strong>
            </span>
          );
        })}
        {currency && day.unpricedSteps > 0 && (
          <span className="text-ink-secondary text-xs">
            另有 {numbers.format(day.unpricedSteps)} 步未计价
          </span>
        )}
      </div>
      <div className="flex gap-3 pt-2 pr-2">
        <div className="text-ink-secondary -my-2 flex h-[13rem] flex-col justify-between text-right font-mono text-xs">
          {[1, 0.5, 0].map((f) => (
            <span key={f}>{axisNumbers.format(ceiling * f)}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="border-ink/15 relative h-48 cursor-crosshair touch-pan-y border-y"
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
            onPointerMove={inspectDate}
            onPointerDown={inspectDate}
          >
            <div className="border-ink/15 absolute inset-x-0 top-1/2 border-t border-dashed" />
            <div
              className="border-ink/40 absolute inset-y-0 border-l"
              style={{ left: `${x(index)}%` }}
            />
            <svg
              className="absolute inset-0 h-full w-full overflow-visible"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              role="img"
              aria-label={title}
            >
              {series.map((item, i) => (
                <path
                  key={item.label}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2}
                  strokeDasharray={i ? '6 4' : undefined}
                  vectorEffect="non-scaling-stroke"
                  d={item.values
                    .map((v, j) =>
                      v === null
                        ? ''
                        : `${j && item.values[j - 1] !== null ? 'L' : 'M'}${x(j)},${y(v)}`,
                    )
                    .join(' ')}
                />
              ))}
            </svg>
            {series.map((item, i) =>
              item.values.map((v, j) =>
                v === null ||
                (j !== index &&
                  (item.values[j - 1] != null ||
                    item.values[j + 1] != null)) ? null : (
                  <span
                    key={`${i}-${j}`}
                    className={`ring-paper pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 ring-2 ${i ? 'rotate-45' : 'rounded-full'}`}
                    style={{
                      left: `${x(j)}%`,
                      top: `${y(v)}%`,
                      background: item.color,
                    }}
                  />
                ),
              ),
            )}
          </div>
          <div className="text-ink-secondary mt-2 flex justify-between font-mono text-xs">
            <span>{daily[0].date}</span>
            {daily.length > 1 && <span>{daily[daily.length - 1].date}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DailyUsageTrend({
  daily,
}: {
  daily: AdminAiUsageSnapshot['daily'];
}) {
  const currencies = [
    ...new Set(daily.flatMap((day) => day.costs.map((cost) => cost.currency))),
  ].sort();
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold">每日趋势</h3>
        <p className="text-ink-secondary mt-1 text-xs">
          北京时间；费用曲线仅含已计价部分，各币种独立展示。缺少定价的日期留空。
        </p>
      </div>
      <DailyChart daily={daily} />
      {currencies.length > 0 ? (
        currencies.map((currency) => (
          <DailyChart key={currency} daily={daily} currency={currency} />
        ))
      ) : (
        <ContentState kind="no-results">
          所选范围暂无已计价记录，费用趋势暂不可用。
        </ContentState>
      )}
      <Disclosure className="border-ink/10 border-t pt-3">
        <DisclosureSummary>查看每日数值</DisclosureSummary>
        <HorizontalScroll
          ariaLabel="每日数值"
          indicator="scrollbar"
          className="border-ink/15 mt-3 rounded-lg border"
        >
          <table className="w-full min-w-[650px] text-sm">
            <thead className="text-ink-secondary">
              <tr>
                <th className={cell}>日期</th>
                <th className={numberCell}>步骤</th>
                <th className={numberCell}>输入 tokens</th>
                <th className={numberCell}>输出 tokens</th>
                <th className={numberCell}>未计价步骤</th>
                <th className={numberCell}>估算费用</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((day) => (
                <tr key={day.date} className="border-ink/10 border-t">
                  <td className={`${cell} font-mono`}>{day.date}</td>
                  <td className={numberCell}>{numbers.format(day.steps)}</td>
                  <td className={numberCell}>
                    {numbers.format(day.inputTokens)}
                  </td>
                  <td className={numberCell}>
                    {numbers.format(day.outputTokens)}
                  </td>
                  <td className={numberCell}>
                    {numbers.format(day.unpricedSteps)}
                  </td>
                  <td className={`${cell} text-right`}>
                    <Costs totals={day} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </HorizontalScroll>
      </Disclosure>
    </section>
  );
}

function EventDetails({ event }: { event: UsageEvent }) {
  const rows = [
    ['时间（北京）', beijingTime.format(new Date(event.recordedAt))],
    ['场景', event.sceneId],
    ['供应商', event.provider],
    [
      '输入 / 输出 tokens',
      `${numbers.format(event.inputTokens)} / ${numbers.format(event.outputTokens)}`,
    ],
    [
      '估算费用',
      event.estimatedCost !== null && event.currency
        ? `${event.currency} ${decimal(event.estimatedCost)}`
        : '未计价',
    ],
    ['实际模型', event.modelId],
    ['模型别名', event.modelAlias ?? '未设置'],
    ['缓存读取 tokens', numbers.format(event.cachedInputTokens)],
    ['推理 tokens', numbers.format(event.reasoningTokens)],
    ['耗时', duration(event.durationMs)],
    ['结束原因（finishReason）', event.finishReason],
    ['步骤序号 / 尝试序号', `${event.step} / ${event.attempt}`],
    [
      '调用方式',
      `${event.stream ? '流式' : '非流式'}${event.fallback ? ' · 已回退模型' : ''}`,
    ],
    ['记录 ID', event.id],
  ];
  const pricing = event.pricingSnapshot;
  if (pricing) {
    const source =
      pricing.source === 'default'
        ? '默认估算价'
        : pricing.source === 'app_settings:ai_model_pricing_v1'
          ? '配置价（API 启动快照）'
          : `历史计价快照${pricing.source ? ` · ${pricing.source}` : ''}`;
    rows.push(
      ['计价来源', source],
      [
        '输入 / 输出单价（每百万 tokens）',
        `${event.currency ?? '未知币种'} ${decimal(String(pricing.input))} / ${decimal(String(pricing.output))}`,
      ],
      [
        '缓存输入单价（每百万 tokens）',
        pricing.cachedInput === undefined
          ? '按普通输入价'
          : `${event.currency ?? '未知币种'} ${decimal(String(pricing.cachedInput))}`,
      ],
    );
    if (pricing.condition) rows.push(['计价说明', pricing.condition]);
  }
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-ink-secondary text-xs">{label}</dt>
          <dd className="mt-1 font-mono text-sm break-all">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function UsageEventTable({
  events,
  pagination,
  disabled,
  onPageChange,
  onPageSizeChange,
}: {
  events: AdminAiUsageSnapshot['events'];
  pagination: AdminAiUsageSnapshot['pagination'];
  disabled: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = events.find((event) => event.id === selectedId);
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">步骤明细</h3>
        <SelectField
          aria-label="每页条数"
          size="sm"
          value={String(pagination.pageSize)}
          disabled={disabled}
          onValueChange={(value) => onPageSizeChange(Number(value))}
          containerClassName="w-32"
        >
          <SelectOption value="25">每页 25 条</SelectOption>
          <SelectOption value="50">每页 50 条</SelectOption>
          <SelectOption value="100">每页 100 条</SelectOption>
        </SelectField>
      </div>
      <AdminList
        label="步骤"
        loading={disabled}

        page={pagination.page}
        pages={Math.max(1, pagination.totalPages)}
        total={pagination.total}
        onPageChange={onPageChange}
        headings={
          <>
            <th>场景 / 北京时间</th>
            <th>供应商 / 实际模型</th>
            <th className="text-right">输入 / 输出 tokens</th>
            <th className="text-right">估算费用</th>
            <th className="w-24 text-right">操作</th>
          </>
        }
      >
        {events.map((event) => (
          <tr
            key={event.id}
            className="wrap-anywhere max-md:grid-cols-[1fr_auto]"
          >
            <td className="max-md:col-span-full">
              <strong>{event.sceneId}</strong>
              <time
                className="text-ink-secondary block font-mono text-xs"
                dateTime={event.recordedAt}
              >
                {beijingTime.format(new Date(event.recordedAt))}
              </time>
            </td>
            <td className="max-md:col-span-full">
              {event.provider} / {event.modelId}
              {event.modelAlias && (
                <p className="text-ink-secondary text-xs">
                  别名：{event.modelAlias}
                </p>
              )}
            </td>
            <td className="font-mono md:text-right">
              <span className="block text-xs md:hidden">
                输入 / 输出 tokens
              </span>
              {numbers.format(event.inputTokens)} /{' '}
              {numbers.format(event.outputTokens)}
            </td>
            <td className="text-right font-mono">
              <span className="block text-xs md:hidden">估算费用</span>
              {event.estimatedCost !== null && event.currency
                ? `${event.currency} ${decimal(event.estimatedCost)}`
                : '未计价'}
            </td>
            <td className="text-right max-md:col-span-full">
              <Button onClick={() => setSelectedId(event.id)}>详情</Button>
            </td>
          </tr>
        ))}
      </AdminList>
      {selected && (
        <Drawer.Root
          open
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
        >
          <Drawer.Surface size="lg" title="模型步骤详情">
            <EventDetails event={selected} />
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </section>
  );
}
