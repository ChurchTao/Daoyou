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
import {
  planFormation,
  planReinforcements,
  scaleCoreAttack,
} from './formations.js';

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
  it('拒绝倒挂曲线、人数跳档、核心缺失和非法规模', () => {
    const pack = structuredClone(FORMATION_PACK);
    pack.formations.normal.coreOutput = [1, 1.3, 1.2];
    expect(() => loadFormationPack(pack)).toThrow(/曲线倒挂/);
    pack.formations.normal.coreOutput = [1, 1, 1];
    pack.formations.normal.add!.count = [2, 3, 3];
    expect(() => loadFormationPack(pack)).toThrow(/相邻档/);
    for (const n of [0, 1.5, 5, NaN])
      expect(() => planFormation('normal', n, 1)).toThrow();
    expect(() => planFormation('ambush', 4, 1)).toThrow(/核心/);
  });
  it('不接受空位消耗预算、无效补偿或遗漏已接入阵型', () => {
    const pack = structuredClone(FORMATION_PACK);
    pack.formations.elitePair.add!.hp[0] = 0.1;
    expect(() => loadFormationPack(pack)).toThrow(/份额/);
    pack.formations.elitePair.add!.hp[0] = 0;
    pack.reinforcements.towerBoss.add.hp[2] = 0.01;
    expect(() => loadFormationPack(pack)).toThrow(/总份额倒挂/);
    pack.reinforcements.towerBoss.add.hp[2] = 0.18;
    pack.missingReinforcementOutputRatio = 1.1;
    expect(() => loadFormationPack(pack)).toThrow();
    pack.missingReinforcementOutputRatio = 0.5;
    pack.formations.single.coreCount = null;
    expect(() => loadFormationPack(pack)).toThrow(/动态核心/);
    pack.formations.single.coreCount = 1;
    Reflect.deleteProperty(pack.formations, 'single');
    expect(() => loadFormationPack(pack)).toThrow();
  });
  it('五个单位封顶时按缺席数折算两项预算，独行与负攻防差不放大', () => {
    expect(planFormation('single', 1, 1)).toMatchObject({
      coreHp: 1,
      coreOutput: 1,
      additions: [],
    });
    expect(scaleCoreAttack(85, 100, 1.5)).toBe(85);
    expect(scaleCoreAttack(130, 100, 1.5)).toBe(145);
    for (const n of [0, 1.5, 6, NaN])
      expect(() => planReinforcements('towerBoss', 4, n)).toThrow();
    const config = FORMATION_PACK.reinforcements.towerBoss;
    for (const cores of sizes.concat(5)) {
      expect(planReinforcements('towerBoss', 1, cores)).toMatchObject({
        coreHp: 1,
        coreOutput: 1,
        count: 0,
      });
      for (const party of [2, 3, 4]) {
        const plan = planReinforcements('towerBoss', party, cores);
        const missing = Math.max(0, cores + party - 1 - 5);
        expect(plan.count).toBe(party - 1 - missing);
        expect(plan.coreHp).toBeCloseTo(
          config.coreHp[party - 2] + missing * 0.18 * 0.5,
        );
        expect(plan.coreOutput).toBeCloseTo(
          config.coreOutput[party - 2] + missing * 0.15 * 0.5,
        );
      }
    }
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
          expect(next.attrs.physicalAtk).toBeGreaterThanOrEqual(
            prev.attrs.physicalAtk!,
          );
          expect(next.attrs.magicAtk).toBeGreaterThanOrEqual(
            prev.attrs.magicAtk!,
          );
          expect(next.attrs).toEqual({
            ...prev.attrs,
            physicalAtk: next.attrs.physicalAtk,
            magicAtk: next.attrs.magicAtk,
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
      if (template === 'boss') {
        expect(last.units[0].attrs.physicalAtk).toBeGreaterThan(
          solo.units[0].attrs.physicalAtk!,
        );
        expect(last.units[0].attrs.magicAtk).toBeGreaterThan(
          solo.units[0].attrs.magicAtk!,
        );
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
