import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { CountBadge } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Toast } from '@app/components/design-system/toast';
import { ChatAvatar } from '@app/components/feature/chat/ChatAvatar';
import { useChatViewport } from '@app/components/feature/chat/useChatViewport';
import { AvatarPresence } from '@app/components/feature/cultivator/AvatarPresence';
import { FriendTargetModal } from '@app/components/feature/friends';
import {
  socialRequest,
  useSocialQuery,
} from '@app/components/feature/friends/socialApi';
import '@app/components/feature/world-chat/worldChatViewport.css';
import { GameLoadingState, GameSceneFrame } from '@app/components/game-shell';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
import { useAuth } from '@app/lib/auth/useAuth';
import { cn } from '@app/lib/cn';
import {
  usePlayerSession,
  useUnreadMailCount,
} from '@app/lib/resources/player';
import { SYSTEM_MAIL_CONVERSATION_ID } from '@app/lib/social/mailNavigation';
import type {
  DirectConversationDTO,
  DirectConversationsPage,
} from '@daoyou/contracts/direct-messages';
import type {
  FriendCultivatorSummary,
  FriendListEntry,
  FriendListResponse,
  FriendRequestDTO,
} from '@daoyou/contracts/friends';
import { Activity, lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { DirectChatPanel } from './components/DirectChatPanel';
import { FriendDetailsModal } from './components/FriendDetailsModal';
import {
  FriendsManagement,
  type FriendsManagementTab,
} from './components/FriendsManagement';

const SystemMailPanel = lazy(async () => ({
  default: (await import('./components/SystemMailPanel')).SystemMailPanel,
}));
type Contact = {
  key: string;
  name: string;
  friend?: FriendListEntry;
  conversation?: DirectConversationDTO;
};
const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
});
function contactTime(value: string) {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? timeFormatter.format(date)
    : `${date.getMonth() + 1}/${date.getDate()}`;
}

export default function FriendsPage() {
  const { user } = useAuth();
  const actorId = usePlayerSession().data?.activeCultivator?.id;
  const identity = `${user?.id}:${actorId}`;
  return <FriendsWorkspace key={identity} identity={identity} />;
}

function FriendsWorkspace({ identity }: { identity: string }) {
  const [params, setParams] = useSearchParams();
  const unreadMailCount = useUnreadMailCount() ?? 0;
  const conversationId = params.get('chat');
  const isSystemMail = conversationId === SYSTEM_MAIL_CONVERSATION_ID;
  const directConversationId = isSystemMail ? null : conversationId;
  const [mailVisited, setMailVisited] = useState(isSystemMail);
  // Browser navigation can select mail without a row click.
  if (isSystemMail && !mailVisited) setMailVisited(true);
  const [visited, setVisited] = useState<string[]>(() =>
    directConversationId ? [directConversationId] : [],
  );
  const visiblePanels = [
    ...visited.filter((id) => id !== directConversationId),
    ...(directConversationId ? [directConversationId] : []),
  ];
  const managementValue = params.get('manage') ?? params.get('tab');
  const management = ['find', 'requests', 'blocks', 'blacklist'].includes(
    managementValue ?? '',
  )
    ? (managementValue as FriendsManagementTab)
    : null;
  const friends = useSocialQuery<FriendListResponse>('/api/friends');
  const friendPresence = new Map<string, boolean | null>(
    friends.error
      ? []
      : friends.data?.friends.map(({ id, online }) => [id, online]),
  );
  const conversations = useSocialQuery<DirectConversationsPage>(
    '/api/direct-messages/conversations',
  );
  const requests = useSocialQuery<{ requests: FriendRequestDTO[] }>(
    '/api/friends/requests',
  );
  const [olderConversations, setOlderConversations] = useState<
    DirectConversationDTO[]
  >([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(
    undefined,
  );
  const [opening, setOpening] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [focusedConversation, setFocusedConversation] =
    useState<DirectConversationDTO | null>(null);
  const onConversation = useCallback(
    (conversation: DirectConversationDTO) =>
      setFocusedConversation(conversation),
    [],
  );
  const [friendDetails, setFriendDetails] =
    useState<FriendCultivatorSummary | null>(null);
  const [details, setDetails] = useState<DirectConversationDTO | null>(null);
  const { add: addToast } = Toast.useToastManager();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const { height, keyboardViewport } = useChatViewport(workspaceRef);
  const nextCursor =
    olderCursor === undefined
      ? conversations.data?.pagination.nextCursor
      : olderCursor;
  const allConversations = [
    ...new Map(
      [
        ...olderConversations,
        ...(conversations.data?.conversations ?? []),
        ...(focusedConversation?.id === conversationId &&
        !conversations.data?.conversations.some(
          (item) => item.id === conversationId,
        )
          ? [focusedConversation]
          : []),
      ].map((item) => [item.id, item]),
    ).values(),
  ];
  const currentActorId = usePlayerSession().data?.activeCultivator?.id;
  const contacts: Contact[] = [];
  const represented = new Set<string>();
  for (const friend of friends.data?.friends ?? []) {
    const conversation = allConversations.find(
      (item) =>
        item.peer.cultivatorId === friend.id &&
        item.myCultivatorId === currentActorId,
    );
    if (conversation) represented.add(conversation.id);
    contacts.push({ key: friend.id, name: friend.name, friend, conversation });
  }
  contacts.sort(
    (a, b) =>
      (b.conversation?.updatedAt ?? '').localeCompare(
        a.conversation?.updatedAt ?? '',
      ) || a.name.localeCompare(b.name, 'zh-CN'),
  );
  const history: Contact[] = allConversations
    .filter((item) => !represented.has(item.id))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((conversation) => ({
      key: conversation.id,
      name: conversation.peer.name,
      conversation,
    }));
  const incoming =
    requests.data?.requests.filter(
      (item) => item.direction === 'incoming' && item.status === 'pending',
    ).length ?? 0;
  const error = friends.error || conversations.error || requests.error;
  const detailFriend =
    friendDetails ??
    friends.data?.friends.find(
      (friend) =>
        details &&
        details.myCultivatorId === currentActorId &&
        friend.id === details.peer.cultivatorId,
    );

  function selectChat(id: string | null) {
    if (id === SYSTEM_MAIL_CONVERSATION_ID) setMailVisited(true);
    else if (id)
      setVisited((previous) =>
        [...previous.filter((value) => value !== id), id].slice(-4),
      );
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (id) next.set('chat', id);
      else next.delete('chat');
      next.delete('tab');
      next.delete('composeTo');
      next.delete('conversation');
      return next;
    });
  }
  function manage(tab: FriendsManagementTab | null) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('tab');
        if (tab) next.set('manage', tab);
        else next.delete('manage');
        return next;
      },
      { replace: true },
    );
  }
  function closeDetails() {
    setDetails(null);
    setFriendDetails(null);
  }
  async function openContact(contact: Contact) {
    if (opening) return;
    if (contact.conversation) {
      selectChat(contact.conversation.id);
      return;
    }
    if (!contact.friend) return;
    if (contact.friend.status !== 'active') {
      setFriendDetails(contact.friend);
      return;
    }
    setOpening(contact.key);
    try {
      const result = await socialRequest<{
        conversation: DirectConversationDTO;
      }>('/api/direct-messages/conversations', {
        cultivatorId: contact.friend.id,
      });
      selectChat(result.conversation.id);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '暂时无法私聊',
        type: 'warning',
      });
    } finally {
      setOpening(null);
    }
  }
  async function loadOlder() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await apiFetch(
        `/api/direct-messages/conversations?beforeCursor=${encodeURIComponent(nextCursor)}&limit=50`,
      );
      const result = (await response.json()) as DirectConversationsPage & {
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || '会话读取失败');
      setOlderConversations((previous) => [
        ...new Map(
          [...previous, ...result.conversations].map((item) => [item.id, item]),
        ).values(),
      ]);
      setOlderCursor(result.pagination.nextCursor);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '会话读取失败',
        type: 'warning',
      });
    } finally {
      setLoadingOlder(false);
    }
  }
  function contactRow(contact: Contact) {
    const conversation = contact.conversation;
    const active = conversation?.id === conversationId;
    const last = conversation?.lastMessage;
    const online = contact.friend
      ? friendPresence.get(contact.friend.id)
      : undefined;
    const presenceLabel =
      typeof online === 'boolean' ? (online ? '在线' : '离线') : null;
    const preview =
      contact.friend && contact.friend.status !== 'active'
        ? '道途已结束 · 查看资料'
        : last
          ? last.expired
            ? '消息正文已不可用'
            : `${last.mine ? '你：' : ''}${last.text ?? ''}`
          : contact.friend
            ? `${contact.friend.realm} ${contact.friend.realmStage}`
            : conversation?.unavailableReason || '暂无消息';
    const portrait = contact.friend?.portrait ?? conversation?.peer.portrait;
    return (
      <button
        type="button"
        key={contact.key}
        aria-label={`与${contact.name}私聊${presenceLabel ? `，${presenceLabel}` : ''}${conversation?.unreadCount ? `，${conversation.unreadCount}条未读` : ''}`}
        aria-current={active ? 'true' : undefined}
        disabled={!!opening}
        onClick={() => void openContact(contact)}
        className={cn(
          'focus-visible:outline-crimson flex w-full min-w-0 items-center gap-2.5 px-2.5 py-3 text-left disabled:opacity-50',
          active ? 'bg-ink/5 text-crimson' : 'hover:bg-ink/4 text-ink',
        )}
      >
        <AvatarPresence className="size-9" online={online || undefined}>
          <ChatAvatar
            name={contact.name}
            portrait={portrait}
            className={cn('size-full text-base', active && 'bg-crimson/8')}
          />
        </AvatarPresence>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-semibold">{contact.name}</span>
            {conversation?.lastMessage ? (
              <time
                className="text-ink-secondary shrink-0 font-mono text-xs"
                dateTime={last!.createdAt}
              >
                {contactTime(last!.createdAt)}
              </time>
            ) : null}
          </span>
          <span className="mt-1 flex items-center justify-between gap-2">
            <span className="text-ink-secondary truncate text-xs">
              {opening === contact.key ? '正在接续……' : preview}
            </span>
            <CountBadge count={conversation?.unreadCount ?? 0} aria-hidden />
          </span>
        </span>
      </button>
    );
  }

  return (
    <GameSceneFrame description="与道友私聊，查看系统传音与邮件附件。">
      <div style={{ height }}>
        <div
          ref={workspaceRef}
          className="direct-chat-workspace"
          data-keyboard={keyboardViewport ? '' : undefined}
          style={
            keyboardViewport
              ? { top: keyboardViewport.top, height: keyboardViewport.height }
              : undefined
          }
        >
          <aside
            aria-label="道友列表"
            className={cn(
              'border-ink/15 min-h-0 min-w-0 flex-col md:w-60 md:shrink-0 md:border-r md:border-dashed md:pr-3',
              conversationId ? 'hidden md:flex' : 'flex flex-1 md:flex-none',
            )}
          >
            <div className="flex shrink-0 items-center justify-between gap-1 pb-2">
              <span className="font-semibold">
                道友{' '}
                <span className="text-ink-secondary font-mono text-xs">
                  {friends.data?.friends.length ?? '—'}
                </span>
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => manage('requests')}
                >
                  申请
                  {incoming ? (
                    <span className="text-crimson ml-1 font-mono">
                      {incoming}
                    </span>
                  ) : null}
                </Button>
                <Button
                  variant="primary"
                  className="min-h-11"
                  onClick={() => manage('find')}
                >
                  结缘
                </Button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectChat(SYSTEM_MAIL_CONVERSATION_ID)}
              aria-label={`系统传音${unreadMailCount ? `，${unreadMailCount}封未读` : ''}`}
              aria-current={isSystemMail ? 'true' : undefined}
              className={cn(
                'border-ink/15 focus-visible:outline-crimson mb-2 flex shrink-0 items-center gap-2.5 border-b border-dashed px-2.5 py-3 text-left',
                isSystemMail
                  ? 'bg-ink/5 text-crimson'
                  : 'hover:bg-ink/4 text-ink',
              )}
            >
              <span className="bg-ink/5 text-ink-secondary flex size-9 shrink-0 items-center justify-center rounded-full">
                <GameIcon value="📨" className="text-lg" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">系统传音</span>
                  <CountBadge count={unreadMailCount} aria-hidden />
                </span>
                <span className="text-ink-secondary mt-1 block text-xs">
                  系统通知与奖励
                </span>
              </span>
            </button>
            <VerticalScroll
              label="好友与最近会话"
              className="flex-1"
              contentClassName="pr-2"
            >
              {error ? (
                <ContentState
                  kind="error"
                  action={
                    <Button
                      onClick={() => {
                        void friends.reload();
                        void conversations.reload();
                        void requests.reload();
                      }}
                    >
                      重试
                    </Button>
                  }
                >
                  {error}
                </ContentState>
              ) : null}
              {friends.loading && !friends.data ? (
                <GameLoadingState
                  message="正在翻阅道友名录……"
                  variant="inline"
                />
              ) : null}
              {contacts.map(contactRow)}
              {history.length > 0 ? (
                <>
                  <p className="text-ink-secondary px-2.5 pt-4 pb-1 text-xs">
                    其他会话
                  </p>
                  {history.map(contactRow)}
                </>
              ) : null}
              {!friends.loading &&
              !conversations.loading &&
              !error &&
              contacts.length === 0 &&
              history.length === 0 ? (
                <ContentState kind="empty">
                  还未结识道友，试试上方结缘。
                </ContentState>
              ) : null}
              {nextCursor ? (
                <div className="py-2 text-center">
                  <Button
                    variant="secondary"
                    loading={loadingOlder}
                    onClick={() => void loadOlder()}
                  >
                    更早会话
                  </Button>
                </div>
              ) : null}
            </VerticalScroll>
            <div className="border-ink/15 flex shrink-0 flex-wrap items-center justify-between border-t border-dashed pt-1">
              <span className="text-ink-secondary text-xs md:basis-full">
                私聊记录保留 30 天
              </span>
              <Button
                variant="secondary"
                className="min-h-11"
                onClick={() => manage('blocks')}
              >
                屏蔽管理
              </Button>
              <Button
                variant="secondary"
                className="min-h-11"
                onClick={() => manage('blacklist')}
              >
                断缘录
              </Button>
            </div>
          </aside>
          <section
            aria-label="道友聊天"
            className={cn(
              'min-h-0 min-w-0 flex-1 flex-col md:pl-4',
              conversationId ? 'flex' : 'hidden md:flex',
            )}
          >
            {mailVisited || isSystemMail ? (
              <Activity mode={isSystemMail ? 'visible' : 'hidden'}>
                <Suspense
                  fallback={
                    <GameLoadingState
                      message="正在接收系统传音……"
                      variant="inline"
                    />
                  }
                >
                  <SystemMailPanel
                    onBack={() => selectChat(null)}
                    obscured={
                      !!friendDetails ||
                      !!management ||
                      !!details || !!params.get('addFriend')
                    }
                  />
                </Suspense>
              </Activity>
            ) : null}
            {visiblePanels.map((id) => (
              <Activity
                key={id}
                mode={id === conversationId ? 'visible' : 'hidden'}
              >
                <DirectChatPanel
                  conversationId={id}
                  friendPresence={friendPresence}
                  identity={identity}
                  onBack={() => selectChat(null)}
                  onDetails={setDetails}
                  onConversation={onConversation}
                  obscured={
                    !!friendDetails ||
                    id !== conversationId ||
                    !!management ||
                    !!details ||
                    !!params.get('addFriend')
                  }
                />
              </Activity>
            ))}
            {!conversationId ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
                <span
                  className="bg-ink/5 text-ink-secondary font-heading mb-2 flex size-14 items-center justify-center rounded-full text-2xl"
                  aria-hidden="true"
                >
                  友
                </span>
                <p className="font-semibold">选择会话，接续往来</p>
                <p className="text-ink-secondary text-sm">
                  选择左侧道友开始私聊，或查看置顶的系统传音。
                </p>
              </div>
            ) : null}
          </section>
        </div>
      </div>
      {management ? (
        <FriendsManagement
          tab={management}
          requests={requests}
          onTabChange={manage}
          onClose={() => manage(null)}
        />
      ) : null}
      <FriendTargetModal
        targetId={params.get('addFriend')}
        onClose={() =>
          setParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              next.delete('addFriend');
              return next;
            },
            { replace: true },
          )
        }
      />
      {details || detailFriend ? (
        <FriendDetailsModal
          key={details?.id ?? detailFriend?.id}
          conversation={details}
          friend={detailFriend}
          onClose={closeDetails}
        />
      ) : null}
    </GameSceneFrame>
  );
}
