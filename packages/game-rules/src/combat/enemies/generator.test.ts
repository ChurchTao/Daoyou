import {
  loadEnemyCatalog,
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '@daoyou/game-content/combat/enemies';
import type { EnemySpawn } from '@daoyou/game-domain/combat/enemies';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../arena.js';
import { chooseEnemyCommand } from './commands.js';
import {
  assembleEnemies,
  enemyStatBounds,
  generateEnemy,
  resolveCharacter,
} from './generator.js';

const appearance = { portrait: 'icon:portrait-yaoguai' };
const base = {
  maxHp: 100,
  maxMp: 50,
  physicalAtk: 75,
  physicalDef: 40,
  speed: 50,
};
const stats = { referenceLevel: 10, base, growth: { maxHp: 10 } };
const template = {
  ...appearance,
  id: 'lizard',
  name: '岩甲蜥',
  stats,
  loadout: {
    fixed: ['claw'],
    pool: {
      pick: 1,
      entries: [
        { id: 'restoration', weight: 2 },
        { id: 'seal', weight: 1 },
      ],
    },
  },
  variance: { maxHp: 0.1, speed: 0.05 },
  variants: [
    {
      id: 'tough',
      weight: 1,
      scale: { maxHp: 1.5 },
      traits: ['armored'],
    },
    { id: 'fast', weight: 2, traits: ['swift'] },
  ],
};
const bodyguard = {
  ...appearance,
  id: 'guardian',
  name: '岩卫',
  stats,
  loadout: { fixed: ['bodyguard'] },
};
const caster = {
  ...appearance,
  id: 'caster',
  name: '噬气怪',
  stats,
  loadout: { fixed: ['mana-drain'] },
};
const pack = {
  formatVersion: 1,
  revision: 'fixture.v1',
  kits: STANDARD_ENEMY_KITS,
  statTraits: {
    armored: { name: '高物防', scale: { physicalDef: 1.3 } },
    swift: { name: '高速', scale: { speed: 1.1 } },
  },
  templates: [template, bodyguard, caster],
  characters: [
    {
      ...appearance,
      id: 'master',
      name: '青崖客',
      defaultPreset: 'normal',
      presets: {
        normal: { level: 10, stats: base },
        weakened: { level: 8, stats: { ...base, maxHp: 60 } },
      },
    },
  ],
};
const catalog = loadEnemyCatalog(pack, STANDARD_ENEMY_DEFINITIONS);
const spawn: EnemySpawn = {
  templateId: 'lizard',
  seed: 12,
  spawnKey: 'front',
  unitId: 'lizard-1',
  side: 1,
  slot: 0,
  level: 12,
};

describe('通用战斗单位生成', () => {
  it('确定性抽样，候选顺序和新增属性浮动不影响既有抽样', () => {
    const make = (input: EnemySpawn) => generateEnemy(catalog, input);
    const first = make(spawn);
    expect(make(spawn)).toEqual(first);
    expect(
      first.appliedKits.filter((id) => id === 'seal' || id === 'restoration'),
    ).toHaveLength(1);
    const alternative = loadEnemyCatalog(
      {
        ...pack,
        templates: [
          {
            ...template,
            variance: { ...template.variance, physicalDef: 0.1 },
            variants: template.variants.toReversed(),
            loadout: {
              ...template.loadout,
              pool: {
                ...template.loadout.pool,
                entries: template.loadout.pool.entries.toReversed(),
              },
            },
          },
        ],
      },
      STANDARD_ENEMY_DEFINITIONS,
    );
    const generated = generateEnemy(alternative, spawn);
    expect(generated.source).toEqual(first.source);
    expect(generated.appliedKits).toEqual(first.appliedKits);
    expect(generated.unit.attrs.maxHp).toBe(first.unit.attrs.maxHp);
    expect(generated.unit.attrs.speed).toBe(first.unit.attrs.speed);
    const health = Array.from(
      { length: 8 },
      (_, index) =>
        make({ ...spawn, spawnKey: String(index) }).unit.attrs.maxHp,
    );
    expect(new Set(health).size).toBeGreaterThan(1);
  });

  it('按成长和倍率计算边界，锁值覆盖浮动并可追溯', () => {
    const output = generateEnemy(catalog, {
      ...spawn,
      variantId: 'tough',
      addTraits: ['armored', 'swift'],
      scale: { maxHp: 2 },
      set: { speed: 45 },
      explain: true,
    });
    expect(output.statsTrace?.grown.maxHp).toBe(120);
    expect(output.statsTrace?.scaled.maxHp).toBe(360);
    expect(output.unit.attrs.maxHp).toBeGreaterThanOrEqual(324);
    expect(output.unit.attrs.maxHp).toBeLessThanOrEqual(396);
    expect(output.unit.attrs.hp).toBe(output.unit.attrs.maxHp);
    expect(output.unit.attrs.speed).toBe(45);
    expect(output.unit.attrs.physicalDef).toBe(52);
    expect(output.source).toMatchObject({ traits: ['armored', 'swift'] });
    expect(output.unit.passives).toEqual([]);
    expect(() =>
      generateEnemy(catalog, { ...spawn, variantId: 'missing' }),
    ).toThrow('未知怪物变体');
  });

  it('遍历等级与变体端点给出理论边界，并覆盖实际抽样', () => {
    const input = {
      ...spawn,
      level: { min: 10, max: 12 },
      scale: { maxHp: 2 },
    };
    const bounds = enemyStatBounds(catalog, input);
    expect(bounds.min.maxHp).toBe(180);
    expect(bounds.max.maxHp).toBe(396);
    const locked = enemyStatBounds(catalog, {
      ...input,
      variantId: 'tough',
      set: { maxHp: 42 },
    });
    expect(locked.min.maxHp).toBe(42);
    expect(locked.max.maxHp).toBe(42);
    expect(locked.max.speed).toBe(53);
    for (let index = 0; index < 32; index++) {
      const { unit } = generateEnemy(catalog, {
        ...input,
        spawnKey: String(index),
      });
      expect(unit.attrs.maxHp).toBeGreaterThanOrEqual(bounds.min.maxHp);
      expect(unit.attrs.maxHp).toBeLessThanOrEqual(bounds.max.maxHp);
      expect(unit.attrs.speed).toBeGreaterThanOrEqual(bounds.min.speed);
      expect(unit.attrs.speed).toBeLessThanOrEqual(bounds.max.speed);
    }
  });

  it('校验模板与场景引用的面板特色', () => {
    expect(() =>
      loadEnemyCatalog(
        { ...pack, templates: [{ ...template, traits: ['missing'] }] },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('未知面板特色 missing');
    expect(() =>
      generateEnemy(catalog, { ...spawn, addTraits: ['missing'] }),
    ).toThrow('未知面板特色：missing');
  });

  it('固定角色共享身份和外观，同场校验唯一，普通模板可重复入场', () => {
    const first = resolveCharacter(catalog, {
      ...spawn,
      characterId: 'master',
    });
    const alternate = resolveCharacter(catalog, {
      ...spawn,
      characterId: 'master',
      presetId: 'weakened',
      unitId: 'master-2',
      slot: 1,
    });
    expect(alternate.appearance).toEqual(first.appearance);
    expect(alternate.unit.name).toBe(first.unit.name);
    expect(alternate.unit.attrs.maxHp).toBe(60);
    expect(() => assembleEnemies([first, alternate])).toThrow(
      '固定角色重复入场',
    );
    const instances = [
      generateEnemy(catalog, spawn),
      generateEnemy(catalog, {
        ...spawn,
        unitId: 'lizard-2',
        spawnKey: 'rear',
        slot: 1,
      }),
    ];
    expect(assembleEnemies(instances).units).toHaveLength(2);
    expect(() => assembleEnemies(instances, { size: 3 })).toThrow('编组数量');
  });

  it('任意阵营的护卫都能绑定盟友并通过 V6 实际施放保护效果', () => {
    const ally = resolveCharacter(catalog, {
      characterId: 'master',
      unitId: 'ally',
      side: 0,
      slot: 1,
    });
    const input = {
      ...spawn,
      templateId: 'guardian',
      unitId: 'guard',
      side: 0 as const,
    };
    expect(() => generateEnemy(catalog, input)).toThrow('缺少行动目标绑定');
    const guard = generateEnemy(catalog, {
      ...input,
      bindings: { protected: ally.unit.id },
    });
    const foe = generateEnemy(catalog, spawn);
    expect(() => assembleEnemies([guard, foe])).toThrow('绑定无效');
    const encounter = assembleEnemies([guard, ally, foe]);
    const battle = arenaBattle({ seed: 5, ...encounter });
    const command = chooseEnemyCommand(
      battle.state,
      battle.unit('guard'),
      guard.plan,
      battle.queryCommands('guard'),
    );
    expect(command).toEqual({
      type: 'skill',
      skillId: 'enemy.damage-share',
      targets: ['ally'],
    });
    battle.submit('guard', command!);
    battle.submit('ally', { type: 'defend' });
    battle.submit(foe.unit.id, { type: 'defend' });
    battle.lockAndResolve();
    expect(battle.unit('ally').statuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'enemy.damage-share',
          sourceId: 'guard',
        }),
      ]),
    );
  });

  it('按引擎的施法限制回退普攻', () => {
    const npc = generateEnemy(catalog, {
      ...spawn,
      templateId: 'caster',
      set: { maxMp: 0 },
    });
    const foe = resolveCharacter(catalog, {
      characterId: 'master',
      unitId: 'foe',
      side: 0,
      slot: 0,
    });
    const battle = arenaBattle({ seed: 5, ...assembleEnemies([npc, foe]) });
    expect(
      chooseEnemyCommand(
        battle.state,
        battle.unit(npc.unit.id),
        npc.plan,
        battle.queryCommands(npc.unit.id),
      ),
    ).toEqual({ type: 'attack', target: 'foe' });
  });

  it('加载时拒绝未知引用、缺失状态和容量不合法的候选池', () => {
    expect(() =>
      loadEnemyCatalog(
        {
          ...pack,
          templates: [{ ...template, loadout: { fixed: ['missing'] } }],
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('未知技能包 missing');
    expect(() =>
      loadEnemyCatalog(pack, { ...STANDARD_ENEMY_DEFINITIONS, statuses: [] }),
    ).toThrow('未知状态');
    expect(() =>
      loadEnemyCatalog(
        {
          ...pack,
          templates: [
            {
              ...template,
              loadout: {
                pool: { pick: 2, entries: [{ id: 'claw', weight: 1 }] },
              },
            },
          ],
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('技能池容量不足');
  });
});
