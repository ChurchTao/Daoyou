import { ITEM_DEFINITIONS } from '@daoyou/game-content/items';
import { AUCTION_MAX_UNIT_PRICE } from '@daoyou/game-domain/auction';
import { describe, expect, it } from 'vitest';
import {
  auctionBlockReason,
  auctionBuyOrderMatchesItem,
  auctionBuyOrderTargetStackKey,
  auctionItemPriceCap,
  auctionPurchaseQuantityLimit,
  AuctionSnapshotSchema,
} from './items.js';

describe('新版寄售规则', () => {
  it('公开种子品质与库存位置、装配限制仍参与准入', () => {
    const seed = {
      definitionId: 'seed.v1',
      location: 'bag',
      instanceData: { rank: '玄品' },
    };
    expect(auctionItemPriceCap(seed)).toBe(100000);
    expect(auctionBlockReason(seed)).toBeNull();
    expect(
      auctionBlockReason({ ...seed, instanceData: { rank: '凡品' } }),
    ).toContain('玄品');
    expect(auctionBlockReason({ ...seed, location: 'storage' })).toBeTruthy();
    expect(
      auctionBlockReason({
        definitionId: 'equipment.v6',
        location: 'bag',
        instanceData: null,
        equipped: true,
      }),
    ).toBeTruthy();
    expect(
      auctionBlockReason({ ...seed, definitionId: 'legacy.artifact' }),
    ).toBeTruthy();
  });
});

it('货单拒绝旧快照', () => {
  expect(AuctionSnapshotSchema.safeParse({ name: '旧法宝' }).success).toBe(
    false,
  );
});

describe('收购目标规则', () => {
  const material = {
    definitionId: 'material.v1',
    instanceData: {
      name: '玄铁',
      type: 'ore',
      rank: '玄品',
      element: null,
      description: '',
    },
  };

  it('供货必须与目标堆叠身份完全一致', () => {
    const stackKey = auctionBuyOrderTargetStackKey(material)!;
    const order = { definitionId: 'material.v1', stackKey };
    expect(auctionBuyOrderMatchesItem(order, material)).toBe(true);
    expect(
      auctionBuyOrderMatchesItem(order, {
        ...material,
        instanceData: { ...material.instanceData, rank: '真品' },
      }),
    ).toBe(false);
    expect(
      auctionBuyOrderMatchesItem(order, {
        definitionId: 'seed.v1',
        instanceData: material.instanceData,
      }),
    ).toBe(false);
  });
});

it('购买件数跟随同一堆叠上限，并受剩余数量与成交总额约束', () => {
  const book = ITEM_DEFINITIONS.find((item) => item.kind === 'beast_book')!;
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: 'material.v1',
      remainingQuantity: 999,
      unitPrice: 1,
    }),
  ).toBe(999);
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: book.id,
      remainingQuantity: 99,
      unitPrice: 1,
    }),
  ).toBe(99);
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: 'equipment.v6',
      remainingQuantity: 1,
      unitPrice: 1,
    }),
  ).toBe(1);
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: 'material.v1',
      remainingQuantity: 40,
      unitPrice: 100,
    }),
  ).toBe(40);
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: 'material.v1',
      remainingQuantity: 999,
      unitPrice: 1_600_000,
    }),
  ).toBe(625);
  expect(
    auctionPurchaseQuantityLimit({
      definitionId: book.id,
      remainingQuantity: 99,
      unitPrice: AUCTION_MAX_UNIT_PRICE,
    }),
  ).toBe(1);
});
