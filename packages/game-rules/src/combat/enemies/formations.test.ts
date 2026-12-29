import {
  FORMATION_PACK,
  loadFormationPack,
} from '@daoyou/game-content/combat/formations';
import {
  EXORCISM_BOSSES,
  EXORCISM_LINEAGES,
} from '@daoyou/game-content/dungeon/exorcism';
import { REINFORCEMENT_TAG } from '@daoyou/game-domain/combat/enemies';
import { describe, expect, it } from 'vitest';
import { compileExorcismEncounter } from '../../dungeon/exorcism/encounter.js';
import { createExorcismHost } from '../../dungeon/exorcism/host.js';
import { towerReferenceBuild } from '../../tower/reference-fixtures.js';
import { compileDungeonEncounter, createDungeonHost } from '../dungeon/host.js';
import { planFormation } from './formations.js';

const setup = { realm: '筑基', tier: 'normal' } as const;
const sizes = [1, 2, 3, 4];
const party = ['assistant.sumuzhe', 'assistant.huolinger', 'assistant.sipopo'];

describe('按实际参战修士分档', () => {
  it('增援模板须有有效的引用、权重、选取方式与补偿比例', () => {
    const pack = structuredClone(FORMATION_PACK);
    const scene = pack.reinforcements.minePatrol;
    scene.roster = ['missing'];
    expect(() => loadFormationPack(pack)).toThrow(/未知增援模板/);
    scene.roster = [];
    expect(() => loadFormationPack(pack)).toThrow();
    scene.roster = ['youngBoar'];
    scene.selection = 'floorRotation';
    expect(() => loadFormationPack(pack)).toThrow(/楼层/);
    scene.selection = 'ordered';
    pack.reinforcementTemplates.youngBoar.hpWeight = 0;
    expect(() => loadFormationPack(pack)).toThrow();
    pack.reinforcementTemplates.youngBoar.hpWeight = 1;
    pack.missingReinforcementHpRatio = 1.01;
    expect(() => loadFormationPack(pack)).toThrow();
    pack.missingReinforcementHpRatio = 0;
    expect(() => loadFormationPack(pack)).not.toThrow();
  });
  it('拒绝未知曲线、人数跳档、核心缺失和非法规模', () => {
    const pack = structuredClone(FORMATION_PACK);
    pack.formations.normal.core = 'missing';
    expect(() => loadFormationPack(pack)).toThrow(/气血曲线/);
    pack.formations.normal.core = 'normal';
    pack.formations.normal.size = [1, 3, 3, 4];
    expect(() => loadFormationPack(pack)).toThrow(/相邻档/);
    for (const n of [0, 1.5, 5, NaN])
      expect(() => planFormation('normal', n, 1)).toThrow();
    expect(() => planFormation('ambush', 4, 1)).toThrow(/核心/);
  });
  it('四档探秘不重抽核心，随从只普攻，独体首领不加人', () => {
    for (const template of ['normal', 'elite', 'boss'] as const) {
      const input = { ...setup, stage: '中期', template } as const;
      const solo = compileDungeonEncounter(input, 17);
      let last = solo;
      for (const n of sizes) {
        const enemies = compileDungeonEncounter(input, 17, n);
        expect(enemies.units).toHaveLength(
          template === 'boss' ? 1 : Math.max(n, solo.units.length),
        );
        for (const prev of last.units) {
          const next = enemies.units.find((u) => u.id === prev.id)!;
          expect(next.attrs.maxHp).toBeGreaterThanOrEqual(prev.attrs.maxHp);
          expect(next.attrs).toEqual({
            ...prev.attrs,
            hp: next.attrs.maxHp,
            maxHp: next.attrs.maxHp,
          });
          expect(enemies.plans[next.id]).toEqual(last.plans[next.id]);
          expect(enemies.sources[next.id]).toEqual(last.sources[next.id]);
        }
        for (const extra of enemies.units.slice(solo.units.length)) {
          expect(extra.tags).toContain(REINFORCEMENT_TAG);
          expect(enemies.plans[extra.id].actions.every((a) => !a.skill)).toBe(
            true,
          );
        }
        last = enemies;
      }
      expect(compileDungeonEncounter(input, 17, 1)).toEqual(solo);
    }
  });
  it('遍历每条祟脉和祟主：不删必要单位，不复制场级效果，核心行动不变', () => {
    for (const stage of [1, 2, 3, 4]) {
      const cases =
        stage <= 2
          ? Object.values(EXORCISM_LINEAGES).map((l) => ({
              lineageId: l.id,
              bossId: 'withered_vine' as const,
            }))
          : Object.values(EXORCISM_BOSSES).map((b) => ({
              lineageId: b.lineageId ?? ('grass' as const),
              bossId: b.id,
            }));
      for (const config of cases) {
        const input = { ...setup, ...config, stage };
        const solo = compileExorcismEncounter(input);
        for (const partySize of sizes) {
          const enemies = compileExorcismEncounter({ ...input, partySize });
          const expected =
            stage === 1
              ? Math.min(partySize, 3)
              : stage === 2
                ? partySize + 1
                : solo.units.length > 1 ||
                    (stage === 4 && config.bossId === 'blood_python')
                  ? solo.units.length
                  : partySize;
          expect(enemies.units).toHaveLength(expected);
          for (const core of solo.units) {
            expect(enemies.plans[core.id]).toEqual(solo.plans[core.id]);
            expect(enemies.sources[core.id]).toEqual(solo.sources[core.id]);
          }
          for (const aura of ['exorcism.corrosion', 'exorcism.taint-aura']) {
            const count = (units: typeof enemies.units) =>
              units.filter((u) => u.passives?.includes(aura)).length;
            expect(count(enemies.units)).toBe(count(solo.units));
          }
          expect(
            enemies.units.filter((u) => !u.tags?.includes(REINFORCEMENT_TAG)),
          ).toHaveLength(solo.units.length);
        }
      }
    }
  });
  it('组装时只计实占修士席位；同人数替换职业、撤宠或卸装不改变敌人', () => {
    const player = towerReferenceBuild('daleiyin', '筑基', '中期');
    const run = {
      lineageId: 'grass',
      bossId: 'withered_vine',
      wins: 1,
    } as const;
    const full = createExorcismHost(player, setup, run, 17, [
      party[0],
      null,
      party[2],
    ]);
    const weak = createExorcismHost(
      { ...player, beasts: undefined, equipment: {} },
      setup,
      run,
      17,
      [party[1], party[0]],
    );
    const enemies = full.state.units.filter((u) => u.side === 1);
    expect(enemies).toHaveLength(4);
    expect(weak.state.units.filter((u) => u.side === 1)).toEqual(enemies);
    const dungeon = createDungeonHost(
      player,
      { ...setup, template: 'normal', stage: '中期' },
      17,
      party,
    );
    expect(dungeon.state.units.filter((u) => u.side === 1)).toHaveLength(4);
  });
});
