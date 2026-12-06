import { REALM_VALUES } from '@daoyou/constants/realms';
import { COMBAT_DUNGEON_ENEMIES_SCHEMA as schema } from '@daoyou/game-content/authoring/combat';
import { DungeonEnemyPackShape } from '@daoyou/game-content/combat/dungeon';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dungeonEncounterBudget } from './budget.js';

describe('云游敌人预算', () => {
  it('编辑器 Schema 与加载结构一致', () => {
    expect(z.toJSONSchema(DungeonEnemyPackShape, { reused: 'ref' })).toEqual(
      schema,
    );
  });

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

  it('精英平分气血和攻击差额，境界越高锚点越强', () => {
    const normal = dungeonEncounterBudget({
      realm: '金丹',
      stage: '中期',
      tier: 'normal',
      template: 'normal',
    });
    const elite = dungeonEncounterBudget({
      realm: '金丹',
      stage: '中期',
      tier: 'normal',
      template: 'elite',
    });
    expect(elite.maxHp).toBeLessThan(normal.maxHp);
    expect(elite.physicalAtk).toBeLessThan(normal.physicalAtk);
    expect(elite.maxHp * 2).toBeGreaterThan(normal.maxHp);
    let previousHp = 0;
    let previousAtk = 0;
    for (const realm of REALM_VALUES) {
      const attrs = dungeonEncounterBudget({
        realm,
        stage: '中期',
        tier: 'normal',
        template: 'normal',
      });
      expect(attrs.maxHp).toBeGreaterThan(previousHp);
      expect(attrs.physicalAtk).toBeGreaterThan(previousAtk);
      previousHp = attrs.maxHp;
      previousAtk = attrs.physicalAtk;
    }
  });
});
