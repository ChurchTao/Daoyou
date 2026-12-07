import { describe, expect, it } from 'vitest';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { BeastLineupSchema } from '@daoyou/game-domain/beasts';
import { BeastSchema } from './schema.js';
import { activeBeastSkills, beastPanel, projectBeastRoster } from './projection.js';
import { generateStarterBeast } from './generator.js';
import { GeneratedBeastSchema } from './schema.js';

const owner = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const starter = () => generateStarterBeast(id, owner, BEAST_SPECIES[0].id, 42);
describe('召唤兽正式个体', () => {
  it('同系高级覆盖普通的投影效果，但不改变两个出生格位', () => {
    const beast = BeastSchema.parse({
      ...starter(),
      skills: ['beast.combo', 'beast.advanced-combo'],
      skillSlotCapacity: 2,
    });
    expect(activeBeastSkills(beast)).toEqual(['beast.advanced-combo']);
    const [unit] = projectBeastRoster(
      {
        beasts: [beast],
        lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
      },
      owner,
      0,
      0,
    );
    expect(unit.passives).toEqual(['beast.advanced-combo']);
    expect(unit.skills).toEqual([]);
    expect(beast.skills).toHaveLength(2);
  });
  it('读取和面板允许历史点数差异且不修改存量数值，生成结果仍校验总点数', () => {
    const existing = { ...starter(), unallocatedPoints: 0 };
    const before = structuredClone(existing);
    expect(BeastSchema.parse(existing)).toEqual(existing);
    expect(() => beastPanel(existing)).not.toThrow();
    expect(existing).toEqual(before);
    expect(() => GeneratedBeastSchema.parse(existing)).toThrow(
      '灵兽属性点总额不符合生成规则',
    );
    expect(GeneratedBeastSchema.parse(starter())).toEqual(starter());
  });
  it('物种替换后保留存量个体名称、数值、技能与加点', () => {
    for (const name of ['岩角犀', '我的旧伙伴']) {
      const existing = {
        ...starter(),
        speciesId: 'combat.wild.species.rock-horn-rhino',
        name,
        level: 65,
        exp: 123,
        growth: 1.18,
        aptitudes: {
          attack: 1350,
          defense: 1600,
          health: 6200,
          mana: 1800,
          speed: 700,
        },
        skills: ['beast.strength', 'beast.parry', 'beast.falling-rock'],
        skillSlotCapacity: 3,
        allocatedAttributes: {
          constitution: 100,
          strength: 70,
          magic: 15,
          endurance: 100,
          agility: 20,
        },
        unallocatedPoints: 70,
        generationContentRevision: 6,
      };
      const before = structuredClone(existing);
      expect(BeastSchema.parse(existing)).toEqual(before);
      const [unit] = projectBeastRoster(
        {
          beasts: [existing],
          lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
        },
        owner,
        0,
        0,
        65,
      );
      expect(unit.name).toBe(name);
      expect(unit.passives).toEqual(['beast.strength', 'beast.parry']);
      expect(unit.skills).toEqual(['beast.falling-rock']);
      expect(unit.attrs).toMatchObject({ maxHp: 2612, speed: 274 });
      expect(existing).toEqual(before);
    }
  });
  it('编组上限、唯一性、归属和低寿命入场边界', () => {
    expect(() =>
      BeastLineupSchema.parse({ carriedBeastIds: [id, id], revision: 0 }),
    ).toThrow();
    const roster = {
      beasts: [starter()],
      lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
    };
    expect(projectBeastRoster(roster, owner, 0, 0)[0].benched).toBe(false);
    expect(() => projectBeastRoster(roster, id, 0, 0)).toThrow();
    roster.beasts[0].currentLifespan = 49;
    expect(projectBeastRoster(roster, owner, 0, 0)).toEqual([]);
    roster.beasts[0].currentLifespan = 50;
    expect(projectBeastRoster(roster, owner, 0, 0)).toHaveLength(1);
  });
});

describe('手游参照召唤兽派生公式', () => {
  const sample = () =>
    BeastSchema.parse({
      ...starter(),
      skills: ['beast.spirit-flame'],
      skillSlotCapacity: 1,
      unallocatedPoints: 50,
      level: 50,
      growth: 1.2,
      aptitudes: {
        health: 4000,
        mana: 2400,
        attack: 1500,
        defense: 1400,
        speed: 1300,
      },
      allocatedAttributes: {
        constitution: 10,
        strength: 70,
        magic: 100,
        endurance: 40,
        agility: 30,
      },
    });

  it('完整累加等级资质项与成长属性项后取整', () => {
    expect(beastPanel(sample())).toMatchObject({
      hp: 1167,
      maxHp: 1167,
      mp: 1210,
      maxMp: 1210,
      physicalAtk: 437,
      magicAtk: 351,
      physicalDef: 522,
      magicDef: 346,
      speed: 308,
    });
  });
});
