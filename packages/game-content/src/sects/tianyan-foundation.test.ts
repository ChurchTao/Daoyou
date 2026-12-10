import { describe, expect, it } from 'vitest';
import { TIANYAN_ELEMENTS, TIANYAN_MARK_KIND, TIANYAN_REACTIONS, TIANYAN_STATUSES, tianyanMarkId } from './tianyan-foundation.js';

describe('天衍五行法印', () => {
  it('相生及相克各有五种有向组合，法印保留至战斗结束', () => {
    const [wood, fire, earth, metal, water] = TIANYAN_ELEMENTS;
    expect([wood, fire, earth, metal, water].map(element => TIANYAN_REACTIONS[element][0].mark))
      .toEqual([water, wood, fire, earth, metal]);
    expect([wood, fire, earth, metal, water].map(element => TIANYAN_REACTIONS[element][1].mark))
      .toEqual([earth, metal, water, wood, fire]);
    for (const element of TIANYAN_ELEMENTS)
      expect(TIANYAN_STATUSES.find(status => status.id === tianyanMarkId(element))).toMatchObject({
        kind: TIANYAN_MARK_KIND, dispellable: false, untilBattleEnd: true, persistWhenDowned: true,
      });
  });
});
