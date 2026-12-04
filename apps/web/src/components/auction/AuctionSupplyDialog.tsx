import { itemPresentation } from '@app/components/feature/items/itemPresentation';
import { GameLoadingState } from '@app/components/game-shell';
import { InkModal } from '@app/components/layout/InkModal';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import {
  InkButton,
  InkDropdownSelect,
  InkQuantityInput,
} from '@app/components/ui';
import { GameIcon } from '@app/components/ui/GameIcon';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AuctionBuyOrderView,
  AuctionSupplyItems,
  AuctionSupplyQuote,
} from '@daoyou/contracts/auction';
import { useEffect, useRef, useState } from 'react';
import { useAuctionSupplyStock } from './useAuctionSupplyStock';

function supplyRequest(payload: object): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

export function AuctionSupplyDialog({
  order,
  ownerId,
  initialStock,
  onClose,
  onComplete,
}: {
  order: AuctionBuyOrderView;
  ownerId: string;
  initialStock: AuctionSupplyItems;
  onClose: () => void;
  onComplete: () => void;
}) {
  const {
    stacks,
    error: stockError,
    loading,
    refreshStock,
  } = useAuctionSupplyStock(order, ownerId, initialStock);
  const [selectedId, setSelectedId] = useState<string>();
  const item = selectedId
    ? stacks.find((stock) => stock.id === selectedId)
    : stacks[0];
  const [quantity, setQuantity] = useState('1');
  const [refresh, setRefresh] = useState(0);
  const [quote, setQuote] = useState<{
    key: string;
    data?: AuctionSupplyQuote;
    error?: string;
  }>();
  const [submitMessage, setSubmitMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const { mutate } = useResourceMutation();
  const { pushToast } = useInkUI();

  const count = Number(quantity);
  const valid =
    !!item &&
    Number.isSafeInteger(count) &&
    count >= 1 &&
    count <= item.quantity;
  const itemId = item?.id;
  const revision = item?.revision;
  const quoteKey =
    valid && !loading && !stockError
      ? `${itemId}:${revision}:${count}:${refresh}`
      : null;
  useEffect(() => {
    if (!quoteKey || !itemId || revision === undefined) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void apiFetch('/api/auction/supply/quote', {
        ...supplyRequest({ itemId, revision, quantity: count }),
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || '读取报价失败');
          if (!controller.signal.aborted) setQuote({ key: quoteKey, data });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setQuote({
              key: quoteKey,
              error: error instanceof Error ? error.message : '读取报价失败',
            });
          }
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [count, itemId, quoteKey, revision]);

  const ready = quote?.key === quoteKey ? quote : undefined;
  const price = ready?.data;
  async function confirm() {
    if (
      !itemId ||
      revision === undefined ||
      !price?.quantity ||
      pending.current
    )
      return;
    const payload = {
      itemId,
      revision,
      quantity: price.quantity,
      minNetAmount: price.netAmount,
    };
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key)
      attempt.current = { key, id: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    setSubmitMessage('');
    try {
      const response = await apiFetch(
        '/api/auction/supply',
        supplyRequest({
          ...payload,
          requestId: attempt.current.id,
        }),
      );
      if (response.status === 409) {
        const failure = await response.json();
        setSubmitMessage(failure.error || '收购行情已变化，请重新确认报价');
        setRefresh((value) => value + 1);
        return;
      }
      const result = await mutate<{ message: string }>(
        Promise.resolve(response),
      );
      pushToast({ message: result.message, tone: 'success' });
      onComplete();
    } catch (error) {
      setSubmitMessage(
        error instanceof Error ? error.message : '供货失败，请重试',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const appearance = item ? itemPresentation(item) : null;

  return (
    <InkModal
      isOpen
      title="供货"
      manageFocus
      onClose={() => {
        if (!pending.current) onClose();
      }}
      footer={
        <div className="space-y-1">
          {price?.quantity ? (
            <p className="text-ink-secondary text-xs leading-5">
              价高优先，灵石随邮件发放。
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <InkButton
              className="min-h-11"
              variant="secondary"
              disabled={busy}
              onClick={onClose}
            >
              取消
            </InkButton>
            {price?.quantity ? (
              <InkButton
                className="min-h-11"
                variant="primary"
                pending={busy}
                onClick={() => void confirm()}
              >
                确认供货 {price.quantity} 件
              </InkButton>
            ) : null}
          </div>
        </div>
      }
    >
      <section aria-label="供货操作" className="min-w-0 space-y-3">
        {(order.targetMode === 'condition' || !item) && (
          <p className="text-ink-secondary text-sm">{order.itemName}</p>
        )}
        {stockError || (!loading && !item) ? (
          <div className="flex flex-wrap items-center gap-2">
            <p
              role="status"
              className={stockError ? 'text-crimson' : 'text-ink-secondary'}
            >
              {stockError || '背包中的物品已变化，请重新核对。'}
            </p>
            <InkButton
              variant="secondary"
              onClick={() => {
                setSelectedId(undefined);
                setQuantity('1');
                setSubmitMessage('');
                refreshStock();
              }}
            >
              重新核对
            </InkButton>
          </div>
        ) : loading || !item || !appearance ? (
          <GameLoadingState variant="inline" message="正在核对背包……" />
        ) : (
          <>
            {stacks.length > 1 ? (
              <InkDropdownSelect
                showLabel
                label="供货物品"
                value={item.id}
                options={stacks.map((stack) => ({
                  value: stack.id,
                  label: `${stack.name} · 持有 ${stack.quantity} 件`,
                }))}
                onChange={(itemId) => {
                  setSelectedId(itemId);
                  setQuantity('1');
                  setSubmitMessage('');
                }}
                disabled={busy}
              />
            ) : (
              <div className="flex items-center gap-2.5">
                <div
                  className="border-ink/15 bg-paper flex size-10 shrink-0 items-center justify-center rounded-sm border text-xl"
                  aria-hidden="true"
                >
                  <GameIcon value={appearance.icon} purpose="artwork" />
                </div>
                <div className="min-w-0">
                  <p className={'font-medium ' + appearance.color}>
                    {item.name}
                  </p>
                  <p className="text-ink-secondary text-xs">
                    背包持有 <span className="font-mono">{item.quantity}</span>{' '}
                    件
                  </p>
                </div>
              </div>
            )}
            <InkQuantityInput
              label="供货数量"
              showLabel
              fullWidth
              size="md"
              max={item.quantity}
              value={quantity}
              disabled={busy}
              error={
                !valid && quantity ? `可填写 1–${item.quantity} 件` : undefined
              }
              onChange={(value) => {
                setQuantity(value);
                setSubmitMessage('');
              }}
            />
            {submitMessage && (
              <p role="alert" className="text-crimson">
                {submitMessage}
              </p>
            )}
            {ready?.error ? (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-crimson">
                  {ready.error}
                </p>
                <InkButton
                  variant="secondary"
                  onClick={() => setRefresh((value) => value + 1)}
                >
                  重新报价
                </InkButton>
              </div>
            ) : quoteKey && !ready ? (
              <GameLoadingState variant="inline" message="正在查询收购报价……" />
            ) : price?.quantity ? (
              <div
                aria-label="供货报价"
                className="border-ink/15 bg-paper-2 space-y-2 rounded-sm border p-3"
              >
                <dl>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <dt className="text-teal font-medium">预计实得</dt>
                    <dd className="text-lg font-semibold tabular-nums">
                      <SpiritStones amount={price.netAmount} />
                    </dd>
                  </div>
                  <div className="text-ink-secondary mt-1 flex flex-wrap gap-x-4 text-xs">
                    <div className="flex items-baseline gap-1">
                      <dt>成交额</dt>
                      <dd>
                        <SpiritStones amount={price.grossAmount} />
                      </dd>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <dt>税费</dt>
                      <dd>
                        <SpiritStones amount={price.feeAmount} />
                      </dd>
                    </div>
                  </div>
                </dl>
                <ul
                  aria-label="各档成交价"
                  className="border-ink/15 space-y-0.5 border-t pt-2"
                >
                  {price.levels.map(
                    ({ unitPrice, quantity: levelQuantity }) => (
                      <li
                        key={unitPrice}
                        className="flex items-baseline justify-between gap-2"
                      >
                        <span>
                          <SpiritStones amount={unitPrice} />
                          <span className="text-ink-secondary text-xs">
                            ／件
                          </span>
                        </span>
                        <span>
                          <span className="font-mono">{levelQuantity}</span> 件
                        </span>
                      </li>
                    ),
                  )}
                </ul>
                {price.quantity < count && (
                  <p className="text-crimson text-xs">
                    本次只成交 {price.quantity} 件，其余留在背包。
                  </p>
                )}
              </div>
            ) : price ? (
              <p className="text-ink-secondary" role="status">
                当前没有可成交的收购需求。
              </p>
            ) : null}
          </>
        )}
      </section>
    </InkModal>
  );
}
