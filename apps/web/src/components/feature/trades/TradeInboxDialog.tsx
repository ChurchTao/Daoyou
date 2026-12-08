import { Button, ButtonLink } from '@app/components/design-system/button';
import { Radio, RadioGroup } from '@app/components/design-system/choices';
import { Dialog } from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { ChatAvatar } from '@app/components/feature/chat/ChatAvatar';

import type {
  CurrentTrades,
  IncomingTradeInvite,
} from '@daoyou/contracts/trades';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { actOnTrade, markTradeInvitesRead } from './tradeApi';

const PAGE_SIZE = 8;

export function TradeInboxDialog({
  data,
  loadError,
  reload,
  onClose,
}: {
  data: CurrentTrades;
  loadError?: string;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const group = useId();
  const [now, setNow] = useState(Date.now);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<IncomingTradeInvite | undefined>(
    () => (data.incoming.length === 1 ? data.incoming[0] : undefined),
  );
  const [sending, setSending] = useState<'accept' | 'reject'>();
  const submitting = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const unread = useMemo(
    () => data.incoming.filter((i) => i.unread).map((i) => i.id),
    [data.incoming],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!unread.length || document.visibilityState !== 'visible') return;
    void markTradeInvitesRead(unread)
      .then(reload)
      .catch(() => setError('未能更新已读状态，请重新打开申请列表'));
  }, [unread, reload]);

  const ordered = useMemo(
    () =>
      data.incoming
        .map((invite) => ({
          invite,
          deadline: Date.parse(invite.expiresAt),
        }))
        .sort(
          (a, b) =>
            a.deadline - b.deadline || a.invite.id.localeCompare(b.invite.id),
        ),
    [data.incoming],
  );
  const pending = ordered.filter((entry) => entry.deadline > now);
  const term = query.trim().toLocaleLowerCase();
  const matches = term
    ? pending.filter(({ invite }) =>
        invite.senderName.toLocaleLowerCase().includes(term),
      )
    : pending;
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = matches.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const selected = pending.find(
    (entry) => entry.invite.id === selection?.id,
  )?.invite;
  const active = data.trade?.status === 'open' ? data.trade : null;
  const busy = !!sending;
  const showSearch = pending.length > PAGE_SIZE || !!query;
  const status =
    error ||
    loadError ||
    (selection && !selected ? `${selection.senderName}的申请已失效` : message);

  if (currentPage < page) setPage(currentPage);

  function choose(invite?: IncomingTradeInvite) {
    setSelection(invite);
    setError('');
    setMessage('');
  }
  function search(value: string) {
    setQuery(value);
    setPage(0);
    choose();
  }
  function turn(next: number) {
    setPage(next);
    choose();
  }
  async function answer(action: 'accept' | 'reject') {
    if (!selected || submitting.current) return;
    submitting.current = true;
    setSending(action);
    setError('');
    setMessage('');
    try {
      const next = await actOnTrade(selected, action);
      if (action === 'accept' && next.status === 'open') {
        navigate('/game/trades/' + next.id);
        return;
      }
      setSelection(undefined);
      setMessage(
        next.status === 'rejected'
          ? `已拒绝${selected.senderName}的申请`
          : `${selected.senderName}的申请已失效`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '处理失败');
    } finally {
      await reload();
      submitting.current = false;
      setSending(undefined);
    }
  }

  return (
    <Dialog.Root
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!submitting.current) onClose();
          })();
      }}
    >
      <Dialog.Surface
        className={showSearch ? 'max-w-2xl' : 'max-w-md'}
        title={
          <span className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-2xl font-semibold">
              {active ? '交易' : '交易申请'}
            </span>
            {pending.length > 0 && (
              <span className="text-ink-secondary font-sans text-sm">
                待处理{' '}
                <b className="text-ink font-mono tabular-nums">
                  {pending.length}
                </b>
              </span>
            )}
          </span>
        }
        headerAction={
          <Button
            className="min-h-11"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            关闭
          </Button>
        }
        footer={
          status || pending.length > 0 ? (
            <>
              {pages > 1 && (
                <nav
                  aria-label="申请列表分页"
                  className="mb-2 flex items-center justify-between gap-2"
                >
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={busy || currentPage === 0}
                    onClick={() => turn(currentPage - 1)}
                  >
                    上一页
                  </Button>
                  <SelectField
                    aria-label="跳至申请页"
                    size="sm"
                    variant="underlined"
                    className="min-h-11 text-center font-mono text-sm tabular-nums"
                    value={String(currentPage)}
                    disabled={busy}
                    onValueChange={(value) => turn(Number(value))}
                  >
                    {Array.from({ length: pages }, (_, i) => (
                      <SelectOption key={i} value={i}>
                        {i + 1} / {pages}
                      </SelectOption>
                    ))}
                  </SelectField>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={busy || currentPage + 1 >= pages}
                    onClick={() => turn(currentPage + 1)}
                  >
                    下一页
                  </Button>
                </nav>
              )}
              {status && (
                <p
                  role={error || loadError ? 'alert' : 'status'}
                  className="mb-2 text-sm"
                >
                  {status}{' '}
                  {loadError && (
                    <Button onClick={() => void reload()}>重试</Button>
                  )}
                </p>
              )}
              {pending.length > 0 && (
                <div className="bg-paper-dark border-ink/35 flex min-h-14 items-center justify-between gap-2 border-l-2 px-2 sm:px-3">
                  <div className="min-w-0">
                    {selected ? (
                      <>
                        <span className="text-ink-secondary block text-xs">
                          交易对象
                        </span>
                        <strong className="block text-sm wrap-anywhere">
                          {selected.senderName}
                        </strong>
                      </>
                    ) : (
                      <span className="text-ink-secondary text-sm">
                        请选择道友
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      className="min-h-11"
                      variant="secondary"
                      loading={sending === 'reject'}
                      disabled={!selected || busy || !!loadError}
                      onClick={() => void answer('reject')}
                    >
                      拒绝
                    </Button>
                    <Button
                      className="min-h-11"
                      variant="primary"
                      loading={sending === 'accept'}
                      disabled={!selected || busy || !!active || !!loadError}
                      onClick={() => void answer('accept')}
                    >
                      同意交易
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : undefined
        }
      >
        <div
          className={
            'border-ink/45 flex max-h-[60dvh] min-h-0 flex-col border-t-2' +
            (showSearch ? ' h-[60dvh] md:h-[min(60dvh,21rem)]' : '')
          }
        >
          {active && (
            <div className="border-ink-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
              <p className="text-sm">当前交易进行中</p>
              <ButtonLink
                className="min-h-11"
                variant="primary"
                href={'/game/trades/' + active.id}
              >
                返回交易
              </ButtonLink>
            </div>
          )}
          {showSearch && (
            <div className="flex shrink-0 items-center gap-2 py-2">
              <InputField
                type="search"
                label="搜索道号"
                labelClassName="sr-only"
                placeholder="搜索道号"
                containerClassName="flex-1"
                variant="outlined"
                size="sm"
                value={query}
                disabled={busy}
                onValueChange={search}
              />
              {query && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => search('')}
                >
                  清除
                </Button>
              )}
            </div>
          )}
          {visible.length > 0 ? (
            <>
              <div className="bg-paper-dark text-ink-secondary flex shrink-0 items-center justify-between px-3 py-1.5 text-xs">
                <span>
                  {term ? `匹配 ${matches.length} 位道友` : '申请道友'}
                </span>
                <span>按剩余时间排序</span>
              </div>
              <RadioGroup
                className="flex min-h-0 flex-col"
                aria-label="选择交易申请"
                name={group}
                value={selected?.id ?? null}
                disabled={busy}
                onValueChange={(id: string | null) => {
                  const entry = visible.find(({ invite }) => invite.id === id);
                  if (entry) choose(entry.invite);
                }}
              >
                <ul
                  key={currentPage + ':' + term}
                  aria-label="待处理的交易申请"
                  className={
                    'battle-scroll min-h-0 overflow-y-auto overscroll-contain' +
                    (showSearch ? ' md:grid md:grid-cols-2 md:gap-x-4' : '')
                  }
                >
                  {visible.map(({ invite, deadline }) => {
                    const seconds = Math.ceil((deadline - now) / 1000);
                    return (
                      <li
                        key={invite.id}
                        className="border-ink-border border-b"
                      >
                        <label className="hover:bg-paper-dark has-data-checked:border-crimson has-data-checked:bg-crimson/5 has-focus-visible:outline-crimson flex min-h-14 cursor-pointer items-center gap-2 border-l-2 border-transparent py-1.5 pr-3 pl-2 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 sm:gap-3">
                          <Radio
                            value={invite.id}
                            aria-label={invite.senderName}
                          />
                          <ChatAvatar
                            name={invite.senderName}
                            portrait={invite.senderPortrait}
                            className="size-10"
                          />
                          <span className="min-w-0 flex-1">
                            <strong className="block text-base leading-tight wrap-anywhere">
                              {invite.senderName}
                            </strong>
                            {invite.senderRealm && (
                              <span className="text-ink-secondary text-xs">
                                {invite.senderRealm}
                                {invite.senderRealmStage}
                              </span>
                            )}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-sm tabular-nums ${seconds <= 15 ? 'text-crimson font-semibold' : 'text-ink-secondary'}`}
                            aria-label={`剩余 ${seconds} 秒`}
                          >
                            {Math.floor(seconds / 60)}:
                            {String(seconds % 60).padStart(2, '0')}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </RadioGroup>
            </>
          ) : !active || showSearch ? (
            <p
              role="status"
              className="text-ink-secondary py-7 text-center text-sm"
            >
              {pending.length ? '没有匹配的道友' : '暂无待处理的交易申请'}
            </p>
          ) : null}
        </div>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
