import { Notice } from '@app/components/design-system/notice';
import { Disclosure, DisclosureSummary } from '@app/components/design-system/disclosure';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Input } from '@app/components/design-system/input';
import { Button } from '@app/components/design-system/button';

import type {
  AdminCaptchaCounts,
  AdminCaptchaEvent,
  AdminCaptchaEventsPage,
  AdminCaptchaOverview,
} from '@daoyou/contracts/admin/captcha';
import { useState, type FormEvent } from 'react';
import {
  useLoaderData,
  useNavigation,
  useRevalidator,
  useSearchParams,
  type LoaderFunctionArgs,
} from 'react-router';
import { AdminPageHeader } from '../_components/AdminPage';
import { CaptchaEventDialog } from './CaptchaEventDialog';
import { CaptchaSceneTable } from './CaptchaSceneTable';
import {
  CAPTCHA_ENDPOINT,
  captchaDuration,
  captchaFilterKeys,
  loadCaptchaData,
  captchaNumbers as numbers,
  outcomeLabels,
  rejectionLabels,
  stageLabels,
  captchaTime as time,
} from './captchaView';

const summaryMetrics = [
  { key: 'issued', label: '签发挑战', style: 'text-ink' },
  { key: 'passed', label: '验签通过', style: 'text-teal' },
  { key: 'rejected', label: '验签拒绝', style: 'text-crimson' },
  { key: 'unavailable', label: '服务异常', style: 'text-crimson' },
] satisfies { key: keyof AdminCaptchaCounts; label: string; style: string }[];
export async function loader({ request }: LoaderFunctionArgs) {
  const { searchParams } = new URL(request.url);
  const filters = new URLSearchParams();
  for (const key of [...captchaFilterKeys, 'before', 'after']) {
    const value = searchParams.get(key);
    if (value !== null) filters.set(key, value);
  }
  const [overview, events] = await Promise.all([
    loadCaptchaData<AdminCaptchaOverview>(CAPTCHA_ENDPOINT, request.signal),
    loadCaptchaData<AdminCaptchaEventsPage>(
      `${CAPTCHA_ENDPOINT}/events?${filters}`,
      request.signal,
    ),
  ]);
  return { overview, events };
}

function CaptchaSummary({ overview }: { overview: AdminCaptchaOverview }) {
  const available = overview.scenes.every((scene) => scene.counts !== null);
  return (
    <section aria-labelledby="captcha-summary" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="captcha-summary" className="font-heading text-xl">
          近 7 天概况
        </h3>
        <p className="text-ink-secondary text-sm">
          <span className="font-mono">
            {overview.fromDate} — {overview.toDate}
          </span>
          <span className="ml-2">北京时间</span>
        </p>
      </div>
      <dl className="border-ink/15 divide-ink/10 bg-paper-2 grid grid-cols-2 gap-px border sm:grid-cols-4">
        {summaryMetrics.map(({ key, label, style }) => (
          <div key={key} className="min-w-0 px-3 py-3 sm:px-5">
            <dt className="text-ink-secondary text-sm">{label}</dt>
            <dd
              className={`mt-1 font-mono text-xl font-semibold tracking-tight sm:text-3xl ${style}`}
            >
              {available
                ? numbers.format(
                    overview.scenes.reduce(
                      (total, scene) => total + (scene.counts?.[key] ?? 0),
                      0,
                    ),
                  )
                : '—'}
            </dd>
          </div>
        ))}
      </dl>
      {!available && (
        <Notice tone="warning">验证统计暂不可用，请刷新重试。</Notice>
      )}
      <Disclosure className="border-ink/15 border-b pb-2">
        <DisclosureSummary className="text-ink-secondary hover:text-ink min-h-11 cursor-pointer py-3 text-sm">
          各场景统计与生效参数
        </DisclosureSummary>
        <CaptchaSceneTable scenes={overview.scenes} />
      </Disclosure>
    </section>
  );
}

const filterControlClass =
  'bg-paper border-ink/20 w-full min-w-0 rounded-sm border px-2 py-2';

function FilterSelect({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string | null;
  options: [string, string][];
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      {label}
      <SelectField
        name={name}
        defaultValue={value ?? ''}
        className={filterControlClass}
      >
        <SelectOption value="">全部</SelectOption>
        {options.map(([value, label]) => (
          <SelectOption key={value} value={value}>
            {label}
          </SelectOption>
        ))}
      </SelectField>
    </label>
  );
}

function EventRow({
  event,
  onOpen,
}: {
  event: AdminCaptchaEvent;
  onOpen: () => void;
}) {
  const date = new Date(event.occurredAt);
  const timestamp = time.format(date);
  return (
    <tr className="border-ink/10 border-t align-top">
      <td className="text-ink-secondary hidden px-3 py-2.5 font-mono whitespace-nowrap md:table-cell">
        <time dateTime={date.toISOString()}>{timestamp}</time>
      </td>
      <th
        scope="row"
        className="px-3 py-2.5 font-medium [overflow-wrap:anywhere]"
      >
        {event.scene}
        <time
          dateTime={date.toISOString()}
          className="text-ink-secondary mt-1 block font-mono text-xs md:hidden"
        >
          {timestamp}
        </time>
      </th>
      <td className="px-3 py-2.5">
        <span
          className={
            event.outcome === 'passed'
              ? 'text-teal font-semibold'
              : event.outcome === 'issued'
                ? 'text-ink-secondary'
                : 'text-crimson font-semibold'
          }
        >
          {outcomeLabels[event.outcome]}
        </span>
        <span className="text-ink-secondary ml-2 text-xs">
          {stageLabels[event.stage]}
        </span>
        {event.reason && (
          <span className="text-ink-secondary block">
            {rejectionLabels[event.reason]}
          </span>
        )}
        {event.flagged && (
          <span className="text-ink-secondary block">有风险信号</span>
        )}
      </td>
      <td className="text-ink-secondary hidden px-3 py-2.5 md:table-cell">
        <div>
          {[event.browser, event.os].filter(Boolean).join(' · ') || '—'}
        </div>
        <div className="font-mono">{event.ipNetwork ?? '—'}</div>
      </td>
      <td className="text-ink-secondary hidden px-3 py-2.5 font-mono lg:table-cell">
        {captchaDuration(event.serverMs)}
      </td>
      <td className="px-1 py-1 sm:px-3">
        <Button className="min-h-11" onClick={onOpen}>
          详情
        </Button>
      </td>
    </tr>
  );
}

export default function AdminCaptchaPage() {
  const { overview, events } = useLoaderData<typeof loader>();
  const refresh = useRevalidator();
  const navigation = useNavigation();
  const [search, setSearch] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const filters = new URLSearchParams(search);
  filters.delete('before');
  filters.delete('after');

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const key of captchaFilterKeys) {
      const value = submitted.get(key);
      if (typeof value === 'string' && value) params.set(key, value);
    }
    setSearch(params);
  }
  const paging = navigation.state === 'loading';
  const refreshing = refresh.state === 'loading';
  const busy = paging || refreshing;
  const atLatest = !search.has('before') && !search.has('after');

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="人机验证"
        description={
          overview
            ? overview.enabled
              ? 'Cap 已启用'
              : 'Cap 已关闭'
            : undefined
        }
        actions={
          <Button
            disabled={paging}
            loading={refreshing}
            loadingLabel="正在刷新…"
            onClick={() => void refresh.revalidate()}
          >
            刷新
          </Button>
        }
      />
      {overview ? (
        <CaptchaSummary overview={overview} />
      ) : (
        <Notice tone="warning">无法读取验证概况，请刷新重试。</Notice>
      )}

      <section
        aria-labelledby="captcha-events"
        aria-busy={busy}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h3 id="captcha-events" className="font-heading text-xl">
            最近验证明细
          </h3>
          {!atLatest && (
            <Button
              className="min-h-11"
              variant="secondary"
              disabled={busy}
              onClick={() => setSearch(filters)}
            >
              回到最新
            </Button>
          )}
        </div>
        <form
          key={filters.toString()}
          onSubmit={applyFilters}
          className="border-ink/15 grid grid-cols-2 gap-3 border p-3 sm:grid-cols-3"
        >
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            起始日期
            <Input
              name="from"
              type="date"
              defaultValue={filters.get('from') ?? ''}
              className={filterControlClass}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            截止日期
            <Input
              name="to"
              type="date"
              defaultValue={filters.get('to') ?? ''}
              className={filterControlClass}
            />
          </label>
          <FilterSelect
            name="scene"
            label="场景"
            value={filters.get('scene')}
            options={
              overview?.scenes.map((scene) => [scene.id, scene.label]) ?? []
            }
          />
          <FilterSelect
            name="stage"
            label="阶段"
            value={filters.get('stage')}
            options={Object.entries(stageLabels)}
          />
          <FilterSelect
            name="outcome"
            label="结果"
            value={filters.get('outcome')}
            options={Object.entries(outcomeLabels)}
          />
          <FilterSelect
            name="reason"
            label="拒绝原因"
            value={filters.get('reason')}
            options={Object.entries(rejectionLabels)}
          />
          <div className="col-span-2 flex gap-3 sm:col-span-3">
            <Button type="submit" disabled={busy}>
              筛选
            </Button>
            {filters.size > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setSearch({})}
              >
                清除筛选
              </Button>
            )}
          </div>
        </form>
        {events ? (
          <>
            <p className="text-ink-secondary text-sm">
              {events.fromDate} 至 {events.toDate}（北京时间） · 明细保留近{' '}
              {events.retentionDays} 天
            </p>
            {events.items.length > 0 ? (
              <div className="border-ink/15 border">
                <table
                  aria-labelledby="captcha-events"
                  className="w-full text-left text-sm"
                >
                  <thead className="bg-ink/5 text-ink-secondary">
                    <tr>
                      <th
                        scope="col"
                        className="hidden px-3 py-2 font-medium md:table-cell"
                      >
                        时间
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        场景
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        阶段与结果
                      </th>
                      <th
                        scope="col"
                        className="hidden px-3 py-2 font-medium md:table-cell"
                      >
                        环境
                      </th>
                      <th
                        scope="col"
                        className="hidden px-3 py-2 font-medium lg:table-cell"
                      >
                        服务端耗时
                      </th>
                      <th scope="col" className="px-1 py-2 font-medium sm:px-3">
                        <span className="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.items.map((event) => (
                      <EventRow
                        key={event.id}
                        event={event}
                        onOpen={() => setSelectedId(event.id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="border-ink/15 text-ink-secondary border px-4 py-6 text-sm">
                {atLatest
                  ? '这个时间范围内没有匹配的验证记录。'
                  : '这一页已无记录，可回到最新查看。'}
              </p>
            )}
            {(events.newerCursor || events.olderCursor) && (
              <nav
                aria-label="验证明细分页"
                className="border-ink/10 flex items-center justify-end gap-3 border-t pt-1"
              >
                <Button
                  className="min-h-11"
                  variant="secondary"
                  disabled={busy || !events.newerCursor}
                  onClick={() =>
                    events.newerCursor &&
                    setSearch(
                      new URLSearchParams([
                        ...filters,
                        ['after', events.newerCursor],
                      ]),
                    )
                  }
                >
                  上一页
                </Button>
                <Button
                  className="min-h-11"
                  variant="secondary"
                  disabled={busy || !events.olderCursor}
                  onClick={() =>
                    events.olderCursor &&
                    setSearch(
                      new URLSearchParams([
                        ...filters,
                        ['before', events.olderCursor],
                      ]),
                    )
                  }
                >
                  下一页
                </Button>
              </nav>
            )}
          </>
        ) : (
          <Notice tone="warning">无法读取验证明细，请刷新重试。</Notice>
        )}
        <p role="status" className="sr-only">
          {busy
            ? '正在读取验证明细'
            : events
              ? `当前显示 ${events.items.length} 条验证事件`
              : ''}
        </p>
      </section>
      {selectedId && (
        <CaptchaEventDialog
          key={selectedId}
          id={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
