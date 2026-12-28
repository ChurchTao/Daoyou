import {
  Badge,
  StatusLabel,
  type BadgeTone,
} from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Input, Textarea } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';

import { useEffect, useState } from 'react';
import { AdminList } from '../../_components/AdminList';

type FeedbackType = 'bug' | 'feature' | 'balance' | 'other';
type FeedbackStatus = 'pending' | 'processing' | 'resolved' | 'closed';

interface FeedbackItem {
  id: string;
  type: FeedbackType;
  content: string;
  status: FeedbackStatus;
  userId: string;
  cultivatorId: string | null;
  cultivatorName: string | null;
  cultivatorRealm: string | null;
  createdAt: string;
}

const STATUS_LABELS: Record<FeedbackStatus, string> = {
  pending: '待处理',
  processing: '处理中',
  resolved: '已解决',
  closed: '已关闭',
};

const statusOptions = (Object.keys(STATUS_LABELS) as FeedbackStatus[]).map(
  (value) => ({ value, label: STATUS_LABELS[value] }),
);

const STATUS_TONES: Record<FeedbackStatus, BadgeTone> = {
  pending: 'accent',
  processing: 'info',
  resolved: 'good',
  closed: 'neutral',
};

const TYPE_LABELS: Record<FeedbackType, string> = {
  bug: 'Bug 反馈',
  feature: '功能建议',
  balance: '游戏平衡',
  other: '其他意见',
};

export function FeedbackTable() {
  const { add: addToast } = Toast.useToastManager();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<FeedbackStatus | 'all'>('all');
  const [type, setType] = useState<FeedbackType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [selected, setSelected] = useState<FeedbackItem | null>(null);
  const [nextStatus, setNextStatus] = useState<FeedbackStatus>('pending');
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  function refresh() {
    setLoading(true);
    setRevision((n) => n + 1);
  }
  const [adminMessages, setAdminMessages] = useState<Record<string, string>>(
    {},
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 20;

  useEffect(() => {
    let cancelled = false;

    const loadFeedbacks = async () => {
      try {
        const query = new URLSearchParams();
        query.set('page', String(page));
        query.set('limit', String(limit));
        if (status !== 'all') query.set('status', status);
        if (type !== 'all') query.set('type', type);
        if (search.trim()) query.set('search', search.trim());

        const res = await apiFetch(`/api/admin/feedback?${query.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? '加载反馈失败');
        if (cancelled) return;
        const count = data.total ?? 0;
        const last = Math.max(1, Math.ceil(count / limit));
        if (page > last) {
          cancelled = true;
          setPage(last);
          return;
        }
        setError('');
        setItems(data.feedbacks ?? []);
        setTotal(count);
      } catch (error) {
        if (cancelled) return;
        setError(error instanceof Error ? error.message : '加载反馈失败');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadFeedbacks();

    return () => {
      cancelled = true;
    };
  }, [limit, page, search, status, type, revision]);

  function reset() {
    setDraft('');
    setSearch('');
    setStatus('all');
    setType('all');
    setPage(1);
    refresh();
  }

  const updateStatus = async (id: string, newStatus: FeedbackStatus) => {
    try {
      setUpdatingId(id);
      const adminMessage = adminMessages[id]?.trim();
      const res = await apiFetch(`/api/admin/feedback/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          adminMessage: adminMessage || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? '更新状态失败');
      let message: string;
      if (data.rewardGranted) {
        message = '状态已更新并通知用户，已发放 8000 灵石奖励';
      } else if (data.statusChanged && !data.notifiedUser) {
        message = '状态已更新，但未找到用户角色，站内信未发送';
      } else {
        message = '状态已更新并通知用户';
      }
      addToast({ title: message, type: 'success' });
      setConfirm(false);
      setSelected(null);
      setAdminMessages((prev) => ({ ...prev, [id]: '' }));
      refresh();
    } catch (error) {
      setConfirm(false);
      addToast({
        title: error instanceof Error ? error.message : '更新状态失败',
        type: 'danger',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const totalPages = Math.ceil(total / limit);

  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (hours < 1) return '刚刚';
    if (hours < 24) return `${hours}小时前`;
    if (days < 7) return `${days}天前`;
    return date.toLocaleDateString();
  };

  const filtered = !!search || status !== 'all' || type !== 'all';
  return (
    <div className="space-y-4">
      <OptionStrip<FeedbackStatus | 'all'>
        label="反馈状态"
        value={status}
        options={[{ value: 'all', label: '全部' }, ...statusOptions]}
        onValueChange={(value) => {
          setStatus(value);
          setPage(1);
          refresh();
        }}
      />
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(draft.trim());
          refresh();
        }}
      >
        <div className="w-full sm:w-80">
          <Input
            size="sm"
            type="search"
            aria-label="搜索反馈内容"
            placeholder="搜索反馈内容…"
            value={draft}
            onValueChange={setDraft}
          />
        </div>
        <SelectField
          size="sm"
          aria-label="反馈类型"
          value={type}
          onValueChange={(value) => {
            setType(value as FeedbackType | 'all');
            setPage(1);
            refresh();
          }}
        >
          <SelectOption value="all">全部类型</SelectOption>
          {Object.entries(TYPE_LABELS).map(([key, label]) => (
            <SelectOption key={key} value={key}>
              {label}
            </SelectOption>
          ))}
        </SelectField>
        <Button type="submit" variant="primary">
          查询
        </Button>
        <Button type="button" variant="secondary" onClick={reset}>
          重置
        </Button>
        <Button type="button" className="ml-auto" onClick={refresh}>
          刷新
        </Button>
      </form>
      <AdminList
        label="反馈"
        total={total}
        page={page}
        pages={totalPages}
        loading={loading}
        error={error}
        retry={refresh}
        reset={filtered ? reset : undefined}
        onPageChange={(next) => {
          setPage(next);
          refresh();
        }}
        headings={
          <>
            <th className="w-24">状态</th>
            <th className="w-28">类型</th>
            <th>内容摘要</th>
            <th className="w-28">角色</th>
            <th className="w-32">提交时间</th>
            <th className="w-20">操作</th>
          </>
        }
      >
        {items.map((item) => (
          <tr key={item.id} className="max-md:grid-cols-[auto_1fr_auto]">
            <td>
              <StatusLabel tone={STATUS_TONES[item.status]}>
                {STATUS_LABELS[item.status]}
              </StatusLabel>
            </td>
            <td>
              <Badge>{TYPE_LABELS[item.type]}</Badge>
            </td>
            <td className="max-md:col-span-full max-md:row-start-2">
              <span className="block wrap-anywhere max-md:line-clamp-2 md:truncate">
                {item.content}
              </span>
            </td>
            <td className="truncate max-md:col-span-2 max-md:row-start-3">
              {item.cultivatorName || '—'}
            </td>
            <td className="text-ink-secondary font-mono max-md:row-start-3">
              {formatTime(item.createdAt)}
            </td>
            <td className="max-md:col-start-3 max-md:row-start-1">
              <Button
                aria-label={`查看反馈：${item.content.slice(0, 30)}`}
                onClick={() => {
                  setSelected(item);
                  setNextStatus(item.status);
                }}
              >
                查看
              </Button>
            </td>
          </tr>
        ))}
      </AdminList>
      {selected && (
        <Drawer.Root
          open
          busy={!!updatingId}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <Drawer.Surface
            title="反馈详情"
            size="md"
            footer={
              <DialogActions>
                <Drawer.Close render={<Button variant="secondary" />}>
                  取消
                </Drawer.Close>
                <Button
                  variant="primary"
                  disabled={selected.status === nextStatus}
                  loading={!!updatingId}
                  onClick={() =>
                    nextStatus === 'resolved'
                      ? setConfirm(true)
                      : void updateStatus(selected.id, nextStatus)
                  }
                >
                  保存处理
                </Button>
              </DialogActions>
            }
          >
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <StatusLabel tone={STATUS_TONES[selected.status]}>
                  {STATUS_LABELS[selected.status]}
                </StatusLabel>
                <Badge>{TYPE_LABELS[selected.type]}</Badge>
              </div>
              <p className="wrap-anywhere whitespace-pre-wrap">
                {selected.content}
              </p>
              <div className="border-ink/15 text-ink-secondary space-y-1 border-y py-3 text-sm wrap-anywhere">
                <p>
                  角色：{selected.cultivatorName || '—'}{' '}
                  {selected.cultivatorRealm}
                </p>
                <p>
                  用户：<span className="font-mono">{selected.userId}</span>
                </p>
                <p>
                  提交时间：
                  <time className="font-mono">
                    {new Date(selected.createdAt).toLocaleString()}
                  </time>
                </p>
              </div>
              <SelectField
                label="处理状态"
                value={nextStatus}
                onValueChange={(value) =>
                  setNextStatus(value as FeedbackStatus)
                }
              >
                {statusOptions.map(({ value, label }) => (
                  <SelectOption key={value} value={value}>
                    {label}
                  </SelectOption>
                ))}
              </SelectField>
              <div>
                <label htmlFor="feedback-message">管理员留言（选填）</label>
                <Textarea
                  id="feedback-message"
                  rows={4}
                  maxLength={1000}
                  value={adminMessages[selected.id] ?? ''}
                  onChange={(e) =>
                    setAdminMessages({
                      ...adminMessages,
                      [selected.id]: e.target.value,
                    })
                  }
                />
              </div>
              <p className="text-ink-secondary text-sm">
                变更状态时，留言会附在给玩家的站内信中。
                {nextStatus === 'resolved' &&
                  selected.status !== nextStatus && (
                    <strong className="text-crimson">
                      标记为已解决会向对应角色发放 8000 灵石。
                    </strong>
                  )}
              </p>
            </div>
            <AlertDialog.Root
              open={confirm}
              busy={!!updatingId}
              onOpenChange={setConfirm}
            >
              <AlertDialog.Surface
                title="确认标记为已解决？"
                footer={
                  <DialogActions>
                    <AlertDialog.Close render={<Button variant="secondary" />}>
                      取消
                    </AlertDialog.Close>
                    <Button
                      variant="primary"
                      loading={!!updatingId}
                      onClick={() => void updateStatus(selected.id, 'resolved')}
                    >
                      确认处理
                    </Button>
                  </DialogActions>
                }
              >
                将通知「{selected.cultivatorName || selected.userId}
                」并向对应角色发放 8000 灵石。
              </AlertDialog.Surface>
            </AlertDialog.Root>
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </div>
  );
}
