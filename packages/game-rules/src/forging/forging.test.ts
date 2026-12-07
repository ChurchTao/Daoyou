import { describe, expect, it } from 'vitest';
import { rollHigher } from '../equipment/forging.js';
import { MaterialFactsSchema } from '@daoyou/game-domain/inventory';
import { forgingBoosts, forgingCost } from './rules.js';

const facts = MaterialFactsSchema.parse({
  name: '玄铁',
  type: 'ore',
  rank: '地品',
});
describe('blueprint forging', () => {
  it('charges fixed costs at tier boundaries', () => {
    expect(forgingCost(10)).toEqual({
      spiritStones: 100,
      qi: 7,
      quantity: 1,
      rank: '凡品',
      enhanceRankSteps: 2,
    });
    expect(forgingCost(30).quantity).toBe(1);
    expect(forgingCost(50).rank).toBe('灵品');
    expect(forgingCost(50)).toEqual({
      spiritStones: 2500,
      qi: 15,
      quantity: 2,
      rank: '灵品',
      enhanceRankSteps: 2,
    });
    expect(forgingCost(170)).toEqual({
      spiritStones: 45156,
      qi: 39,
      quantity: 5,
      rank: '天品',
      enhanceRankSteps: 2,
    });
    expect(() => forgingCost(15)).toThrow();
    expect(forgingCost(110).spiritStones).toBe(18906);
    expect(forgingCost(130).spiritStones).toBe(26406);
    expect(forgingCost(150).spiritStones).toBe(35156);
  });
  it('rejects overlevel, excessive, insufficient and under-quality inputs', () => {
    expect(() => forgingBoosts(30, 20, [{ facts, quantity: 1 }])).toThrow(
      '人物境界',
    );
    expect(() => forgingBoosts(10, 20, [{ facts, quantity: 2 }])).toThrow(
      '恰好',
    );
    expect(() => forgingBoosts(10, 20, [])).toThrow('恰好');
    expect(() =>
      forgingBoosts(90, 180, [
        { facts: { ...facts, rank: '凡品' }, quantity: 3 },
      ]),
    ).toThrow('品质');
    expect(() =>
      forgingBoosts(10, 20, [
        { facts: { ...facts, type: 'herb' }, quantity: 1 },
      ]),
    ).toThrow('不能用于铸造');
    expect(
      MaterialFactsSchema.safeParse({ ...facts, type: 'seed' }).success,
    ).toBe(false);
  });
  it('uses the exact 1.8% boundary and never decreases a roll', () => {
    expect(
      rollHigher(
        10,
        0.018,
        () => 0.0179,
        () => 20,
      ),
    ).toBe(20);
    expect(
      rollHigher(
        10,
        0.018,
        () => 0.018,
        () => 20,
      ),
    ).toBe(10);
    expect(
      rollHigher(
        10,
        0.09,
        () => 0,
        () => 5,
      ),
    ).toBe(10);
  });
});
