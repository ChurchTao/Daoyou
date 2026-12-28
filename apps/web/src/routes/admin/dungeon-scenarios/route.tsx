import { Badge, StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { Switch } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Notice } from '@app/components/design-system/notice';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { AdminList } from '../_components/AdminList';

import { apiFetch } from '@app/lib/api/fetch';
import type {
  AdminDungeonEnqueueResult,
  AdminDungeonGenerationView,
  AdminDungeonJob,
  AdminDungeonJobList,
  AdminDungeonScenarioDetail,
  AdminDungeonScenarioList,
  AdminDungeonSlotsView,
} from '@daoyou/contracts/admin/dungeon-scenarios';
import { useEffect, useState } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';

type Tab = 'slots' | 'library' | 'jobs';

const JOB_STATUS = {
  queued: '排队',
  running: '生成中',
  succeeded: '成功',
  failed: '失败',
} as const;

const JOB_REASON: Record<string, string> = {
  exhausted: '玩家玩完',
  low_stock: '库存偏低',
  cold_start: '冷启动',
  warmup: '预热',
  admin: '后台投递',
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, {
    cache: 'no-store',
    ...init,
    headers: init?.body
      ? { 'Content-Type': 'application/json', ...init.headers }
      : init?.headers,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? '请求失败');
  return payload.data as T;
}

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const enqueueMessage = (r: AdminDungeonEnqueueResult) =>
  r.skipped > 0
    ? `已投递 ${r.enqueued} 个任务，${r.skipped} 个因所在节点队列已满跳过（待生成 ${r.pendingTotal}）。`
    : `已投递 ${r.enqueued} 个任务（待生成 ${r.pendingTotal}）。`;

export default function DungeonScenariosRoute() {
  const [tab, setTab] = useState<Tab>('slots');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    description: string;
    action: () => Promise<string>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm: Confirm = (title, description, action) =>
    setConfirmation({ title, description, action });

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="云游剧本管理"
        description="解谜副本剧本库的库存、剧本与生成任务。停用后保留记录，后续选取会跳过该剧本。"
        actions={<Button onClick={() => setRefresh((n) => n + 1)}>刷新</Button>}
      />
      <GenerationControl refresh={refresh} confirm={confirm} />
      <Tabs.Root
        value={tab}
        onValueChange={(value) => {
          setTab(value as Tab);
          setMessage('');
          setError('');
        }}
      >
        <TabStrip
          label="秘境剧本"
          options={[
            { value: 'slots', label: '库存总览' },
            { value: 'library', label: '剧本库' },
            { value: 'jobs', label: '生成任务' },
          ]}
        />
        <Tabs.Panel value={tab} className="space-y-4 pt-4">
          {message ? <Notice tone="info">{message}</Notice> : null}

          {tab === 'slots' ? (
            <SlotsTab refresh={refresh} confirm={confirm} />
          ) : tab === 'library' ? (
            <LibraryTab refresh={refresh} onOpen={setDetailId} />
          ) : (
            <JobsTab refresh={refresh} confirm={confirm} />
          )}

          <ScenarioDetail
            id={detailId}
            refresh={refresh}
            onClose={() => setDetailId(null)}
            confirm={confirm}
          />
        </Tabs.Panel>
      </Tabs.Root>
      <AlertDialog.Root
        open={!!confirmation}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmation(null);
            setError('');
          }
        }}
      >
        <AlertDialog.Surface
          title={confirmation?.title ?? '确认操作'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                取消
              </AlertDialog.Close>
              <Button
                variant="primary"
                loading={busy}
                onClick={async () => {
                  if (!confirmation || busy) return;
                  setBusy(true);
                  try {
                    setError('');
                    setMessage('');
                    setMessage(await confirmation.action());
                    setRefresh((v) => v + 1);
                    setConfirmation(null);
                  } catch (cause) {
                    setError(
                      cause instanceof Error ? cause.message : '操作失败',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                确认
              </Button>
            </DialogActions>
          }
        >
          <p>{confirmation?.description}</p>
          {error && (
            <p role="alert" className="text-crimson mt-2 text-sm">
              {error}
            </p>
          )}
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </div>
  );
}

type Confirm = (
  title: string,
  description: string,
  action: () => Promise<string>,
) => void;
function useLoad<T>(path: string | null, refresh: number) {
  const [revision, reload] = useState(0);
  const key = path ? `${path}#${refresh}:${revision}` : null;
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!key || !path) return;
    const controller = new AbortController();
    const { signal } = controller;
    void request<T>(path, { signal })
      .then((data) => {
        if (!signal.aborted) setState({ key, data });
      })
      .catch((cause) => {
        if (!signal.aborted)
          setState({
            key,
            error: cause instanceof Error ? cause.message : '加载失败',
          });
      });
    return () => controller.abort();
  }, [key, path]);
  const current = state?.key === key ? state : undefined;
  return {
    data: current?.data,
    loading: !!key && !current,
    error: current?.error,
    retry: () => reload((v) => v + 1),
  };
}
function GenerationControl({
  refresh,
  confirm,
}: {
  refresh: number;
  confirm: Confirm;
}) {
  const { data, loading, error, retry } = useLoad<AdminDungeonGenerationView>(
    '/api/admin/dungeon-scenarios/generation-settings',
    refresh,
  );
  if (error)
    return (
      <ContentState kind="error" action={<Button onClick={retry}>重试</Button>}>
        {error}
      </ContentState>
    );
  const update = (enabled: boolean) =>
    confirm(
      enabled ? '开启剧本生成？' : '暂停剧本生成？',
      enabled
        ? data?.backgroundGeneration
          ? '将继续处理排队任务，可能产生模型费用。'
          : '本环境未开启后台生成，任务仍只排队。'
        : '暂停后保留排队任务，正在生成的剧本会继续完成。',
      async () => {
        const result = await request<AdminDungeonGenerationView>(
          '/api/admin/dungeon-scenarios/generation-settings',
          { method: 'PUT', body: JSON.stringify({ enabled }) },
        );
        return result.enabled
          ? result.backgroundGeneration
            ? '已开启剧本生成，继续处理排队任务。'
            : '已保存开启状态；本环境未开启后台生成，任务仍只排队。'
          : '已暂停剧本生成，排队任务保留，正在生成的剧本会继续完成。';
      },
    );

  return (
    <section className="border-ink/15 bg-paper-2 space-y-2 rounded-lg border p-3">
      <div className="flex items-center gap-3">
        <h3 className="font-semibold">剧本生成</h3>
        <Switch
          aria-label="开启剧本生成"
          checked={data?.enabled ?? false}
          disabled={!data || loading}
          onCheckedChange={(enabled) => void update(enabled)}
        />
        <span role="status" className="text-ink-secondary text-sm">
          {loading ? '加载中…' : data?.enabled ? '已开启' : '已暂停'}
        </span>
      </div>
      {data && !data.backgroundGeneration ? (
        <p role="status" className="text-crimson text-sm">
          本环境未开启后台生成：开启此开关后，补一本、预热和重试仍只会排队，不会执行。
        </p>
      ) : null}
    </section>
  );
}

function SlotsTab({ refresh, confirm }: { refresh: number; confirm: Confirm }) {
  const [page, setPage] = useState(1);
  const { data, loading, error, retry } = useLoad<AdminDungeonSlotsView>(
    `/api/admin/dungeon-scenarios/slots?page=${page}`,
    refresh,
  );
  if (!data)
    return error ? (
      <ContentState kind="error" action={<Button onClick={retry}>重试</Button>}>
        {error}
      </ContentState>
    ) : (
      <p role="status">正在读取库存…</p>
    );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-ink-secondary">
          生成版本 <span className="font-mono">{data.generatorVersion}</span> ·
          库存位 <span className="font-mono">{data.total}</span>
          ，空位 <span className="font-mono">{data.emptyTotal}</span> · 待生成{' '}
          <span className="font-mono">{data.pendingTotal}</span>
          （每节点最多{' '}
          <span className="font-mono">{data.maxPendingPerNode}</span>
          ，节点间并发）
        </span>
        <Button
          variant="primary"
          disabled={loading}
          onClick={() =>
            confirm(
              '预热全部库存位？',
              `将所有库存位补至 ${data.warmupPerSlot} 本。任务执行时可能产生模型费用。`,
              async () =>
                enqueueMessage(
                  await request<AdminDungeonEnqueueResult>(
                    '/api/admin/dungeon-scenarios/warmup',
                    {
                      method: 'POST',
                      body: JSON.stringify({ perSlot: data.warmupPerSlot }),
                    },
                  ),
                ),
            )
          }
        >
          全部预热到 {data.warmupPerSlot} 本
        </Button>
      </div>
      <AdminList
        label="库存位"
        loading={loading}
        page={data.page}
        total={data.total}
        pages={Math.max(1, Math.ceil(data.total / data.pageSize))}
        onPageChange={setPage}
        headings={
          <>
            <th>节点 / 案型</th>
            <th className="w-24">在用</th>
            <th className="w-36">排队 / 生成中</th>
            <th>最近失败</th>
            <th className="w-28 text-right">操作</th>
          </>
        }
      >
        {data.slots.map((slot) => (
          <tr
            key={`${slot.mapNodeId}|${slot.templateId}`}
            className="wrap-anywhere max-md:grid-cols-[1fr_auto]"
          >
            <td className="max-md:col-span-full">
              <strong>{slot.nodeName}</strong>
              <p className="text-ink-secondary">{slot.templateName}</p>
            </td>
            <td
              className={slot.active < data.warmupPerSlot ? 'text-crimson' : ''}
            >
              <span className="md:hidden">在用 </span>
              <span className="font-mono">{slot.active}</span>
            </td>
            <td>
              <span className="md:hidden">排队 / 生成中 </span>
              <span className="font-mono">
                {slot.queued} / {slot.running}
              </span>
            </td>
            <td className="text-ink-secondary text-xs">
              {slot.lastFailure
                ? `${day(slot.lastFailure.at)} ${slot.lastFailure.error ?? ''}`
                : '—'}
            </td>
            <td className="text-right">
              <Button
                onClick={() =>
                  confirm(
                    '补充一本剧本？',
                    `${slot.nodeName} · ${slot.templateName} 将新增一项生成任务，执行时可能产生模型费用。`,
                    async () =>
                      enqueueMessage(
                        await request<AdminDungeonEnqueueResult>(
                          '/api/admin/dungeon-scenarios/restock',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              mapNodeId: slot.mapNodeId,
                              templateId: slot.templateId,
                            }),
                          },
                        ),
                      ),
                  )
                }
              >
                补一本
              </Button>
            </td>
          </tr>
        ))}
      </AdminList>
    </section>
  );
}

function LibraryTab({
  refresh,
  onOpen,
}: {
  refresh: number;
  onOpen: (id: string) => void;
}) {
  const [filters, setFilters] = useState({
    templateId: '',
    status: 'active',
    source: '',
    page: 1,
  });
  // 只取筛选项：节点与案型取自全部库存位，与页码无关。
  const {
    data: slots,
    error: slotError,
    retry: retrySlots,
  } = useLoad<AdminDungeonSlotsView>(
    '/api/admin/dungeon-scenarios/slots?page=1',
    refresh,
  );
  const [mapNodeId, setMapNodeId] = useState('');
  const query = new URLSearchParams(
    Object.entries({ ...filters, mapNodeId, page: String(filters.page) })
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, String(value)]),
  );
  const { data, loading, error, retry } = useLoad<AdminDungeonScenarioList>(
    `/api/admin/dungeon-scenarios?${query}`,
    refresh,
  );
  const set = (patch: Partial<typeof filters>) =>
    setFilters((prev) => ({ ...prev, page: 1, ...patch }));

  return (
    <section className="space-y-4">
      {slotError && (
        <ContentState
          kind="error"
          action={<Button onClick={retrySlots}>重试</Button>}
        >
          {slotError}
        </ContentState>
      )}
      <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-5">
        <SelectField
          label="节点"
          value={mapNodeId}
          onValueChange={(value) => {
            setMapNodeId(value);
            set({});
          }}
        >
          <SelectOption value="">全部</SelectOption>
          {(slots?.nodes ?? []).map(({ id, name }) => (
            <SelectOption key={id} value={id}>
              {name}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          label="案型"
          value={filters.templateId}
          onValueChange={(value) => set({ templateId: value })}
        >
          <SelectOption value="">全部</SelectOption>
          {(slots?.templates ?? []).map(({ id, name }) => (
            <SelectOption key={id} value={id}>
              {name}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          label="状态"
          value={filters.status}
          onValueChange={(value) => set({ status: value })}
        >
          <SelectOption value="">全部</SelectOption>
          <SelectOption value="active">在用</SelectOption>
          <SelectOption value="retired">停用</SelectOption>
        </SelectField>
        <SelectField
          label="来源"
          value={filters.source}
          onValueChange={(value) => set({ source: value })}
        >
          <SelectOption value="">全部</SelectOption>
          <SelectOption value="generated">生成</SelectOption>
          <SelectOption value="seed">保底</SelectOption>
        </SelectField>
        <Button
          variant="secondary"
          onClick={() => {
            setMapNodeId('');
            set({ templateId: '', source: '', status: 'active' });
          }}
        >
          重置
        </Button>
      </div>
      <AdminList
        label="剧本"
        loading={loading}
        error={error}
        retry={retry}
        page={data?.page ?? filters.page}
        pages={data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1}
        total={data?.total ?? 0}
        onPageChange={(page) => set({ page })}
        reset={
          filters.status || filters.templateId || filters.source || mapNodeId
            ? () => {
                setMapNodeId('');
                set({ templateId: '', source: '', status: '' });
              }
            : undefined
        }
        headings={
          <>
            <th>剧本 / 节点</th>
            <th>变体 / 版本</th>
            <th className="w-32">审校 / 均分</th>
            <th className="w-32">游玩 / 完成</th>
            <th className="w-36">创建时间</th>
            <th className="w-20 text-right">操作</th>
          </>
        }
      >
        {data?.rows.map((row) => (
          <tr key={row.id} className="wrap-anywhere max-md:grid-cols-2">
            <td className="max-md:col-span-full">
              <strong>{row.title}</strong>
              {row.status === 'retired' ? (
                <StatusLabel className="ml-2">停用</StatusLabel>
              ) : null}
              {row.source === 'seed' ? (
                <Badge className="ml-2" tone="neutral">
                  保底
                </Badge>
              ) : null}
              <p className="text-ink-secondary text-xs">
                {row.nodeName} · {row.templateName}
              </p>
            </td>
            <td className="font-mono text-xs max-md:col-span-full">
              <span className="md:hidden">变体 / 版本 </span>
              {row.variant} / {row.generatorVersion}
            </td>
            <td>
              <span className="md:hidden">审校 / 均分 </span>
              <span className="font-mono">
                {row.reviewIssueCount} / {row.averageScore ?? '—'}
              </span>
            </td>
            <td>
              <span className="md:hidden">游玩 / 完成 </span>
              <span className="font-mono">
                {row.playCount} / {row.completionCount}
              </span>
            </td>
            <td className="font-mono text-xs">{day(row.createdAt)}</td>
            <td className="text-right">
              <Button onClick={() => onOpen(row.id)}>详情</Button>
            </td>
          </tr>
        ))}
      </AdminList>
    </section>
  );
}

function JobsTab({ refresh, confirm }: { refresh: number; confirm: Confirm }) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, retry } = useLoad<AdminDungeonJobList>(
    `/api/admin/dungeon-scenarios/jobs?${new URLSearchParams({
      page: String(page),
      ...(status ? { status } : {}),
    })}`,
    refresh,
  );
  const duration = (job: AdminDungeonJob) =>
    job.startedAt && job.finishedAt
      ? `${Math.round(
          (Date.parse(job.finishedAt) - Date.parse(job.startedAt)) / 1000,
        )} 秒`
      : '—';
  return (
    <section className="space-y-4">
      <div className="max-w-xs">
        <SelectField
          label="状态"
          value={status}
          onValueChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        >
          <SelectOption value="">全部</SelectOption>
          {Object.entries(JOB_STATUS).map(([value, label]) => (
            <SelectOption key={value} value={value}>
              {label}
            </SelectOption>
          ))}
        </SelectField>
      </div>
      <AdminList
        label="生成任务"
        loading={loading}
        error={error}
        retry={retry}
        page={data?.page ?? page}
        pages={data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1}
        total={data?.total ?? 0}
        onPageChange={setPage}
        reset={
          status
            ? () => {
                setStatus('');
                setPage(1);
              }
            : undefined
        }
        headings={
          <>
            <th>节点 / 案型</th>
            <th className="w-32">状态 / 原因</th>
            <th className="w-32">尝试 / 耗时</th>
            <th className="w-32">创建时间</th>
            <th>报错</th>
            <th className="w-20 text-right">操作</th>
          </>
        }
      >
        {data?.rows.map((job) => (
          <tr key={job.id} className="wrap-anywhere max-md:grid-cols-2">
            <td>
              <strong>{job.nodeName}</strong>
              <p>{job.templateName}</p>
            </td>
            <td>
              <StatusLabel tone={job.status === 'failed' ? 'bad' : 'neutral'}>
                {JOB_STATUS[job.status]}
              </StatusLabel>
              <p>{JOB_REASON[job.reason] ?? job.reason}</p>
            </td>
            <td className="font-mono">
              {job.attempts} 次 / {duration(job)}
            </td>
            <td className="font-mono text-xs">{day(job.createdAt)}</td>
            <td className="text-ink-secondary text-xs">{job.error ?? '—'}</td>
            <td className="text-right">
              {job.status === 'failed' && (
                <Button
                  onClick={() =>
                    confirm(
                      '重新排队？',
                      `${job.nodeName} · ${job.templateName} 的任务将重新排队，执行时可能产生模型费用。`,
                      async () => {
                        await request(
                          `/api/admin/dungeon-scenarios/jobs/${job.id}/retry`,
                          { method: 'POST' },
                        );
                        return '任务已重新排队。';
                      },
                    )
                  }
                >
                  重试
                </Button>
              )}
            </td>
          </tr>
        ))}
      </AdminList>
    </section>
  );
}

function ScenarioDetail({
  id,
  refresh,
  onClose,
  confirm,
}: {
  id: string | null;
  refresh: number;
  onClose: () => void;
  confirm: Confirm;
}) {
  const { data, error, retry } = useLoad<AdminDungeonScenarioDetail>(
    id ? `/api/admin/dungeon-scenarios/${id}` : null,
    refresh,
  );
  const shown = data && data.id === id ? data : null;
  const c = shown?.caseFile;
  const nameOf = (npcId: string) =>
    c?.npcs.find((n) => n.id === npcId)?.name ?? npcId;
  const labelOf = (questionId: string, answer: string) =>
    c?.questions
      .find((q) => q.id === questionId)
      ?.options?.find((o) => o.id === answer)?.label ?? nameOf(answer);
  const roleOf = (role: string) => shown?.labels.roles[role] ?? role;
  const promptOf = (questionId: string) =>
    shown?.labels.questions[questionId] ?? questionId;
  const liars = c?.npcs.filter((n) => n.reactions.some((r) => r.exposesLie));

  return (
    <Drawer.Root
      open={id !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        layout="workspace"
        size="lg"
        title={shown?.title ?? '剧本详情'}
        description={
          shown
            ? `${shown.nodeName} · ${shown.templateName} · 变体 ${shown.variant} · 版本 ${shown.generatorVersion}`
            : undefined
        }
        footer={
          shown ? (
            <Button
              variant={shown.status === 'active' ? 'secondary' : 'primary'}
              onClick={() =>
                confirm(
                  shown.status === 'active' ? '停用剧本？' : '恢复剧本？',
                  `「${shown.title}」${shown.status === 'active' ? '将退出选取范围，已有记录保留。' : '将重新参与选取。'}`,
                  async () => {
                    const next =
                      shown.status === 'active' ? 'retired' : 'active';
                    await request(
                      `/api/admin/dungeon-scenarios/${shown.id}/status`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ status: next }),
                      },
                    );
                    return next === 'retired'
                      ? '已停用：之后不会再被选中。'
                      : '已恢复为在用。';
                  },
                )
              }
            >
              {shown.status === 'active' ? '停用此本' : '恢复在用'}
            </Button>
          ) : null
        }
      >
        {error ? (
          <ContentState
            kind="error"
            action={<Button onClick={retry}>重试</Button>}
          >
            {error}
          </ContentState>
        ) : !c ? (
          <p className="text-ink-secondary text-sm">加载中……</p>
        ) : (
          <div className="space-y-5 text-sm leading-7">
            <p className="text-ink-secondary">
              游玩 {shown.playCount} · 完成 {shown.completionCount} · 均分{' '}
              {shown.averageScore ?? '—'} · 审校问题 {shown.reviewIssueCount} ·
              创建 {day(shown.createdAt)}
              {shown.retiredAt ? ` · 停用 ${day(shown.retiredAt)}` : ''}
            </p>
            <section>
              <h4 className="font-semibold">真相</h4>
              <p>{c.truth}</p>
            </section>
            <section>
              <h4 className="font-semibold">开场</h4>
              <p>{c.brief.opening}</p>
            </section>
            <section>
              <h4 className="font-semibold">人物</h4>
              <ul className="space-y-1">
                {c.npcs.map((n) => (
                  <li key={n.id}>
                    <span className="font-semibold">{n.name}</span>
                    <span className="text-ink-secondary">
                      {' '}
                      · {n.title} · {roleOf(n.role)}
                      {n.portrait ? ` · 立绘 ${n.portrait}` : ''}
                      {liars?.some((l) => l.id === n.id) ? ' · 说谎者' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="font-semibold">结案题</h4>
              <ul className="space-y-1">
                {c.questions.map((q) => (
                  <li key={q.id}>
                    <span className="text-ink-secondary">
                      {promptOf(q.id)}：
                    </span>
                    {labelOf(q.id, q.answer)}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="font-semibold">关键线索</h4>
              <ul className="space-y-1">
                {c.clues
                  .filter((x) => x.key)
                  .map((x) => (
                    <li key={x.id}>
                      <span className="font-semibold">{x.name}</span>
                      <span className="text-ink-secondary">
                        {' '}
                        → {x.supports.map(promptOf).join('、') || '—'}
                      </span>
                      <div className="text-ink-secondary">{x.text}</div>
                    </li>
                  ))}
              </ul>
            </section>
            {c.guards?.length || c.events?.length ? (
              <section>
                <h4 className="font-semibold">守卫与事件</h4>
                <ul className="space-y-1">
                  {(c.guards ?? []).map((g) => (
                    <li key={g.id}>守卫：{g.name}</li>
                  ))}
                  {(c.events ?? []).map((e) => (
                    <li key={e.id}>
                      事件 {e.id}（第 {e.warnAt} 回合预兆，第 {e.at}{' '}
                      回合发生）：
                      {e.text}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
