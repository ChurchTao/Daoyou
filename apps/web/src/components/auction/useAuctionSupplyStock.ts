import { useInventoryBag } from '@app/lib/resources/bag';
import type {
  AuctionBuyOrderView,
  AuctionSupplyItems,
} from '@daoyou/contracts/auction';
import { useState } from 'react';
import { useAuctionResults } from './useAuctionResults';

export function useAuctionSupplyStock(
  order: AuctionBuyOrderView,
  ownerId: string,
  initialStock?: AuctionSupplyItems,
) {
  const bag = useInventoryBag(!order.owned);
  const [refresh, setRefresh] = useState(0);
  const checked = initialStock && refresh === 0 ? initialStock : undefined;
  const result = useAuctionResults<AuctionSupplyItems>(
    order.owned || checked
      ? null
      : `/api/auction/buy-orders/${order.id}/supply-items`,
    ownerId,
    refresh,
  );
  const stock = checked ?? result?.data;
  const revisions = new Map(
    stock?.items.map(({ id, revision }) => [id, revision]),
  );
  const stacks = (bag.data?.items ?? [])
    .filter((item) => revisions.get(item.id) === item.revision)
    .sort((a, b) => b.quantity - a.quantity);

  return {
    stock,
    stacks,
    error: result?.error || bag.error,
    loading: !stock || !bag.data,
    refreshStock() {
      void bag.reload();
      setRefresh((value) => value + 1);
    },
  };
}
