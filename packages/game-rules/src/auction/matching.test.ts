import { AUCTION_MAX_SELLER_RECEIPT } from '@daoyou/game-domain/auction';
import { describe, expect, it } from 'vitest';
import { planAuctionSupply } from './matching.js';

describe('收购撮合分配', () => {
  it('价高优先，同价按入队顺序，跨单结算且保留未使用的挂单', () => {
    const orders = [
      { id: 'one-stone', price: 1, priority: 1, remainingQuantity: 10 },
      { id: 'later', price: 100, priority: 5, remainingQuantity: 5 },
      { id: 'first', price: 100, priority: 2, remainingQuantity: 2 },
      { id: 'high', price: 120, priority: 6, remainingQuantity: 2 },
    ];
    const plan = planAuctionSupply(orders, 5);
    expect(
      plan.fills.map(({ order, settlement }) => [
        order.id,
        settlement.quantity,
      ]),
    ).toEqual([
      ['high', 2],
      ['first', 2],
      ['later', 1],
    ]);
    expect(plan).toMatchObject({
      quantity: 5,
      grossAmount: 540,
      feeAmount: 16,
      netAmount: 524,
    });
    expect(orders.map((order) => order.remainingQuantity)).toEqual([
      10, 5, 2, 2,
    ]);
  });

  it('可报告部分成交，仍支持市场上唯一的低价单', () => {
    const plan = planAuctionSupply(
      [{ id: 'one-stone', price: 1, priority: 1, remainingQuantity: 2 }],
      3,
    );
    expect(plan).toMatchObject({ quantity: 2, grossAmount: 2, netAmount: 2 });
    expect(planAuctionSupply([], 3)).toMatchObject({
      quantity: 0,
      netAmount: 0,
    });
  });

  it('卖家累计实得受整笔上限约束，成交上限不会让低价单插队', () => {
    const plan = planAuctionSupply(
      [
        { id: 'high', price: 70_000_000, remainingQuantity: 3, priority: 2 },
        { id: 'low', price: 1, remainingQuantity: 10, priority: 1 },
      ],
      4,
    );
    expect(plan.fills.map(({ order }) => order.id)).toEqual(['high']);
    expect(plan.quantity).toBe(1);
    expect(plan.netAmount).toBeLessThan(AUCTION_MAX_SELLER_RECEIPT);
  });
});
