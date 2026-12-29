import {
  DUNGEON_ENEMY_PACK,
  loadDungeonEnemyPack,
} from '@daoyou/game-content/combat/dungeon';
import { describe, expect, it } from 'vitest';
import { dungeonEncounterBudget } from './budget.js';

describe('云游敌人预算', () => {
  it('助战补偿不能随危险度升高而下降', () => {
    const pack = structuredClone(DUNGEON_ENEMY_PACK);
    pack.assisted.boss.output = 1;
    expect(() => loadDungeonEnemyPack(pack)).toThrow(/助战/);
  });

  it('仅守卫和结案对决按助战人数逐步增加攻击差额', () => {
    for (const template of ['normal', 'elite', 'boss'] as const) {
      const encounter = {
        realm: '渡劫',
        stage: '中期',
        tier: 'boss',
        template,
      } as const;
      const solo = dungeonEncounterBudget(encounter);
      const full = dungeonEncounterBudget({ ...encounter, partySize: 4 });
      if (template === 'normal') {
        expect(full).toEqual(solo);
        continue;
      }
      for (const partySize of [2, 3]) {
        const partial = dungeonEncounterBudget({ ...encounter, partySize });
        for (const key of ['physicalAtk', 'magicAtk'] as const) {
          const delta = full[key] - solo[key];
          expect(delta).toBeGreaterThan(0);
          expect(Math.abs(partial[key] - solo[key] - delta * partySize / 4))
            .toBeLessThanOrEqual(1);
        }
      }
    }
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
});
