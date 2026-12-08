import { Button } from '@app/components/design-system/button';

import type { AuctionBuyOrderView } from '@daoyou/contracts/auction';

export function AuctionBuyOrderActions({
  order,
  onSupply,
}: {
  order: AuctionBuyOrderView;
  onSupply: () => void;
}) {
  if (order.owned) {
    return <p className="text-ink-secondary">可在「我的收购」管理这笔订单。</p>;
  }
  return (
    <Button className="min-h-11" variant="primary" onClick={onSupply}>
      供货
    </Button>
  );
}
