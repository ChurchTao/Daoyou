import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog } from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';
import { Pagination } from '@app/components/design-system/pagination';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { ChatAvatar } from '@app/components/feature/chat/ChatAvatar';
import {
  socialRequest,
  useSocialQuery,
} from '@app/components/feature/friends/socialApi';
import {
  DIRECT_MESSAGE_COOLDOWN_MS,
  type DirectConversationDTO,
  type DirectMessageDTO,
  type SendDirectMessageRequest,
} from '@daoyou/contracts/direct-messages';
import type {
  FriendListEntry,
  FriendListResponse,
} from '@daoyou/contracts/friends';
import {
  PARTY_APPLICATION_TTL_MS,
  PARTY_CAPACITY,
  type PartyView,
} from '@daoyou/contracts/party';
import { useEffect, useRef, useState } from 'react';

const PAGE_SIZE = 12;

export function PartyFriendInviteDialog({
  party,
  onClose,
}: {
  party: PartyView;
  onClose: () => void;
}) {
  const { data, loading, error, reload } =
    useSocialQuery<FriendListResponse>('/api/friends');
  const [pending, setPending] = useState<string>();
  const [failure, setFailure] = useState<{ id: string; message: string }>();
  const [query, setQuery] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [sentUntil, setSentUntil] = useState<Record<string, number>>({});
  const cooldown = useRef<Promise<void> | null>(null);
  const full = party.members.length >= PARTY_CAPACITY;
  const term = query.trim().toLocaleLowerCase();
  const matches = (data?.friends ?? []).filter(
    (friend) =>
      (!onlineOnly || friend.online) &&
      friend.name.toLocaleLowerCase().includes(term),
  );
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = matches.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const firstExpiry = Math.min(...Object.values(sentUntil));
  useEffect(() => {
    if (!Number.isFinite(firstExpiry)) return;
    const timer = window.setTimeout(
      () => {
        const now = Date.now();
        setSentUntil((current) =>
          Object.fromEntries(
            Object.entries(current).filter(([, expiry]) => expiry > now),
          ),
        );
      },
      Math.max(0, firstExpiry - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [firstExpiry]);
  const busy = useRef(false);
  const requestIds = useRef(new Map<string, string>());

  async function invite(friend: FriendListEntry) {
    if (busy.current || full || sentUntil[friend.id]) return;
    busy.current = true;
    setPending(friend.id);
    setFailure(undefined);
    try {
      const { conversation } = await socialRequest<{
        conversation: DirectConversationDTO;
      }>('/api/direct-messages/conversations', { cultivatorId: friend.id });
      const clientMessageId =
        requestIds.current.get(friend.id) ?? crypto.randomUUID();
      requestIds.current.set(friend.id, clientMessageId);
      await cooldown.current;
      const { message } = await socialRequest<{ message: DirectMessageDTO }>(
        `/api/direct-messages/conversations/${conversation.id}/messages`,
        {
          messageType: 'party_invite',
          clientMessageId,
          partyId: party.id,
        } satisfies SendDirectMessageRequest,
      ).finally(() => {
        cooldown.current = new Promise((resolve) =>
          window.setTimeout(resolve, DIRECT_MESSAGE_COOLDOWN_MS),
        );
      });
      requestIds.current.delete(friend.id);
      const expiresAt = message.partyInvite?.expiresAt;
      if (!expiresAt) throw new Error('邀请已失效，请重新邀请');
      setSentUntil((current) => ({
        ...current,
        [friend.id]: expiresAt,
      }));
    } catch (cause) {
      setFailure({
        id: friend.id,
        message: cause instanceof Error ? cause.message : '邀请发送失败',
      });
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  return (
    <Dialog.Root
      busy={!!pending}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!busy.current) onClose();
          })();
      }}
    >
      <Dialog.Surface
        title="邀请好友"
        footer={
          <div className="flex items-center justify-between gap-2">
            {pages > 1 && (
              <Pagination.Root aria-label="好友列表分页">
                <Pagination.Previous
                  disabled={!currentPage}
                  onClick={() => setPage(currentPage - 1)}
                />
                <Pagination.Count>
                  {currentPage + 1}/{pages}
                </Pagination.Count>
                <Pagination.Next
                  disabled={currentPage + 1 >= pages}
                  onClick={() => setPage(currentPage + 1)}
                />
              </Pagination.Root>
            )}
            <Button
              className="ml-auto min-h-11"
              variant="secondary"
              disabled={!!pending}
              onClick={onClose}
            >
              关闭
            </Button>
          </div>
        }
      >
        <div
          className="flex max-h-[60dvh] min-h-0 flex-col data-[long=true]:h-[60dvh]"
          data-long={(data?.friends.length ?? 0) > PAGE_SIZE}
        >
          <p className="mb-2 shrink-0 text-sm">
            {full ? (
              '队伍已满'
            ) : (
              <>
                空席{' '}
                <span className="font-mono">
                  {PARTY_CAPACITY - party.members.length}
                </span>
              </>
            )}
            <span className="text-ink-secondary">
              {' '}
              · 私聊邀请 {PARTY_APPLICATION_TTL_MS / 60000} 分钟有效
            </span>
          </p>
          {!!data?.friends.length && (
            <div className="border-ink/15 flex shrink-0 items-center gap-3 border-b pb-2">
              <InputField
                type="search"
                containerClassName="flex-1"
                label="搜索好友道号"
                labelClassName="sr-only"
                placeholder="搜索好友道号"
                value={query}
                onValueChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
              <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm">
                <Checkbox
                  className="accent-crimson size-4"
                  checked={onlineOnly}
                  onCheckedChange={(checked) => {
                    setOnlineOnly(checked);
                    setPage(0);
                  }}
                />
                仅在线
              </label>
            </div>
          )}
          {error && (
            <ContentState
              kind="error"
              action={<Button onClick={() => void reload()}>重试</Button>}
            >
              {error}
            </ContentState>
          )}
          {!data && loading && <p role="status">正在读取好友……</p>}
          {data && !data.friends.length && (
            <ContentState kind="empty">暂无好友可邀请。</ContentState>
          )}
          {!!data?.friends.length && !matches.length && (
            <ContentState kind={term ? 'no-results' : 'empty'}>
              {term ? '没有匹配的好友' : '暂无在线好友'}
            </ContentState>
          )}
          <VerticalScroll
            label="好友名单"
            key={`${currentPage}:${term}:${onlineOnly}`}
            contentClassName="pr-2"
          >
            <ul aria-label="好友名单" className="divide-ink-border divide-y">
              {visible.map((friend) => {
                const reason = party.members.some(
                  (member) => member.cultivatorId === friend.id,
                )
                  ? '已在队中'
                  : friend.status !== 'active'
                    ? '无法邀请'
                    : sentUntil[friend.id]
                      ? '已邀请'
                      : null;
                return (
                  <li
                    key={friend.id}
                    className="flex min-h-[3.25rem] items-center gap-2 py-1"
                  >
                    <ChatAvatar
                      name={friend.name}
                      portrait={friend.portrait}
                      className="size-9"
                    />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">
                        {friend.name}
                      </strong>
                      <span className="text-ink-secondary text-xs">
                        {friend.online ? '在线 · ' : ''}
                        {friend.realm}
                        {friend.realmStage}
                      </span>
                      {failure?.id === friend.id && (
                        <p role="alert" className="text-crimson text-xs">
                          {failure.message}
                        </p>
                      )}
                    </div>
                    {reason ? (
                      <span
                        role="status"
                        className={
                          reason === '已邀请'
                            ? 'text-teal text-sm'
                            : 'text-ink-secondary text-sm'
                        }
                      >
                        {reason}
                      </span>
                    ) : (
                      <Button
                        className="min-h-11"
                        disabled={!!pending || full}
                        loading={pending === friend.id}
                        onClick={() => void invite(friend)}
                      >
                        邀请<span className="sr-only">{friend.name}</span>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </VerticalScroll>
        </div>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
