import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { ValueSlider } from '@app/components/design-system/slider';
import type {
  AdminOnlineTrend,
  AdminOnlineTrendPoint,
} from '@daoyou/contracts/admin/online-users';
import { useEffect, useRef, useState } from 'react';
import { AdminList } from '../_components/AdminList';

export const MINUTE_MS = 60_000;

const shortTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const fullTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function drawSeries(
  ctx: CanvasRenderingContext2D,
  points: readonly AdminOnlineTrendPoint[],
  series: 'current' | 'yesterday',
  x: (at: number) => number,
  y: (count: number) => number,
) {
  const samples = points.flatMap((point) => {
    const count = point[series];
    return count === null ? [] : [{ at: point.at, count }];
  });
  ctx.beginPath();
  for (const [index, sample] of samples.entries()) {
    if (samples[index - 1]?.at === sample.at - MINUTE_MS)
      ctx.lineTo(x(sample.at), y(sample.count));
    else ctx.moveTo(x(sample.at), y(sample.count));
  }
  ctx.stroke();

  for (const [index, sample] of samples.entries()) {
    if (
      samples[index - 1]?.at === sample.at - MINUTE_MS ||
      samples[index + 1]?.at === sample.at + MINUTE_MS
    )
      continue;
    ctx.beginPath();
    ctx.arc(x(sample.at), y(sample.count), 4, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function plotBounds(
  ctx: CanvasRenderingContext2D,
  trend: AdminOnlineTrend,
  compare: boolean,
) {
  const largest = trend.points.reduce(
    (max, point) =>
      Math.max(max, point.current ?? 0, compare ? (point.yesterday ?? 0) : 0),
    0,
  );
  const step = Math.max(1, Math.ceil(largest / 4));
  ctx.font = '11px monospace';
  const left = Math.max(24, ctx.measureText(String(step * 4)).width + 11);
  return { left, step, right: ctx.canvas.clientWidth - 12 };
}
function paintChart(
  canvas: HTMLCanvasElement,
  trend: AdminOnlineTrend,
  compare: boolean,
  selectedAt: number,
) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx || width < 80 || height < 80) return;

  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  const theme = getComputedStyle(canvas);
  const green = theme.getPropertyValue('--series-primary').trim();
  const ink = theme.getPropertyValue('--color-ink-secondary').trim();
  const border = theme.getPropertyValue('--color-ink-border').trim();
  const { left, right, step } = plotBounds(ctx, trend, compare);
  const top = 10;
  const bottom = height - 26;
  const x = (at: number) =>
    left + ((at - trend.from) / (trend.to - trend.from)) * (right - left);
  const y = (count: number) => bottom - (count / (step * 4)) * (bottom - top);

  ctx.strokeStyle = border;
  ctx.fillStyle = ink;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let count = 0; count <= step * 4; count += step) {
    const at = y(count);
    ctx.beginPath();
    ctx.moveTo(left, at);
    ctx.lineTo(right, at);
    ctx.stroke();
    ctx.fillText(String(count), left - 7, at);
  }

  const intervals = width < 480 ? 2 : 4;
  for (let index = 0; index <= intervals; index += 1) {
    const at = trend.from + ((trend.to - trend.from) * index) / intervals;
    ctx.textAlign =
      index === 0 ? 'left' : index === intervals ? 'right' : 'center';
    ctx.fillText(shortTime.format(at), x(at), height - 10);
  }

  ctx.beginPath();
  ctx.moveTo(x(selectedAt), top);
  ctx.lineTo(x(selectedAt), bottom);
  ctx.stroke();

  ctx.lineWidth = 2;
  if (compare) {
    ctx.fillStyle = theme.getPropertyValue('--series-secondary').trim();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.setLineDash([5, 4]);
    drawSeries(ctx, trend.points, 'yesterday', x, y);
  }
  ctx.fillStyle = green;
  ctx.strokeStyle = green;
  ctx.setLineDash([]);
  drawSeries(ctx, trend.points, 'current', x, y);
}

export function OnlineTrendChart({
  trend,
  compare,
}: {
  trend: AdminOnlineTrend;
  compare: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedMinute, setSelectedMinute] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [requestedPage, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(trend.points.length / 30));
  const page = Math.min(requestedPage, pages);
  const selected = hover ?? selectedMinute;
  const selectedAt =
    selected === null
      ? trend.to
      : Math.max(trend.from, Math.min(trend.to, selected));
  const point = trend.points.find((sample) => sample.at === selectedAt);

  function minuteAt(clientX: number) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    const { left, right } = plotBounds(ctx, trend, compare);
    const fraction = Math.min(
      1,
      Math.max(
        0,
        (clientX - canvas.getBoundingClientRect().left - left) / (right - left),
      ),
    );
    return (
      trend.from +
      Math.round((fraction * (trend.to - trend.from)) / MINUTE_MS) * MINUTE_MS
    );
  }
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const paint = () => paintChart(canvas, trend, compare, selectedAt);
    const size = new ResizeObserver(paint);
    size.observe(canvas);
    const theme = new MutationObserver(paint);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    paint();
    return () => {
      size.disconnect();
      theme.disconnect();
    };
  }, [compare, selectedAt, trend]);

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        className="block h-56 w-full cursor-crosshair touch-pan-y"
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') setHover(minuteAt(e.clientX));
          else setSelectedMinute(minuteAt(e.clientX));
        }}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(e) => setSelectedMinute(minuteAt(e.clientX))}
        role="img"
        aria-label="按分钟统计的在线角色趋势，缺失采样显示为空档"
      />
      <div className="border-ink/10 flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-3 text-sm">
        <div className="text-ink-secondary flex min-w-52 items-center gap-2">
          <span>查看分钟</span>
          <ValueSlider
            label="查看分钟"
            className="min-w-24 flex-1"
            min={trend.from}
            max={trend.to}
            step={MINUTE_MS}
            value={selectedAt}
            formatValue={(value) => fullTime.format(value)}
            onValueChange={setSelectedMinute}
          />
        </div>
        <span className="text-ink-secondary font-mono text-xs">
          {fullTime.format(selectedAt)}
        </span>
        <span>
          当前{' '}
          <span className="font-mono font-semibold">
            {point?.current ?? '—'}
          </span>
        </span>
        {compare ? (
          <span>
            昨天同期{' '}
            <span className="font-mono font-semibold">
              {point?.yesterday ?? '—'}
            </span>
          </span>
        ) : null}
      </div>
      <Disclosure>
        <DisclosureSummary>分钟采样明细</DisclosureSummary>
        <div className="mt-3 space-y-3">
          <AdminList
            label="分钟采样"
            page={page}
            pages={pages}
            total={trend.points.length}
            onPageChange={setPage}
            loading={false}

            headings={
              <>
                <th>北京时间</th>
                <th>当前区间</th>
                {compare && <th>昨天同期</th>}
              </>
            }
          >
            {trend.points
              .slice(
                Math.max(0, trend.points.length - page * 30),
                trend.points.length - (page - 1) * 30,
              )
              .reverse()
              .map((p) => (
                <tr key={p.at} className="font-mono max-md:grid-cols-2">
                  <td className="max-md:col-span-full">
                    {fullTime.format(p.at)}
                  </td>
                  <td>
                    <span className="md:hidden">当前 </span>
                    {p.current ?? '—'}
                  </td>
                  {compare && (
                    <td>
                      <span className="md:hidden">昨天 </span>
                      {p.yesterday ?? '—'}
                    </td>
                  )}
                </tr>
              ))}
          </AdminList>
        </div>
      </Disclosure>
    </div>
  );
}
