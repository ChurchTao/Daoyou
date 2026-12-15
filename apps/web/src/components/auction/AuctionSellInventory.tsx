import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Notice } from '@app/components/design-system/notice';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { OptionStrip } from '@app/components/design-system/tabs';
import { BeastPickerPager } from '@app/components/feature/beasts/beastPicker';
import { BeastTradeCard } from '@app/components/feature/beasts/BeastTradeCard';
import { useBeastPicker } from '@app/components/feature/beasts/useBeastPicker';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { GameLoadingState } from '@app/components/game-shell';
import { useInventoryBag } from '@app/lib/resources/bag';
import type { AuctionAssetType } from '@daoyou/game-domain/auction';
import { auctionBlockReason } from '@daoyou/game-rules/auction';
import { beastAuctionBlockReason } from '@daoyou/game-rules/beasts/trade';
import { useState } from 'react';
import {
  AuctionConsignmentDrawer,
  type ConsignmentAsset,
} from './AuctionConsignmentDrawer';

export function AuctionSellInventory({
  ownerId,
  source,
  onSourceChange,
  full,
  onListed,
}: {
  ownerId: string;
  source: AuctionAssetType;
  onSourceChange: (source: AuctionAssetType) => void;
  full: boolean;
  onListed: () => void;
}) {
  const bag = useInventoryBag(source === 'item');
  const picker = useBeastPicker({
    active: source === 'beast',
    location: 'warehouse',
  });
  const [selection, setSelection] = useState<ConsignmentAsset>();
  const items = (bag.data?.items ?? []).filter(
    (item) => !auctionBlockReason(item),
  );
  const beasts = picker.data?.beasts ?? [];
  const loading = source === 'item' ? bag.loading : picker.loading;
  const error = source === 'item' ? bag.error : picker.error;
  const refresh = source === 'item' ? bag.reload : picker.reload;
  let block = '';
  if (selection?.kind === 'item') {
    const current = bag.data?.items.find(
      (item) => item.id === selection.item.id,
    );
    if (
      !current ||
      current.revision !== selection.item.revision ||
      auctionBlockReason(current)
    )
      block = '随身物品已变化，请重新选物。';
    else if (bag.error) block = '背包读取失败，请返回刷新。';
    else if (bag.isRefreshing) block = '正在核对随身物品。';
  }
  if (selection?.kind === 'beast') {
    const current = beasts.find((beast) => beast.id === selection.beast.id);
    block =
      current && picker.data
        ? (beastAuctionBlockReason(
            current,
            ownerId,
            selection.beast.revision,
            picker.data.lineup,
          ) ?? '')
        : '灵兽已变化，请重新选择。';
    if (picker.error) block = '灵兽仓读取失败，请返回刷新。';
    else if (picker.loading) block = '正在核对灵兽。';
  }
  return (
    <section aria-label="选物上架" className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="sr-only">选物上架</h2>
        <OptionStrip
          className="flex-1"
          options={[
            { label: '随身物品', value: 'item' },
            { label: '灵兽仓', value: 'beast' },
          ]}
          value={source}
          onValueChange={(value) =>
            onSourceChange(value === 'beast' ? 'beast' : 'item')
          }
        />

        <Button
          variant="secondary"
          disabled={loading}
          onClick={() => void refresh()}
        >
          刷新
        </Button>
      </div>
      {full && <Notice>寄售位已满，可先从摊位下架货品。</Notice>}
      {error ? (
        <ContentState kind="error">{error}</ContentState>
      ) : loading ? (
        <GameLoadingState variant="inline" message="正在读取可寄售资产……" />
      ) : source === 'item' ? (
        items.length ? (
          <InventoryItems
            compact
            items={items}
            className="grid-cols-5 gap-1 sm:grid-cols-5 @min-[22rem]:grid-cols-6 @min-[27rem]:grid-cols-7"
            quickTouchHint
            slotProps={(item) => ({
              disabled: full || bag.isRefreshing,
              quickOnTouch: true,
              onQuickAction: item
                ? () => setSelection({ kind: 'item', item })
                : undefined,
              children: item
                ? (close) => (
                    <Button
                      variant="primary"
                      disabled={full || bag.isRefreshing}
                      onClick={() => {
                        close();
                        setSelection({ kind: 'item', item });
                      }}
                    >
                      上架
                    </Button>
                  )
                : undefined,
            })}
          />
        ) : (
          <ContentState kind="empty">随身背包中暂无可寄售的物品。</ContentState>
        )
      ) : (
        <div className="space-y-2">
          <VerticalScroll
            label="可寄售灵兽"
            viewportClassName="md:max-h-[50dvh]"
            contentClassName="grid grid-cols-2 items-start gap-1.5 md:pr-2"
          >
            {beasts.map((beast) => {
              const reason =
                picker.data &&
                beastAuctionBlockReason(
                  beast,
                  ownerId,
                  beast.revision,
                  picker.data.lineup,
                );
              return (
                <div key={beast.id} className="min-w-0">
                  <BeastTradeCard
                    beast={beast}
                    disabled={full || !!reason}
                    onClick={() => setSelection({ kind: 'beast', beast })}
                  />
                  {reason && (
                    <p className="text-ink-secondary text-xs">{reason}</p>
                  )}
                </div>
              );
            })}
          </VerticalScroll>
          {!beasts.length && (
            <ContentState kind="empty">
              灵兽仓中暂无灵兽。随身灵兽须先存入仓库才能寄售。
            </ContentState>
          )}
          {picker.data && (
            <BeastPickerPager
              page={picker.data.page}
              total={picker.data.total}
              loading={picker.loading}
              onPage={picker.setPage}
            />
          )}
        </div>
      )}
      {selection && (
        <AuctionConsignmentDrawer
          asset={selection}
          block={full ? '寄售位已满。' : block}
          onClose={() => setSelection(undefined)}
          onReload={() => void refresh()}
          onListed={() => {
            setSelection(undefined);
            if (selection.kind === 'beast') picker.reload();
            onListed();
          }}
        />
      )}
    </section>
  );
}
