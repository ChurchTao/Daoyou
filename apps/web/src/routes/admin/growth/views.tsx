import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { HorizontalScroll } from '@app/components/design-system/scroll-area';
import { OptionStrip } from '@app/components/design-system/tabs';
import {
  offsets,
  type GrowthRatio,
  type GrowthSnapshot,
} from '@daoyou/contracts/admin/growth';
import { useState, type ReactNode } from 'react';
import { AdminMetric, AdminMetrics } from '../_components/AdminMetrics';
import styles from '../_components/trend.module.css';

export type Snapshot = GrowthSnapshot;
type Props = { data: Snapshot };
const fmt = (n?: number | null) => n?.toLocaleString('zh-CN') ?? '—';
const pct = (hits: number, base: number) =>
  base ? `${((100 * hits) / base).toFixed(1)}%` : '—';
const hint = 'text-ink-secondary text-sm leading-6';
function Ratio({ value }: { value: GrowthRatio | null }) {
  return value ? (
    <span className="inline-flex flex-col gap-0.5 font-mono">
      <strong>{pct(value.hits, value.base)}</strong>
      <small className="text-ink-secondary text-xs">
        {fmt(value.hits)} / {fmt(value.base)}
      </small>
    </span>
  ) : (
    '—'
  );
}
function Table({
  title,
  head,
  rows,
}: {
  title: string;
  head: string[];
  rows: ReactNode[][];
}) {
  return (
    <HorizontalScroll
      indicator="scrollbar"
      ariaLabel={title}
      className="border-ink/15 rounded-lg border"
    >
      <table className="w-full text-right text-sm whitespace-nowrap [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-3">
        <caption className="sr-only">{title}</caption>
        <thead className="bg-paper-2 text-ink-secondary">
          <tr>
            {head.map((h) => (
              <th
                scope="col"
                className="first:bg-paper-2 font-medium first:sticky first:left-0 first:text-left"
                key={h}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells]) => (
            <tr
              key={String(label)}
              className="border-ink/10 hover:bg-ink/5 border-b"
            >
              <th
                scope="row"
                className="bg-paper sticky left-0 text-left font-medium"
              >
                {label}
              </th>
              {cells.map((c, i) => (
                <td key={head[i + 1]} className="font-mono">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </HorizontalScroll>
  );
}
function Stats({
  label,
  items,
}: {
  label: string;
  items: [string, ReactNode][];
}) {
  return (
    <AdminMetrics label={label} className="grid-cols-2 sm:grid-cols-4">
      {items.map(([name, value]) => (
        <AdminMetric label={name} key={name}>
          <div className="font-mono">{value}</div>
        </AdminMetric>
      ))}
    </AdminMetrics>
  );
}
const metrics = [
  { value: 'active', label: '有效活跃' },
  { value: 'registered', label: '注册' },
  { value: 'created', label: '创角' },
  { value: 'activated', label: '激活' },
  { value: 'returned', label: '回流' },
  { value: 'deleted', label: '注销' },
] as const;
function Trend({ data }: { data: Snapshot }) {
  const [metric, setMetric] =
    useState<(typeof metrics)[number]['value']>('active');
  const [hover, setHover] = useState<number | null>(null);
  const points = data.daily;
  const max = Math.max(1, ...points.map((d) => d.values?.[metric] ?? 0));
  const current =
    points[hover ?? points.length - 1] ?? points[points.length - 1];
  return (
    <section className={`${styles.plot} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">每日趋势</h3>
        <OptionStrip
          value={metric}
          onValueChange={setMetric}
          options={metrics}
          label="趋势指标"
        />
      </div>
      <div className="flex justify-between text-xs">
        <span className="text-ink-secondary">账号数</span>
        <span className="font-mono">
          {current.day} · {fmt(current.values?.[metric])}
        </span>
      </div>
      <div className="flex gap-2">
        <div className="text-ink-secondary flex h-48 flex-col justify-between text-right font-mono text-xs">
          <span>{fmt(max)}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            aria-hidden
            className="border-ink/15 relative flex h-48 touch-pan-y items-end border-y"
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              setHover(
                Math.min(
                  points.length - 1,
                  Math.max(
                    0,
                    Math.floor(
                      ((e.clientX - box.left) / box.width) * points.length,
                    ),
                  ),
                ),
              );
            }}
          >
            <div className="border-ink/15 absolute inset-x-0 top-1/2 border-t border-dashed" />
            {points.map(({ day, values }, i) => (
              <div
                key={day}
                onPointerDown={() => setHover(i)}
                className={`relative flex h-full min-w-0 flex-1 items-end justify-center ${current.day === day ? 'bg-ink/10' : ''}`}
              >
                {values ? (
                  <div
                    className="w-[calc(100%-2px)] max-w-8 rounded-t bg-(--series-primary)"
                    style={{ height: `${(100 * values[metric]) / max}%` }}
                  />
                ) : (
                  <span className="text-ink-secondary absolute bottom-0 text-xs">
                    ·
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="text-ink-secondary mt-1 flex justify-between font-mono text-xs">
            {[
              points[0],
              points[Math.floor(points.length / 2)],
              points[points.length - 1],
            ].map((p) => (
              <span key={p.day}>{p.day.slice(5)}</span>
            ))}
          </div>
        </div>
      </div>
      <Disclosure>
        <DisclosureSummary>每日数据明细</DisclosureSummary>
        <Table
          title="每日数据明细"
          head={['日期', ...metrics.map((m) => m.label)]}
          rows={[...points]
            .reverse()
            .map((p) => [
              p.day,
              ...metrics.map((m) => fmt(p.values?.[m.value])),
            ])}
        />
      </Disclosure>
    </section>
  );
}
export function Overview({ data }: Props) {
  const today = data.daily.at(-1)?.values;
  const [week, previous] = data.featuredWeeks;
  const retained = week.activated.values[2];
  const prior = previous.activated.values[2];
  const delta = retained != null && prior != null ? retained - prior : null;
  return (
    <div className="space-y-6">
      <Stats
        label="活跃与新增"
        items={[
          ['今日有效活跃', fmt(today?.active)],
          ['7 日活跃', fmt(data.wau)],
          ['30 日活跃', fmt(data.mau)],
          ['当前在线角色', fmt(data.online)],
          ['今日注册', fmt(today?.registered)],
          ['今日激活', fmt(today?.activated)],
          ['今日回流', fmt(today?.returned)],
          ['今日注销', fmt(today?.deleted)],
        ]}
      />
      <Trend key={data.from} data={data} />
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">最近完整激活周 · 第 7 天回玩账号</h3>
          <p className={hint}>
            {retained != null
              ? `${week.start} 至 ${week.end} 激活 · ${fmt(week.activated.base)} 个账号`
              : '该周暂无完整的激活及 D7 记录'}
          </p>
        </div>
        <strong className="font-mono text-3xl tracking-tight">
          {fmt(retained)}
          {delta != null && (
            <span className="text-ink-secondary ml-3 text-sm font-normal">
              较前一周 {delta > 0 ? '+' : ''}
              {delta}
            </span>
          )}
        </strong>
      </section>
      <h3 className="text-lg font-semibold">区间转化与留存</h3>
      <Stats
        label="区间转化与留存"
        items={[
          ['注册 24h 激活', <Ratio value={data.conversions[1]} />],
          ['激活 D1', <Ratio value={data.retention.activated[0]} />],
          ['激活 D7', <Ratio value={data.retention.activated[2]} />],
          ['激活 D30', <Ratio value={data.retention.activated[4]} />],
        ]}
      />
      <p className={hint}>
        回流指连续至少 7 天未活跃后再次参与。转化与留存下方为达成数 /
        已完成观察的起点人数。
      </p>
    </div>
  );
}
export function Retention({ data }: Props) {
  const [origin, setOrigin] = useState<'registered' | 'activated'>('activated');
  const [group, setGroup] = useState<'day' | 'week'>(
    data.weekly.length ? 'week' : 'day',
  );
  const cohorts = (group === 'week' ? data.weekly : data.byDay).filter(
    (w) => w[origin].base,
  );
  const total = data.distribution.reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-2">
        <OptionStrip
          label="起点"
          options={[
            { label: '激活留存', value: 'activated' },
            { label: '注册留存', value: 'registered' },
          ]}
          value={origin}
          onValueChange={setOrigin}
        />
        <OptionStrip
          label="分组"
          options={[
            { label: '按周', value: 'week' },
            { label: '按日', value: 'day' },
          ]}
          value={group}
          onValueChange={setGroup}
        />
      </div>
      <Table
        title="区间加权留存"
        head={['起点', ...offsets.map((n) => `D${n}`)]}
        rows={[
          [
            '区间加权',
            ...data.retention[origin].map((v, i) => (
              <Ratio key={i} value={v} />
            )),
          ],
        ]}
      />
      <p className={hint}>
        D7 表示起点后第 7
        个自然日有有效操作。加权值只汇总已完整观察的单日队列，周表只展示区间内完整的周一至周日，整周观察结束后再显示留存。
      </p>
      {cohorts.length ? (
        <Table
          title="留存队列"
          head={[
            group === 'day' ? '起点日期' : '起点周',
            '账号数',
            ...offsets.map((n) => `D${n}`),
          ]}
          rows={cohorts.map((w) => [
            group === 'day' ? w.start : `${w.start} 至 ${w.end.slice(5)}`,
            fmt(w[origin].base),
            ...w[origin].values.map((hits, i) => (
              <Ratio
                key={i}
                value={hits == null ? null : { hits, base: w[origin].base }}
              />
            )),
          ])}
        />
      ) : (
        <p className={hint}>
          {group === 'week'
            ? '没有完整周的起点样本，可切换按日查看。'
            : '暂无起点样本。'}
        </p>
      )}
      <h3 className="pt-3 font-semibold">激活首周活跃天数</h3>
      <p className={hint}>
        固定从激活当天算起，统计到第 6 天结束。
        {total ? `共 ${fmt(total)} 个账号。` : '暂无完整首周样本。'}
      </p>
      {total > 0 && (
        <Table
          title="首周活跃天数"
          head={['天数', ...data.distribution.map((_, i) => `${i + 1} 天`)]}
          rows={[
            ['账号数', ...data.distribution.map(fmt)],
            ['占比', ...data.distribution.map((n) => pct(n, total))],
          ]}
        />
      )}
    </div>
  );
}
const names: Record<string, string> = {
  registered: '注册',
  character_created: '创角',
  first_story_passage: '完成开篇演出',
  first_battle_started: '进入石滩战',
  activated: '完成石滩战 · 激活',
  first_beast: '获得灵兽',
  first_sect_joined: '正式入宗',
  first_residence: '入住洞府',
  first_sect_method: '研习主心法',
  first_dungeon_completed: '完成秘境',
  foundation_reached: '突破筑基',
  golden_core_reached: '突破金丹',
};
function duration(s?: number) {
  if (s == null) return '—';
  if (s < 60) return `${Math.round(s)} 秒`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟`;
  if (s < 86400) return `${(s / 3600).toFixed(1)} 小时`;
  return `${(s / 86400).toFixed(1)} 天`;
}
export function Journey({ data }: Props) {
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">限时转化</h3>
      <Table
        title="限时转化"
        head={['起点 → 目标', '时限', '起点账号', '达成账号', '转化率']}
        rows={[
          '注册 → 创角',
          '注册 → 激活',
          '创角 → 激活',
          '激活 → 入宗',
          '激活 → 入住洞府',
        ].map((label, i) => {
          const r = data.conversions[i];
          return [
            label,
            i === 4 ? '7 天' : '24 小时',
            fmt(r?.base),
            fmt(r?.hits),
            r ? pct(r.hits, r.base) : '—',
          ];
        })}
      />
      <h3 className="pt-3 font-semibold">首次达成与耗时</h3>
      <p className={hint}>
        按区间内首次达成日期计数，各行可能来自不同批次。耗时从注册起算，包含离线时间，仅使用仍有明细的账号。P90
        表示 90% 的样本在此时间内达成。
      </p>
      <Table
        title="成长里程碑"
        head={['节点', '首次达成', '耗时样本', '中位数', 'P90']}
        rows={data.milestones.map((m) => {
          const t =
            m.metric === 'registered'
              ? undefined
              : data.timings.find((r) => r.milestone === m.metric);
          return [
            names[m.metric],
            fmt(m.total),
            fmt(t?.samples),
            duration(t?.median),
            duration(t?.p90),
          ];
        })}
      />
    </div>
  );
}
const sources: Record<string, string> = {
  direct: '直接访问',
  unknown: '来源缺失',
  other: '其他',
  github: 'GitHub',
  google: 'Google',
  baidu: '百度',
  bing: 'Bing',
  forum: '论坛',
  bilibili: '哔哩哔哩',
  qq: 'QQ',
  share: '玩家分享',
  xiaohongshu: '小红书',
  linuxdo: 'Linux.do',
  v2ex: 'V2EX',
};
const shareLabels = {
  cultivator_portrait_v1: '修士名帖',
  beast_aptitude_v1: '灵兽图鉴',
  generic: '通用首页码',
  other: '未分类分享',
};
export function Channels({ data }: Props) {
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">玩家分享 · 按模板</h3>
      <Table
        title="分享模板"
        head={['模板', '首次发布', '注册', '激活', '24h 激活率', '激活 D7']}
        rows={data.shares.map((s) => [
          shareLabels[s.template],
          s.template === 'generic' || s.template === 'other'
            ? '—'
            : fmt(s.published),
          fmt(s.registered),
          fmt(s.activated),
          s.activation ? (
            <Ratio value={s.activation} />
          ) : s.registered ? (
            '待观察'
          ) : (
            '—'
          ),
          s.d7 ? <Ratio value={s.d7} /> : s.activated ? '待观察' : '—',
        ])}
      />
      <p className={hint}>
        首次发布只计新快照。导出、复制和访问次数另见
        Umami，无法确认实际转发。注册与激活按首次来源及各自发生日统计，注销后移除明细，可能少于下方匿名总量。比率仅纳入观察完整的账号。
      </p>
      <h3 className="font-semibold">首次来源 · 按新增激活数排序</h3>
      <p className={hint}>
        注册、创角、激活按各自发生日计数。24
        小时激活率以注册为起点，留存以激活为起点，分母只含观察期完整的账号。
      </p>
      {data.channels.length ? (
        <Table
          title="渠道质量"
          head={[
            '来源',
            '注册',
            '创角',
            '激活',
            '24h 激活率',
            '激活 D1',
            '激活 D7',
            '激活 D30',
          ]}
          rows={data.channels.map((c) => [
            sources[c.channel] ?? c.channel,
            fmt(c.registered),
            fmt(c.created),
            fmt(c.activated),
            <Ratio value={c.activation} />,
            ...[0, 2, 4].map((i) => <Ratio key={i} value={c.retention[i]} />),
          ])}
        />
      ) : (
        <p>暂无新增注册、创角或激活记录。</p>
      )}
      <p className={hint}>
        来源缺失表示未保存归因记录。直接访问也包含无法识别的外部来源。小样本渠道请同时查看达成人数和分母。
      </p>
    </div>
  );
}
