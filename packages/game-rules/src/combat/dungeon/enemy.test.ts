import { describe, expect, it } from 'vitest';
import { dungeonEncounterBudget } from './budget.js';

describe('云游敌人预算', () => {
  it('中期普通锚点使用本境配置，阶段和地图危险档各自加强', () => {
    const anchor = dungeonEncounterBudget({
      realm: '金丹',
      stage: '中期',
      tier: 'normal',
      template: 'normal',
    });
    expect(anchor.maxHp).toBe(1718);
    expect(anchor.physicalAtk).toBe(561);
    const early = dungeonEncounterBudget({
      realm: '金丹',
      stage: '初期',
      tier: 'normal',
      template: 'normal',
    });
    const late = dungeonEncounterBudget({
      realm: '金丹',
      stage: '圆满',
      tier: 'normal',
      template: 'normal',
    });
    expect(early.maxHp).toBeLessThan(anchor.maxHp);
    expect(anchor.maxHp).toBeLessThan(late.maxHp);
    expect(early.physicalAtk).toBeLessThan(anchor.physicalAtk);
    expect(anchor.physicalAtk).toBeLessThan(late.physicalAtk);
    const easy = dungeonEncounterBudget({
      realm: '金丹',
      stage: '中期',
      tier: 'easy',
      template: 'normal',
    });
    const boss = dungeonEncounterBudget({
      realm: '金丹',
      stage: '中期',
      tier: 'boss',
      template: 'normal',
    });
    expect(easy.maxHp).toBeLessThan(anchor.maxHp);
    expect(anchor.maxHp).toBeLessThan(boss.maxHp);
    expect(easy.physicalAtk).toBeLessThan(anchor.physicalAtk);
    expect(anchor.physicalAtk).toBeLessThan(boss.physicalAtk);
  });
});
