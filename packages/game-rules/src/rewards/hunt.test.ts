import { describe, expect, it } from 'vitest';
import { huntEventsAt } from '../hunts/config.js';
import {
  HUNT_DROP_POOL,
  HuntDropPoolSchema,
  planHuntReward,
} from './hunt.js';

describe('讨伐奖励', () => {
  it('奖励档位跟随目标境界；渡劫目标不会降为金丹档奖励', () => {
    const events = huntEventsAt(Date.parse('2026-09-30T12:00:00+08:00'));
    const gold = planHuntReward(
      events.find((e) => e.realm === '金丹')!,
      () => () => 0.5,
    );
    const tribulation = planHuntReward(
      events.find((e) => e.realm === '渡劫')!,
      () => () => 0.5,
    );
    expect(tribulation.experience).toBeGreaterThan(gold.experience);
    expect(tribulation.spiritStones).toBeGreaterThan(gold.spiritStones);
    // Insight and the common item pool do not scale with realm.
    expect(tribulation.insight).toBe(gold.insight);
    expect(tribulation.items).toEqual(gold.items);
  });
  it('概率道具为空时仍有保底；灵印、灵露可同时命中', () => {
    const event = huntEventsAt(100000)[0];
    const empty = planHuntReward(event, () => () => 0.99);
    expect(empty.items).toEqual([]);
    expect(empty.materialCount).toBe(2);
    const both = planHuntReward(event, () => () => 0);
    expect(both.items).toEqual([
      { definitionId: 'book.beast.combo', quantity: 1 },
      { definitionId: 'beast.refinement.origin-dew', quantity: 1 },
    ]);
    const dewOnly = planHuntReward(
      event,
      (stream) => () => (stream.endsWith(':book') ? 0.99 : 0),
    );
    expect(dewOnly.items).toEqual([
      { definitionId: 'beast.refinement.origin-dew', quantity: 1 },
    ]);
    expect(dewOnly.experience).toBe(both.experience);
    expect(dewOnly.materialCount).toBe(both.materialCount);
  });
  it('配置拒绝未知物品或取消保底材料', () => {
    const badItem = structuredClone(HUNT_DROP_POOL);
    badItem.groups[1].entries[0].rewardId = 'missing.item';
    expect(HuntDropPoolSchema.safeParse(badItem).success).toBe(false);
    const badGuarantee = structuredClone(HUNT_DROP_POOL);
    badGuarantee.groups[0].chance = 0.9;
    expect(HuntDropPoolSchema.safeParse(badGuarantee).success).toBe(false);
  });
});
