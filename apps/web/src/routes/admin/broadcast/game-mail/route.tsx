import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Input } from '@app/components/design-system/input';
import { Toast } from '@app/components/design-system/toast';

import {
  type SystemMailCampaign,
  type SystemMailListItem,
} from '@daoyou/game-domain/mail';
import {
  formatMailTime,
  systemMailConditionSummary,
  systemMailStatusLabel,
} from '@daoyou/game-rules/mail';
import { useEffect, useState } from 'react';
import { AdminList } from '../../_components/AdminList';
import { AdminPageHeader } from '../../_components/AdminPage';
import { RewardSelectionPreview } from '../../_components/RewardSelectionEditor';
import { SystemMailEditor } from './SystemMailEditor';
import { rewardDrafts, systemMailRequest } from './systemMailUi';

export default function AdminSystemMailPage() {
  const { add: addToast } = Toast.useToastManager();
  const [items, setItems] = useState<SystemMailListItem[]>([]);
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<SystemMailCampaign | null>(null);
  const [editor, setEditor] = useState<{
    initial?: SystemMailCampaign;
    copy?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void systemMailRequest<{ items: SystemMailListItem[]; hasMore: boolean }>(
      `?page=${page}&search=${encodeURIComponent(search)}`,
      'GET',
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setNow(Date.now());
        setItems(data.items);
        setHasMore(data.hasMore);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : '加载失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, search, version]);
  function refresh() {
    setNow(Date.now());
    setLoading(true);
    setError('');
    setVersion((v) => v + 1);
  }
  async function open(item: SystemMailListItem) {
    setBusy(true);
    setError('');
    try {
      const campaign = await systemMailRequest<SystemMailCampaign>(
        `/${item.id}`,
      );
      if (campaign.status === 'draft') setEditor({ initial: campaign });
      else {
        setDetail(campaign);
        setDetailError('');
        setConfirmStop(false);
      }
    } catch (e) {
      addToast({
        title: e instanceof Error ? e.message : '加载失败',
        type: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    if (!detail || busy) return;
    setBusy(true);
    setDetailError('');
    try {
      await systemMailRequest(`/${detail.id}/stop`, 'POST', {
        revision: detail.revision,
      });
      setConfirmStop(false);
      setDetail(null);
      refresh();
      addToast({ title: '已停止后续投递', type: 'success' });
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : '停用失败');
    } finally {
      setBusy(false);
    }
  }
  function reset() {
    setSearchDraft('');
    setSearch('');
    setPage(1);
    refresh();
  }
  if (editor)
    return (
      <SystemMailEditor
        initial={editor.initial}
        copy={editor.copy}
        onClose={() => {
          setEditor(null);
          refresh();
        }}
        onSaved={(published) => {
          setEditor(null);
          refresh();
          addToast({
            title: published
              ? '已发布，符合条件的角色活跃时投递'
              : '草稿已保存',
            type: 'success',
          });
        }}
      />
    );
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="系统邮件"
        description="符合条件的角色在投递期内活跃时收到邮件，每个角色仅投递一次。"
        actions={
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => setEditor({})}
          >
            新建邮件
          </Button>
        }
      />
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(searchDraft.trim());
          setPage(1);
          refresh();
        }}
      >
        <div className="w-full sm:w-80">
          <Input
            size="sm"
            type="search"
            aria-label="搜索邮件标题"
            placeholder="搜索邮件标题…"
            value={searchDraft}
            onValueChange={setSearchDraft}
          />
        </div>
        <Button type="submit" variant="primary" disabled={loading || busy}>
          查询
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={reset}
        >
          重置
        </Button>
        <Button
          type="button"
          className="ml-auto"
          disabled={loading || busy}
          onClick={refresh}
        >
          刷新
        </Button>
      </form>
      <AdminList
        label="系统邮件"
        page={page}
        hasMore={hasMore}
        onPageChange={(p) => {
          setPage(p);
          refresh();
        }}
        loading={loading}
        error={error}
        retry={refresh}
        reset={search ? reset : undefined}
        headings={
          <>
            <th>邮件标题</th>
            <th className="w-24">状态</th>
            <th className="w-1/3">投递时间（北京时间）</th>
            <th className="w-24">已投递</th>
            <th className="w-24">操作</th>
          </>
        }
      >
        {items.map((item) => (
          <tr
            key={item.id}
            className="max-md:grid-cols-[minmax(0,1fr)_auto_auto]"
          >
            <td className="font-semibold wrap-anywhere max-md:col-span-full">
              {item.title}
            </td>
            <td>{systemMailStatusLabel(item, now)}</td>
            <td className="text-ink-secondary text-xs max-md:col-span-full max-md:row-start-3">
              <span className="md:hidden">北京时间 </span>
              <time className="font-mono">
                {formatMailTime(item.startsAt)}
              </time>{' '}
              至{' '}
              <time className="font-mono">{formatMailTime(item.endsAt)}</time>
            </td>
            <td>
              <span className="md:hidden">已投递 </span>
              <span className="font-mono">{item.deliveredCount}</span> 封
            </td>
            <td>
              <Button disabled={busy} onClick={() => void open(item)}>
                {item.status === 'draft' ? '编辑' : '查看'}
              </Button>
            </td>
          </tr>
        ))}
      </AdminList>
      {detail && (
        <Drawer.Root
          open
          busy={busy}
          onOpenChange={(open) => {
            if (!open) setDetail(null);
          }}
        >
          <Drawer.Surface
            title="系统邮件详情"
            size="md"
            footer={
              <DialogActions>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setEditor({ initial: detail, copy: true });
                    setDetail(null);
                  }}
                >
                  复制为新邮件
                </Button>
                {detail.status === 'published' && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setDetailError('');
                      setConfirmStop(true);
                    }}
                  >
                    停止后续投递
                  </Button>
                )}
              </DialogActions>
            }
          >
            <div className="space-y-5 wrap-anywhere">
              <p className="text-ink-secondary text-sm">
                {systemMailStatusLabel(detail, now)} · 已投递{' '}
                <span className="font-mono">{detail.deliveredCount}</span> 封
              </p>
              <article className="space-y-3">
                <h3 className="text-lg font-semibold">{detail.title}</h3>
                <p className="text-sm leading-7 whitespace-pre-wrap">
                  {detail.content}
                </p>
              </article>
              <section className="border-ink/10 space-y-2 border-y py-4 text-sm">
                <h3 className="font-semibold">投递范围</h3>
                {systemMailConditionSummary(detail.conditions).map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <p>
                  {formatMailTime(detail.startsAt)} 至{' '}
                  {formatMailTime(detail.endsAt)}（北京时间，不含结束时刻）
                </p>
              </section>
              <section className="space-y-3">
                <h3 className="font-semibold">附件奖励</h3>
                <RewardSelectionPreview
                  value={rewardDrafts(detail.rewardSelections)}
                />
              </section>
            </div>
            <AlertDialog.Root
              open={confirmStop}
              busy={busy}
              onOpenChange={setConfirmStop}
            >
              <AlertDialog.Surface
                title="停止后续投递"
                footer={
                  <>
                    {detailError && (
                      <p role="alert" className="text-crimson mb-2 text-sm">
                        {detailError}
                      </p>
                    )}
                    <DialogActions>
                      <AlertDialog.Close
                        render={<Button variant="secondary" />}
                      >
                        取消
                      </AlertDialog.Close>
                      <Button
                        variant="primary"
                        loading={busy}
                        onClick={() => void stop()}
                      >
                        确认停止投递
                      </Button>
                    </DialogActions>
                  </>
                }
              >
                <p>停止投递「{detail.title}」后不能恢复，已投递邮件保留。</p>
              </AlertDialog.Surface>
            </AlertDialog.Root>
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </div>
  );
}
