import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog } from '@app/components/design-system/dialog';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { itemPresentation } from '@app/components/feature/items/itemPresentation';
import { GameLoadingState } from '@app/components/game-shell';

import { GameIcon } from '@app/components/ui/GameIcon';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AuctionBuyOrderView,
  AuctionSupplyMarketQuote,
} from '@daoyou/contracts/auction';
import { useEffect, useRef, useState } from 'react';
import { AuctionSupplyPriceTable } from './AuctionSupplyPriceTable';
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
  onClose,
  onComplete,
}: {
  order: AuctionBuyOrderView;
  ownerId: string;
  onClose: () => void;
  onComplete: () => void;
}) {
  const {
    stock,
    stacks,
    error: stockError,
    loading,
    refreshStock,
  } = useAuctionSupplyStock(order.id, ownerId);
  const [selectedId, setSelectedId] = useState<string>();
  const item = selectedId
    ? stacks.find((stock) => stock.id === selectedId)
    : stacks[0];
  const [quantity, setQuantity] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [quote, setQuote] = useState<{
    key: string;
    itemKey: string;
    data?: AuctionSupplyMarketQuote;
    error?: string;
  }>();
  const [submitMessage, setSubmitMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();

  const count = Number(quantity);
  const valid =
    !!item &&
    Number.isSafeInteger(count) &&
    count >= 1 &&
    count <= item.quantity;
  const itemId = item?.id;
  const revision = item?.revision;
  const itemKey = item ? `${item.id}:${item.revision}` : null;
  const market = quote?.itemKey === itemKey ? quote.data : undefined;
  // A one-item quote loads market depth before the player chooses a quantity.
  const requestQuantity = valid ? count : quantity === '' && !market ? 1 : null;
  const quoteKey =
    requestQuantity !== null && itemKey && !loading && !stockError
      ? `${itemKey}:${requestQuantity}:${refresh}`
      : null;
  useEffect(() => {
    if (
      !quoteKey ||
      !itemKey ||
      !itemId ||
      revision === undefined ||
      requestQuantity === null
    )
      return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void apiFetch('/api/auction/supply/quote', {
        ...supplyRequest({ itemId, revision, quantity: requestQuantity }),
        signal: controller.signal,
      })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || '读取报价失败');
          if (!controller.signal.aborted) {
            setQuote({ key: quoteKey, itemKey, data });
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setQuote((previous) => ({
              key: quoteKey,
              itemKey,
              data: previous?.itemKey === itemKey ? previous.data : undefined,
              error: error instanceof Error ? error.message : '读取报价失败',
            }));
          }
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [itemId, itemKey, quoteKey, requestQuantity, revision]);

  const ready = quote?.key === quoteKey ? quote : undefined;
  const price = valid && !ready?.error ? ready?.data : undefined;
  const loadingQuote = !!quoteKey && !ready;
  const updating = valid && loadingQuote;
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
      addToast({ title: result.message, type: 'success' });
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
    <Dialog.Root
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!pending.current) onClose();
          })();
      }}
    >
      <Dialog.Surface
        title="供货"
        className="md:max-w-lg"
        footer={
          <div className="space-y-2">
            {submitMessage && (
              <p role="alert" className="text-crimson text-sm">
                {submitMessage}
              </p>
            )}
            {price && price.quantity > 0 && price.quantity < count && (
              <p className="text-crimson text-sm">
                卖出 <span className="font-mono">{price.quantity}</span> 件 ·
                留在背包{' '}
                <span className="font-mono">{count - price.quantity}</span> 件
              </p>
            )}
            {(updating || !!price?.quantity) && (
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="text-ink text-sm font-medium">
                    预计实得{' '}
                    <span className="text-ink-secondary text-xs font-normal">
                      （邮件领取）
                    </span>
                  </span>
                  <span
                    className="text-teal text-lg font-semibold"
                    role="status"
                  >
                    {price ? (
                      <SpiritStones amount={price.netAmount} />
                    ) : (
                      <span className="text-ink-secondary text-sm font-normal">
                        报价中…
                      </span>
                    )}
                  </span>
                </div>
                <div className="text-ink-secondary flex flex-wrap gap-x-4 text-xs">
                  <span>
                    成交额{' '}
                    {price ? <SpiritStones amount={price.grossAmount} /> : '…'}
                  </span>
                  <span>
                    税费{' '}
                    {price ? <SpiritStones amount={price.feeAmount} /> : '…'}
                  </span>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                className="min-h-11"
                variant="secondary"
                disabled={busy}
                onClick={onClose}
              >
                取消
              </Button>
              {(updating || !!price?.quantity) && (
                <Button
                  className="min-h-11"
                  variant="primary"
                  disabled={!price?.quantity}
                  loading={busy}
                  onClick={() => void confirm()}
                >
                  确认供货
                  {price ? (
                    <>
                      {' '}
                      <span className="font-mono">{price.quantity}</span> 件
                    </>
                  ) : null}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <section aria-label="供货操作" className="min-w-0 space-y-3">
          {(order.targetMode === 'condition' || !item) && (
            <p className="text-ink-secondary text-sm">{order.itemName}</p>
          )}
          {!stockError && stock?.items.length === 0 ? (
            <ContentState kind="no-results">
              {order.targetMode === 'condition'
                ? '背包暂无符合条件的材料。'
                : '背包暂无同款物品。'}
            </ContentState>
          ) : stockError || (!loading && !item) ? (
            <div className="flex flex-wrap items-center gap-2">
              <p
                role="status"
                className={stockError ? 'text-crimson' : 'text-ink-secondary'}
              >
                {stockError || '背包中的物品已变化，请重新核对。'}
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedId(undefined);
                  setQuantity('');
                  setSubmitMessage('');
                  refreshStock();
                }}
              >
                重新核对
              </Button>
            </div>
          ) : loading || !item || !appearance ? (
            <GameLoadingState variant="inline" message="正在核对背包……" />
          ) : (
            <div className="min-w-0 space-y-3">
              {stacks.length > 1 ? (
                <SelectField
                  size="sm"
                  label="供货物品"
                  value={item.id}
                  onValueChange={(itemId) => {
                    setSelectedId(itemId);
                    setQuantity('');
                    setSubmitMessage('');
                  }}
                  disabled={busy}
                >
                  {stacks.map((stack) => (
                    <SelectOption key={stack.id} value={stack.id}>
                      {stack.name} · 持有 {stack.quantity} 件
                    </SelectOption>
                  ))}
                </SelectField>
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
                      背包持有{' '}
                      <span className="font-mono">{item.quantity}</span> 件
                    </p>
                  </div>
                </div>
              )}
              <QuantityInput
                label="供货数量"
                showLabel
                max={item.quantity}
                value={quantity}
                disabled={busy}
                error={
                  !valid && quantity
                    ? `可填写 1–${item.quantity} 件`
                    : undefined
                }
                onValueChange={(value) => {
                  setQuantity(value);
                  setSubmitMessage('');
                }}
              />
              {ready?.error ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" className="text-crimson">
                    {ready.error}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => setRefresh((value) => value + 1)}
                  >
                    重新报价
                  </Button>
                </div>
              ) : market &&
                (market.buyLevels.length > 0 || market.levels.length > 0) ? (
                <AuctionSupplyPriceTable
                  key={itemKey}
                  market={market}
                  previewing={valid}
                  updating={updating}
                />
              ) : loadingQuote ? (
                <GameLoadingState variant="inline" message="正在查询成交价……" />
              ) : null}
              {(price?.quantity === 0 ||
                (!valid && market?.buyLevels.length === 0)) && (
                <p className="text-ink-secondary text-sm" role="status">
                  当前没有可成交的收购需求。
                </p>
              )}
            </div>
          )}
        </section>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
