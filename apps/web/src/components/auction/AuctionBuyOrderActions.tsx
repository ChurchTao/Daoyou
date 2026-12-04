import { GameLoadingState } from '@app/components/game-shell';
import { InkButton } from '@app/components/ui';
import type {
  AuctionBuyOrderView,
  AuctionSupplyItems,
} from '@daoyou/contracts/auction';
import { useAuctionSupplyStock } from './useAuctionSupplyStock';

export function AuctionBuyOrderActions({
  order,
  ownerId,
  onSupply,
}: {
  order: AuctionBuyOrderView;
  ownerId: string;
  onSupply: (stock: AuctionSupplyItems) => void;
}) {
  const { stock, stacks, error, loading, refreshStock } = useAuctionSupplyStock(
    order,
    ownerId,
  );
  if (order.owned) {
    return <p className="text-ink-secondary">可在「我的收购」管理这笔订单。</p>;
  }
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-crimson">
          {error}
        </p>
        <InkButton variant="secondary" onClick={refreshStock}>
          重新核对
        </InkButton>
      </div>
    );
  }
  if (loading) {
    return <GameLoadingState variant="inline" message="正在核对背包……" />;
  }

  if (!stacks.length) {
    return stock?.items.length ? (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-ink-secondary" role="status">
          背包已变化，请重新核对。
        </p>
        <InkButton variant="secondary" onClick={refreshStock}>
          重新核对
        </InkButton>
      </div>
    ) : (
      <p className="text-ink-secondary" role="status">
        {order.targetMode === 'condition'
          ? '背包暂无符合条件的材料。'
          : '背包暂无同款物品。'}
      </p>
    );
  }
  const matchedCount = stacks.reduce((sum, stack) => sum + stack.quantity, 0);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-ink-secondary">
        背包匹配 <span className="font-mono">{matchedCount}</span> 件
      </p>
      <InkButton
        className="min-h-11"
        variant="primary"
        onClick={() => {
          if (stock) onSupply(stock);
        }}
      >
        供货
      </InkButton>
    </div>
  );
}
