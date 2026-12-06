import {
  loadEnemyCatalog,
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '@daoyou/game-content/combat/enemies';
import type { SkillDef } from '@daoyou/combat-core/types';
import type { EnemySpawn } from '@daoyou/game-domain/combat/enemies';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../arena.js';
import { chooseEnemyCommand } from './commands.js';
import {
  assembleEnemies,
  compileEnemyPreset,
  rotationPlan,
  enemyStatBounds,
  generateEnemy,
  resolveCharacter,
} from './generator.js';
import { generateEnemyRoster } from './roster.js';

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
      name: '高物防',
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
const trainingPack = {
  ...pack,
  trainingCurves: {
    standard: {
      cap: 40,
      points: [
        [10, 4],
        [30, 14],
        [90, 35],
      ],
    },
  },
  trainingProfiles: {
    elite: { name: '精英', curve: 'standard' },
    leader: { name: '主怪', curve: 'standard', scale: 1.25, variation: 2 },
  },
  statTraits: {
    ...pack.statTraits,
    fighter: {
      name: '偏修攻法',
      scale: { attackCultivate: 1.2, spellCultivate: 0.8 },
    },
  },
  templates: [{ ...template, trainingProfile: 'elite', traits: ['fighter'] }],
};
const trainingCatalog = loadEnemyCatalog(
  trainingPack,
  STANDARD_ENEMY_DEFINITIONS,
);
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
  it('编队只统计启用行动，并在约束冲突时尝试候选变体', () => {
    const withControl = {
      id: 'tagged-seal',
      actions: [
        {
          skill: 'enemy.seal',
          priority: 60,
          tags: ['control'],
          target: { side: 'enemy' },
        },
      ],
    };
    const restricted = loadEnemyCatalog(
      {
        ...pack,
        ranks: { ordinary: { name: '普通' } },
        kits: [...pack.kits, withControl],
        templates: [
          {
            ...template,
            loadout: { fixed: ['claw'] },
            variants: [
              { id: 'caster', weight: 100, addKits: ['tagged-seal'] },
              { id: 'ordinary', weight: 1 },
            ],
          },
        ],
      },
      STANDARD_ENEMY_DEFINITIONS,
    );
    const config = {
      groups: [
        { rank: 'ordinary', count: 2, pool: [{ id: 'lizard', weight: 1 }] },
      ],
      maxWithActionTag: { control: 1 },
    };
    const input = {
      side: 1 as const,
      level: 10,
      seed: 2,
      unitIdPrefix: 'test',
    };
    const roster = generateEnemyRoster(restricted, config, input);
    expect(generateEnemyRoster(restricted, config, input)).toEqual(roster);
    expect(roster.units).toHaveLength(2);
    expect(
      Object.values(roster.plans).filter(({ actions }) =>
        actions.some((action) => action.tags?.includes('control')),
      ),
    ).toHaveLength(1);
    expect(() =>
      generateEnemyRoster(restricted, { ...config, maxCopies: 1 }, input),
    ).toThrow('候选池无法组成满足约束的敌阵');
    const inactive = generateEnemy(restricted, {
      ...spawn,
      variantId: 'caster',
      tactics: { 'tagged-seal': { 'enemy.seal': { enabled: false } } },
    });
    expect(
      assembleEnemies([inactive], { maxWithSkillTag: { seal: 0 } }).units,
    ).toHaveLength(1);
  });

  it('理论面板范围包含成长曲线中攻差回落的中间等级', () => {
    const curved = loadEnemyCatalog(
      {
        ...pack,
        templates: [
          {
            ...template,
            stats: {
              referenceLevel: 10,
              base,
              curves: {
                physicalAtk: [
                  [10, 75],
                  [20, 125],
                  [30, 125],
                ],
              },
              attackReferenceCurves: {
                physical: [
                  [10, 50],
                  [20, 50],
                  [30, 120],
                ],
                magic: [[10, 50]],
              },
            },
          },
        ],
      },
      STANDARD_ENEMY_DEFINITIONS,
    );
    const bounds = enemyStatBounds(curved, {
      templateId: 'lizard',
      level: { min: 10, max: 30 },
      scale: { physicalAttackMargin: 4 },
    });
    expect(bounds.max.physicalAtk).toBe(350);
  });

  it('插值后应用修炼档位和单项倍率，场景可换档或锁定单项', () => {
    const input = {
      ...spawn,
      level: 20,
      explain: true,
      basis: { attackCultivate: 99, maxHp: 999 },
      set: { resistSpellCultivate: 6 },
    };
    const elite = generateEnemy(trainingCatalog, input);
    expect(elite.unit.attrs).toMatchObject({
      attackCultivate: 11,
      defenseCultivate: 9,
      spellCultivate: 7,
      resistSpellCultivate: 6,
    });
    expect(elite.statsTrace?.grown.maxHp).toBe(999);
    expect(elite.statsTrace?.training).toMatchObject({
      profile: 'elite',
      baseline: 9,
      rankScale: 1,
      multipliers: { attackCultivate: 1.2, spellCultivate: 0.8 },
    });
    const leader = generateEnemy(trainingCatalog, {
      ...input,
      trainingProfile: 'leader',
    });
    expect(leader.source).toMatchObject({ trainingProfile: 'leader' });
    expect(leader.statsTrace?.grown.defenseCultivate).toBe(11.25);
    expect(leader.unit.attrs.resistSpellCultivate).toBe(6);
  });

  it('修炼共同浮动可复现，理论边界包含等级端点、浮动和封顶', () => {
    const input = {
      ...spawn,
      level: { min: 0, max: 180 },
      basis: { maxHp: 100 },
      trainingProfile: 'leader',
      explain: true,
    };
    const bounds = enemyStatBounds(trainingCatalog, input);
    expect(bounds.min).toMatchObject({
      attackCultivate: 4,
      defenseCultivate: 3,
      spellCultivate: 2,
      resistSpellCultivate: 3,
    });
    expect(bounds.max).toMatchObject({
      attackCultivate: 40,
      defenseCultivate: 40,
      spellCultivate: 37,
      resistSpellCultivate: 40,
    });
    const offsets = new Set<number>();
    for (let index = 0; index < 32; index++) {
      const sample = { ...input, spawnKey: String(index) };
      const result = generateEnemy(trainingCatalog, sample);
      expect(generateEnemy(trainingCatalog, sample)).toEqual(result);
      const { sampled, scaled, training } = result.statsTrace!;
      const offset = training!.offset;
      offsets.add(offset);
      for (const stat of [
        'attackCultivate',
        'defenseCultivate',
        'spellCultivate',
        'resistSpellCultivate',
      ] as const) {
        expect(sampled[stat]).toBeCloseTo(scaled[stat]! + offset);
        expect(result.unit.attrs[stat]).toBeGreaterThanOrEqual(
          bounds.min[stat],
        );
        expect(result.unit.attrs[stat]).toBeLessThanOrEqual(bounds.max[stat]);
      }
    }
    expect(offsets.size).toBeGreaterThan(1);
  });

  it('校验修炼曲线的顺序和档位引用', () => {
    expect(() =>
      loadEnemyCatalog(
        {
          ...trainingPack,
          trainingCurves: {
            standard: {
              cap: 40,
              points: [
                [10, 8],
                [10, 2],
              ],
            },
          },
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('修炼曲线的等级须递增');
    expect(() =>
      loadEnemyCatalog(
        {
          ...trainingPack,
          trainingProfiles: { elite: { name: '精英', curve: 'missing' } },
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('未知修炼曲线 missing');
    expect(() =>
      loadEnemyCatalog(
        {
          ...trainingPack,
          templates: [{ ...template, trainingProfile: 'missing' }],
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('未知修炼档位 missing');
    expect(() =>
      enemyStatBounds(trainingCatalog, {
        ...spawn,
        trainingProfile: 'missing',
      }),
    ).toThrow('未知修炼档位：missing');
  });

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
            optionalKits: [{ id: 'slow-strike', chance: 1 }],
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
    expect(generated.appliedKits).toEqual([
      ...first.appliedKits,
      'slow-strike',
    ]);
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
    expect(output.unit.name).toBe('岩甲蜥');
    expect(
      generateEnemy(catalog, {
        ...spawn,
        variantId: 'tough',
        name: '守关岩甲蜥',
      }).unit.name,
    ).toBe('守关岩甲蜥');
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

  it('全封的护卫仍能按既定方案提交保护技能，交给实际行动窗口判定', () => {
    const ally = resolveCharacter(catalog, { characterId: 'master', unitId: 'ally', side: 0, slot: 1 });
    const guard = generateEnemy(catalog, { ...spawn, templateId: 'guardian', unitId: 'guard', side: 0,
      bindings: { protected: 'ally' } });
    const foe = generateEnemy(catalog, spawn);
    const encounter = assembleEnemies([guard, ally, foe]);
    const battle = arenaBattle({ ...encounter, seed: 5, statusDefs: [...encounter.statusDefs,
      { id: 'sealed', name: '全封', kind: 'sealed', sealScope: 'all' }] });
    battle.applyStatus('guard', 'sealed', 3, foe.unit.id);
    const command = chooseEnemyCommand(battle.state, battle.unit('guard'), guard.plan, battle.queryCommands('guard', 'preselect'));
    expect(command).toEqual({ type: 'skill', skillId: 'enemy.damage-share', targets: ['ally'] });
    battle.submit('guard', command!);
    battle.lockAndResolve();
    expect(battle.log()).toContainEqual(expect.objectContaining({ type: 'actionSkip', unitId: 'guard', reason: 'seal-all' }));
  });

  it('轮转保留实际可选人数、初始法力与缺蓝时的防御', () => {
    const skill: SkillDef = {
      id: 'trial.sweep',
      name: '扫阵',
      tags: ['spell'],
      targeting: { side: 'enemy', count: '1 + 1' },
      effects: [],
      costMp: 30,
    };
    const skills = [skill];
    const caster = (mp: number) =>
      compileEnemyPreset({
        unitId: 'caster',
        name: '守阵者',
        portrait: appearance.portrait,
        side: 1,
        slot: 0,
        level: 10,
        attrs: { maxHp: 100, maxMp: 60, mp },
        source: {
          kind: 'character',
          id: 'caster',
          presetId: 'trial',
          revision: 'test',
        },
        plan: rotationPlan([skill.id], 'defend', skills),
        skills,
      });
    const foes = [0, 1].map((slot) =>
      generateEnemy(catalog, {
        ...spawn,
        side: 0,
        slot,
        spawnKey: String(slot),
        unitId: 'foe' + slot,
      }),
    );
    for (const mp of [15, 60]) {
      const npc = caster(mp);
      const battle = arenaBattle({
        seed: 7,
        ...assembleEnemies([npc, ...foes]),
      });
      const options = battle.queryCommands(npc.unit.id, 'preselect');
      const command = chooseEnemyCommand(
        battle.state,
        battle.unit(npc.unit.id),
        npc.plan,
        options,
      );
      expect(command).toEqual(
        mp < 30
          ? { type: 'defend' }
          : {
              type: 'skill',
              skillId: skill.id,
              targets: ['foe0', 'foe1'],
            },
      );
    }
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

  it('行动可以按速度和当前法力选择不同的目标', () => {
    const npc = generateEnemy(catalog, spawn);
    const fast = generateEnemy(catalog, {
      ...spawn,
      unitId: 'fast',
      side: 0,
      set: { speed: 120, maxMp: 10 },
    });
    const caster = generateEnemy(catalog, {
      ...spawn,
      unitId: 'caster',
      side: 0,
      slot: 1,
      set: { speed: 20, maxMp: 200 },
    });
    const battle = arenaBattle({
      seed: 5,
      ...assembleEnemies([npc, fast, caster]),
    });
    for (const [order, target] of [
      ['highest-speed', 'fast'],
      ['highest-mp', 'caster'],
    ] as const) {
      const id = npc.unit.id;
      expect(
        chooseEnemyCommand(
          battle.state,
          battle.unit(id),
          {
            ...npc.plan,
            actions: [{ priority: 1, target: { side: 'enemy', order } }],
          },
          battle.queryCommands(id),
        ),
      ).toEqual({ type: 'attack', target });
    }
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
      loadEnemyCatalog(
        {
          ...pack,
          templates: [
            { ...template, optionalKits: [{ id: 'missing', chance: 0.5 }] },
          ],
        },
        STANDARD_ENEMY_DEFINITIONS,
      ),
    ).toThrow('optionalKits: 未知技能包 missing');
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
