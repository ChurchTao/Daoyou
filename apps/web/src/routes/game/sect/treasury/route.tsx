import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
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
import { NpcConversation } from '@app/components/feature/room';
import {
  SectNpcConversationRegistry,
  SectRoutedRoom,
  type SectNpcConversationRendererProps,
} from '@app/components/feature/sect/room';
import { useSectShopQuery } from '@app/components/feature/sect/sectResources';
import { apiFetch } from '@app/lib/api/fetch';

import { useResourceMutation } from '@app/lib/resources/mutations';
import type { SectShopCartBuyResponse } from '@daoyou/contracts/shops/sect';
import { STANDARD_SECT_PRESENTATION } from '@daoyou/game-rules/sect-organization';
import { useRef, useState, type ReactNode } from 'react';
import {
  postJson,
  SectPermissionBoundary,
  SectScene,
} from '../components/SectScene';

const registry = new SectNpcConversationRegistry([
  { key: 'sect.treasury.shop', renderer: TreasuryConversation },
]).assertRoom(STANDARD_SECT_PRESENTATION.rooms.treasury);

export default function SectTreasuryPage() {
  return (
    <SectPermissionBoundary permission="sect.shop.use" sceneKey="treasury">
      <SectScene sceneKey="treasury" mood="treasury">
        <SectRoutedRoom
          roomKey="treasury"
          registry={registry}
          eyebrow="贡献支取 · 库藏封签"
        />
      </SectScene>
    </SectPermissionBoundary>
  );
}

function TreasuryConversation({
  actor,
  onExit,
}: SectNpcConversationRendererProps) {
  const shop = useSectShopQuery();
  const items = shop.data?.items ?? [];
  const contribution = shop.data?.contribution;
  const { mutate } = useResourceMutation();
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const { add: addToast } = Toast.useToastManager();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const cart = useExchangeCart(items);

  const executeCheckout = async () => {
    const lines = cart.lines;
    const total = cart.total;
    if (busy.current || !lines.length) return;
    if (contribution === undefined || contribution < total) {
      if (total > HIGH_VALUE_EXCHANGE_CONFIRM_THRESHOLD)
        throw new Error('宗门贡献不足。');
      addToast({ title: '宗门贡献不足。', type: 'warning' });
      return;
    }
    const itemsToBuy = canonicalExchangeLines(lines);
    const key = JSON.stringify({ expectedTotal: total, items: itemsToBuy });
    if (attempt.current?.key !== key)
      attempt.current = { key, requestId: crypto.randomUUID() };
    busy.current = true;
    setPending(true);
    try {
      const result = await mutate<SectShopCartBuyResponse>(
        apiFetch(
          '/api/sects/current/shop/buy',
          postJson(
            { expectedTotal: total, items: itemsToBuy },
            attempt.current.requestId,
          ),
        ),
      );
      attempt.current = null;
      cart.clear(lines.map((line) => line.id));
      addToast({
        title: `${exchangeSummary(lines)}，存入${result.destinations.map((location) => (location === 'bag' ? '储物袋' : '洞府储藏室')).join('／')}。`,
        type: 'success',
      });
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
                将消耗：<span className="font-mono">{cart.total}</span> 宗门贡献
              </p>
            </div>
          }
        </AlertDialog.Surface>,
      );
      return;
    }
    void executeCheckout().catch((error) => {
      addToast({
        title: error instanceof Error ? error.message : '支取失败',
        type: 'danger',
      });
    });
  };

  if (catalogOpen)
    return (
      <>
        <TreasuryShelfWorkspace
          items={items}
          contribution={contribution}
          pending={pending}
          cart={cart}
          loading={shop.loading}
          error={shop.error}
          onCheckout={requestCheckout}
          onUnavailable={(message) =>
            addToast({ title: message, type: 'warning' })
          }
          onBack={() => setCatalogOpen(false)}
        />
        <AlertDialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
    );

  return (
    <>
      <NpcConversation
        actor={actor}
        messages={[
          { id: 'greeting', speaker: actor.name, body: actor.greeting },
        ]}
        options={[
          { id: 'catalog', label: '有劳执事取来本周库单', tone: 'primary' },
          { id: 'leave', label: '弟子告退', tone: 'muted' },
        ]}
        error={shop.error}
        onSelectOption={(optionId) => {
          if (optionId === 'leave') onExit();
          else if (optionId === 'catalog') setCatalogOpen(true);
        }}
      />
      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}

function TreasuryShelfWorkspace({
  items,
  contribution,
  pending,
  cart,
  loading,
  error,
  onCheckout,
  onUnavailable,
  onBack,
}: {
  items: SectShopCartBuyResponse['purchasedItems'];
  contribution: number | undefined;
  pending: boolean;
  cart: ReturnType<typeof useExchangeCart>;
  loading: boolean;
  error?: string;
  onCheckout(): void;
  onUnavailable(message: string): void;
  onBack(): void;
}) {
  return (
    <div className="min-h-[34rem] px-5 py-7 sm:px-8 md:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-current/10 pb-4">
        <div>
          <p className="text-ink-secondary text-sm">
            宗门宝库 · 已陈列 {items.length} 件
          </p>
          <p className="text-ink mt-1 text-sm">
            当前贡献：
            {contribution === undefined
              ? '读取中…'
              : contribution.toLocaleString('zh-CN')}
          </p>
        </div>
        <Button onClick={onBack}>合上库单</Button>
      </div>
      <div className="mt-5">
        <ItemExchangeShelf
          items={items}
          balance={contribution}
          currencyConcept="contribution"
          pending={pending}
          cart={cart}
          onCheckout={onCheckout}
          onUnavailable={onUnavailable}
          loading={loading}
          loadingText="宝库执事正在核验封签……"
          emptyText="宝库暂未陈列可兑换之物。"
        />
        {error ? <ContentState kind="error">{error}</ContentState> : null}
      </div>
    </div>
  );
}
