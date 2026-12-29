import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  Dialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { TextareaField } from '@app/components/design-system/input';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { WorldChatMessageItem } from '@app/components/feature/world-chat/WorldChatMessageItem';
import { mergeWorldChatMessages } from '@app/components/feature/world-chat/worldChatFeedHelpers';
import { AdminPageHeader } from '../_components/AdminPage';

import { apiFetch } from '@app/lib/api/fetch';
import {
  MAX_WORLD_CHAT_MUTE_ACCOUNTS,
  type AdminWorldChatAction,
  type AdminWorldChatBatchMuteRequest,
  type AdminWorldChatMessagesResponse,
  type AdminWorldChatMute,
} from '@daoyou/contracts/admin/world-chat';
import type {
  RedPacketSummary,
  WorldChatMessageDTO,
  WorldChatPagination,
} from '@daoyou/contracts/world-chat';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

type ReadMode = 'latest' | 'before' | 'after' | 'around' | 'sync';
const API = '/api/admin/world-chat';
const WINDOW_SIZE = 150;
const emptyPagination: WorldChatPagination = {
  beforeCursor: null,
  afterCursor: null,
  hasMore: false,
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, { cache: 'no-store', ...init });
  const payload = await response.json();
  if (!response.ok || !payload.success)
    throw new Error(payload.error || '操作失败，请重试');
  return payload as T;
}

function dateLabel(createdAt: string) {
  return new Date(createdAt).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export default function AdminWorldChatPage() {
  const { add: addToast } = Toast.useToastManager();
  const [messages, setMessages] = useState<WorldChatMessageDTO[]>([]);
  const [pagination, setPagination] = useState(emptyPagination);
  const [mutes, setMutes] = useState<Record<string, AdminWorldChatMute>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const [target, setTarget] = useState<WorldChatMessageDTO | null>(null);
  const [selectedAccounts, setSelectedAccounts] = useState<Map<
    string,
    string
  > | null>(null);
  const [reviewBatch, setReviewBatch] = useState(false);
  const muteRevision = useRef(0);
  const [action, setAction] = useState<AdminWorldChatAction['action'] | null>(
    null,
  );
  const [packet, setPacket] = useState<RedPacketSummary | null>(null);
  const [now, setNow] = useState(Date.now);
  const listRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ messages, pagination });
  const busy = useRef(false);
  const mounted = useRef(true);
  const following = useRef(true);
  const pendingPosition = useRef<{
    id?: string;
    offset?: number;
    bottom?: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    stateRef.current = { messages, pagination };
  }, [messages, pagination]);

  const read = useCallback(
    async (mode: ReadMode, messageId?: string, signal?: AbortSignal) => {
      if (busy.current) return;
      const current = stateRef.current;
      const requestedMuteRevision = muteRevision.current;
      const query = new URLSearchParams({ pageSize: '50', channel: 'world' });
      if (mode === 'before' && current.pagination.beforeCursor)
        query.set('beforeCursor', current.pagination.beforeCursor);
      if (
        (mode === 'after' || mode === 'sync') &&
        current.pagination.afterCursor
      )
        query.set('afterCursor', current.pagination.afterCursor);
      if (mode === 'around' && messageId)
        query.set('aroundMessageId', messageId);
      const list = listRef.current;
      const firstVisible = list
        ? Array.from(
            list.querySelectorAll<HTMLElement>('[data-message-id]'),
          ).find(
            (node) =>
              node.getBoundingClientRect().bottom >
              list.getBoundingClientRect().top,
          )
        : undefined;
      const anchor =
        firstVisible && list
          ? {
              id: firstVisible.dataset.messageId,
              offset:
                firstVisible.getBoundingClientRect().top -
                list.getBoundingClientRect().top,
            }
          : null;
      busy.current = true;
      if (mode !== 'sync') setLoading(true);
      try {
        const result = await request<AdminWorldChatMessagesResponse>(
          `${API}/messages?${query}`,
          { signal },
        );
        if (!mounted.current || signal?.aborted) return;
        const replace = mode === 'latest' || mode === 'around';
        const merged = replace
          ? result.data
          : mergeWorldChatMessages(current.messages, result.data);
        const windowed =
          mode === 'before'
            ? merged.slice(-WINDOW_SIZE)
            : merged.slice(0, WINDOW_SIZE);
        const nextPagination = {
          ...result.pagination,
          beforeCursor: windowed.at(-1)?.sequence.toString() ?? null,
          afterCursor: windowed[0]?.sequence.toString() ?? null,
          hasMoreBefore:
            mode === 'before' || replace
              ? Boolean(
                  result.pagination.hasMoreBefore ?? result.pagination.hasMore,
                )
              : Boolean(
                  current.pagination.hasMoreBefore ||
                  merged.length > WINDOW_SIZE,
                ),
          hasMoreAfter:
            mode === 'before'
              ? Boolean(
                  current.pagination.hasMoreAfter ||
                  merged.length > WINDOW_SIZE,
                )
              : Boolean(result.pagination.hasMoreAfter),
        };
        pendingPosition.current =
          mode === 'latest' || (mode === 'sync' && following.current)
            ? { bottom: true }
            : mode === 'around'
              ? { id: messageId, offset: 60 }
              : anchor;
        stateRef.current = { messages: windowed, pagination: nextPagination };
        setMessages(windowed);
        setPagination(nextPagination);
        if (requestedMuteRevision === muteRevision.current)
          setMutes((previous) => {
            const next = { ...previous };
            for (const message of result.data)
              delete next[message.senderUserId];
            return { ...next, ...result.mutes };
          });
        setError('');
        if (mode === 'around' && messageId) setHighlight(messageId);
      } catch (cause) {
        if (mounted.current && !signal?.aborted)
          setError(cause instanceof Error ? cause.message : '聊天记录读取失败');
      } finally {
        busy.current = false;
        if (mounted.current && !signal?.aborted) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const initial = window.setTimeout(
      () => void read('latest', undefined, controller.signal),
      0,
    );
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (
        document.visibilityState === 'visible' &&
        following.current &&
        !stateRef.current.pagination.hasMoreAfter
      )
        void read('sync', undefined, controller.signal);
    }, 5_000);
    return () => {
      mounted.current = false;
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [read]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const position = pendingPosition.current;
    if (!list || !position) return;
    if (position.bottom) list.scrollTop = list.scrollHeight;
    else {
      const row = Array.from(
        list.querySelectorAll<HTMLElement>('[data-message-id]'),
      ).find((node) => node.dataset.messageId === position.id);
      if (row)
        list.scrollTop +=
          row.getBoundingClientRect().top -
          list.getBoundingClientRect().top -
          (position.offset ?? 0);
    }
    pendingPosition.current = null;
  }, [messages]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), 2_000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  function locate(id: string) {
    const row = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [],
    ).find((node) => node.dataset.messageId === id);
    if (row) {
      row.scrollIntoView({ block: 'center' });
      setHighlight(id);
    } else void read('around', id);
  }

  function toggleAccount(message: WorldChatMessageDTO) {
    setSelectedAccounts((previous) => {
      if (!previous) return previous;
      const next = new Map(previous);
      if (next.has(message.senderUserId)) next.delete(message.senderUserId);
      else if (next.size < MAX_WORLD_CHAT_MUTE_ACCOUNTS)
        next.set(message.senderUserId, message.senderName);
      return next;
    });
  }

  const chronological = [...messages].reverse();
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="世界聊天"
        description="可查看近 30 天的消息。点击玩家姓名或「管理」可禁言账号，最长 24 小时，期间仍可查看聊天。"
        actions={
          <>
            <Button variant="primary" onClick={() => setAction('announce')}>
              系统发言
            </Button>
            <Button variant="secondary" onClick={() => setAction('clear')}>
              清屏
            </Button>
          </>
        }
      />
      <section
        className="border-ink/15 overflow-hidden rounded-lg border"
        aria-label="世界聊天频道"
      >
        <div className="border-ink/15 bg-paper-2 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-sm">
            世界频道 ·{' '}
            {pagination.hasMoreAfter ? '历史记录' : '最新消息（每 5 秒更新）'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {selectedAccounts ? (
              <>
                <Button
                  variant="primary"
                  disabled={!selectedAccounts.size}
                  onClick={() => setReviewBatch(true)}
                >
                  禁言所选账号（{selectedAccounts.size}）
                </Button>
                <Button onClick={() => setSelectedAccounts(null)}>
                  取消选择
                </Button>
              </>
            ) : (
              <Button onClick={() => setSelectedAccounts(new Map())}>
                批量禁言
              </Button>
            )}
            <Button disabled={loading} onClick={() => void read('latest')}>
              回到最新
            </Button>
          </div>
        </div>
        {selectedAccounts && (
          <p className="text-ink-secondary px-3 pt-2 text-sm">
            勾选要禁言的发言账号，最多 {MAX_WORLD_CHAT_MUTE_ACCOUNTS}{' '}
            个。同一账号只计一次。
          </p>
        )}
        {error ? (
          <ContentState
            kind="error"
            action={
              <Button disabled={loading} onClick={() => void read('latest')}>
                重试
              </Button>
            }
          >
            {error}
          </ContentState>
        ) : null}
        <VerticalScroll
          label="世界频道消息"
          ref={listRef}
          className="h-[calc(100dvh-22rem)] min-h-80 md:h-[calc(100dvh-17rem)]"
          contentClassName="px-3 py-2 md:px-5"
          onScroll={() => {
            const list = listRef.current;
            if (list)
              following.current =
                list.scrollHeight - list.scrollTop - list.clientHeight < 80;
            if (
              list &&
              list.scrollTop < 40 &&
              stateRef.current.pagination.hasMoreBefore &&
              !busy.current
            )
              void read('before');
          }}
        >
          <div className="text-center">
            <Button
              disabled={loading || !pagination.hasMoreBefore}
              onClick={() => void read('before')}
            >
              {loading
                ? '正在读取……'
                : pagination.hasMoreBefore
                  ? '加载更早消息'
                  : '已到最早记录'}
            </Button>
          </div>
          {!loading && !messages.length ? (
            <ContentState kind="empty">世界频道暂无记录</ContentState>
          ) : null}
          {chronological.map((message, index) => {
            const previous = chronological[index - 1];
            const date = dateLabel(message.createdAt);
            const mute = mutes[message.senderUserId];
            const muted = mute && +new Date(mute.expiresAt) > now;
            return (
              <Fragment key={message.id}>
                {!previous || dateLabel(previous.createdAt) !== date ? (
                  <p className="text-ink-secondary my-3 text-center text-xs">
                    {date}
                  </p>
                ) : null}
                {selectedAccounts &&
                  message.senderCultivatorId &&
                  message.senderUserId !== 'system' && (
                    <label className="text-ink-secondary mt-1 inline-flex min-h-9 items-center gap-2 text-sm">
                      <Checkbox
                        checked={selectedAccounts.has(message.senderUserId)}
                        disabled={
                          !selectedAccounts.has(message.senderUserId) &&
                          selectedAccounts.size >= MAX_WORLD_CHAT_MUTE_ACCOUNTS
                        }
                        onCheckedChange={() => toggleAccount(message)}
                      />
                      选择 {message.senderName}
                    </label>
                  )}
                <WorldChatMessageItem
                  message={message}
                  readOnly
                  onModerateSender={setTarget}
                  onLocateReply={locate}
                  highlighted={highlight === message.id}
                  onSelectRedPacket={() => {
                    if ('packet' in message.payload)
                      setPacket(message.payload.packet);
                  }}
                />
                {muted ? (
                  <p className="text-crimson mb-2 ml-9 text-xs">
                    已禁言 · 至{' '}
                    {new Date(mute.expiresAt).toLocaleString('zh-CN')} ·{' '}
                    {mute.reason}
                  </p>
                ) : null}
              </Fragment>
            );
          })}
          {pagination.hasMoreAfter ? (
            <div className="text-center">
              <Button disabled={loading} onClick={() => void read('after')}>
                加载较新消息
              </Button>
            </div>
          ) : null}
        </VerticalScroll>
      </section>
      {action && (
        <ChannelActionDialog
          action={action}
          onClose={() => setAction(null)}
          onSuccess={() => {
            addToast({
              title: action === 'clear' ? '世界频道已清屏' : '系统消息已发送',
              type: 'success',
            });
            setAction(null);
            void read('latest');
          }}
        />
      )}
      {reviewBatch && selectedAccounts && (
        <BatchMuteDialog
          accounts={selectedAccounts}
          onClose={() => setReviewBatch(false)}
          onSuccess={(updated) => {
            muteRevision.current++;
            setMutes((previous) => ({ ...previous, ...updated }));
            setReviewBatch(false);
            setSelectedAccounts(null);
            addToast({
              title: `已禁言 ${Object.keys(updated).length} 个账号`,
              type: 'success',
            });
          }}
        />
      )}
      {target ? (
        <ModerationDialog
          key={target.senderUserId}
          message={target}
          now={now}
          onClose={() => setTarget(null)}
          onChanged={(mute) => {
            muteRevision.current++;
            setMutes((previous) => {
              const next = { ...previous };
              if (mute) next[target.senderUserId] = mute;
              else delete next[target.senderUserId];
              return next;
            });
            addToast({
              title: mute ? '已禁言该账号' : '已解除该账号禁言',
              type: 'success',
            });
          }}
        />
      ) : null}
      {packet ? (
        <Dialog.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) setPacket(null);
          }}
        >
          <Dialog.Surface
            title="灵石红包"
            footer={
              <DialogActions>
                <Dialog.Close render={<Button variant="secondary" />}>
                  关闭
                </Dialog.Close>
              </DialogActions>
            }
          >
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-ink-secondary">祝福语</dt>
                <dd>{packet.greeting}</dd>
              </div>
              <div>
                <dt className="text-ink-secondary">总额 / 剩余份数</dt>
                <dd className="font-mono">
                  {packet.amount.toLocaleString()} / {packet.remainingCount}（共{' '}
                  {packet.count} 份）
                </dd>
              </div>
              <div>
                <dt className="text-ink-secondary">状态</dt>
                <dd>
                  {packet.status === 'open'
                    ? '可领取'
                    : packet.status === 'expired'
                      ? '已过期'
                      : '已领完'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-secondary">到期时间</dt>
                <dd className="font-mono">
                  {new Date(packet.expiresAt).toLocaleString('zh-CN')}
                </dd>
              </div>
            </dl>
          </Dialog.Surface>
        </Dialog.Root>
      ) : null}
    </div>
  );
}

function ChannelActionDialog({
  action,
  onClose,
  onSuccess,
}: {
  action: AdminWorldChatAction['action'];
  onClose(): void;
  onSuccess(): void;
}) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [clientMessageId, setClientMessageId] = useState(() =>
    crypto.randomUUID(),
  );
  const clear = action === 'clear';
  async function submit() {
    if (pending || (!clear && !text.trim())) return;
    setPending(true);
    setError('');
    try {
      const body: AdminWorldChatAction = clear
        ? { action, clientMessageId }
        : { action, clientMessageId, text: text.trim() };
      await request(API + '/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      onSuccess();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试');
      setPending(false);
    }
  }
  return (
    <AlertDialog.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Surface
        title={clear ? '清屏世界频道' : '世界频道系统发言'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              取消
            </AlertDialog.Close>
            <Button
              variant="primary"
              loading={pending}
              disabled={!clear && !text.trim()}
              onClick={() => void submit()}
            >
              {clear ? '确认清屏' : '以系统身份发送'}
            </Button>
          </DialogActions>
        }
      >
        {clear ? (
          <p>
            所有玩家将立即看不到此前的世界频道消息。后台仍可查阅最近 30
            天的记录。
          </p>
        ) : (
          <TextareaField
            label="发言内容"
            hint="世界频道的所有玩家都将看到这条系统消息，最多 500 字。"
            maxLength={500}
            value={text}
            disabled={pending}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setText(value);
              setClientMessageId(crypto.randomUUID());
            }}
          />
        )}
        {error && (
          <p role="alert" className="text-crimson mt-2 text-sm">
            {error}
          </p>
        )}
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}

function ModerationDialog({
  message,
  now,
  onClose,
  onChanged,
}: {
  message: WorldChatMessageDTO;
  now: number;
  onClose(): void;
  onChanged(mute: AdminWorldChatMute | null): void;
}) {
  const [mute, setMute] = useState<AdminWorldChatMute | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('60');
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setReady(false);
      void request<{ success: true; data: AdminWorldChatMute | null }>(
        `${API}/mutes/${encodeURIComponent(message.senderUserId)}`,
        { signal: controller.signal },
      )
        .then((response) => {
          if (!controller.signal.aborted) {
            setMute(response.data);
            setReady(true);
            setError('');
          }
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error ? cause.message : '禁言状态读取失败',
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [message.senderUserId, attempt]);

  async function submit(unmute = false) {
    if (pending || loading || !ready) return;
    setPending(true);
    setError('');
    try {
      const result = await request<{
        success: true;
        data: AdminWorldChatMute | null;
      }>(`${API}/mutes/${encodeURIComponent(message.senderUserId)}`, {
        method: unmute ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(unmute
          ? {}
          : {
              body: JSON.stringify({
                reason: reason.trim(),
                durationMinutes: Number(duration),
              }),
            }),
      });
      onChanged(result.data);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试');
    } finally {
      setPending(false);
    }
  }
  const active = mute && +new Date(mute.expiresAt) > now;
  return (
    <AlertDialog.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Surface
        title={`发言管理 · ${message.senderName}`}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              取消
            </AlertDialog.Close>
            {active ? (
              <Button
                loading={pending}
                disabled={loading}
                onClick={() => void submit(true)}
              >
                解除禁言
              </Button>
            ) : null}
            <Button
              variant="primary"
              loading={pending}
              disabled={loading || !ready || !reason.trim()}
              onClick={() => void submit()}
            >
              {active ? '更新禁言' : '确认禁言'}
            </Button>
          </DialogActions>
        }
      >
        <div className="space-y-4">
          <p className="text-ink-secondary text-sm">
            禁言作用于该账号的所有角色，仅限制世界频道发言，最长 24
            小时，到期自动解除。
          </p>
          {loading ? (
            <p className="text-sm">正在读取禁言状态……</p>
          ) : active ? (
            <div className="border-crimson/20 bg-crimson/5 space-y-1 border p-3 text-sm">
              <p>
                当前禁言：至 {new Date(mute.expiresAt).toLocaleString('zh-CN')}
              </p>
              <p className="break-words">原因：{mute.reason}</p>
            </div>
          ) : (
            <p className="text-sm">当前未禁言</p>
          )}
          {error ? (
            <ContentState
              kind="error"
              action={
                <Button onClick={() => setAttempt((value) => value + 1)}>
                  重新读取
                </Button>
              }
            >
              {error}
            </ContentState>
          ) : null}
          <MuteFields
            duration={duration}
            setDuration={setDuration}
            reason={reason}
            setReason={setReason}
            disabled={loading || pending}
          />
        </div>
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}

function MuteFields({
  duration,
  setDuration,
  reason,
  setReason,
  disabled,
}: {
  duration: string;
  setDuration(value: string): void;
  reason: string;
  setReason(value: string): void;
  disabled: boolean;
}) {
  return (
    <>
      <SelectField
        label="禁言时长"
        value={duration}
        onValueChange={setDuration}
        disabled={disabled}
      >
        <SelectOption value="5">5 分钟</SelectOption>
        <SelectOption value="30">30 分钟</SelectOption>
        <SelectOption value="60">1 小时</SelectOption>
        <SelectOption value="360">6 小时</SelectOption>
        <SelectOption value="720">12 小时</SelectOption>
        <SelectOption value="1440">24 小时</SelectOption>
      </SelectField>
      <TextareaField
        label="禁言原因"

        rows={3}
        maxLength={200}
        value={reason}
        onChange={(event) => setReason(event.currentTarget.value)}
        disabled={disabled}
        placeholder="说明违规行为，最多 200 字"
      />
    </>
  );
}

function BatchMuteDialog({
  accounts,
  onClose,
  onSuccess,
}: {
  accounts: Map<string, string>;
  onClose(): void;
  onSuccess(mutes: Record<string, AdminWorldChatMute>): void;
}) {
  const [duration, setDuration] = useState('60');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (pending || !accounts.size || !reason.trim()) return;
    setPending(true);
    setError('');
    try {
      const body: AdminWorldChatBatchMuteRequest = {
        userIds: [...accounts.keys()],
        durationMinutes: Number(duration),
        reason: reason.trim(),
      };
      const result = await request<{
        data: Record<string, AdminWorldChatMute>;
      }>(API + '/mutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      onSuccess(result.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '批量禁言失败，请重试');
      setPending(false);
    }
  }

  return (
    <AlertDialog.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Surface
        title={`批量禁言 · ${accounts.size} 个账号`}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              返回选择
            </AlertDialog.Close>
            <Button
              variant="primary"
              loading={pending}
              disabled={!reason.trim()}
              onClick={() => void submit()}
            >
              确认禁言 {accounts.size} 个账号
            </Button>
          </DialogActions>
        }
      >
        <div className="space-y-4">
          <ul
            aria-label="所选账号"
            className="battle-scroll max-h-36 space-y-1 overflow-auto text-sm"
          >
            {[...accounts].map(([id, name]) => (
              <li key={id}>
                {name}{' '}
                <span className="text-ink-secondary font-mono text-xs">
                  #{id.slice(-8)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-ink-secondary text-sm">
            所选账号的所有角色都将被限制在世界频道发言。已有禁言将按本次原因和时长重新计时。
          </p>
          <MuteFields
            duration={duration}
            setDuration={setDuration}
            reason={reason}
            setReason={setReason}
            disabled={pending}
          />
          {error && (
            <p role="alert" className="text-crimson text-sm">
              {error}
            </p>
          )}
        </div>
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}
