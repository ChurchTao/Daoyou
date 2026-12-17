import { Collapsible } from '@app/components/design-system/disclosure';
import { OptionStrip } from '@app/components/design-system/tabs';
import type { ShopPoint } from '@daoyou/contracts/admin/shop-analytics';
import { useState } from 'react';

const options = [
  { value: 'purchases', label: '兑换份数' },
  { value: 'buyers', label: '兑换人数' },
  { value: 'spent', label: '货币消耗' },
  { value: 'quantity', label: '发放量' },
] as const;
export function ShopSalesTrend({
  points,
  coveredFrom,
}: {
  points: ShopPoint[];
  coveredFrom: string;
}) {
  const [metric, setMetric] =
    useState<(typeof options)[number]['value']>('purchases');
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p[metric]));
  const x = (i: number) =>
    points.length === 1 ? 50 : (i * 100) / (points.length - 1);
  const y = (p: ShopPoint) => 96 - (92 * p[metric]) / max;
  const line = points.map((p, i) => `${x(i)},${y(p)}`).join(' ');
  const index = hover ?? points.length - 1;
  const current = points[index];
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">每日趋势</h3>
        <OptionStrip
          label="趋势指标"
          options={options}
          value={metric}
          onValueChange={setMetric}
        />
      </div>
      <div className="text-ink-secondary flex justify-between gap-2 text-xs">
        <span>
          峰值{' '}
          <span className="font-mono">
            {Math.max(...points.map((p) => p[metric])).toLocaleString()}
          </span>
        </span>
        <span className="font-mono">
          {current.day} · {current[metric].toLocaleString()}
          {current.day < coveredFrom ? '（记录可能不全）' : ''}
        </span>
      </div>
      <div
        className="relative mx-2 h-36 touch-pan-y text-[#007f61] dark:text-[#26b481]"
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(
              0,
              Math.min(
                points.length - 1,
                Math.round(
                  ((event.clientX - rect.left) / rect.width) *
                    (points.length - 1),
                ),
              ),
            ),
          );
        }}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          className="size-full overflow-visible"
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          {[4, 50, 96].map((v) => (
            <line
              key={v}
              x1="0"
              x2="100"
              y1={v}
              y2={v}
              className="stroke-ink/15"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
            strokeWidth="2"
          />
          <line
            x1={x(index)}
            x2={x(index)}
            y1="0"
            y2="100"
            strokeDasharray="3 3"
            className="stroke-ink/40"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
          style={{ left: `${x(index)}%`, top: `${y(current)}%` }}
        />
      </div>
      <div className="text-ink-secondary flex justify-between font-mono text-xs">
        <span>{points[0].day}</span>
        {points.length > 1 && <span>{points[points.length - 1].day}</span>}
      </div>
      <Collapsible.Root>
        <Collapsible.Trigger>每日明细</Collapsible.Trigger>
        <Collapsible.Panel>
          <table className="w-full text-right text-xs">
            <thead>
              <tr>
                <th>日期</th>
                {options.map((o) => (
                  <th key={o.value}>{o.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {points.map((p) => (
                <tr key={p.day}>
                  <td>
                    {p.day.slice(5)}
                    {p.day < coveredFrom ? '*' : ''}
                  </td>
                  {options.map((o) => (
                    <td key={o.value}>{p[o.value].toLocaleString()}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}
