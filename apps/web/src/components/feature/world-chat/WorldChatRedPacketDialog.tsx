import { Button } from '@app/components/design-system/button';
import { Radio, RadioGroup } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { GameIcon } from '@app/components/ui/GameIcon';
import {
  RED_PACKET_REALM_LIMITS,
  redPacketRealmLabel,
} from '@daoyou/constants/realms';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import { useCultivatorCurrency } from '@app/lib/resources/player';
import type {
  RedPacketDetail,
  RedPacketSummary,
} from '@daoyou/contracts/world-chat';
import {
  RED_PACKET_DAILY_SEND_LIMIT,
  RED_PACKET_MAX_AMOUNT,
  RED_PACKET_MIN_AMOUNT,
  validateRedPacketInput,
} from '@daoyou/game-rules/social/red-packets';
import { useEffect, useRef, useState } from 'react';
import { useWorldChatFeedModel } from './useWorldChatFeedModel';

const packetPath = '/api/world-chat/red-packets';

async function readPacketData<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await apiFetch(path, { cache: 'no-store', signal });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw new Error(result.error || '暂时无法读取红包');
  return result.data as T;
}

async function mutatePacket<T>(path: string): Promise<T> {
  return consumeResourceMutation<T>(
    await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  );
}

function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message : '暂时未能完成，请重试';
}

export function WorldChatGiveRedPacketDialog({
  onClose,
  onSent,
}: {
  onClose(): void;
  onSent(): void;
}) {
  const feed = useWorldChatFeedModel();
  const currency = useCultivatorCurrency();
  const resumed = feed.pendingRedPacket;
  const [amount, setAmount] = useState(() =>
    String(resumed?.amount ?? RED_PACKET_MIN_AMOUNT),
  );
  const [count, setCount] = useState(() => String(resumed?.count ?? 10));
  const [mode, setMode] = useState<'random' | 'equal'>(
    () => resumed?.mode ?? 'random',
  );
  const [maxRealm, setMaxRealm] = useState(resumed?.maxRealm ?? '');
  const [greeting, setGreeting] = useState(
    () => resumed?.greeting ?? '仙途同庆，见者有份',
  );
  const [pending, setPending] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const amountValue = Number(amount);
  const countValue = Number(count);
  const balance = currency.data?.spiritStones;
  const error =
    validateRedPacketInput({ amount: amountValue, count: countValue, mode }) ??
    (!resumed && balance !== undefined && amountValue > balance
      ? '灵石余额不足'
      : null);

  async function submit() {
    if (error || pending || feed.posting || (!resumed && balance === undefined))
      return;
    setPending(true);
    try {
      const sent = await feed.sendRedPacket(
        resumed ?? {
          amount: amountValue,
          count: countValue,
          mode,
          maxRealm: maxRealm || undefined,
          greeting: greeting.trim() || '仙途同庆，见者有份',
          clientMessageId: requestId.current,
        },
      );
      if (sent) {
        onSent();
        onClose();
      } else requestId.current = crypto.randomUUID();
    } finally {
      setPending(false);
    }
  }

  return (
    <Drawer.Root
      busy={!!pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        layout="workspace"
        title="发灵石红包"
        size="sm"
        footer={
          <Button
            variant="primary"
            className="min-h-11"
            onClick={() => void submit()}
            loading={pending}
            loadingLabel="正在确认扣款……"
            disabled={
              !!error ||
              (!resumed && balance === undefined) ||
              feed.posting ||
              (!resumed && feed.cooldownRemaining > 0)
            }
          >
            {resumed ? (
              '确认之前的红包'
            ) : feed.cooldownRemaining > 0 ? (
              `${feed.cooldownRemaining} 秒后可发送`
            ) : (
              <>
                确认发出 <SpiritStones amount={amountValue || 0} />
              </>
            )}
          </Button>
        }
      >
        <div className="space-y-4">
          {feed.redPacketOutcome === 'unknown' ? (
            <Notice tone="warning">
              上次发送结果尚未确认。保留原红包设置，重试同一笔红包不会重复扣款。
            </Notice>
          ) : null}
          <p className="text-ink-secondary text-sm">
            发送到{feed.activeChannel === 'sect' ? '宗门频道' : '世界频道'} ·
            可用灵石{' '}
            {balance === undefined ? (
              '读取中'
            ) : (
              <SpiritStones amount={balance} mode="compact" />
            )}
          </p>
          <InputField
            label="总金额 · 灵石"
            type="number"
            min={RED_PACKET_MIN_AMOUNT}
            max={RED_PACKET_MAX_AMOUNT}
            value={amount}
            onValueChange={setAmount}
            hint={
              <>
                每次{' '}
                <span className="font-mono">
                  {RED_PACKET_MIN_AMOUNT / 10_000}–
                  {RED_PACKET_MAX_AMOUNT / 10_000}
                </span>{' '}
                万灵石，世界与宗门每日合计最多{' '}
                <span className="font-mono">{RED_PACKET_DAILY_SEND_LIMIT}</span>{' '}
                次
              </>
            }
            disabled={pending || !!resumed}
          />
          <div className="flex gap-3">
            {[50_000, 100_000, 500_000].map((value) => (
              <Button
                key={value}
                disabled={pending || !!resumed}
                onClick={() => setAmount(String(value))}
              >
                {value / 10_000} 万
              </Button>
            ))}
          </div>
          <InputField
            label="红包数量"
            type="number"
            min={1}
            max={100}
            value={count}
            onValueChange={setCount}
            disabled={pending || !!resumed}
          />
          <fieldset disabled={pending || !!resumed}>
            <legend className="mb-2 font-semibold">分配方式</legend>
            <RadioGroup
              value={mode}
              onValueChange={setMode}
              aria-label="分配方式"
              name="red-packet-mode"
              disabled={pending || !!resumed}
              className="flex gap-4"
            >
              <label className="flex min-h-11 items-center gap-2">
                <Radio value="random" />
                拼手气
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <Radio value="equal" />
                等额
              </label>
            </RadioGroup>
          </fieldset>
          <SelectField
            label="领取境界"
            value={maxRealm}
            onValueChange={setMaxRealm}
            disabled={pending || !!resumed}
          >
            <SelectOption value="">不限制</SelectOption>
            {RED_PACKET_REALM_LIMITS.map((realm) => (
              <SelectOption key={realm} value={realm}>
                {redPacketRealmLabel(realm)}
              </SelectOption>
            ))}
          </SelectField>
          <InputField
            label="祝福语"
            value={greeting}
            onValueChange={(value) =>
              setGreeting(Array.from(value).slice(0, 24).join(''))
            }
            disabled={pending || !!resumed}
            hint={`${Array.from(greeting).length}/24`}
          />
          {error ? (
            <Notice tone="warning">{error}</Notice>
          ) : (
            <p className="text-sm">
              {mode === 'equal' ? (
                <>
                  每份 <SpiritStones amount={amountValue / countValue} />
                </>
              ) : (
                <>
                  共 <SpiritStones amount={amountValue} />
                  ，随机分为 <span className="font-mono">{countValue}</span> 份
                </>
              )}
            </p>
          )}
          <p className="text-ink-secondary text-sm leading-6">
            24
            小时未领完，余款退回。余额无法容纳或出资角色已退场时，余款保留在待退款中。
          </p>
        </div>
      </Drawer.Surface>
    </Drawer.Root>
  );
}

export function WorldChatRedPacketDialog({
  packetId,
  onClose,
  onClaimed,
}: {
  packetId: string;
  onClose(): void;
  onClaimed(packetId: string): void;
}) {
  const { refreshRedPacket } = useWorldChatFeedModel();
  const [detail, setDetail] = useState<RedPacketDetail>();
  const [error, setError] = useState<{
    message: string;
    source: 'read' | 'action';
  }>();
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const onClaimedRef = useRef(onClaimed);
  useEffect(() => {
    onClaimedRef.current = onClaimed;
  }, [onClaimed]);
  useEffect(() => {
    const abort = new AbortController();
    void readPacketData<RedPacketDetail>(
      `${packetPath}/${packetId}`,
      abort.signal,
    )
      .then((data) => {
        if (!abort.signal.aborted) {
          setDetail(data);
          setError(undefined);
          refreshRedPacket(data.packet);
          if (data.myClaim) onClaimedRef.current(packetId);
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError({ message: failure(cause), source: 'read' });
      });
    return () => abort.abort();
  }, [packetId, revision, refreshRedPacket]);
  useEffect(() => {
    if (!detail) return;
    const delay = new Date(detail.packet.expiresAt).getTime() - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(delay + 1, 2_147_483_647),
    );
    return () => window.clearTimeout(timer);
  }, [detail]);

  async function act(refund: boolean) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const result = await mutatePacket<{ packet: RedPacketSummary }>(
        `${packetPath}/${packetId}/${refund ? 'refund' : 'claim'}`,
      );
      refreshRedPacket(result.packet);
      setRevision((value) => value + 1);
    } catch (cause) {
      setError({ message: failure(cause), source: 'action' });
      setRevision((value) => value + 1);
    } finally {
      setPending(false);
    }
  }

  const canClaim =
    detail &&
    !detail.isSender &&
    !detail.myClaim &&
    !detail.exceedsRealmLimit &&
    detail.packet.status === 'open' &&
    new Date(detail.packet.expiresAt).getTime() > now;
  const canRefund =
    detail?.isSender && detail.packet.refundStatus === 'pending';
  const expired =
    detail &&
    (detail.packet.status === 'expired' ||
      new Date(detail.packet.expiresAt).getTime() <= now);
  return (
    <Drawer.Root
      busy={!!pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        size="sm"
        title="灵石红包"
        footer={
          canClaim ? (
            <Button
              variant="primary"
              className="min-h-11"
              loading={pending}
              onClick={() => void act(false)}
            >
              开启红包
            </Button>
          ) : canRefund ? (
            <Button
              variant="primary"
              className="min-h-11"
              loading={pending}
              onClick={() => void act(true)}
            >
              领取待退款
            </Button>
          ) : undefined
        }
      >
        {error?.source === 'read' ? (
          <ContentState
            kind="error"
            action={
              <Button onClick={() => setRevision((value) => value + 1)}>
                重试
              </Button>
            }
          >
            {error.message}
          </ContentState>
        ) : error ? (
          <Notice tone="warning">
            {error.message}{' '}
            <Button onClick={() => setRevision((value) => value + 1)}>
              重试
            </Button>
          </Notice>
        ) : null}
        {!detail ? (
          <p className="text-ink-secondary py-6">正在读取红包……</p>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2 py-4 text-center">
              <GameIcon value="🧧" className="text-4xl" />
              <p className="text-lg">{detail.packet.greeting}</p>
              <p className="text-ink-secondary text-sm">
                {detail.packet.mode === 'equal' ? '等额' : '拼手气'} ·{' '}
                <span className="font-mono">{detail.packet.count}</span> 份
              </p>
              {detail.packet.maxRealm ? (
                <p className="text-sm">
                  仅限境界{redPacketRealmLabel(detail.packet.maxRealm)}
                  的道友领取
                  {detail.exceedsRealmLimit &&
                  !detail.isSender &&
                  !detail.myClaim &&
                  detail.packet.status === 'open' &&
                  !expired
                    ? '，你的境界不符合条件'
                    : null}
                </p>
              ) : null}
              {detail.myClaim ? (
                <div className="py-3">
                  <p className="text-3xl">
                    <SpiritStones amount={detail.myClaim.amount} />
                  </p>
                  <p className="text-ink-secondary text-sm">灵石已到账</p>
                </div>
              ) : null}
              {detail.packet.status === 'exhausted' ? (
                <p className="text-ink-secondary">已领完</p>
              ) : expired ? (
                <p className="text-ink-secondary">
                  已过期
                  {detail.packet.refundStatus === 'refunded'
                    ? ' · 余款已退回'
                    : ''}
                </p>
              ) : detail.isSender ? (
                <p className="text-ink-secondary">你发出的红包</p>
              ) : null}
              {canRefund ? (
                <p className="text-sm">
                  待退款 <SpiritStones amount={detail.packet.refundAmount} />
                  ，将退回当前活跃角色。
                </p>
              ) : null}
            </div>
            <p className="text-ink-secondary text-sm">
              已领{' '}
              <span className="font-mono">
                {detail.packet.count - detail.packet.remainingCount}/
                {detail.packet.count}
              </span>{' '}
              份 · 共 <SpiritStones amount={detail.packet.amount} />
            </p>
            <div className="divide-ink/10 divide-y">
              {detail.claims.map((claim, index) => (
                <div
                  key={`${claim.claimedAt}:${index}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p>{claim.senderName}</p>
                    <p className="text-ink-secondary font-mono text-xs">
                      {new Date(claim.claimedAt).toLocaleString('zh-CN')}
                    </p>
                  </div>
                  <SpiritStones amount={claim.amount} className="shrink-0" />
                </div>
              ))}
              {!detail.claims.length ? (
                <ContentState kind="empty">尚无道友领取</ContentState>
              ) : null}
            </div>
          </div>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}

export function WorldChatRefundsDialog({ onClose }: { onClose(): void }) {
  const { refreshRedPacket } = useWorldChatFeedModel();
  const [packets, setPackets] = useState<RedPacketSummary[]>();
  const [error, setError] = useState<{
    message: string;
    source: 'read' | 'action';
  }>();
  const [pending, setPending] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void readPacketData<RedPacketSummary[]>(
      `${packetPath}/refunds`,
      abort.signal,
    )
      .then((data) => {
        if (!abort.signal.aborted) {
          setPackets(data);
          setError(undefined);
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError({ message: failure(cause), source: 'read' });
      });
    return () => abort.abort();
  }, [revision]);
  async function refund(id: string) {
    if (pending) return;
    setPending(id);
    setError(undefined);
    try {
      const result = await mutatePacket<{ packet: RedPacketSummary }>(
        `${packetPath}/${id}/refund`,
      );
      refreshRedPacket(result.packet);
      setPackets((current) => current?.filter((packet) => packet.id !== id));
    } catch (cause) {
      setError({ message: failure(cause), source: 'action' });
    } finally {
      setPending(null);
    }
  }
  return (
    <Drawer.Root
      busy={!!pending}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        layout="workspace"
        size="sm"
        title="红包待退款"
        description="未退回的余款保留在账号中，可领取到当前活跃角色。"
      >
        {error?.source === 'read' ? (
          <ContentState
            kind="error"
            action={
              <Button onClick={() => setRevision((value) => value + 1)}>
                重试
              </Button>
            }
          >
            {error.message}
          </ContentState>
        ) : error ? (
          <Notice tone="warning">
            {error.message}{' '}
            <Button onClick={() => setRevision((value) => value + 1)}>
              重试
            </Button>
          </Notice>
        ) : null}
        {!packets ? (
          <p className="text-ink-secondary">正在读取待退款……</p>
        ) : packets.length ? (
          <div className="divide-ink/10 divide-y">
            {packets.map((packet) => (
              <div key={packet.id} className="py-4">
                <p>{packet.greeting}</p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span>
                    <SpiritStones amount={packet.refundAmount} />
                  </span>
                  <Button
                    variant="primary"
                    disabled={!!pending && pending !== packet.id}
                    loading={pending === packet.id}
                    onClick={() => void refund(packet.id)}
                  >
                    领取退款
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <ContentState kind="empty">暂无待退款</ContentState>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
