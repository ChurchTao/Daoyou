import {
  Badge,
  StatusLabel,
  type BadgeTone,
} from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { DisclosureButton } from '@app/components/design-system/disclosure';
import { Input, Textarea } from '@app/components/design-system/input';
import { Pagination } from '@app/components/design-system/pagination';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';

import { useEffect, useState } from 'react';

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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [adminMessages, setAdminMessages] = useState<Record<string, string>>(
    {},
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 20;

  const fetchFeedbacks = async () => {
    setLoading(true);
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
      setItems(data.feedbacks ?? []);
      setTotal(data.total ?? 0);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '加载反馈失败',
        type: 'danger',
      });
    } finally {
      setLoading(false);
    }
  };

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
        setItems(data.feedbacks ?? []);
        setTotal(data.total ?? 0);
      } catch (error) {
        if (cancelled) return;
        addToast({
          title: error instanceof Error ? error.message : '加载反馈失败',
          type: 'danger',
        });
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
  }, [limit, page, addToast, search, status, type]);

  const handleSearch = () => {
    setPage(1);
    fetchFeedbacks();
  };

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
      await fetchFeedbacks();
    } catch (error) {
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

  const truncateContent = (content: string, maxLength = 50) => {
    if (content.length <= maxLength) return content;
    return content.slice(0, maxLength) + '...';
  };

  return (
    <div className="space-y-4">
      {/* 筛选条件 */}
      <div className="flex flex-wrap items-center gap-3">
        <SelectField
          size="sm"
          value={status}
          onValueChange={(value) => {
            setStatus(value as FeedbackStatus | 'all');
            setPage(1);
          }}
        >
          <SelectOption value="all">全部状态</SelectOption>
          <SelectOption value="pending">待处理</SelectOption>
          <SelectOption value="processing">处理中</SelectOption>
          <SelectOption value="resolved">已解决</SelectOption>
          <SelectOption value="closed">已关闭</SelectOption>
        </SelectField>
        <SelectField
          size="sm"
          value={type}
          onValueChange={(value) => {
            setType(value as FeedbackType | 'all');
            setPage(1);
          }}
        >
          <SelectOption value="all">全部类型</SelectOption>
          <SelectOption value="bug">Bug 反馈</SelectOption>
          <SelectOption value="feature">功能建议</SelectOption>
          <SelectOption value="balance">游戏平衡</SelectOption>
          <SelectOption value="other">其他意见</SelectOption>
        </SelectField>
        <div className="min-w-[200px]">
          <Input
            size="sm"
            type="text"
            placeholder="搜索内容..."
            value={search}
            onValueChange={(nextValue) => setSearch(nextValue)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          />
        </div>
        <Button onClick={handleSearch} variant="secondary">
          搜索
        </Button>
      </div>

      {/* 表格 */}
      <div className="border-ink/15 bg-paper overflow-x-auto border border-dashed">
        <table className="w-full min-w-[800px] text-sm">
          <thead className="border-ink/10 text-ink-secondary border-b text-left">
            <tr>
              <th className="w-24 px-3 py-2">状态</th>
              <th className="w-24 px-3 py-2">类型</th>
              <th className="px-3 py-2">内容摘要</th>
              <th className="w-24 px-3 py-2">角色</th>
              <th className="w-28 px-3 py-2">提交时间</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="text-ink-secondary px-3 py-4" colSpan={5}>
                  加载中...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td className="text-ink-secondary px-3 py-4" colSpan={5}>
                  <ContentState kind="empty">暂无反馈</ContentState>
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <>
                  <tr
                    key={item.id}
                    className="border-ink/8 hover:bg-ink/5 cursor-pointer border-b"
                    onClick={() =>
                      setExpandedId(expandedId === item.id ? null : item.id)
                    }
                  >
                    <td className="px-3 py-2">
                      <StatusLabel tone={STATUS_TONES[item.status]}>
                        {STATUS_LABELS[item.status]}
                      </StatusLabel>
                    </td>
                    <td className="px-3 py-2">
                      <Badge>{TYPE_LABELS[item.type]}</Badge>
                    </td>
                    <td className="max-w-[300px] truncate px-3 py-2">
                      <DisclosureButton expanded={expandedId === item.id}>
                        <span className="block truncate">{truncateContent(item.content)}</span>
                      </DisclosureButton>
                    </td>
                    <td className="px-3 py-2">{item.cultivatorName || '-'}</td>
                    <td className="text-ink-secondary px-3 py-2">
                      {formatTime(item.createdAt)}
                    </td>
                  </tr>
                  {expandedId === item.id && (
                    <tr
                      key={`${item.id}-detail`}
                      className="border-ink/8 bg-ink/3 border-b"
                    >
                      <td className="px-3 py-4" colSpan={5}>
                        <div className="space-y-3">
                          <div>
                            <span className="font-semibold">完整内容：</span>
                            <p className="mt-1 whitespace-pre-wrap">
                              {item.content}
                            </p>
                          </div>
                          <div className="text-ink-secondary flex gap-6 text-sm">
                            <span>用户：{item.userId}</span>
                            {item.cultivatorName && (
                              <span>
                                角色：{item.cultivatorName}
                                {item.cultivatorRealm &&
                                  ` (${item.cultivatorRealm})`}
                              </span>
                            )}
                          </div>
                          <div>
                            <label
                              htmlFor={`feedback-admin-message-${item.id}`}
                              className="text-ink-secondary text-sm"
                            >
                              管理员留言（会附在站内信中）
                            </label>
                            <div className="mt-1">
                              <Textarea
                                size="sm"
                                rows={3}
                                id={`feedback-admin-message-${item.id}`}
                                placeholder="可选：填写给用户的说明、处理结果或补偿原因"
                                value={adminMessages[item.id] ?? ''}
                                onChange={(e) =>
                                  setAdminMessages((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                maxLength={1000}
                              />
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <span className="text-ink-secondary text-sm">
                              状态：
                            </span>
                            {(
                              [
                                'pending',
                                'processing',
                                'resolved',
                                'closed',
                              ] as FeedbackStatus[]
                            ).map((s) => (
                              <Button
                                key={s}
                                disabled={updatingId === item.id}
                                onClick={() => updateStatus(item.id, s)}
                                variant={
                                  item.status === s ? 'primary' : 'secondary'
                                }
                              >
                                {s === 'resolved'
                                  ? `${STATUS_LABELS[s]} (+8000灵石)`
                                  : STATUS_LABELS[s]}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="text-ink-secondary flex items-center justify-between text-sm">
          <span>
            共 {total} 条，第 {page} / {totalPages} 页
          </span>
          <Pagination.Root>
            <Pagination.Previous
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            />
            <Pagination.Next
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            />
          </Pagination.Root>
        </div>
      )}
    </div>
  );
}
