import { describe, expect, it } from 'vitest';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { TIANYAN_METHOD_ID, TIANYAN_SKILL_ID, TIANYAN_V6_DEFINITION } from './tianyan.js';

describe('天衍技能和心法', () => {
  it('六卷承载七个单主目标技能，绝技独立消耗战意', () => {
    const { skills, methods } = TIANYAN_V6_DEFINITION;
    expect(skills.map(entry => entry.definition.id)).toEqual(Object.values(TIANYAN_SKILL_ID));
    expect(methods.map(method => method.id).sort()).toEqual(Object.values(TIANYAN_METHOD_ID).sort());
    for (const entry of skills) expect(entry.definition.targeting.maxSelected).toBe(1);
    expect(skills.find(entry => entry.definition.id === TIANYAN_SKILL_ID.Ultimate)?.definition.resourceCosts)
      .toEqual([{ resourceId: DAO_RAGE_RESOURCE_ID, amount: 130 }]);
  });
});
