import { describe, expect, it } from 'vitest';
import { baixiaoReputationForRank, rankingOrderAfterBattle } from './ranking.js';

describe('才子榜声望奖励', () => {
  it('前两名分别获得 100 和 90，第三名至第一百名均获得 80', () => {
    expect(baixiaoReputationForRank(1)).toBe(100);
    expect(baixiaoReputationForRank(2)).toBe(90);
    for (let rank = 3; rank <= 100; rank++) {
      expect(baixiaoReputationForRank(rank)).toBe(80);
    }
  });

  it.each([0, 1.5, 101])('名次 %s 不发放声望', (rank) => {
    expect(baixiaoReputationForRank(rank)).toBe(0);
  });
});

describe('天骄榜结算规则', () => {
  it('获胜插到目标位置，其余顺移而非交换', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(rankingOrderAfterBattle(order, 'd', 'b', true, true).order).toEqual([
      'a',
      'd',
      'b',
      'c',
    ]);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
  });
  it('榜满时新挑战者获胜挤出末位', () => {
    const order = Array.from({ length: 100 }, (_, i) => String(i));
    const result = rankingOrderAfterBattle(order, 'new', '0', true, true);
    expect(result.order).toHaveLength(100);
    expect(result.order[0]).toBe('new');
    expect(result.order).not.toContain('99');
  });
  it('最新名次更高、目标离榜、跨境界均不改排名', () => {
    expect(
      rankingOrderAfterBattle(['a', 'b'], 'a', 'b', true, true).change,
    ).toBeNull();
    expect(
      rankingOrderAfterBattle(['a'], 'b', 'gone', false, true).order,
    ).toEqual(['a']);
    expect(rankingOrderAfterBattle(['a'], 'b', 'a', true, false).order).toEqual(
      ['a'],
    );
  });
});
