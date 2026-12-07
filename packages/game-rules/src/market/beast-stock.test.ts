import { describe, expect, it } from 'vitest';
import { BEAST_SUPERIOR_BOOK_SKILL_IDS } from '@daoyou/game-content/beasts';
import { sampleBeastMarketStock } from './beast-stock.js';
import {
  BEAST_MARKET_PACK,
  loadBeastMarketPack,
} from '@daoyou/game-content/market/beast-pack';

describe('御灵集货架', () => {
  it('普通与上品灵印按各自的货架层级生成', () => {
    for (const [layer, normal, advanced, dew, fruit, superiorDew] of [
      ['common', 4, 1, 2, 0, 1],
      ['treasure', 3, 1, 3, 0, 1],
      ['heaven', 2, 2, 1, 1, 2],
    ] as const) {
      const stock = sampleBeastMarketStock(layer, () => 0);
      const books = stock.filter((item) =>
        item.definitionId.startsWith('book.'),
      );
      expect(stock).toHaveLength(8);
      expect(
        stock.filter(
          (item) => item.definitionId === 'beast.rejuvenation.huasheng-fruit',
        ),
      ).toHaveLength(fruit);
      expect(new Set(books.map((item) => item.definitionId)).size).toBe(
        normal + advanced,
      );
      expect(stock.filter((item) => item.price === 300000)).toHaveLength(
        normal,
      );
      expect(
        stock.filter((item) =>
          BEAST_SUPERIOR_BOOK_SKILL_IDS.has(
            item.definitionId.replace(/^book\./, ''),
          ),
        ),
      ).toHaveLength(advanced);
      expect(
        stock.filter(
          (item) => item.definitionId === 'beast.refinement.origin-dew',
        ),
      ).toHaveLength(dew);
      expect(
        stock.filter(
          (item) =>
            item.definitionId === 'beast.refinement.superior-origin-dew',
        ),
      ).toHaveLength(superiorDew);
      for (const item of stock.filter(
        (item) => item.definitionId === 'beast.rejuvenation.huasheng-fruit',
      ))
        expect(item.price).toBeGreaterThanOrEqual(1700000);
    }
  });

  it('拒绝超出十档的售价和失衡的分层货位', () => {
    const invalidPrice = structuredClone(BEAST_MARKET_PACK);
    invalidPrice.books.advanced[0].priceTier = 11;
    expect(() => loadBeastMarketPack(invalidPrice)).toThrow();

    const invalidStock = structuredClone(BEAST_MARKET_PACK);
    invalidStock.stock.heaven.advancedBooks = 3;
    expect(() => loadBeastMarketPack(invalidStock)).toThrow('货架配置无效');
  });
});
