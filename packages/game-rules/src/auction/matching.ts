import {
  AUCTION_MAX_SELLER_RECEIPT,
  AUCTION_MAX_TRANSACTION_TOTAL,
} from '@daoyou/game-domain/auction';
import { calculateAuctionSettlement } from './settlement.js';

type BuyOrder = {
  id: string;
  price: number;
  remainingQuantity: number;
  priority: number;
};

function fillWithinBudget(
  unitPrice: number,
  maxQuantity: number,
  remainingNet: number,
) {
  let low = 0;
  let high = maxQuantity;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (
      calculateAuctionSettlement(unitPrice, middle).sellerAmount <= remainingNet
    ) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return calculateAuctionSettlement(unitPrice, low);
}

/** Allocates already eligible orders by price and then by entry into the order book. */
export function planAuctionSupply<T extends BuyOrder>(
  orders: readonly T[],
  requestedQuantity: number,
) {
  const fills = [];
  let quantity = 0;
  let grossAmount = 0;
  let feeAmount = 0;
  let netAmount = 0;

  for (const order of orders.toSorted(
    (a, b) => b.price - a.price || a.priority - b.priority,
  )) {
    const maxQuantity = Math.min(
      requestedQuantity - quantity,
      order.remainingQuantity,
      Math.floor((AUCTION_MAX_TRANSACTION_TOTAL - grossAmount) / order.price),
    );
    const settlement = fillWithinBudget(
      order.price,
      maxQuantity,
      AUCTION_MAX_SELLER_RECEIPT - netAmount,
    );
    if (settlement.quantity === 0) break;
    fills.push({ order, settlement });
    quantity += settlement.quantity;
    grossAmount += settlement.grossAmount;
    feeAmount += settlement.feeAmount;
    netAmount += settlement.sellerAmount;
    if (
      quantity === requestedQuantity ||
      settlement.quantity < order.remainingQuantity
    )
      break;
  }

  return { fills, quantity, grossAmount, feeAmount, netAmount };
}
