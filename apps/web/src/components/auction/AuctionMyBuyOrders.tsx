import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Toast } from '@app/components/design-system/toast';
import { GameLoadingState } from '@app/components/game-shell';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AuctionBuyOrderView,
  AuctionListingView,
} from '@daoyou/contracts/auction';
import { AUCTION_MAX_ACTIVE_BUY_ORDERS } from '@daoyou/game-domain/auction';
import { useRef, useState } from 'react';
import { AuctionBuyOrderForm } from './AuctionBuyOrderForm';
import { AuctionBuyOrders } from './AuctionBuyOrders';
import { useAuctionResults } from './useAuctionResults';

export function AuctionMyBuyOrders({
  ownerId,
  now,
  listingSource,
  onClearSource,
}: {
  ownerId: string;
  now: number;
  listingSource?: AuctionListingView;
  onClearSource: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const result = useAuctionResults<{
    orders: AuctionBuyOrderView[];
    slots: { used: number; limit: number };
  }>(
    `/api/auction/buy-orders?scope=mine&sortBy=latest&limit=${AUCTION_MAX_ACTIVE_BUY_ORDERS * 2}`,
    ownerId,
    refresh,
  );
  const slots = result?.data?.slots;
  const [formVersion, setFormVersion] = useState(0);
  const [cancelId, setCancelId] = useState<string>();
  const cancelling = useRef(false);
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();
  const reload = () => setRefresh((v) => v + 1);

  async function cancel(order: AuctionBuyOrderView, close: () => void) {
    if (cancelling.current) return;
    cancelling.current = true;
    setCancelId(order.id);
    try {
      const response = await mutate<{ message: string }>(
        apiFetch(`/api/auction/buy-orders/${order.id}`, { method: 'DELETE' }),
      );
      addToast({ title: response.message, type: 'success' });
      close();
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '取消收购失败',
        type: 'danger',
      });
    } finally {
      cancelling.current = false;
      setCancelId(undefined);
      reload();
    }
  }

  return (
    <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section aria-label="我的收购单" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">我的收购单</h2>
          {slots && (
            <span className="text-ink-secondary text-xs">
              收购位{' '}
              <span className="font-mono">
                {slots.used}/{slots.limit}
              </span>
            </span>
          )}
          <Button
            className="ml-auto min-h-11"
            variant="secondary"
            onClick={reload}
          >
            刷新
          </Button>
        </div>
        {!result ? (
          <GameLoadingState message="正在读取收购单……" variant="inline" />
        ) : result.error ? (
          <ContentState kind="error">{result.error}</ContentState>
        ) : result.data?.orders.length ? (
          <VerticalScroll
            label="我的收购单"
            viewportClassName="max-h-[45dvh] md:max-h-[55dvh]"
            contentClassName="pr-2"
          >
            <AuctionBuyOrders
              orders={result.data.orders}
              now={now}
              actions={(order, close) => (
                <>
                  <p>
                    撤单后通过邮件退回剩余冻结的{' '}
                    <SpiritStones
                      amount={order.remainingQuantity * order.price}
                    />
                    。
                  </p>
                  <Button
                    variant="secondary"
                    loading={cancelId === order.id}
                    disabled={
                      !!cancelId || new Date(order.expiresAt).getTime() <= now
                    }
                    onClick={() => void cancel(order, close)}
                  >
                    取消收购
                  </Button>
                </>
              )}
            />
          </VerticalScroll>
        ) : (
          <ContentState kind="empty">暂无进行中的收购单。</ContentState>
        )}
      </section>
      <div className="border-ink/15 min-w-0 border-t pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-4">
        <AuctionBuyOrderForm
          key={listingSource?.id ?? formVersion}
          listingSource={listingSource}
          blockReason={
            !slots
              ? result?.error
                ? '收购位读取失败，请刷新后发布。'
                : '正在读取收购位……'
              : slots.used >= slots.limit
                ? '收购位已满，可先撤销一笔收购单。'
                : ''
          }
          onClearSource={onClearSource}
          onSuccess={() => {
            setFormVersion((v) => v + 1);
            onClearSource();
            reload();
          }}
        />
      </div>
    </div>
  );
}
