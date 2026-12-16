import { statusesOf } from '@daoyou/combat-core/units';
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
  it('从嵌套攻击和施放结算中收集技能包的休息状态', () => {
    const rest = (statusId: string) => ({ type: 'applyStatus' as const, statusId, self: true, duration: 1 });
    const skills = STANDARD_ENEMY_DEFINITIONS.skills.map((skill): SkillDef =>
      skill.id !== 'enemy.restoration' ? skill : {
        ...skill,
        effects: [{ type: 'withTargets', effects: [
          { type: 'strike', kind: 'physical', afterAttempt: [rest('after-hit')] },
        ] }],
        resolutionEffects: [rest('after-cast')],
      },
    );
    const statuses = ['after-hit', 'after-cast'].map(id => ({
      id, name: '调息', kind: 'rest', category: 'control' as const, selfRestriction: 'rest' as const,
      immuneToSeal: true, dispellable: false, persistWhenDowned: true,
    }));
    const nested = loadEnemyCatalog(pack, { skills, statuses: [...STANDARD_ENEMY_DEFINITIONS.statuses, ...statuses] });
    expect(nested.kitStatusIds.get('restoration')).toEqual(expect.arrayContaining(['after-hit', 'after-cast']));
  });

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
    expect(statusesOf(battle.unit('ally'))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'enemy.damage-share',
          sourceId: 'guard',
        }),
      ]),
    );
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
