import { Button, ButtonLink } from '@app/components/design-system/button';
import { useSocialQuery } from '@app/components/feature/friends/socialApi';
import { FloatingDock } from '@app/components/game-shell/FloatingDock';
import { GameIcon } from '@app/components/ui/GameIcon';

import { usePlayerSession } from '@app/lib/resources/player';
import type { FriendListEntry } from '@daoyou/contracts/friends';
import type { CurrentTrades } from '@daoyou/contracts/trades';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { TradeInboxDialog } from './TradeInboxDialog';
import { writeTrade } from './tradeApi';

function useCurrentTrades(enabled: boolean) {
  const query = useSocialQuery<CurrentTrades>(
    enabled ? '/api/trades/current' : null,
  );
  const { data, reload } = query;
  const nextExpiry = Math.min(
    ...(data?.incoming.map((invite) => Date.parse(invite.expiresAt)) ?? []),
    data?.trade ? Date.parse(data.trade.expiresAt) : Infinity,
  );
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(
      () => void reload(),
      Math.max(0, nextExpiry - Date.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [nextExpiry, reload]);
  return query;
}

export function TradeCardAction({ friend }: { friend: FriendListEntry }) {
  const current = useCurrentTrades(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const navigate = useNavigate();
  const trade = current.data?.trade;
  const incoming = current.data?.incoming.find(
    (invite) => invite.senderId === friend.id,
  );
  if (incoming && trade?.status !== 'open')
    return (
      <ButtonLink href={'/game/trades/' + incoming.id}>查看交易申请</ButtonLink>
    );
  if (trade)
    return (
      <ButtonLink href={'/game/trades/' + trade.id}>返回当前交易</ButtonLink>
    );
  return (
    <>
      <Button
        variant="primary"
        disabled={busy || !friend.online || !current.data}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const next = await writeTrade('', {
              targetId: friend.id,
              requestId: requestId.current,
            });
            requestId.current = crypto.randomUUID();
            navigate('/game/trades/' + next.id);
          } catch (e) {
            setError(e instanceof Error ? e.message : '申请失败');
          } finally {
            setBusy(false);
          }
        }}
      >
        {friend.online ? '发起交易' : '道友离线'}
      </Button>
      {(error || current.error) && <p role="alert">{error || current.error}</p>}
    </>
  );
}

export function HomeTradeDock() {
  const owner = usePlayerSession().data?.activeCultivator?.id;
  const { data, error, reload } = useCurrentTrades(!!owner);
  const [openedFor, setOpenedFor] = useState<string>();
  if (!owner || !data) return null;
  const active = data.trade?.status === 'open';
  const count = data.incoming.length;
  const unread = data.incoming.filter((invite) => invite.unread).length;
  const label = active ? '交易进行中' : '交易';
  return (
    <>
      {(active || count > 0) && (
        <FloatingDock
          id="trade"
          initialEdge="right"
          initialRatio={0.24}
          title="交易"
          label={
            count ? `${label}，${count} 条待处理申请，${unread} 条未读` : label
          }
          icon={<GameIcon value="🤝" className="text-lg grayscale" />}
          status={
            active ? (
              <span className="text-crimson text-[0.625rem] leading-none whitespace-nowrap">
                进行中
              </span>
            ) : undefined
          }
          notificationCount={unread}
          expanded={openedFor === owner}
          onOpen={() => setOpenedFor(owner)}
        />
      )}
      {openedFor === owner && (
        <TradeInboxDialog
          key={owner}
          data={data}
          loadError={error}
          reload={reload}
          onClose={() => setOpenedFor(undefined)}
        />
      )}
    </>
  );
}
