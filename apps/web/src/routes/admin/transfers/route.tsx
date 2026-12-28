import { CountBadge, StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { InputField, TextareaField } from '@app/components/design-system/input';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';

import { cn } from '@app/lib/cn';
import { useRef, useState } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';
import { ReviewPreview } from './ReviewPreview';
import { TransferSettings } from './TransferSettings';
import {
  adminTransferApi,
  errorMessage,
  useTransferData,
  type LocalIdentity,
  type TransferReview,
  type TrustedServer,
} from './transfer-api';

const submittedFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function SubmittedTime({ value }: { value: string }) {
  return (
    <time dateTime={value}>{submittedFormat.format(new Date(value))}</time>
  );
}

function ApplicationProof({ review }: { review: TransferReview }) {
  const facts = [
    { label: '申请 ID', value: review.id },
    { label: '来源角色 ID', value: review.sourceCultivatorId },
    { label: '目标账号 ID', value: review.userId },
    { label: '存档 SHA-256', value: review.packageHash },
  ];
  return (
    <Disclosure className="border-ink/10 rounded-md border text-sm">
      <DisclosureSummary>申请标识与存档指纹</DisclosureSummary>
      <dl className="border-ink/10 grid gap-3 border-t p-3 sm:grid-cols-2">
        {facts.map(({ label, value }) => (
          <div
            key={label}
            className={label === '存档 SHA-256' ? 'sm:col-span-2' : undefined}
          >
            <dt className="text-ink-secondary text-xs">{label}</dt>
            <dd className="mt-1 font-mono text-xs wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}

export default function AdminTransfersPage() {
  const { add: addToast } = Toast.useToastManager();
  const queue = useTransferData<TransferReview[]>('');
  const trusted = useTransferData<TrustedServer[]>('/trusted-servers');
  const identity = useTransferData<LocalIdentity>('/identity');
  const [mode, setMode] = useState('queue');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decision, setDecision] = useState<{
    review: TransferReview;
    action: 'approve' | 'reject';
  } | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [result, setResult] = useState('');
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const queueOpener = useRef<HTMLButtonElement | null>(null);

  const term = query.trim().toLowerCase();
  const visible = (queue.data ?? []).filter(
    (review) =>
      !term ||
      [
        review.preview.name,
        review.sourceServerId,
        review.userId,
        review.sourceCultivatorId,
        review.id,
      ].some((value) => value.toLowerCase().includes(term)),
  );
  const explicitSelection = visible.find(({ id }) => id === selectedId);
  const review = explicitSelection ?? visible[0];
  const source = trusted.data?.find(
    (server) => server.serverId === review?.sourceServerId,
  );
  const trustKnown = Boolean(
    trusted.data && !trusted.loading && !trusted.error,
  );
  const sourceBlocked = trustKnown && !source?.enabled;
  const identityBlocked = identity.data?.enabled === false && !identity.error;
  const approvalBlock = identityBlocked
    ? '本服未配置转服签名身份。'
    : sourceBlocked
      ? source
        ? '来源服务器已停用。'
        : '来源服务器未登记在白名单。'
      : '';
  const refreshing = queue.loading || trusted.loading || identity.loading;
  const isApproval = decision?.action === 'approve';

  function selectReview(id: string, opener: HTMLButtonElement) {
    setSelectedId(id);
    queueOpener.current = opener;
    if (window.matchMedia('(width < 80rem)').matches) {
      window.requestAnimationFrame(() => {
        const heading = reviewHeading.current;
        heading?.closest('article')?.scrollIntoView({ block: 'start' });
        heading?.focus({ preventScroll: true });
      });
    }
  }

  function backToQueue() {
    setSelectedId(null);
    window.requestAnimationFrame(() =>
      (queueOpener.current ?? queueHeading.current)?.focus(),
    );
  }

  async function refreshQueue() {
    await Promise.all([queue.refresh(), trusted.refresh(), identity.refresh()]);
  }

  function openDecision(action: 'approve' | 'reject', target: TransferReview) {
    setNote('');
    setDecisionError('');
    setDecision({ action, review: target });
  }

  async function submitDecision() {
    if (!decision || submitting) return;
    setSubmitting(true);
    setDecisionError('');
    const { review: target, action } = decision;
    try {
      await adminTransferApi(
        `/${target.id}/${action}`,
        action === 'reject' ? { note: note.trim() } : {},
      );
      const message =
        action === 'approve'
          ? `已通过审核，角色「${target.preview.name}」已转入。`
          : `已驳回「${target.preview.name}」的转入申请。`;
      queue.setData((current) => current?.filter(({ id }) => id !== target.id));
      setSelectedId(null);
      setResult(message);
      setDecision(null);
      window.requestAnimationFrame(() => queueHeading.current?.focus());
      addToast({ title: message, type: 'success' });
      void queue.refresh();
    } catch (cause) {
      setDecisionError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="跨服转入审核"
        description="核对来源服务器、角色属性和转入资产，再决定是否接收申请。"
        actions={
          mode === 'queue' && (
            <Button
              variant="secondary"
              loading={refreshing}
              loadingLabel="刷新中…"
              onClick={() => void refreshQueue()}
            >
              刷新
            </Button>
          )
        }
      />
      <Tabs.Root value={mode} onValueChange={setMode}>
        <TabStrip
          label="跨界管理"
          options={[
            {
              value: 'queue',
              label: (
                <>
                  待审核申请
                  <CountBadge
                    className="ml-2"
                    count={queue.data?.length ?? 0}
                  />
                </>
              ),
            },
            { value: 'settings', label: '服务器配置' },
          ]}
        />
        <Tabs.Panel value={mode} className="pt-4">
          <div hidden={mode !== 'queue'} className="space-y-3">
            {result && (
              <p
                role="status"
                className="border-wood/25 bg-wood/8 text-wood rounded-md border px-3 py-2 text-sm"
              >
                {result}
              </p>
            )}
            {queue.error && (
              <ContentState kind="error">
                申请列表读取失败。{queue.error}
                {queue.data ? ' 当前显示上次读取的申请。' : ''}
              </ContentState>
            )}
            <div
              className={cn(
                'flex items-center gap-3',
                explicitSelection && 'hidden xl:flex',
              )}
            >
              <div className="min-w-0 flex-1 sm:max-w-80">
                <InputField
                  type="search"
                  size="sm"
                  label="搜索待审核申请"
                  labelClassName="sr-only"
                  placeholder="搜索角色、来源服或 ID"
                  value={query}
                  onValueChange={(value) => {
                    setQuery(value);
                    setSelectedId(null);
                  }}
                />
              </div>
              <Button
                variant="secondary"
                disabled={!query}
                onClick={() => setQuery('')}
              >
                重置
              </Button>
            </div>
            <div
              className={cn(
                'grid items-start gap-4',
                review && 'xl:grid-cols-[minmax(17rem,28%)_minmax(0,1fr)]',
              )}
            >
              <section
                className={cn(
                  'border-ink/15 min-w-0 rounded-lg border',
                  explicitSelection && 'hidden xl:block',
                )}
                aria-labelledby="transfer-queue"
              >
                <h3
                  id="transfer-queue"
                  ref={queueHeading}
                  tabIndex={-1}
                  className="bg-paper-2 rounded-t-lg px-4 py-3 text-sm font-semibold"
                >
                  申请队列
                  {term && (
                    <span className="ml-2 font-mono">{visible.length}</span>
                  )}
                </h3>
                {visible.length ? (
                  <VerticalScroll
                    label="申请队列"
                    className="xl:max-h-[max(26rem,calc(100dvh-22rem))]"
                  >
                    <ul className="divide-ink/10 divide-y">
                      {visible.map((entry) => {
                        const current = entry.id === review?.id;
                        return (
                          <li
                            key={entry.id}
                            className={cn(
                              'flex items-center justify-between gap-2 p-3',
                              current && 'xl:bg-crimson/5',
                            )}
                          >
                            <div className="min-w-0 space-y-1 wrap-anywhere">
                              <p className="font-semibold">
                                {entry.preview.name}
                              </p>
                              <p className="text-ink-secondary text-sm">
                                {entry.preview.realm}
                                {entry.preview.realmStage} ·{' '}
                                {entry.sourceServerId}
                              </p>
                              <p className="text-ink-secondary font-mono text-xs">
                                <SubmittedTime value={entry.submittedAt} />
                              </p>
                            </div>
                            <Button
                              aria-label={`审核${entry.preview.name}`}
                              aria-current={current ? 'true' : undefined}
                              onClick={(event) =>
                                selectReview(entry.id, event.currentTarget)
                              }
                            >
                              审核
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </VerticalScroll>
                ) : (
                  <div className="px-3 py-2">
                    {queue.data === undefined ? (
                      queue.loading ? (
                        <p
                          className="text-ink-secondary py-4 text-center text-sm"
                          role="status"
                        >
                          正在读取申请…
                        </p>
                      ) : (
                        <ContentState kind="error">
                          请刷新以重新读取申请。
                        </ContentState>
                      )
                    ) : term && queue.data.length ? (
                      <ContentState kind="no-results">
                        没有符合搜索条件的申请。
                      </ContentState>
                    ) : (
                      <ContentState kind="empty">暂无待审核申请。</ContentState>
                    )}
                  </div>
                )}
              </section>

              {review ? (
                <article
                  key={review.id}
                  className={cn(
                    'border-ink/15 flex max-h-[max(29rem,calc(100dvh-5rem))] min-w-0 scroll-mt-16 flex-col rounded-lg border xl:flex xl:max-h-[max(31rem,calc(100dvh-19rem))]',
                    !explicitSelection && 'hidden',
                  )}
                >
                  <header className="border-ink/10 shrink-0 space-y-3 border-b px-4 py-4 sm:px-5">
                    <div className="xl:hidden">
                      <Button
                        variant="secondary"

                        onClick={backToQueue}
                      >
                        ← 返回申请队列
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-ink-secondary text-sm">
                          {review.preview.realm} · {review.preview.realmStage}
                        </p>
                        <h3
                          ref={reviewHeading}
                          tabIndex={-1}
                          className="mt-0.5 text-xl font-semibold wrap-anywhere"
                        >
                          {review.preview.name}
                        </h3>
                      </div>
                      <StatusLabel tone="accent" className="shrink-0">
                        待审核
                      </StatusLabel>
                    </div>
                    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                      <div className="min-w-0">
                        <dt className="text-ink-secondary text-xs">
                          来源服务器
                        </dt>
                        <dd className="mt-0.5 font-mono wrap-anywhere">
                          {review.sourceServerId}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-secondary text-xs">提交时间</dt>
                        <dd className="mt-0.5 font-mono">
                          <SubmittedTime value={review.submittedAt} />
                        </dd>
                      </div>
                    </dl>
                  </header>
                  <VerticalScroll
                    label="转入数据审核预览"
                    role="region"
                    tabIndex={0}
                    contentClassName="space-y-4 p-4 sm:p-5"
                  >
                    <div
                      className={cn(
                        'space-y-1 rounded-md px-3 py-2.5 text-sm',
                        approvalBlock ? 'bg-crimson/6' : 'bg-ink/4',
                      )}
                    >
                      <p className="font-semibold">
                        提交时已完成验签与存档规则校验
                      </p>
                      {approvalBlock ? (
                        <p className="text-crimson">
                          {approvalBlock} 请在服务器配置中核对，或驳回申请。
                        </p>
                      ) : (
                        <p className="text-ink-secondary">
                          {trustKnown
                            ? '来源服当前已启用。'
                            : trusted.error
                              ? '当前白名单状态读取失败。'
                              : '正在核对来源服状态。'}
                          审核时请核对异常属性和高价值资产，签名只能确认存档来源。
                        </p>
                      )}
                    </div>
                    <ReviewPreview preview={review.preview} />
                    <ApplicationProof review={review} />
                  </VerticalScroll>
                  <footer className="border-ink/10 flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-b-lg border-t px-4 py-3 sm:px-5">
                    <p className="text-ink-secondary max-w-72 text-xs">
                      通过后会在目标账号创建角色并写入转入资产。
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"

                        disabled={queue.loading}
                        onClick={() => openDecision('reject', review)}
                      >
                        驳回
                      </Button>
                      <Button
                        variant="primary"

                        disabled={Boolean(approvalBlock) || queue.loading}
                        onClick={() => openDecision('approve', review)}
                      >
                        通过并转入
                      </Button>
                    </div>
                  </footer>
                </article>
              ) : null}
            </div>
          </div>

          <div hidden={mode !== 'settings'}>
            <TransferSettings identity={identity} trusted={trusted} />
          </div>

          <AlertDialog.Root
            busy={submitting}
            open={Boolean(decision)}
            onOpenChange={(open) => {
              if (!open) setDecision(null);
            }}
          >
            <AlertDialog.Surface
              title={isApproval ? '确认通过并转入' : '驳回转入申请'}
              footer={
                <DialogActions>
                  <AlertDialog.Close render={<Button variant="secondary" />}>
                    返回审核
                  </AlertDialog.Close>
                  <Button
                    variant="primary"
                    loading={submitting}
                    onClick={() => void submitDecision()}
                  >
                    {isApproval ? '确认通过并转入' : '确认驳回'}
                  </Button>
                </DialogActions>
              }
            >
              {decision && (
                <div className="space-y-3 text-sm">
                  <p className="font-semibold wrap-anywhere">
                    {decision.review.preview.name} ·{' '}
                    {decision.review.sourceServerId}
                  </p>
                  <dl className="bg-ink/4 rounded-md px-3 py-2">
                    <dt className="text-ink-secondary text-xs">目标账号 ID</dt>
                    <dd className="mt-1 font-mono text-xs wrap-anywhere">
                      {decision.review.userId}
                    </dd>
                  </dl>
                  <p>
                    {isApproval
                      ? '确认后将重新校验存档与目标账号。通过后立即创建角色和资产，本页无法撤销。'
                      : '驳回后，玩家可使用回执回到原服解冻角色。'}
                  </p>
                  {!isApproval && (
                    <TextareaField
                      label="驳回理由（选填，玩家可见）"

                      rows={3}
                      maxLength={1000}
                      value={note}
                      onChange={(event) => setNote(event.currentTarget.value)}
                      disabled={submitting}
                    />
                  )}
                  {decisionError && (
                    <p className="text-crimson" role="alert">
                      {decisionError} 可返回审核并刷新申请队列。
                    </p>
                  )}
                </div>
              )}
            </AlertDialog.Surface>
          </AlertDialog.Root>
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
