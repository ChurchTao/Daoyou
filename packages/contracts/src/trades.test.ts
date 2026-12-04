import { expect, it } from 'vitest';
import { TradeOfferSchema } from './trades.js';

it('报价只接受实例引用，禁止重复实例和越界数量', () => {
  const item = {
    id: '00000000-0000-4000-8000-000000000001',
    revision: 0,
    quantity: 2,
  };
  const offer = { stones: 0, items: [item], beasts: [] };
  expect(TradeOfferSchema.safeParse(offer).success).toBe(true);
  for (const patch of [
    { stones: -1 },
    { stones: 0.5 },
    { items: [item, item] },
    { items: [{ ...item, quantity: 0 }] },
    { items: [{ ...item, instanceData: {} }] },
    {
      beasts: [
        { id: item.id, revision: 1 },
        { id: item.id, revision: 1 },
      ],
    },
  ])
    expect(TradeOfferSchema.safeParse({ ...offer, ...patch }).success).toBe(
      false,
    );
});

it('双方各自可放三格道具，每格最多 99 个，可另放一只灵兽', () => {
  const items = Array.from({ length: 4 }, (_, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    revision: 0,
    quantity: 99,
  }));
  const offer = {
    stones: 0,
    items: items.slice(0, 3),
    beasts: [{ id: items[3].id, revision: 0 }],
  };
  expect(TradeOfferSchema.safeParse(offer).success).toBe(true);
  expect(
    TradeOfferSchema.safeParse({
      ...offer,
      items: [],
      beasts: [...offer.beasts, { id: items[0].id, revision: 0 }],
    }).success,
  ).toBe(false);
  expect(TradeOfferSchema.safeParse({ ...offer, items }).success).toBe(false);
  expect(
    TradeOfferSchema.safeParse({
      ...offer,
      items: [{ ...items[0], quantity: 100 }],
    }).success,
  ).toBe(false);
});
