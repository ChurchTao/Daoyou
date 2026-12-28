import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { OptionStrip } from '@app/components/design-system/tabs';
import { AdminList } from '../_components/AdminList';
import { AdminMetric, AdminMetrics } from '../_components/AdminMetrics';
import styles from '../_components/trend.module.css';

import type {
  AdminOnlineCharactersPage,
  AdminOnlineTrend,
  AdminOnlineTrendRange,
  AdminOnlineUsersSnapshot,
} from '@daoyou/contracts/admin/online-users';
import { useState, type FormEvent } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';
import { useMonitoringQuery } from '../_components/useMonitoringQuery';
import { MINUTE_MS, OnlineTrendChart } from './OnlineTrendChart';

const ENDPOINT = '/api/admin/online-users';
const CURRENT_REFRESH_MS = 30_000;
const DISPLAY_TIME = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const RANGE_OPTIONS: { value: AdminOnlineTrendRange; label: string }[] = [
  { value: '1h', label: '近 1 小时' },
  { value: '24h', label: '近 24 小时' },
];

function formatTime(at: string | number) {
  return DISPLAY_TIME.format(typeof at === 'string' ? new Date(at) : at);
}

function OnlineCharacters({
  refresh,
  retry,
}: {
  refresh: number;
  retry: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set('search', search);
  const result = useMonitoringQuery<AdminOnlineCharactersPage>(
    `${ENDPOINT}/characters?${params}`,
    refresh,
    CURRENT_REFRESH_MS,
  );
  const snapshot = result?.data;
  function reset() {
    setDraft('');
    setSearch('');
    setPage(1);
  }
  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(draft.trim());
    setPage(1);
  }

  return (
    <section
      aria-label="在线角色"
      className="border-ink/15 space-y-4 border-t pt-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="text-lg font-semibold">在线角色</h3>
        <form
          onSubmit={applySearch}
          className="flex w-full items-center gap-2 sm:w-auto"
        >
          <div className="min-w-0 flex-1 sm:w-52">
            <InputField
              value={draft}
              onValueChange={setDraft}
              type="search"
              aria-label="搜索道号"
              placeholder="输入道号"
              maxLength={100}
            />
          </div>
          <Button type="submit">搜索</Button>
          <Button
            variant="secondary"
            disabled={!draft && !search && page === 1}
            onClick={reset}
          >
            重置
          </Button>
        </form>
      </div>
      {result?.error && snapshot && (
        <Notice tone="warning">
          角色明细刷新失败，当前显示 {formatTime(snapshot.generatedAt)} 的记录。
        </Notice>
      )}
      {snapshot?.source === 'memory' && (
        <Notice tone="warning">明细仅覆盖当前 API 实例。</Notice>
      )}
      <AdminList
        label="在线角色"
        page={page}
        onPageChange={setPage}
        loading={!result}
        hasMore={!!snapshot?.hasNext}
        error={snapshot ? undefined : result?.error}
        retry={retry}
        reset={search || page > 1 ? reset : undefined}
        headings={
          <>
            <th>道号</th>
            <th>境界</th>
            <th>宗门</th>
          </>
        }
      >
        {snapshot?.items.map((character) => (
          <tr key={character.id} className="wrap-anywhere max-md:grid-cols-2">
            <td className="font-semibold max-md:col-span-full">
              {character.name}
            </td>
            <td>
              {character.realm} · {character.realmStage}
            </td>
            <td className="max-md:text-right">
              {character.sectName ?? '未入宗门'}
            </td>
          </tr>
        ))}
      </AdminList>
    </section>
  );
}

export default function AdminOnlineUsersPage() {
  const [range, setRange] = useState<AdminOnlineTrendRange>('1h');
  const [compare, setCompare] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const summary = useMonitoringQuery<AdminOnlineUsersSnapshot>(
    ENDPOINT,
    refresh,
    CURRENT_REFRESH_MS,
  );
  const trend = useMonitoringQuery<AdminOnlineTrend>(
    `${ENDPOINT}/trend?range=${range}`,
    refresh,
    MINUTE_MS,
  );
  const snapshot = summary?.data;
  const global = snapshot?.source === 'redis';
  const sampledAt = snapshot
    ? Math.floor(Date.parse(snapshot.generatedAt) / MINUTE_MS) * MINUTE_MS
    : 0;
  const earlier = trend?.data?.points.find(
    (point) => point.at === sampledAt - 15 * MINUTE_MS,
  )?.current;
  const delta =
    snapshot && global && earlier != null
      ? snapshot.currentOnline - earlier
      : null;
  const hasCurrent = trend?.data?.points.some(
    (point) => point.current !== null,
  );
  const hasYesterday = trend?.data?.points.some(
    (point) => point.yesterday !== null,
  );
  const showTrend = hasCurrent || (compare && hasYesterday);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="在线监测"
        description="按有效游戏连接统计，同一角色打开多个页面只计一人。"
        actions={
          <Button
            variant="secondary"
            onClick={() => setRefresh((current) => current + 1)}
          >
            刷新
          </Button>
        }
      />
      <section aria-label="在线摘要" className="space-y-3">
        {summary?.error ? (
          <ContentState kind="error">
            在线摘要刷新失败。
            {snapshot
              ? ` 上次成功读取 ${formatTime(snapshot.generatedAt)}。`
              : ` ${summary.error}`}
          </ContentState>
        ) : !summary ? (
          <p role="status" className="text-ink-secondary text-sm">
            正在读取在线人数……
          </p>
        ) : null}
        {snapshot?.source === 'memory' ? (
          <Notice tone="warning">
            全服数据暂不可用，当前在线仅覆盖本 API 实例。
          </Notice>
        ) : null}
        <AdminMetrics label="在线人数" className="grid-cols-2 sm:grid-cols-4">
          <AdminMetric label="当前在线">
            <span className="font-mono">{snapshot?.currentOnline ?? '—'}</span>
          </AdminMetric>
          <AdminMetric label="较 15 分钟前">
            <span className="font-mono">
              {delta === null ? '—' : delta > 0 ? `+${delta}` : delta}
            </span>
          </AdminMetric>
          <AdminMetric label="今日峰值">
            <span className="font-mono">
              {global ? snapshot.todayPeakOnline : '—'}
            </span>
          </AdminMetric>
          <AdminMetric label="历史峰值">
            <span className="font-mono">
              {global ? snapshot.allTimePeakOnline : '—'}
            </span>
          </AdminMetric>
        </AdminMetrics>
        {snapshot ? (
          <div className="text-ink-secondary flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs">
            <span>
              {global ? '全服' : '当前实例'} · 更新于{' '}
              <time className="font-mono" dateTime={snapshot.generatedAt}>
                {formatTime(snapshot.generatedAt)}
              </time>
            </span>
            <span>在线人数和角色每 30 秒刷新</span>
          </div>
        ) : null}
      </section>
      <section aria-label="在线趋势" className={`${styles.plot} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold">在线趋势</h3>
          <OptionStrip
            label="趋势时间范围"
            value={range}
            options={RANGE_OPTIONS}
            onValueChange={setRange}
          />
        </div>
        <div className="text-ink-secondary flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-0.5 w-5 bg-(--series-primary)"
              />
              当前区间
            </span>
            <label className="flex items-center gap-1.5">
              <Checkbox
                className="accent-teal"
                checked={compare}
                onCheckedChange={(checked) => setCompare(checked)}
              />
              <span
                aria-hidden="true"
                className="w-5 border-t-2 border-dashed border-(--series-secondary)"
              />
              昨天同期
            </label>
          </div>
          <span>每分钟采样 · 北京时间</span>
        </div>
        {trend?.error ? (
          <ContentState kind="error">
            {trend.error}
            {trend.data
              ? `，图中为 ${formatTime(trend.data.to)} 前的采样。`
              : '。'}
          </ContentState>
        ) : null}
        {!trend ? (
          <p role="status" className="text-ink-secondary py-8 text-sm">
            正在读取在线趋势……
          </p>
        ) : null}
        {trend?.data ? (
          showTrend ? (
            <>
              <OnlineTrendChart
                key={range}
                trend={trend.data}
                compare={compare}
              />
              {compare && !hasYesterday ? (
                <p className="text-ink-secondary text-xs">昨天同期暂无采样。</p>
              ) : null}
            </>
          ) : (
            <p className="text-ink-secondary py-8 text-sm">
              所选时段暂无在线采样。
            </p>
          )
        ) : null}
      </section>
      <OnlineCharacters
        refresh={refresh}
        retry={() => setRefresh((v) => v + 1)}
      />
    </div>
  );
}
