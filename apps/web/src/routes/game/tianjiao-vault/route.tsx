import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Toast } from '@app/components/design-system/toast';
import { ItemExchangeShelf } from '@app/components/feature/item-shop/ItemExchangeShelf';
import {
  canonicalExchangeLines,
  exchangeSummary,
  HIGH_VALUE_EXCHANGE_CONFIRM_THRESHOLD,
  useExchangeCart,
} from '@app/components/feature/item-shop/useExchangeCart';
import {
  GameSceneAsideSection,
  GameSceneFrame,
} from '@app/components/game-shell';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useCultivatorCurrency } from '@app/lib/resources/player';
import type {
  ReputationShopCartBuyResponse,
  ReputationShopListResponse,
} from '@daoyou/contracts/shops/reputation';
import { getGameConceptInfo } from '@daoyou/game-content/presentation/concepts';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

const REPUTATION_INFO = getGameConceptInfo('reputation');

async function fetchVaultItems(): Promise<ReputationShopListResponse> {
  const response = await apiFetch('/api/reputation-shop', {
    cache: 'no-store',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? '万界商行暂不可入');
  return data as ReputationShopListResponse;
}

export default function TianjiaoVaultPage() {
  const currency = useCultivatorCurrency();
  const reputation = currency.data?.reputation;
  const { mutate } = useResourceMutation();
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const { add: addToast } = Toast.useToastManager();
  const [items, setItems] = useState<ReputationShopListResponse['items']>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const refreshSeq = useRef(0);
  const cart = useExchangeCart(items);

  const refresh = useCallback(
    async (quiet = false) => {
      const seq = ++refreshSeq.current;
      if (!quiet) setLoading(true);
      try {
        const data = await fetchVaultItems();
        if (seq !== refreshSeq.current) return;
        setItems(data.items);
      } catch (error) {
        if (quiet || seq !== refreshSeq.current) return;
        addToast({
          title: error instanceof Error ? error.message : '万界商行暂不可入',
          type: 'danger',
        });
      } finally {
        if (!quiet && seq === refreshSeq.current) setLoading(false);
      }
    },
    [addToast],
  );

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
  }, [refresh]);

  const executeCheckout = async () => {
    const lines = cart.lines;
    const total = cart.total;
    if (busy.current || !lines.length) return;
    if (reputation === undefined || reputation < total) {
      if (total > HIGH_VALUE_EXCHANGE_CONFIRM_THRESHOLD)
        throw new Error('声望不足');
      addToast({ title: '声望不足', type: 'warning' });
      return;
    }
    const itemsToBuy = canonicalExchangeLines(lines);
    const key = JSON.stringify({ expectedTotal: total, items: itemsToBuy });
    if (attempt.current?.key !== key)
      attempt.current = { key, requestId: crypto.randomUUID() };
    busy.current = true;
    setPending(true);
    try {
      const result = await mutate<ReputationShopCartBuyResponse>(
        apiFetch('/api/reputation-shop/buy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: attempt.current.requestId,
            expectedTotal: total,
            items: itemsToBuy,
          }),
        }),
      );
      attempt.current = null;
      cart.clear(lines.map((line) => line.id));
      addToast({
        title: `${exchangeSummary(lines)}，已放入${result.destinations.map((location) => (location === 'bag' ? '背包' : '储藏室')).join('、')}`,
        type: 'success',
      });
      setItems((current) =>
        current.map(
          (item) =>
            result.purchasedItems.find(
              (purchased) => purchased.id === item.id,
            ) ?? item,
        ),
      );
      void refresh(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const requestCheckout = () => {
    if (busy.current || !cart.lines.length) return;
    if (cart.total > HIGH_VALUE_EXCHANGE_CONFIRM_THRESHOLD) {
      infoDialog.openWithPayload(
        <AlertDialog.Surface
          title={'确认兑换'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                {'取消'}
              </AlertDialog.Close>
              <DialogSubmit
                action={executeCheckout}
                onComplete={() => infoDialog.close()}
              >
                {'确认兑换'}
              </DialogSubmit>
            </DialogActions>
          }
        >
          {
            <div className="space-y-2">
              <p>
                确认兑换所选{' '}
                <span className="font-mono">{cart.lines.length}</span> 种，共{' '}
                <span className="font-mono">{cart.pieces}</span> 次？
              </p>
              <p className="text-crimson font-bold">
                将消耗：<span className="font-mono">{cart.total}</span>{' '}
                {REPUTATION_INFO.label}
              </p>
            </div>
          }
        </AlertDialog.Surface>,
      );
      return;
    }
    void executeCheckout().catch((error) => {
      addToast({
        title: error instanceof Error ? error.message : '兑换失败',
        type: 'danger',
      });
    });
  };

  return (
    <>
      <GameSceneFrame
        title="万界商行"
        description="榜上扬名、幻境破关所得声望，皆可在此换取珍藏。"
        aside={
          <>
            <GameSceneAsideSection title="声望余量">
              <div className="space-y-2 text-sm leading-7">
                <p>
                  {REPUTATION_INFO.icon} {REPUTATION_INFO.label}：
                  {reputation ?? '读取中…'}
                </p>
                <p>已上架：{items.length} 件</p>
              </div>
            </GameSceneAsideSection>
            <GameSceneAsideSection title="兑换规矩">
              <div className="space-y-2 text-sm leading-7">
                <p>兑换后道具进入背包，满包转入储藏室。</p>
                <p>部分珍藏设有个人兑换上限。</p>
              </div>
            </GameSceneAsideSection>
          </>
        }
      >
        <ItemExchangeShelf
          items={items}
          balance={reputation}
          currencyConcept="reputation"
          pending={pending}
          cart={cart}
          onCheckout={requestCheckout}
          onUnavailable={(message) =>
            addToast({ title: message, type: 'warning' })
          }
          loading={loading}
          loadingText="万界商行执事正在核验名册……"
          emptyText="万界商行今日暂未陈列可兑换之物。"
        />
      </GameSceneFrame>
      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
