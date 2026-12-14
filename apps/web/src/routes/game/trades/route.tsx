import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Input } from '@app/components/design-system/input';
import { useSocialQuery } from '@app/components/feature/friends/socialApi';
import { actOnTrade, editOffer } from '@app/components/feature/trades/tradeApi';
import { GameLoadingState } from '@app/components/game-shell';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import {
  realtimeClient,
  type RealtimeStatusSnapshot,
} from '@app/lib/realtime/realtimeClient';
import { useInventoryBag } from '@app/lib/resources/bag';
import {
  useCultivatorCurrency,
  usePlayerSession,
} from '@app/lib/resources/player';
import type {
  TradeAction,
  TradeDetails,
  TradeOffer,
  TradeSide,
  TradeView,
} from '@daoyou/contracts/trades';
import {
  DAILY_TRADE_LIMIT,
  TRADE_BEAST_SLOTS,
  TRADE_ITEM_SLOTS,
  TRADE_STACK_LIMIT,
} from '@daoyou/contracts/trades';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { TradeAssets, type BagItem } from './TradeAssets';
import { TradeQuote } from './TradeQuote';
import './trade.css';

function usePeerChanges(side?: TradeSide) {
  const last = useRef<TradeSide>(undefined);
  const [changes, setChanges] = useState<{
    ids: Set<string>;
    previousStones?: number;
    assetChanges: string;
  }>();
  useEffect(() => {
    const previous = last.current;
    last.current = side;
    if (!side || !previous) return;
    const counts = (s: TradeSide) =>
      new Map([
        ...s.items.map((i) => [i.id, { name: i.name, n: i.quantity }] as const),
        ...s.beasts.map((b) => [b.id, { name: b.name, n: 1 }] as const),
      ]);
    const before = counts(previous),
      after = counts(side);
    const ids = new Set<string>();
    const previousStones =
      previous.offer.stones !== side.offer.stones
        ? previous.offer.stones
        : undefined;
    const diffs: string[] = [];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(id),
        now = after.get(id);
      if (old?.n === now?.n) continue;
      ids.add(id);
      diffs.push(`${now?.name ?? old?.name} ${old?.n ?? 0} → ${now?.n ?? 0}`);
    }
    if (previousStones !== undefined || diffs.length)
      setChanges({ ids, previousStones, assetChanges: diffs.join('，') });
  }, [side]);
  useEffect(() => {
    if (!changes) return;
    const timer = setTimeout(() => setChanges(undefined), 5000);
    return () => clearTimeout(timer);
  }, [changes]);
  return changes;
}
function tradeConnectionNotice(status: RealtimeStatusSnapshot, owner: string) {
  switch (status.connection) {
    case 'online':
      if (status.readyCultivatorId === owner) return null;
      return status.readyCultivatorId
        ? '交易角色已变化，请刷新页面核对角色'
        : '正在确认交易角色……';
    case 'connecting':
      return '正在连接交易……';
    case 'reconnecting':
      return '正在重新连接交易……';
    case 'offline':
      return '交易连接已离线，网络恢复后会重连';
    case 'blocked':
      return '交易连接受限，已停止自动重连，请刷新页面重试';
    case 'idle':
      return '交易连接尚未启动';
  }
}

function TradePage({ id, owner }: { id: string; owner: string }) {
  const query = useSocialQuery<TradeDetails>('/api/trades/' + id);
  const [ack, setAck] = useState<TradeView>();
  const trade =
    ack && (!query.data || ack.revision > query.data.revision)
      ? ack
      : query.data;
  const [bagTab, setBagTab] = useState('items');
  const [drawer, setDrawer] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<
    { kind: 'stones' } | { kind: 'item'; id: string }
  >();
  const [amount, setAmount] = useState('');
  const bag = useInventoryBag();
  const peerChanges = usePeerChanges(
    trade && (trade.sender.id === owner ? trade.recipient : trade.sender),
  );
  const [connectionNotice, setConnectionNotice] = useState(() =>
    tradeConnectionNotice(realtimeClient.getStatus(), owner),
  );
  const currency = useCultivatorCurrency();
  useEffect(
    () =>
      realtimeClient.subscribeStatus((status) =>
        setConnectionNotice(tradeConnectionNotice(status, owner)),
      ),
    [owner],
  );
  const reload = query.reload;
  useEffect(() => {
    if (!trade || !['open', 'invited'].includes(trade.status)) return;
    const timer = setTimeout(
      () => void reload(),
      Math.max(0, Date.parse(trade.expiresAt) - Date.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [trade, reload]);
  if (!trade)
    return query.error ? (
      <ContentState
        kind="error"
        action={<ButtonLink href="/game/friends">返回道友</ButtonLink>}
      >
        {query.error}
      </ContentState>
    ) : (
      <GameLoadingState variant="scene" message="读取交易……" />
    );
  const mine = trade.sender.id === owner ? trade.sender : trade.recipient;
  const peer = mine === trade.sender ? trade.recipient : trade.sender;
  const open = trade.status === 'open';
  const final = trade.status === 'completed';
  const hasAssets = [mine, peer].some(
    (s) => s.offer.stones || s.items.length || s.beasts.length,
  );
  const blocked = busy || !!connectionNotice || !!query.error;
  async function run(operation: () => Promise<TradeView>) {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      setAck(await operation());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '交易未完成');
      void reload();
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const act = (action: TradeAction['action']) =>
    run(() => actOnTrade(trade, action));
  const update = (offer: TradeOffer) => run(() => editOffer(trade, offer));

  const editable = open && !mine.locked && !blocked;
  const target =
    editor?.kind === 'item'
      ? bag.data?.items.find((i) => i.id === editor.id)
      : undefined;
  const limit =
    editor?.kind === 'stones'
      ? Math.min(1e9, currency.data?.spiritStones ?? 0)
      : Math.min(TRADE_STACK_LIMIT, target?.quantity ?? 0);
  const currentAmount =
    editor?.kind === 'stones'
      ? mine.offer.stones
      : mine.offer.items.find((i) => i.id === target?.id)?.quantity;
  const valid =
    Number(amount) !== currentAmount &&
    /^\d+$/.test(amount) &&
    Number(amount) >= (editor?.kind === 'stones' ? 0 : 1) &&
    Number(amount) <= limit;
  const legacy =
    mine.beasts.length > TRADE_BEAST_SLOTS ||
    mine.items.length > TRADE_ITEM_SLOTS ||
    mine.items.some((i) => i.quantity > TRADE_STACK_LIMIT);
  function putItem(item: BagItem, quantity: number) {
    const entry = { id: item.id, revision: item.revision, quantity };
    return update({
      ...mine.offer,
      items: mine.offer.items.some((i) => i.id === item.id)
        ? mine.offer.items.map((i) => (i.id === item.id ? entry : i))
        : [...mine.offer.items, entry],
    });
  }
  function select(item: BagItem, fromQuote = false) {
    if (item.quantity === 1 && !fromQuote) {
      void putItem(item, 1);
      return;
    }
    setAmount(
      String(mine.offer.items.find((i) => i.id === item.id)?.quantity ?? 1),
    );
    setError('');
    setEditor({ kind: 'item', id: item.id });
  }
  const mineQuote = (
    <TradeQuote
      side={mine}
      title="我给出"
      final={final}
      openBag={
        editable
          ? (tab) => {
              setBagTab(tab);
              setDrawer(true);
            }
          : undefined
      }
      unlock={
        open &&
        mine.locked && (
          <Button
            variant="secondary"
            disabled={blocked}
            onClick={() => void act('unlock')}
          >
            修改报价
          </Button>
        )
      }
      editMoney={
        open &&
        !mine.locked && (
          <Button
            variant="secondary"
            disabled={blocked}
            onClick={() => {
              setError('');
              setAmount(String(mine.offer.stones));
              setEditor({ kind: 'stones' });
            }}
          >
            编辑<span className="sr-only">灵石</span>
          </Button>
        )
      }
      remove={
        editable
          ? (kind, id) =>
              void update({
                ...mine.offer,
                [kind]: mine.offer[kind].filter((i) => i.id !== id),
              })
          : undefined
      }
      editQuantity={
        editable
          ? (id) => {
              const item = bag.data?.items.find((i) => i.id === id);
              if (item) select(item, true);
              else setError('物品已变化，请移出报价后重新选择');
            }
          : undefined
      }
    />
  );
  const peerQuote = (
    <TradeQuote
      side={peer}
      title={peer.name + '给出'}
      final={final}
      changes={open ? peerChanges : undefined}
    />
  );
  const problem =
    error ||
    query.error ||
    trade.notice ||
    (legacy && open
      ? '请调整旧报价：每方最多三格道具（每格 99 个）和一只灵兽'
      : '');
  let status: ReactNode = '核对双方报价后锁定';
  if (!hasAssets) status = '请先放入道具、灵兽或灵石';
  if (peer.locked) status = peer.name + '已锁定，等待你核对报价';
  if (mine.locked)
    status = peer.locked ? '双方确认后立即交换资产' : '等待对方锁定报价';
  if (mine.confirmed) status = '已确认，等待对方确认';
  if (!mine.locked && peerChanges)
    status = (
      <>
        对方已改价：
        {peerChanges.previousStones !== undefined && (
          <>
            灵石 <SpiritStones amount={peerChanges.previousStones} /> →{' '}
            <SpiritStones amount={peer.offer.stones} />
            {peerChanges.assetChanges && '，'}
          </>
        )}
        {peerChanges.assetChanges}，请重新核对
      </>
    );
  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-3 md:px-6 md:py-4">
      <div className="trade-surface shadow-paper-panel">
        <header className="trade-head">
          <h1 className="font-heading min-w-0 text-2xl break-words md:text-3xl">
            与{peer.name}交易
          </h1>
          {open && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void act('cancel')}
            >
              取消交易
            </Button>
          )}
        </header>
        {open ? (
          <>
            <div className="trade-work">
              <div className="trade-offers">
                {mineQuote}
                {peerQuote}
              </div>
              <TradeAssets
                bag={bag}
                tab={bagTab}
                setTab={setBagTab}
                offer={mine.offer}
                editable={editable}
                drawer={drawer && !mine.locked}
                busy={busy}
                error={connectionNotice || problem}
                closeDrawer={() => setDrawer(false)}
                selectItem={select}
                update={update}
              />
            </div>
            <footer className="trade-foot" aria-label="交易操作">
              <div className="min-w-0">
                {mine !== trade.sender ? (
                  <p className="text-ink-secondary text-sm">应邀交易不扣次数</p>
                ) : (
                  query.data && (
                    <p className="text-ink-secondary text-sm">
                      今日主动交易剩余{' '}
                      <span className="font-mono">
                        {query.data.dailyRemaining}/{DAILY_TRADE_LIMIT}
                      </span>{' '}
                      次
                    </p>
                  )
                )}
                {problem && (
                  <p role="alert" className="text-crimson">
                    {problem}
                  </p>
                )}
                {(connectionNotice || !problem) && (
                  <p role="status">{connectionNotice || status}</p>
                )}
                {problem &&
                  editable &&
                  (mine.items.length + mine.beasts.length > 0 ||
                    mine.offer.stones > 0) && (
                    <Button
                      onClick={() =>
                        void update({ stones: 0, beasts: [], items: [] })
                      }
                    >
                      清空我的报价
                    </Button>
                  )}
              </div>
              {mine.locked ? (
                <Button
                  variant="primary"
                  disabled={blocked || !peer.locked || mine.confirmed}
                  onClick={() => void act('confirm')}
                >
                  确认成交
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={blocked || !hasAssets || !!editor || legacy}
                  onClick={() => void act('lock')}
                >
                  锁定报价
                </Button>
              )}
            </footer>
            {editor && !mine.locked && (
              <Dialog.Root
                busy={busy}
                open={true}
                onOpenChange={(open) => {
                  if (!open) (() => setEditor(undefined))();
                }}
              >
                <Dialog.Surface
                  footer={
                    <DialogActions>
                      <Dialog.Close render={<Button variant="secondary" />}>
                        取消
                      </Dialog.Close>
                      <Button
                        type="submit"
                        form="trade-offer"
                        disabled={!valid || !editable}
                        variant="primary"
                      >
                        更新报价
                      </Button>
                    </DialogActions>
                  }
                  title={
                    editor.kind === 'stones'
                      ? '编辑灵石'
                      : (target?.name ?? '调整报价')
                  }
                >
                  <form
                    id="trade-offer"
                    className="space-y-4"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!valid || !editable) return;
                      const ok =
                        editor.kind === 'stones'
                          ? await update({
                              ...mine.offer,
                              stones: Number(amount),
                            })
                          : target && (await putItem(target, Number(amount)));
                      if (ok) setEditor(undefined);
                    }}
                  >
                    <label className="flex items-center gap-3">
                      {editor.kind === 'stones' ? '给出灵石' : '放入数量'}
                      <div className="w-28">
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={editor.kind === 'stones' ? 0 : 1}
                          max={limit}
                          step="1"
                          autoFocus
                          value={amount}
                          onValueChange={(nextValue) => setAmount(nextValue)}
                        />
                      </div>
                    </label>
                    <p className="text-ink-secondary text-sm">
                      {editor.kind === 'stones' ? (
                        <>
                          持有灵石{' '}
                          {currency.data ? (
                            <SpiritStones amount={currency.data.spiritStones} />
                          ) : (
                            '…'
                          )}
                        </>
                      ) : (
                        <>
                          最多可放 {limit} 个（每格上限 {TRADE_STACK_LIMIT}）
                        </>
                      )}
                    </p>
                    {connectionNotice && (
                      <p role="status">{connectionNotice}</p>
                    )}
                    {error && (
                      <p role="alert" className="text-crimson">
                        {error}
                      </p>
                    )}
                  </form>
                </Dialog.Surface>
              </Dialog.Root>
            )}
          </>
        ) : final ? (
          <>
            <div className="trade-work" data-final>
              {mineQuote}
              {peerQuote}
            </div>
            <footer className="trade-foot">
              <p role="status" className="text-teal">
                交易已成交
              </p>
              <ButtonLink href="/game/friends">返回道友</ButtonLink>
            </footer>
          </>
        ) : (
          <div className="space-y-4 py-4">
            {problem && <p role="alert">{problem}</p>}
            {trade.status === 'invited' ? (
              <>
                <p>
                  {mine === trade.sender
                    ? '等待' + peer.name + '应答'
                    : peer.name + ' 邀请你交易，应邀成交不扣次数'}
                </p>
                {mine === trade.sender ? (
                  <Button disabled={busy} onClick={() => void act('cancel')}>
                    撤回申请
                  </Button>
                ) : (
                  <>
                    <Button
                      disabled={busy}
                      variant="primary"
                      onClick={() => void act('accept')}
                    >
                      同意交易
                    </Button>
                    <Button disabled={busy} onClick={() => void act('reject')}>
                      拒绝
                    </Button>
                  </>
                )}
              </>
            ) : (
              <p role="status">
                {
                  {
                    cancelled: '交易已取消',
                    rejected: '交易申请已拒绝',
                    expired: '交易已过期',
                  }[trade.status as 'cancelled' | 'rejected' | 'expired']
                }
              </p>
            )}
            <ButtonLink href="/game/friends">返回道友</ButtonLink>
          </div>
        )}
      </div>
    </div>
  );
}
export default function FriendTradePage() {
  const { tradeId } = useParams();
  const owner = usePlayerSession().data?.activeCultivator?.id;
  return owner && tradeId ? (
    <TradePage key={owner + tradeId} id={tradeId} owner={owner} />
  ) : null;
}
