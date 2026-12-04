import { useInventoryBag } from '@app/lib/resources/bag';
import type { AuctionSupplyItems } from '@daoyou/contracts/auction';
import { useState } from 'react';
import { useAuctionResults } from './useAuctionResults';

export function useAuctionSupplyStock(orderId: string, ownerId: string) {
  const bag = useInventoryBag();
  const [refresh, setRefresh] = useState(0);
  const result = useAuctionResults<AuctionSupplyItems>(
    `/api/auction/buy-orders/${orderId}/supply-items`,
    ownerId,
    refresh,
  );
  const stock = result?.data;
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
