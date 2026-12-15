import { Button, ButtonLink } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { useSocialQuery } from '@app/components/feature/friends/socialApi';
import { FloatingDock } from '@app/components/game-shell/FloatingDock';
import { GameIcon } from '@app/components/ui/GameIcon';
import { DAILY_TRADE_LIMIT } from '@daoyou/contracts/trades';

import { usePlayerSession } from '@app/lib/resources/player';
import type { FriendListEntry } from '@daoyou/contracts/friends';
import type { CurrentTrades } from '@daoyou/contracts/trades';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { TradeInboxDialog } from './TradeInboxDialog';
import { ActiveTradesExhausted, writeTrade } from './tradeApi';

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
  const [talismanCount, setTalismanCount] = useState<number>();
  const requestId = useRef(crypto.randomUUID());
  const navigate = useNavigate();
  const trade = current.data?.trade;
  const incoming = current.data?.incoming.find(
    (invite) => invite.senderId === friend.id,
  );
  if (incoming && trade?.status !== 'open')
    return (
      <ButtonLink href={'/game/trades/' + incoming.id}>
        <span className="@max-[19rem]:sr-only">查看</span>交易申请
      </ButtonLink>
    );
  if (trade)
    return (
      <ButtonLink href={'/game/trades/' + trade.id}>
        <span className="@max-[19rem]:sr-only">返回</span>当前交易
      </ButtonLink>
    );
  async function invite(useTradeTalisman = false) {
    setBusy(true);
    setError('');
    try {
      const next = await writeTrade('', {
        targetId: friend.id,
        requestId: requestId.current,
        useTradeTalisman,
      });
      requestId.current = crypto.randomUUID();
      navigate('/game/trades/' + next.id);
    } catch (e) {
      if (e instanceof ActiveTradesExhausted) setTalismanCount(e.talismanCount);
      else setError(e instanceof Error ? e.message : '申请失败');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="primary"
        disabled={busy || !friend.online || !current.data}
        onClick={() => void invite()}
      >
        {friend.online ? '发起交易' : '道友离线'}
      </Button>
      <AlertDialog.Root
        open={talismanCount !== undefined}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) {
            setTalismanCount(undefined);
            setError('');
          }
        }}
      >
        <AlertDialog.Surface
          title="今日主动交易次数已用尽"
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                取消
              </AlertDialog.Close>
              {talismanCount ? (
                <Button
                  variant="primary"
                  disabled={busy || !friend.online}
                  onClick={() => void invite(true)}
                >
                  使用并发起交易
                </Button>
              ) : (
                <ButtonLink href="/game/tianjiao-vault">
                  前往万界商行
                </ButtonLink>
              )}
            </DialogActions>
          }
        >
          {talismanCount ? (
            <>
              <p>
                消耗 1 张通商符，恢复 {DAILY_TRADE_LIMIT} 次主动交易机会，并向
                {friend.name}发起交易。仅成交扣次，北京时间零点刷新。
              </p>
              <p>
                随身通商符 × <span className="font-mono">{talismanCount}</span>
              </p>
            </>
          ) : (
            <p>随身没有通商符。可请对方发起交易，或等到北京时间零点刷新。</p>
          )}
          {error && <p role="alert">{error}</p>}
        </AlertDialog.Surface>
      </AlertDialog.Root>
      {talismanCount === undefined && (error || current.error) && (
        <p role="alert">{error || current.error}</p>
      )}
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
