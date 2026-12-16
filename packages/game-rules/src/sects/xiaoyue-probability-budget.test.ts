import { isResting, statusesOf } from '@daoyou/combat-core/units';
import { SeededRng } from '@daoyou/combat-core/rng';
import { XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS } from '@daoyou/game-content/sects/xiaoyue';
import { afterEach, expect, it, vi } from 'vitest';
import { cast, playRound, xiaoyueBattle } from './xiaoyue-fixtures.js';

afterEach(() => vi.restoreAllMocks());

it('鹏击多个直接暴击后长空只做一次延形判定', () => {
  const { battle } = xiaoyueBattle({ slots: [2, 2, 2], enemyCount: 4 });
  battle.unit('s').attrs.critRate = 1;
  vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(rate => rate === 0.30 || rate >= 1);
  playRound(battle, cast(SKILL.EagleStrike));
  expect(battle.log().filter(event => event.type === 'hit' && event.sourceId === 's' && event.crit)).toHaveLength(4);
  expect(battle.log().filter(event => event.type === 'chanceResolved' && event.branchId === 'xiaoyue.long_sky')).toHaveLength(1);
  expect(statusesOf(battle.unit('s')).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(6);
});

it('力拔击倒保留兽形，未击倒额外扣三回合，两种均休息', () => {
  for (const kill of [false, true]) {
    const { battle } = xiaoyueBattle({ branch: 1, slots: [2, 2, 2, 2, 2], enemyCount: 2 });
    if (kill) battle.unit('t0').attrs.hp = 1;
    playRound(battle, cast(SKILL.ChainStrike));
    expect(statusesOf(battle.unit('s')).find(status => status.id === STATUS.Transform)?.remainingRounds).toBe(kill ? 5 : 2);
    expect(isResting(battle.unit('s'))).toBe(true);
  }
});
