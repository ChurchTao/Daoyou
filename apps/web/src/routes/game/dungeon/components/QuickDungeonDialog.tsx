import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Notice } from '@app/components/design-system/notice';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import { RewardItemGrid } from '@app/components/feature/items/RewardItemGrid';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import type {
  QuickDungeonResult,
  QuickDungeonStatus,
} from '@daoyou/contracts/dungeon';
import { getResourceTypeInfo } from '@daoyou/game-content/presentation/concepts';
import { useRef, useState } from 'react';

interface QuickDungeonProps {
  mapNodeId: string;
  name: string;
  mode: 'mystery' | 'exorcism';
  disabled: boolean;
}

export function QuickDungeonDialog({
  mapNodeId,
  name,
  mode,
  disabled,
}: QuickDungeonProps) {
  const action = mode === 'mystery' ? '快速探秘' : '快速除魔';
  const [status, setStatus] = useState<QuickDungeonStatus>();
  const [result, setResult] = useState<QuickDungeonResult>();
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lookup = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const request = useRef<{ count: number; requestId: string } | null>(null);
  const count = Number(quantity);
  const valid =
    status?.eligible &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= status.maxCount;

  async function loadStatus() {
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setStatus(undefined);
    setResult(undefined);
    setError('');
    setQuantity('1');
    try {
      const query = new URLSearchParams({ mapNodeId, mode });
      const response = await apiFetch(`/api/dungeon/quick?${query}`, {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]),
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !body.success || !body.data) {
        setError(body.message ?? body.error ?? '未能读取资格与余额');
        return;
      }
      setStatus(body.data);
    } catch {
      if (!controller.signal.aborted) setError('未能读取资格与余额');
    }
  }

  async function submit() {
    if (!valid || pending.current || result || disabled) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      // 结果未确认时，同一批次重试沿用原请求号。
      if (request.current?.count !== count) {
        request.current = { count, requestId: crypto.randomUUID() };
      }
      const response = await apiFetch('/api/dungeon/quick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mapNodeId, mode, ...request.current }),
        signal: AbortSignal.timeout(90000),
      });
      const body = await response.json();
      if (!response.ok || !body.success || !body.data) {
        setError(body.message ?? body.error ?? `${action}未完成`);
        return;
      }
      const data = await consumeResourceMutation<QuickDungeonResult>(body);
      setResult(data);
      request.current = null;
    } catch {
      setError('尚未确认结果，可用相同次数重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog.Root
      busy={busy}
      onOpenChange={(open) => {
        if (open) void loadStatus();
        else lookup.current?.abort();
      }}
    >
      <Dialog.Trigger disabled={disabled} render={<Button />}>
        {action}
      </Dialog.Trigger>
      <Dialog.Surface
        title={`${name} · ${result ? '收获汇总' : action}`}
        footer={
          <DialogActions>
            <DialogDismiss>{result ? '返回云游' : '取消'}</DialogDismiss>
            {!result && status?.eligible && status.maxCount > 0 && (
              <Button
                variant="primary"
                disabled={!valid || disabled}
                loading={busy}
                loadingLabel="结算中……"
                onClick={submit}
              >
                确认{action}
              </Button>
            )}
          </DialogActions>
        }
      >
        {result ? (
          <QuickRewards action={action} result={result} />
        ) : status ? (
          <div className="space-y-3">
            {!status.eligible ? (
              <Notice tone="warning">
                在此地{mode === 'mystery' ? '探秘' : '除祟'}取得 S
                级评价后，可解锁{action}。
              </Notice>
            ) : status.maxCount < 1 ? (
              <Notice tone="warning">
                {status.talismans < 1
                  ? '流光符不足'
                  : status.qi < status.unitQi
                    ? '灵气不足'
                    : '暂无可用次数'}
              </Notice>
            ) : (
              <QuantityInput
                label={`${action}次数`}
                showLabel
                value={quantity}
                onValueChange={setQuantity}
                max={status.maxCount}
                disabled={busy}
                hint={
                  <>
                    最多 <span className="font-mono">{status.maxCount}</span> 次
                  </>
                }
                error={valid ? undefined : '请输入范围内的整数次数'}
              />
            )}
            {status.eligible && (
              <p className="text-ink-secondary text-sm">
                每次独立结算 S 级奖励。
                {mode === 'exorcism'
                  ? '含四场胜利和通关奖励，不含搜寻与克星加奖。'
                  : '线索与胜战奖励次数沿用首次 S 级记录。'}
              </p>
            )}
            <Costs
              status={status}
              count={valid ? count : 1}
              label={valid ? '本次消耗' : '每次消耗'}
            />
            {error && <Notice tone="warning">{error}</Notice>}
          </div>
        ) : error ? (
          <ContentState
            kind="error"
            action={<Button onClick={loadStatus}>重试</Button>}
          >
            {error}
          </ContentState>
        ) : (
          <p role="status">正在核对资格与余额……</p>
        )}
      </Dialog.Surface>
    </Dialog.Root>
  );
}

function Costs({
  status,
  count,
  label,
  qiCost,
}: {
  status: QuickDungeonStatus;
  count: number;
  label: string;
  qiCost?: number;
}) {
  return (
    <table className="w-full text-right text-sm">
      <thead className="text-ink-secondary">
        <tr>
          <th></th>
          <th>{label}</th>
          <th>{qiCost === undefined ? '持有' : '剩余'}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th className="text-left font-normal">灵气</th>
          <td className="font-mono">{qiCost ?? count * status.unitQi}</td>
          <td className="font-mono">{status.qi}</td>
        </tr>
        <tr>
          <th className="text-left font-normal">流光符</th>
          <td className="font-mono">{count}</td>
          <td className="font-mono">{status.talismans}</td>
        </tr>
      </tbody>
    </table>
  );
}

function QuickRewards({
  action,
  result,
}: {
  action: string;
  result: QuickDungeonResult;
}) {
  const totals = new Map<string, number>();
  for (const gain of result.gains) {
    if (gain.value > 0)
      totals.set(gain.type, (totals.get(gain.type) ?? 0) + gain.value);
  }
  return (
    <div className="space-y-3">
      <p role="status">
        已完成{action}{' '}
        <span className="font-mono font-semibold tracking-tight">
          {result.count}
        </span>{' '}
        次
      </p>
      <dl className="text-teal flex flex-wrap gap-x-5 gap-y-1">
        {[...totals].map(([type, value]) => (
          <div key={type} className="flex items-center gap-2">
            <dt>{getResourceTypeInfo(type).label}</dt>
            <dd className="inline-flex items-center font-mono font-semibold tracking-tight">
              +
              {type === 'spirit_stones' ? (
                <SpiritStones amount={value} />
              ) : (
                value.toLocaleString()
              )}
            </dd>
          </div>
        ))}
      </dl>
      {result.capped.length > 0 && (
        <p className="text-ink-secondary text-sm">
          {result.capped
            .map((type) => getResourceTypeInfo(type).label)
            .join('、')}
          已达上限，超出部分未计入。
        </p>
      )}
      {result.items.length > 0 && <RewardItemGrid grants={result.items} />}
      {result.sentToStorage && (
        <p className="text-ink-secondary text-sm">
          背包未能收下的物品已存入储藏室。
        </p>
      )}
      {!totals.size && !result.items.length && (
        <p className="text-ink-secondary">本次未获得奖励。</p>
      )}
      <div className="border-ink/15 border-t border-dashed pt-2">
        <Costs
          status={result.status}
          count={result.count}
          qiCost={result.qiCost}
          label="已消耗"
        />
      </div>
    </div>
  );
}
