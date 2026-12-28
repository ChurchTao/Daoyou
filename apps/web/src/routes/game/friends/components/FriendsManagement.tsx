import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog } from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { FriendTargetModal } from '@app/components/feature/friends';
import { BlacklistDialog } from '@app/components/feature/friends/BlacklistDialog';
import {
  socialRequest,
  useSocialQuery,
} from '@app/components/feature/friends/socialApi';
import { GameLoadingState } from '@app/components/game-shell';
import { apiFetch } from '@app/lib/api/fetch';
import { usePlayerSession } from '@app/lib/resources/player';
import type {
  FriendRequestDTO,
  FriendSearchResponse,
} from '@daoyou/contracts/friends';
import type {
  SocialBlacklistEntryDTO,
  SocialBlockDTO,
} from '@daoyou/contracts/social';
import { useState } from 'react';

export type FriendsManagementTab = 'find' | 'requests' | 'blocks' | 'blacklist';
export function FriendsManagement({
  tab,
  onTabChange,
  onClose,
  requests,
}: {
  tab: FriendsManagementTab;
  onTabChange: (tab: FriendsManagementTab) => void;
  onClose: () => void;
  requests: {
    data?: { requests: FriendRequestDTO[] };
    error?: string;
    reload: () => Promise<void>;
  };
}) {
  const actor = usePlayerSession().data?.activeCultivator;
  const blocks = useSocialQuery<{ blocks: SocialBlockDTO[] }>(
    tab === 'blocks' ? '/api/social/blocks' : null,
  );
  const blacklist = useSocialQuery<{ entries: SocialBlacklistEntryDTO[] }>(
    tab === 'blacklist' ? '/api/social/blacklist' : null,
  );
  const [blacklistTarget, setBlacklistTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<
    FriendSearchResponse['results'] | null
  >(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [shareLink, setShareLink] = useState('');
  const { add: addToast } = Toast.useToastManager();
  const incoming =
    requests.data?.requests.filter(
      (request) =>
        request.status === 'pending' && request.direction === 'incoming',
    ) ?? [];
  const outgoing =
    requests.data?.requests.filter(
      (request) =>
        request.status === 'pending' && request.direction === 'outgoing',
    ) ?? [];
  const error =
    tab === 'blacklist' ? blacklist.error : requests.error || blocks.error;
  async function action(
    key: string,
    run: () => Promise<unknown>,
    success?: string,
  ) {
    if (busy) return;
    setBusy(key);
    try {
      await run();
      if (success) addToast({ title: success, type: 'success' });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '操作失败',
        type: 'warning',
      });
    } finally {
      setBusy(null);
    }
  }
  async function searchFriends() {
    if (!search.trim() || searchBusy) return;
    setSearchBusy(true);
    try {
      const response = await apiFetch(
        `/api/friends/search?name=${encodeURIComponent(search.trim())}`,
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '寻访失败');
      setResults((result as FriendSearchResponse).results);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '寻访失败',
        type: 'warning',
      });
    } finally {
      setSearchBusy(false);
    }
  }
  async function share() {
    if (!actor) return;
    const url = `${window.location.origin}/game/friends?addFriend=${actor.id}`;
    try {
      await navigator.clipboard.writeText(url);
      addToast({ title: '结缘链接已复制', type: 'success' });
    } catch {
      setShareLink(url);
    }
  }
  const requestRows = (items: FriendRequestDTO[], received: boolean) =>
    items.map((request) => {
      const peer = received ? request.requester : request.recipient;
      return (
        <div
          key={request.id}
          className="border-ink/10 flex flex-wrap items-center justify-between gap-2 border-b border-dashed py-3"
        >
          <div>
            <p>{peer.name}</p>
            <p className="text-ink-secondary text-sm">
              {peer.realm} {peer.realmStage} ·{' '}
              {new Date(request.expiresAt).toLocaleDateString('zh-CN')} 前有效
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {received ? (
              <>
                <Button
                  variant="primary"
                  loading={busy === `${request.id}:accept`}
                  disabled={!!busy}
                  onClick={() =>
                    void action(
                      `${request.id}:accept`,
                      () =>
                        socialRequest(
                          `/api/friends/requests/${request.id}/accept`,
                          { expectedRevision: request.revision },
                        ),
                      '已成为好友',
                    )
                  }
                >
                  接受
                </Button>
                <Button
                  disabled={!!busy}
                  onClick={() =>
                    void action(`${request.id}:reject`, () =>
                      socialRequest(
                        `/api/friends/requests/${request.id}/reject`,
                        { expectedRevision: request.revision },
                      ),
                    )
                  }
                >
                  婉拒
                </Button>
              </>
            ) : (
              <Button
                disabled={!!busy}
                loading={busy === request.id}
                onClick={() =>
                  void action(request.id, () =>
                    socialRequest(
                      `/api/friends/requests/${request.id}/cancel`,
                      { expectedRevision: request.revision },
                    ),
                  )
                }
              >
                撤回
              </Button>
            )}
          </div>
        </div>
      );
    });

  return (
    <>
      <Dialog.Root
        open={!targetId}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Dialog.Surface
          title="道友往来"
          footer={
            <div className="flex justify-end">
              <Button variant="secondary" onClick={onClose}>
                返回聊天
              </Button>
            </div>
          }
        >
          <Tabs.Root
            value={tab}
            onValueChange={(value) =>
              onTabChange(value as FriendsManagementTab)
            }
          >
            <TabStrip
              label="道友管理"
              options={[
                {
                  value: 'find',
                  label: (
                    <span>
                      结识<span className="max-sm:hidden">道友</span>
                    </span>
                  ),
                },
                {
                  value: 'requests',
                  label: (
                    <span>
                      <span className="max-sm:hidden">结缘</span>申请
                      {incoming.length ? ` · ${incoming.length}` : ''}
                    </span>
                  ),
                },
                { value: 'blocks', label: '屏蔽管理' },
                { value: 'blacklist', label: '断缘录' },
              ]}
            />
            <Tabs.Panel value={tab}>
              {error ? (
                <ContentState
                  kind="error"
                  action={
                    <Button
                      onClick={() => {
                        if (tab === 'blacklist') return void blacklist.reload();
                        void requests.reload();
                        void blocks.reload();
                      }}
                    >
                      重试
                    </Button>
                  }
                >
                  {error}
                </ContentState>
              ) : null}
              {tab === 'find' ? (
                <div className="space-y-4 pt-3">
                  <form
                    className="flex flex-col gap-2 sm:flex-row sm:items-end"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void searchFriends();
                    }}
                  >
                    <InputField
                      containerClassName="min-w-0 flex-1"
                      label="寻访道友"
                      placeholder="输入完整道号"
                      value={search}
                      onValueChange={(value) => {
                        setSearch(value);
                        setResults(null);
                      }}
                    />
                    <Button type="submit" loading={searchBusy}>
                      搜索
                    </Button>
                  </form>
                  {results ? (
                    <section aria-label="寻访结果">
                      {results.length ? (
                        results.map((result) => (
                          <div
                            className="border-ink/10 flex flex-wrap items-center justify-between gap-2 border-b border-dashed py-3"
                            key={result.id}
                          >
                            <div>
                              <p>{result.name}</p>
                              <p className="text-ink-secondary text-sm">
                                {result.realm} {result.realmStage} ·{' '}
                                <span className="font-mono">
                                  {result.id.slice(0, 8)}
                                </span>
                              </p>
                            </div>
                            <div className="ml-auto flex items-center gap-1">
                              {result.blacklistedByMe ? (
                                <span className="text-ink-secondary text-sm">
                                  已断绝
                                </span>
                              ) : (
                                <Button
                                  variant="primary"
                                  onClick={() => setBlacklistTarget(result)}
                                >
                                  断绝
                                </Button>
                              )}
                              <Button onClick={() => setTargetId(result.id)}>
                                {result.isFriend
                                  ? '查看好友'
                                  : result.relationship === 'outgoing'
                                    ? '已发申请'
                                    : result.relationship === 'incoming'
                                      ? '收到申请'
                                      : '结缘'}
                              </Button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <ContentState kind="no-results">
                          没有找到这个道号，试试分享结缘链接。
                        </ContentState>
                      )}
                    </section>
                  ) : null}

                  <div className="border-ink/15 border-t border-dashed pt-3">
                    <p className="text-ink-secondary mb-2 text-sm">
                      也可把结缘链接分享给道友。
                    </p>
                    <Button onClick={() => void share()}>
                      复制我的结缘链接
                    </Button>
                    {shareLink ? (
                      <InputField
                        label="结缘链接"
                        value={shareLink}
                        readOnly
                        onValueChange={() => {}}
                      />
                    ) : null}
                  </div>
                </div>
              ) : tab === 'requests' ? (
                <div className="space-y-5">
                  <section>
                    <h2 className="mb-2 font-semibold">收到的申请</h2>
                    {incoming.length ? (
                      requestRows(incoming, true)
                    ) : (
                      <ContentState kind="empty">暂无待处理申请。</ContentState>
                    )}
                  </section>
                  <section>
                    <h2 className="mb-2 font-semibold">已发出的申请</h2>
                    {outgoing.length ? (
                      requestRows(outgoing, false)
                    ) : (
                      <ContentState kind="empty">
                        暂无等待回复的申请。
                      </ContentState>
                    )}
                  </section>
                </div>
              ) : tab === 'blacklist' ? (
                <div className="pt-3">
                  <p className="text-ink-secondary mb-2 text-sm">
                    录中道友无法查看你的世界与宗门发言、组队招募及灵石红包。
                  </p>
                  {blacklist.loading && !blacklist.data && (
                    <GameLoadingState
                      message="正在读取断缘录……"
                      variant="inline"
                    />
                  )}
                  {blacklist.data?.entries.length === 0 && (
                    <ContentState kind="empty">断缘录中尚无道友。</ContentState>
                  )}
                  {blacklist.data?.entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="border-ink/10 border-b border-dashed py-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-all">{entry.name}</span>
                        <Button
                          loading={busy === entry.id}
                          disabled={!!busy}
                          onClick={() =>
                            void action(
                              entry.id,
                              async () => {
                                await socialRequest(
                                  `/api/social/blacklist/${entry.id}`,
                                  undefined,
                                  'DELETE',
                                );
                                setResults(null);
                              },
                              '已解除断绝',
                            )
                          }
                        >
                          解除断绝
                        </Button>
                      </div>
                      <p className="text-ink-secondary text-sm break-all whitespace-pre-wrap">
                        恶行记录：{entry.reason || '未填写'}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  <p className="text-ink-secondary mb-3 text-sm">
                    屏蔽按账号生效。解除屏蔽不会自动恢复好友或师徒关系。
                  </p>
                  {blocks.loading && !blocks.data ? (
                    <GameLoadingState
                      message="正在读取屏蔽记录……"
                      variant="inline"
                    />
                  ) : null}
                  {blocks.data?.blocks.length === 0 ? (
                    <ContentState kind="empty">暂无屏蔽记录。</ContentState>
                  ) : null}
                  {blocks.data?.blocks.map((block) => (
                    <div
                      key={block.id}
                      className="border-ink/10 flex items-center justify-between gap-2 border-b border-dashed py-3"
                    >
                      <span>{block.name}</span>
                      <Button
                        loading={busy === block.id}
                        disabled={!!busy}
                        onClick={() =>
                          void action(
                            block.id,
                            () =>
                              socialRequest(
                                `/api/social/blocks/${block.id}`,
                                undefined,
                                'DELETE',
                              ),
                            '已解除屏蔽',
                          )
                        }
                      >
                        解除屏蔽
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Tabs.Panel>
          </Tabs.Root>
        </Dialog.Surface>
      </Dialog.Root>
      {blacklistTarget && (
        <BlacklistDialog
          target={blacklistTarget}
          onClose={() => setBlacklistTarget(null)}
          onBlocked={() => {
            setBlacklistTarget(null);
            setResults(null);
            onTabChange('blacklist');
          }}
        />
      )}
      <FriendTargetModal
        targetId={targetId}
        onClose={() => setTargetId(null)}
      />
    </>
  );
}
