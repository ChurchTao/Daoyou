import { describe, expect, it } from 'vitest';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { BEAST_SKILLS } from '@daoyou/game-content/beasts';
import { createBattle } from '@daoyou/combat-core/session';
import { type CreateBattleInput, type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';
import { CombatV6PveHostSession } from './encounter/host.js';
import { projectCharacterToCombatV6 } from './projection/project-character.js';
import {
  compileRankingBattle,
  simulateRankingBattle,
} from './ranking/battle.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { automaticCommands } from './auto.js';
import { observeAutoBattle } from './auto-observation.js';
import {
  AUTO_POLICY_VERSION,
  AutoStrategySchema,
  MAX_AUTO_STRATEGY_RULES,
  SaveAutoStrategySchema,
  type AutoComparison,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';
import { autoStatusChoices } from '@daoyou/game-content/combat/auto-status-options';
import { DEFAULT_AUTO_STRATEGIES } from '@daoyou/game-content/combat/auto-strategies';
import { rankAutoActions } from './auto-utility.js';

const skills: SkillDef[] = [
  {
    id: 'heal',
    name: '治疗',
    tags: ['support'],
    costMp: 10,
    targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 100 }],
  },
  {
    id: 'revive',
    name: '复活',
    tags: ['support'],
    costMp: 10,
    targeting: { side: 'ally', includeDowned: true },
    effects: [{ type: 'revive', hpRatio: 0.3 }],
  },
  {
    id: 'strike',
    name: '攻击术',
    tags: ['spell'],
    costMp: 10,
    targeting: { side: 'enemy' },
    effects: [{ type: 'spellHit', power: 100 }],
  },
  {
    id: 'capture',
    name: '捕捉',
    tags: ['support'],
    targeting: { side: 'enemy' },
    effects: [],
    capture: { asCommand: true, targetMpCosts: { enemy: 1 }, capacity: 6, chance: 1 },
  },
  {
    id: 'ward',
    name: '护体',
    tags: ['support'],
    targeting: { side: 'self' },
    effects: [{ type: 'applyStatus', statusId: 'guard', duration: 3 }],
  },
];
function fixture(
  skillIds = ['heal', 'revive', 'strike', 'capture'],
  definitions = skills,
  extraEnemy = false,
) {
  const attrs = {
    hp: 1000,
    maxHp: 1000,
    mp: 100,
    maxMp: 100,
    speed: 50,
    physicalAtk: 50,
    physicalDef: 50,
  };
  return createBattle({
    seed: 42,
    versions: {
      ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      autoPolicyVersion: AUTO_POLICY_VERSION,
    },
    ruleset: daoyouRulesetV6,
    skills: definitions,
    statusDefs: [
      { id: 'guard', name: '护体', kind: 'guard' },
      { id: 'stealth', name: '隐身', kind: 'stealth', untargetable: true },
      { id: 'reveal', name: '感知', kind: 'reveal', revealStealth: true },
      { id: 'fire-mark', name: '火印', kind: 'element-mark' },
      {
        id: 'poison-mark',
        name: '魂毒',
        kind: 'poison-mark',
        sourceBound: true,
      },
    ],
    units: [
      {
        id: 'player',
        name: '人物',
        kind: 'player',
        side: 0,
        level: 60,
        skills: skillIds,
        attrs,
      },
      {
        id: 'ally',
        name: '队友',
        kind: 'player',
        side: 0,
        level: 60,
        slot: 1,
        attrs,
      },
      {
        id: 'pet',
        name: '灵兽',
        kind: 'pet',
        ownerId: 'player',
        side: 0,
        level: 60,
        slot: 4,
        attrs,
      },
      {
        id: 'reserve',
        name: '后备灵兽',
        kind: 'pet',
        ownerId: 'player',
        side: 0,
        level: 60,
        slot: 5,
        benched: true,
        attrs,
      },
      { id: 'enemy', name: '敌人', kind: 'npc', side: 1, level: 60, attrs },
      ...(extraEnemy
        ? [
            {
              id: 'enemy2',
              name: '敌人二',
              kind: 'npc' as const,
              side: 1 as const,
              level: 60,
              attrs,
            },
          ]
        : []),
    ],
  });
}
function choose(battle: ReturnType<typeof fixture>) {
  return automaticCommands(battle.snapshot(), 'player', skills, (id) =>
    battle.queryCommands(id),
  );
}
function chooseWithStrategy(
  battle: ReturnType<typeof fixture>,
  strategy: AutoStrategy,
  statusDefs: readonly StatusDef[] = [],
) {
  return automaticCommands(
    battle.snapshot(),
    'player',
    skills,
    (id) => battle.queryCommands(id),
    { statusDefs, strategies: { player: strategy } },
  )[0].command;
}
function conditionedDefend(
  conditions: AutoStrategy['rules'][number]['conditions'],
): AutoStrategy {
  return {
    version: 1,
    rules: [
      { conditions, action: { type: 'defend' }, target: 'best' },
      { conditions: [], action: { type: 'attack' }, target: 'best' },
    ],
  };
}
function lowHpTianyan(pathIndex: 0 | 1, mark?: string | null, woundedAlly = false) {
  const player = towerReferenceBuild('tianyan', '金丹', '中期', pathIndex);
  const opponent = towerReferenceBuild('jiujie', '金丹');
  opponent.cultivator.id = '00000000-0000-4000-8000-000000000003';
  player.beasts = undefined;
  opponent.beasts = undefined;
  const input = compileRankingBattle([player, opponent], 42);
  if (mark === null) {
    const owner = input.units.find(unit => unit.id === player.cultivator.id)!;
    owner.passives = owner.passives?.filter(id => id !== 'tianyan.passive.opening_mark');
  }
  if (woundedAlly) {
    input.units.push({
      ...structuredClone(input.units[0]),
      id: 'wounded-ally',
      slot: 1,
      skills: [],
      passives: [],
      attrs: { ...input.units[0].attrs, hp: 1000, maxHp: 10000 },
    });
  }
  const battle = createBattle({ ...input, ruleset: daoyouRulesetV6 });
  const ownerId = player.cultivator.id;
  Object.assign(battle.unit(ownerId).attrs, { hp: 3000, maxHp: 10000, mp: 10000, maxMp: 10000 });
  Object.assign(battle.unit(opponent.cultivator.id).attrs, { hp: 100000, maxHp: 100000 });
  if (mark) battle.applyStatus(ownerId, `tianyan.status.mark.${mark}`, 1);
  const strategy = DEFAULT_AUTO_STRATEGIES[player.sect!.activePathId!];
  const select = (withStrategy = true) => automaticCommands(
    battle.snapshot(), ownerId, input.skills ?? [], id => battle.queryCommands(id),
    { statusDefs: input.statusDefs, ...(withStrategy ? { strategies: { [ownerId]: strategy } } : {}) },
  ).find(entry => entry.unitId === ownerId)!.command;
  const resolve = () => {
    const command = select();
    for (const unit of battle.state.units) battle.submit(unit.id, unit.id === ownerId ? command : { type: 'defend' });
    battle.lockAndResolve();
    return command;
  };
  return { battle, ownerId, select, resolve };
}
describe('当前场次托管', () => {
  it('人物隔离一名敌人后，灵兽攻击另一名敌人而不打醒睡眠', () => {
    const sleep: StatusDef = { id: 'sleep', kind: 'sleep', name: '入梦', category: 'control', sealScope: 'all', breakOnDamage: true };
    const control: SkillDef = { id: 'sleep-skill', name: '催眠', tags: ['spell', 'support'], sealBase: 100, targeting: { side: 'enemy' }, effects: [{ type: 'applyStatus', statusId: sleep.id, duration: 3, hit: 'seal' }] };
    const battle = createBattle({
      seed: 42, ruleset: daoyouRulesetV6, skills: [control], statusDefs: [sleep],
      units: [
        { id: 'player', name: '人物', kind: 'player', side: 0, level: 60, skills: [control.id], attrs: { hp: 1000, maxHp: 1000, mp: 100, physicalAtk: 10, speed: 50 } },
        { id: 'pet', name: '灵兽', kind: 'pet', ownerId: 'player', side: 0, level: 60, attrs: { hp: 1000, physicalAtk: 100, speed: 40 } },
        { id: 'enemy', name: '敌人', kind: 'npc', side: 1, level: 60, attrs: { hp: 10000, speed: 10 } },
        { id: 'enemy2', name: '敌人二', kind: 'npc', side: 1, level: 60, attrs: { hp: 10000, speed: 10 } },
      ],
    });
    const choose = () => automaticCommands(battle.snapshot(), 'player', [control], id => battle.queryCommands(id), { statusDefs: [sleep] });
    expect(choose()).toEqual([
      { unitId: 'player', command: { type: 'skill', skillId: control.id, targets: ['enemy'] } },
      { unitId: 'pet', command: { type: 'attack', target: 'enemy2' } },
    ]);
    Object.assign(battle.unit('enemy').attrs, { speed: 9999, sealResist: 9999, physicalAtk: 9999 });
    expect(choose()[1].command).toEqual({ type: 'attack', target: 'enemy2' });
  });

  it('只向己方观察暴露护身本轮是否已使用', () => {
    const battle = fixture();
    battle.unit('player').flags.hostileActionGuardRound = 1;
    battle.unit('enemy').flags.hostileActionGuardRound = 1;
    const observed = observeAutoBattle(battle.snapshot(), 'player', []);
    expect(observed.units.find(unit => unit.id === 'player')!.flags.hostileActionGuardRound).toBe(1);
    expect(observed.units.find(unit => unit.id === 'enemy')!.flags.hostileActionGuardRound).toBeUndefined();
  });
  it.each([
    { expected: 1625 },
    { percentageDamage: true, expected: 1000 },
    { origin: 'hook-derived' as const, expected: 1000 },
    { formula: 'judge' as const, expected: 1000 },
  ])('普通固伤估分纳入法修，并传递比例与来源排除条件：%j', ({ expected, ...metadata }) => {
    const fixed: SkillDef = {
      id: 'fixed', name: '固伤', tags: ['spell'],
      targeting: { side: 'enemy' },
      effects: [{ type: 'fixedHit', power: 1000, ...metadata }],
    };
    const battle = fixture([fixed.id], [fixed]);
    battle.unit('player').attrs.spellCultivate = 60;
    battle.unit('enemy').attrs.resistSpellCultivate = 60;
    const candidate = rankAutoActions(
      observeAutoBattle(battle.snapshot(), 'player', []), 'player', [fixed], [], battle.queryCommands('player'),
    ).find(candidate => candidate.command.type === 'skill');
    expect(candidate?.intents.find(intent => intent.targetId === 'enemy')?.damage).toBe(expected);
  });
  it('可配置的宗门状态都来自现行状态定义', () => {
    for (const definition of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
      const statuses = definition.statuses;
      for (const path of definition.paths) {
        const choices = autoStatusChoices(path.id);
        for (const choice of [...choices.self, ...choices.target]) {
          expect(
            statuses.some(
              (status) =>
                status.kind === choice.kind &&
                (!choice.statusId || status.id === choice.statusId),
            ),
            choice.label,
          ).toBe(true);
        }
      }
    }
  });
  it.each([
    {
      name: '自身气血低于（严格小于）',
      condition: { type: 'selfHpBelow', percent: 50 },
      prepare: (battle: ReturnType<typeof fixture>) => {
        battle.unit('player').attrs.hp = 500;
      },
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('player').attrs.hp = 499;
      },
    },
    {
      name: '己方气血低于（严格小于）',
      condition: { type: 'allyHpBelow', percent: 50 },
      prepare: (battle: ReturnType<typeof fixture>) => {
        battle.unit('ally').attrs.hp = 500;
      },
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('ally').attrs.hp = 499;
      },
    },
    {
      name: '敌方气血低于（严格小于）',
      condition: { type: 'enemyHpBelow', percent: 50 },
      prepare: (battle: ReturnType<typeof fixture>) => {
        battle.unit('enemy').attrs.hp = 500;
      },
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('enemy').attrs.hp = 499;
      },
    },
    {
      name: '有队友倒地',
      condition: { type: 'allyDowned' },
      prepare: (_battle: ReturnType<typeof fixture>) => {},
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('ally').attrs.hp = 0;
        battle.unit('ally').flags.downed = true;
      },
    },
    {
      name: '存活敌人至少（含边界）',
      condition: { type: 'enemyCountAtLeast', count: 2 },
      prepare: (battle: ReturnType<typeof fixture>) => {
        battle.unit('enemy2').attrs.hp = 0;
        battle.unit('enemy2').flags.dead = true;
      },
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('enemy2').attrs.hp = 1000;
        battle.unit('enemy2').flags.dead = false;
      },
    },
    {
      name: '自身资源至少（含边界）',
      condition: {
        type: 'selfResourceAtLeast',
        resourceId: 'focus',
        amount: 3,
      },
      prepare: (battle: ReturnType<typeof fixture>) => {
        battle.unit('player').resources.push({
          id: 'focus',
          name: '专注',
          current: 2,
          max: 10,
        });
      },
      trigger: (battle: ReturnType<typeof fixture>) => {
        battle.unit('player').resources[0].current = 3;
      },
    },
  ] as const)(
    '$name 条件不成立时顺延，成立时执行',
    ({ condition, prepare, trigger }) => {
      const battle = fixture(undefined, skills, true);
      const strategy = conditionedDefend([
        condition as AutoStrategy['rules'][number]['conditions'][number],
      ]);
      prepare(battle);
      expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
      trigger(battle);
      expect(chooseWithStrategy(battle, strategy).type).toBe('defend');
    },
  );
  it.each([
    {
      name: '自身气血',
      make: (comparison: AutoComparison) => ({
        type: 'selfHpBelow' as const,
        percent: 50,
        comparison,
      }),
      set: (battle: ReturnType<typeof fixture>, value: number) => {
        battle.unit('player').attrs.hp = value * 10;
      },
    },
    {
      name: '己方气血',
      make: (comparison: AutoComparison) => ({
        type: 'allyHpBelow' as const,
        percent: 50,
        comparison,
      }),
      set: (battle: ReturnType<typeof fixture>, value: number) => {
        battle.unit('ally').attrs.hp = value * 10;
        battle.unit('player').attrs.hp = value * 10;
        battle.unit('pet').attrs.hp = value * 10;
      },
    },
    {
      name: '敌方气血',
      make: (comparison: AutoComparison) => ({
        type: 'enemyHpBelow' as const,
        percent: 50,
        comparison,
      }),
      set: (battle: ReturnType<typeof fixture>, value: number) => {
        battle.unit('enemy').attrs.hp = value * 10;
      },
    },
    {
      name: '自身资源',
      make: (comparison: AutoComparison) => ({
        type: 'selfResourceAtLeast' as const,
        resourceId: 'focus',
        amount: 50,
        comparison,
      }),
      set: (battle: ReturnType<typeof fixture>, value: number) => {
        battle.unit('player').resources = [
          { id: 'focus', name: '专注', current: value, max: 100 },
        ];
      },
    },
  ])('$name 的四种比较关系在阈值两侧与相等时生效', ({ make, set }) => {
    const battle = fixture();
    const cases: [AutoComparison, boolean[]][] = [
      ['lt', [true, false, false]],
      ['lte', [true, true, false]],
      ['gt', [false, false, true]],
      ['gte', [false, true, true]],
    ];
    for (const [comparison, expected] of cases) {
      const strategy = conditionedDefend([make(comparison)]);
      for (const [index, value] of [49, 50, 51].entries()) {
        set(battle, value);
        expect(chooseWithStrategy(battle, strategy).type).toBe(
          expected[index] ? 'defend' : 'attack',
        );
      }
    }
  });
  it('存活敌人数的至多、大于与旧版至少规则在边界生效', () => {
    const battle = fixture(undefined, skills, true);
    const enemy2 = battle.unit('enemy2');
    const chooseCount = (count: number, comparison?: AutoComparison) =>
      chooseWithStrategy(
        battle,
        conditionedDefend([{ type: 'enemyCountAtLeast', count, comparison }]),
      ).type;
    enemy2.flags.dead = true;
    enemy2.attrs.hp = 0;
    expect(chooseCount(1, 'lte')).toBe('defend');
    expect(chooseCount(1, 'gt')).toBe('attack');
    expect(chooseCount(2, 'lt')).toBe('defend');
    expect(chooseCount(2)).toBe('attack');
    enemy2.flags.dead = false;
    enemy2.attrs.hp = 1000;
    expect(chooseCount(1, 'lte')).toBe('attack');
    expect(chooseCount(1, 'gt')).toBe('defend');
    expect(chooseCount(2, 'lt')).toBe('attack');
    expect(chooseCount(2)).toBe('defend');
  });
  it('自身资源至多 0 可用于耗尽时的战术', () => {
    const battle = fixture();
    battle.unit('player').resources = [
      { id: 'focus', name: '专注', current: 0, max: 100 },
    ];
    const strategy = conditionedDefend([
      {
        type: 'selfResourceAtLeast',
        resourceId: 'focus',
        amount: 0,
        comparison: 'lte',
      },
    ]);
    expect(SaveAutoStrategySchema.safeParse(strategy).success).toBe(true);
    expect(chooseWithStrategy(battle, strategy).type).toBe('defend');
    battle.unit('player').resources[0].current = 1;
    expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
  });
  it('自身状态按种类和状态 ID 判断有无，多个条件必须同时成立', () => {
    const battle = fixture(['strike'], skills, true);
    const statusDefs = [
      { id: 'fire-mark', name: '火印', kind: 'element-mark' },
      { id: 'guard', name: '护体', kind: 'guard' },
    ];
    const strategy = conditionedDefend([
      {
        type: 'selfStatus',
        kind: 'element-mark',
        statusId: 'fire-mark',
        present: true,
      },
      { type: 'selfStatus', kind: 'guard', present: false },
      { type: 'enemyCountAtLeast', count: 2 },
    ]);
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'attack',
    );
    battle.applyStatus('player', 'fire-mark', 3);
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'defend',
    );
    battle.applyStatus('player', 'guard', 3);
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'attack',
    );
  });
  it('己方状态只计自己的有效印记，队友施加的同名印记不拦截', () => {
    const battle = fixture();
    const condition = {
      type: 'allyStatus' as const,
      kind: 'guard',
      present: true,
      ownedBySelf: true,
    };
    const strategy = conditionedDefend([condition]);
    const statusDefs = [{ id: 'guard', name: '护体', kind: 'guard' }];
    battle.applyStatus('ally', 'guard', 3, 'ally');
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'attack',
    );
    battle.applyStatus('pet', 'guard', 3, 'player');
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'defend',
    );
    battle.unit('pet').flags.downed = true;
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'attack',
    );
  });
  it('观察保留本人及所控灵兽的状态来源，不泄露其他来源', () => {
    const battle = fixture();
    battle.applyStatus('ally', 'guard', 3, 'pet');
    battle.applyStatus('player', 'fire-mark', 3, 'enemy');
    const observed = observeAutoBattle(battle.snapshot(), 'player', [
      { id: 'guard', name: '护体', kind: 'guard' },
      { id: 'fire-mark', name: '火印', kind: 'element-mark' },
    ]);
    expect(
      observed.units.find((unit) => unit.id === 'ally')?.statuses[0].sourceId,
    ).toBe('pet');
    expect(
      observed.units.find((unit) => unit.id === 'player')?.statuses[0].sourceId,
    ).toBe('');
  });
  it('防御准备可读取己方承伤与休息事实，敌方相同事实不影响观察且不共享可变引用', () => {
    const battle = fixture();
    const own = battle.unit('player');
    own.hpDamageThisRound = { round: 1, amount: 100 };
    own.hpLossThisRound = { round: 1, amount: 120 };
    own.flags.skipNextAction = true;
    const before = observeAutoBattle(battle.snapshot(), 'player', []);
    const observed = before.units.find(unit => unit.id === 'player')!;
    expect(observed.hpDamageThisRound?.amount).toBe(100);
    expect(observed.hpLossThisRound?.amount).toBe(120);
    expect(observed.flags.skipNextAction).toBe(true);
    const enemy = battle.unit('enemy');
    enemy.hpDamageThisRound = { round: 1, amount: 9999 };
    enemy.hpLossThisRound = { round: 1, amount: 9999 };
    enemy.flags.skipNextAction = true;
    expect(observeAutoBattle(battle.snapshot(), 'player', [])).toEqual(before);
    observed.hpLossThisRound!.amount = 0;
    expect(own.hpLossThisRound.amount).toBe(120);
  });
  it('目标血线只约束选中目标，严格灵兽范围无人可选时顺延', () => {
    const battle = fixture(['heal', 'strike']);
    const strategy: AutoStrategy = {
      version: 1,
      rules: [
        {
          conditions: [{ type: 'targetHpBelow', percent: 50 }],
          action: { type: 'skill', skillId: 'heal' },
          target: 'best',
          targetScope: 'ownPet',
        },
        { conditions: [], action: { type: 'attack' }, target: 'best' },
      ],
    };
    battle.unit('player').attrs.hp = 100;
    expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
    expect(
      chooseWithStrategy(battle, {
        version: 1,
        rules: [strategy.rules[0]],
      }),
    ).toMatchObject({ type: 'skill', skillId: 'strike', targets: ['enemy'] });
    battle.unit('reserve').flags.benched = false;
    battle.unit('reserve').ownerId = 'ally';
    battle.unit('reserve').attrs.hp = 400;
    expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
    expect(
      chooseWithStrategy(battle, {
        ...strategy,
        rules: [
          { ...strategy.rules[0], targetScope: 'allyPet' },
          strategy.rules[1],
        ],
      }),
    ).toMatchObject({ type: 'skill', skillId: 'heal', targets: ['reserve'] });
    battle.unit('pet').attrs.hp = 400;
    expect(chooseWithStrategy(battle, strategy)).toMatchObject({
      type: 'skill',
      skillId: 'heal',
      targets: ['pet'],
    });
    battle.unit('pet').flags.downed = true;
    expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
  });
  it('转移型印记已有有效持有者时不会自动反复转印', () => {
    const battle = fixture(['transfer', 'strike']);
    const transfer: SkillDef = {
      id: 'transfer',
      name: '转印',
      tags: ['support'],
      targeting: { side: 'ally' },
      effects: [
        {
          type: 'removeStatus',
          kinds: ['guard'],
          ownedOnly: true,
          targeting: { side: 'ally', mode: 'all', includeDowned: true },
        },
        { type: 'applyStatus', statusId: 'guard', duration: 3 },
      ],
    };
    battle.unit('player').skillOverrides.transfer = transfer;
    const strategy: AutoStrategy = {
      version: 1,
      rules: [
        {
          conditions: [
            {
              type: 'targetStatus',
              kind: 'guard',
              present: false,
              ownedBySelf: true,
            },
          ],
          action: { type: 'skill', skillId: 'transfer' },
          target: 'best',
        },
        { conditions: [], action: { type: 'attack' }, target: 'best' },
      ],
    };
    const defs = [{ id: 'guard', name: '护体', kind: 'guard' }];
    expect(chooseWithStrategy(battle, strategy, defs).type).toBe('skill');
    battle.applyStatus('ally', 'guard', 3, 'ally');
    expect(chooseWithStrategy(battle, strategy, defs).type).toBe('skill');
    battle.applyStatus('pet', 'guard', 3, 'player');
    expect(chooseWithStrategy(battle, strategy, defs).type).toBe('attack');
    battle.unit('pet').flags.downed = true;
    expect(chooseWithStrategy(battle, strategy, defs).type).toBe('skill');
  });
  it.each(['combat_auto_rules_v3', 'combat_auto_rules_v6', undefined])(
    '旧自动策略版本（%s）忽略冻结战术，改用临场应变',
    (version) => {
      const battle = fixture(['strike']);
      const strategy: AutoStrategy = {
        version: 1,
        rules: [{ conditions: [], action: { type: 'defend' }, target: 'best' }],
      };
      expect(chooseWithStrategy(battle, strategy).type).toBe('defend');
      battle.state.versions.autoPolicyVersion = version;
      expect(chooseWithStrategy(battle, strategy)).toEqual(
        chooseWithStrategy(battle, { version: 1, rules: [] }),
      );
      expect(chooseWithStrategy(battle, strategy).type).not.toBe('defend');
    },
  );
  it('策略格式拒绝超出边界及多余字段', () => {
    const base = conditionedDefend([{ type: 'selfHpBelow', percent: 50 }]);
    expect(AutoStrategySchema.safeParse(base).success).toBe(true);
    for (const invalid of [
      {
        ...base,
        rules: [
          {
            ...base.rules[0],
            conditions: [{ type: 'selfHpBelow', percent: 0 }],
          },
        ],
      },
      {
        ...base,
        rules: [
          {
            ...base.rules[0],
            conditions: [{ type: 'enemyCountAtLeast', count: 7 }],
          },
        ],
      },
      {
        ...base,
        rules: [
          {
            ...base.rules[0],
            conditions: [
              { type: 'selfResourceAtLeast', resourceId: '', amount: 1 },
            ],
          },
        ],
      },
      {
        ...base,
        rules: [
          {
            ...base.rules[0],
            conditions: [
              { type: 'targetStatus', kind: 'guard', present: true },
            ],
          },
        ],
      },
      { ...base, rules: [{ ...base.rules[0], extra: true }] },
      { ...base, rules: Array(13).fill(base.rules[0]) },
    ])
      expect(AutoStrategySchema.safeParse(invalid).success).toBe(false);
  });
  it('新策略最多 10 条，旧版 11～12 条仍可读取', () => {
    const rule = conditionedDefend([]).rules[0];
    const strategy = (count: number) => ({
      version: 1,
      rules: Array(count).fill(rule),
    });
    expect(SaveAutoStrategySchema.safeParse(strategy(10)).success).toBe(true);
    expect(SaveAutoStrategySchema.safeParse(strategy(11)).success).toBe(false);
    expect(AutoStrategySchema.safeParse(strategy(12)).success).toBe(true);
    expect(AutoStrategySchema.safeParse(strategy(13)).success).toBe(false);
  });
  it('存活敌人至少 1 名是合法条件，并与至少 2 名区分', () => {
    const oneEnemy = conditionedDefend([
      { type: 'enemyCountAtLeast', count: 1 },
    ]);
    const twoEnemies = conditionedDefend([
      { type: 'enemyCountAtLeast', count: 2 },
    ]);
    expect(AutoStrategySchema.safeParse(oneEnemy).success).toBe(true);
    expect(
      AutoStrategySchema.safeParse(
        conditionedDefend([{ type: 'enemyCountAtLeast', count: 0 }]),
      ).success,
    ).toBe(false);
    const battle = fixture();
    expect(chooseWithStrategy(battle, oneEnemy).type).toBe('defend');
    expect(chooseWithStrategy(battle, twoEnemies).type).toBe('attack');
  });
  it.each([
    { path: '衍法', pathIndex: 0 as const, mark: 'metal', skill: 'water' },
    { path: '执衡', pathIndex: 1 as const, mark: 'water', skill: 'wood' },
  ])('$path 低血且持有对应法印时，施放真正带恢复的招式', ({ pathIndex, mark, skill }) => {
    const { battle, ownerId, select, resolve } = lowHpTianyan(pathIndex, mark);
    expect(select()).toMatchObject({ type: 'skill', skillId: `tianyan.skill.${skill}` });
    const before = battle.unit(ownerId).attrs.hp;
    resolve();
    expect(battle.unit(ownerId).attrs.hp).toBeGreaterThan(before);
  });
  it.each([
    { path: '衍法', pathIndex: 0 as const, mark: null },
    { path: '衍法', pathIndex: 0 as const, mark: 'wood' },
    { path: '衍法', pathIndex: 0 as const, mark: 'fire' },
    { path: '执衡', pathIndex: 1 as const, mark: null },
    { path: '执衡', pathIndex: 1 as const, mark: 'metal' },
    { path: '执衡', pathIndex: 1 as const, mark: 'earth' },
  ])('$path 低血、法印为 $mark 时交回当次收益估分，不强制无恢复轮转', ({ pathIndex, mark }) => {
    const { select } = lowHpTianyan(pathIndex, mark);
    expect(select()).toEqual(select(false));
  });
  it.each([
    { path: '衍法', pathIndex: 0 as const, mark: 'fire' },
    { path: '执衡', pathIndex: 1 as const, mark: 'metal' },
  ])('$path 恰好40%气血恢复正常轮转，低一血仍按当次收益选择', ({ pathIndex, mark }) => {
    const { battle, ownerId, select } = lowHpTianyan(pathIndex, mark);
    const actor = battle.unit(ownerId);
    // Make the ordinary estimate distinct from the authored water rotation.
    actor.attrs.physicalAtk = 100000;
    actor.attrs.hp = actor.attrs.maxHp * 0.4 - 1;
    expect(select()).toEqual(select(false));
    expect(select()).toMatchObject({ type: 'attack' });
    actor.attrs.hp += 1;
    expect(select()).toMatchObject({ type: 'skill', skillId: 'tianyan.skill.water' });
  });
  it.each([
    { path: '衍法', pathIndex: 0 as const, repeated: 'water' },
    { path: '执衡', pathIndex: 1 as const, repeated: 'wood' },
  ])('$path 持续低血时不会陷入同一无恢复技能循环', ({ pathIndex, repeated }) => {
    const { battle, ownerId, resolve } = lowHpTianyan(pathIndex);
    const commands = Array.from({ length: 4 }, resolve);
    expect(battle.unit(ownerId).attrs.hp / battle.unit(ownerId).attrs.maxHp).toBeLessThan(0.4);
    expect(commands.every(command => command.type === 'skill' && command.skillId === `tianyan.skill.${repeated}`)).toBe(false);
  });
  it.each([
    { path: '衍法', pathIndex: 0 as const, mark: 'metal' },
    { path: '执衡', pathIndex: 1 as const, mark: 'water' },
  ])('$path 恢复交给血线更低的队友后，本人仍低血也不重复空转', ({ pathIndex, mark }) => {
    const { battle, ownerId, select, resolve } = lowHpTianyan(pathIndex, mark, true);
    const before = battle.unit('wounded-ally').attrs.hp;
    resolve();
    expect(battle.unit('wounded-ally').attrs.hp).toBeGreaterThan(before);
    expect(battle.unit(ownerId).attrs.hp).toBe(3000);
    expect(select()).toEqual(select(false));
  });
  it.each([
    { pathIndex: 0 as const, kind: 'player' as const },
    { pathIndex: 1 as const, kind: 'npc' as const },
  ])('天衍默认流派 $pathIndex 为受伤的 $kind 队友铺金，再用水法凝露', ({ pathIndex, kind }) => {
    const { battle, ownerId, select, resolve } = lowHpTianyan(pathIndex, 'water', true);
    const actor = battle.unit(ownerId);
    actor.attrs.hp = actor.attrs.maxHp;
    const ally = battle.unit('wounded-ally');
    ally.kind = kind;
    const before = ally.attrs.hp;

    expect(resolve()).toMatchObject({ type: 'skill', skillId: 'tianyan.skill.metal' });
    expect(actor.statuses.some(status => status.id === 'tianyan.status.mark.metal')).toBe(true);
    expect(select()).toMatchObject({ type: 'skill', skillId: 'tianyan.skill.water' });
    resolve();
    expect(battle.unit('wounded-ally').attrs.hp).toBeGreaterThan(before);
  });
  it.each([0, 1] as const)('天衍默认流派 %i 在缺少水法、无法救治队友或法力不足时继续正常轮转', (pathIndex) => {
    for (const limit of ['unlearned', 'wound', 'antiheal', 'captured', 'pet', 'pet-first', 'mana'] as const) {
      const { battle, ownerId, select } = lowHpTianyan(pathIndex, 'water', true);
      const actor = battle.unit(ownerId);
      actor.attrs.hp = actor.attrs.maxHp;
      const ally = battle.unit('wounded-ally');
      if (limit === 'unlearned') actor.skills = actor.skills.filter(id => id !== 'tianyan.skill.water');
      if (limit === 'wound') ally.wound = ally.attrs.maxHp - ally.attrs.hp;
      if (limit === 'antiheal') {
        battle.applyStatus(ally.id, 'tianyan.status.mark.water', 1);
        ally.statuses[0].healTaken = 0;
      }
      if (limit === 'captured') ally.flags.capturedBy = 'enemy';
      if (limit === 'pet') ally.kind = 'pet';
      if (limit === 'pet-first') battle.state.units.push({
        ...structuredClone(ally), id: 'lower-hp-pet', kind: 'pet', slot: 2,
        attrs: { ...ally.attrs, hp: 1 },
      });
      if (limit === 'mana') {
        // 让群体水法的连招预算高于单体轮转，保留刚差一点法力的边界。
        const enemy = battle.state.units.find(unit => unit.side !== actor.side)!;
        for (const slot of [1, 2]) battle.state.units.push({ ...structuredClone(enemy), id: 'extra-enemy-' + slot, slot });
        const options = battle.queryCommands(ownerId).skills;
        actor.attrs.mp = options.find(option => option.skillId === 'tianyan.skill.metal')!.costs.mp
          + options.find(option => option.skillId === 'tianyan.skill.water')!.costs.mp - 1;
      }

      expect(select(), limit).toMatchObject({ type: 'skill', skillId: `tianyan.skill.${pathIndex === 0 ? 'wood' : 'earth'}` });
    }
  });
  it('天衍默认规则在首回合按五行初衍的火印接水术', () => {
    const player = towerReferenceBuild('tianyan', '金丹', '中期', 0);
    const opponent = towerReferenceBuild('jiujie', '金丹');
    opponent.cultivator.id = '00000000-0000-4000-8000-000000000003';
    player.beasts = undefined;
    opponent.beasts = undefined;
    const input = compileRankingBattle([player, opponent], 12);
    const battle = createBattle({ ...input, ruleset: daoyouRulesetV6 });
    const ownerId = player.cultivator.id;
    expect(battle.unit(ownerId).statuses.some(s => s.id === 'tianyan.status.mark.fire')).toBe(true);
    const command = automaticCommands(
      battle.snapshot(),
      ownerId,
      input.skills ?? [],
      (id) => battle.queryCommands(id),
      {
        statusDefs: input.statusDefs,
        strategies: {
          [ownerId]: DEFAULT_AUTO_STRATEGIES['tianyan.path.hetu'],
        },
      },
    ).find((entry) => entry.unitId === ownerId)?.command;
    expect(command).toMatchObject({
      type: 'skill',
      skillId: 'tianyan.skill.water',
    });
  });
  it('自身状态规则可接续招式，施法失败不预先推进状态', () => {
    const battle = fixture(['strike']);
    const strategy = {
      version: 1 as const,
      rules: [
        {
          conditions: [
            {
              type: 'selfStatus' as const,
              kind: 'element-mark',
              present: false,
            },
          ],
          action: { type: 'defend' as const },
          target: 'best' as const,
        },
        {
          conditions: [
            {
              type: 'selfStatus' as const,
              kind: 'element-mark',
              statusId: 'fire-mark',
              present: true,
            },
          ],
          action: { type: 'skill' as const, skillId: 'strike' },
          target: 'best' as const,
        },
      ],
    };
    const choose = () =>
      automaticCommands(
        battle.snapshot(),
        'player',
        skills,
        (id) => battle.queryCommands(id),
        {
          statusDefs: [{ id: 'fire-mark', name: '火印', kind: 'element-mark' }],
          strategies: { player: strategy },
        },
      )[0].command;
    expect(choose().type).toBe('defend');
    battle.applyStatus('player', 'fire-mark', 3);
    expect(choose()).toMatchObject({ type: 'skill', skillId: 'strike' });
    battle.unit('player').attrs.mp = 0;
    expect(choose().type).toBe('attack');
  });
  it('目标状态条件只匹配实际命中的目标，并区分自己留下的印', () => {
    const battle = fixture(['strike'], skills, true);
    battle.unit('enemy').attrs.hp = 100;
    battle.unit('enemy2').attrs.hp = 200;
    const strategy = {
      version: 1 as const,
      rules: [
        {
          conditions: [
            {
              type: 'targetStatus' as const,
              kind: 'poison-mark',
              present: false,
              ownedBySelf: true,
            },
          ],
          action: { type: 'attack' as const },
          target: 'lowestHpEnemy' as const,
        },
      ],
    };
    const choose = () =>
      automaticCommands(
        battle.snapshot(),
        'player',
        skills,
        (id) => battle.queryCommands(id),
        {
          statusDefs: [
            {
              id: 'poison-mark',
              name: '魂毒',
              kind: 'poison-mark',
              sourceBound: true,
            },
          ],
          strategies: { player: strategy },
        },
      )[0].command;
    battle.applyStatus('enemy', 'poison-mark', 3, 'ally');
    expect(choose()).toMatchObject({ type: 'attack', target: 'enemy' });
    battle.applyStatus('enemy', 'poison-mark', 3, 'player');
    expect(choose()).toMatchObject({ type: 'attack', target: 'enemy2' });
  });
  it('多个目标状态必须出现在同一目标上，不跨目标拼接', () => {
    const battle = fixture(['strike'], skills, true);
    const statusDefs = [
      {
        id: 'poison-mark',
        name: '魂毒',
        kind: 'poison-mark',
        sourceBound: true,
      },
      { id: 'guard', name: '护体', kind: 'guard' },
    ];
    const strategy: AutoStrategy = {
      version: 1,
      rules: [
        {
          conditions: [
            {
              type: 'targetStatus',
              kind: 'poison-mark',
              present: true,
              ownedBySelf: true,
            },
            {
              type: 'targetStatus',
              kind: 'guard',
              present: false,
              ownedBySelf: false,
            },
          ],
          action: { type: 'attack' },
          target: 'lowestHpEnemy',
        },
        { conditions: [], action: { type: 'defend' }, target: 'best' },
      ],
    };
    battle.unit('enemy').attrs.hp = 100;
    battle.unit('enemy2').attrs.hp = 200;
    battle.applyStatus('enemy', 'poison-mark', 3, 'player');
    battle.applyStatus('enemy', 'guard', 3);
    battle.applyStatus('enemy2', 'poison-mark', 3, 'ally');
    expect(chooseWithStrategy(battle, strategy, statusDefs).type).toBe(
      'defend',
    );
    battle.applyStatus('enemy2', 'poison-mark', 3, 'player');
    expect(chooseWithStrategy(battle, strategy, statusDefs)).toMatchObject({
      type: 'attack',
      target: 'enemy2',
    });
  });
  it('己方目标状态约束最低血治疗目标', () => {
    const battle = fixture(['heal']);
    const strategy: AutoStrategy = {
      version: 1,
      rules: [
        {
          conditions: [
            {
              type: 'targetStatus',
              kind: 'guard',
              present: true,
              ownedBySelf: false,
            },
          ],
          action: { type: 'skill', skillId: 'heal' },
          target: 'lowestHpAlly',
        },
        { conditions: [], action: { type: 'defend' }, target: 'best' },
      ],
    };
    battle.unit('player').attrs.hp = 600;
    battle.unit('ally').attrs.hp = 200;
    battle.applyStatus('player', 'guard', 3);
    expect(
      chooseWithStrategy(battle, strategy, [
        { id: 'guard', name: '护体', kind: 'guard' },
      ]),
    ).toMatchObject({
      type: 'skill',
      skillId: 'heal',
      targets: ['player'],
    });
  });
  it('优先执行第一条可用规则；条件不符或招式不可用时顺延', () => {
    const battle = fixture(['strike'], skills, true);
    const strategy: AutoStrategy = {
      version: 1,
      rules: [
        {
          conditions: [{ type: 'enemyCountAtLeast', count: 3 }],
          action: { type: 'defend' },
          target: 'best',
        },
        {
          conditions: [{ type: 'enemyCountAtLeast', count: 2 }],
          action: { type: 'skill', skillId: 'strike' },
          target: 'best',
        },
        { conditions: [], action: { type: 'attack' }, target: 'best' },
      ],
    };
    expect(chooseWithStrategy(battle, strategy)).toMatchObject({
      type: 'skill',
      skillId: 'strike',
    });
    battle.unit('player').attrs.mp = 0;
    expect(chooseWithStrategy(battle, strategy).type).toBe('attack');
    battle.unit('player').attrs.mp = 100;
    strategy.rules[0].conditions = [{ type: 'enemyCountAtLeast', count: 2 }];
    expect(chooseWithStrategy(battle, strategy).type).toBe('defend');
  });
  it('每个现行宗门流派都有有效的默认规则和已定义技能', () => {
    const paths = Object.values(COMBAT_V6_SECT_DEFINITIONS).flatMap(
      (definition) => definition.paths.map((path) => path.id),
    );
    expect(Object.keys(DEFAULT_AUTO_STRATEGIES).sort()).toEqual(paths.sort());
    for (const definition of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
      for (const [index, path] of definition.paths.entries()) {
        const skillIds = new Set(
          [
            ...definition.skills,
            ...(path.grantSkills ?? []),
            ...path.nodes.flatMap((node) => node.grantSkills ?? []),
          ].map((skill) => skill.definition.id),
        );
        const strategy = DEFAULT_AUTO_STRATEGIES[path.id];
        expect(strategy.rules.length).toBeGreaterThanOrEqual(2);
        expect(strategy.rules.length).toBeLessThanOrEqual(
          MAX_AUTO_STRATEGY_RULES,
        );
        for (const rule of strategy.rules)
          if (rule.action.type === 'skill')
            expect(skillIds.has(rule.action.skillId), rule.action.skillId).toBe(
              true,
            );
        const statusChoices = autoStatusChoices(path.id);
        for (const condition of strategy.rules.flatMap(
          (rule) => rule.conditions,
        )) {
          if (condition.type === 'selfResourceAtLeast')
            expect(
              path.resources?.some(
                (resource) => resource.id === condition.resourceId,
              ),
            ).toBe(true);
          if (condition.type === 'selfStatus')
            expect(
              statusChoices.self.some(
                (choice) =>
                  choice.kind === condition.kind &&
                  choice.statusId === condition.statusId,
              ),
            ).toBe(true);
          if (condition.type === 'targetStatus')
            expect(
              statusChoices.target.some(
                (choice) =>
                  choice.kind === condition.kind &&
                  choice.statusId === condition.statusId &&
                  choice.ownedBySelf === condition.ownedBySelf,
              ),
            ).toBe(true);
        }
        const early = projectCharacterToCombatV6({
          ...towerReferenceBuild(definition.id, '炼气', '中期', index as 0 | 1),
          side: 0,
          slot: 0,
          resourcePolicy: 'full',
        });
        expect(early.ok).toBe(true);
        if (!early.ok) continue;
        const unlearned = strategy.rules.flatMap((rule) =>
          rule.action.type === 'skill' &&
          !early.unit.skills.includes(rule.action.skillId)
            ? [rule.action.skillId]
            : [],
        );
        const expectedUnlearned: Record<string, string[]> = {
          'wuxiang.path.compassion': ['wuxiang.skill.nectar'],
          'wanqiao.path.resonance': [
            'wanqiao.skill.rest', 'wanqiao.skill.resonate',
            'wanqiao.skill.chorus',
          ],
          'wanqiao.path.subtlety': [
            'wanqiao.skill.rest', 'wanqiao.skill.coda',
            'wanqiao.skill.catalyze', 'wanqiao.skill.undertone',
            'wanqiao.skill.echo',
          ],
          'xiaoyue.path.blood': [
            'xiaoyue.skill.lion_strike', 'xiaoyue.skill.transform', 'xiaoyue.skill.chain_strike',
            'xiaoyue.skill.eagle_strike', 'xiaoyue.skill.lion_strike',
          ],
          'xiaoyue.path.bond': [
            'xiaoyue.skill.lion_strike', 'xiaoyue.skill.transform', 'xiaoyue.skill.lion_strike',
            'xiaoyue.skill.eagle_strike', 'xiaoyue.skill.lion_strike',
          ],
        };
        expect(unlearned).toEqual(expectedUnlearned[path.id] ?? []);
      }
    }
  });
  it.each([0, 1] as const)('万窍山道途%s在炼气期托管能使用裂帛', pathIndex => {
    const projection = projectCharacterToCombatV6({
      ...towerReferenceBuild('wanqiao', '炼气', '中期', pathIndex),
      side: 0, slot: 0, resourcePolicy: 'full',
    });
    expect(projection.ok).toBe(true);
    if (!projection.ok) return;
    const battle = createBattle({
      seed: 42, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      ruleset: daoyouRulesetV6, skills: [...projection.skills],
      statusDefs: [...projection.statusDefs],
      units: [projection.unit, {
        id: 'enemy', name: '敌人', kind: 'npc', side: 1, level: 10,
        attrs: { hp: 10000, maxHp: 10000, speed: 1 },
      }],
    });
    const path = COMBAT_V6_SECT_DEFINITIONS.wanqiao.paths[pathIndex];
    const command = automaticCommands(
      battle.snapshot(), projection.unit.id, projection.skills,
      id => battle.queryCommands(id),
      { statusDefs: projection.statusDefs,
        strategies: { [projection.unit.id]: DEFAULT_AUTO_STRATEGIES[path.id] } },
    )[0].command;
    expect(command).toMatchObject({ type: 'skill', skillId: 'wanqiao.skill.pierce', targets: ['enemy'] });
  });
  it('灵兽选择优于普攻的主动物法技能，缺蓝或技能伤害不足时普攻', () => {
    const physical: SkillDef = {
      id: 'pet-physical',
      name: '物理技',
      tags: ['physical'],
      targeting: { side: 'enemy' },
      effects: [{ type: 'physicalHit', coeff: 5 }],
    };
    const battle = fixture(['strike'], [...skills, physical]);
    const pet = battle.unit('pet');
    pet.attrs.magicAtk = 300;
    pet.skills = ['strike'];
    const petCommand = () =>
      automaticCommands(
        battle.snapshot(),
        'player',
        [...skills, physical],
        (id) => battle.queryCommands(id),
      ).find((entry) => entry.unitId === 'pet')!.command;
    expect(petCommand()).toMatchObject({ type: 'skill', skillId: 'strike' });
    pet.attrs.mp = 0;
    expect(petCommand().type).toBe('attack');
    pet.attrs.mp = 100;
    pet.skills = ['pet-physical'];
    expect(petCommand()).toMatchObject({ type: 'skill', skillId: 'pet-physical' });
    pet.skillOverrides['pet-physical'] = { ...physical, effects: [{ type: 'physicalHit', coeff: 0.1 }] };
    expect(petCommand().type).toBe('attack');
  });
  it('灵兽减伤不按敌人攻击估分，因此不压过普攻', () => {
    const guard: SkillDef = {
      ...skills[4],
      costMp: 'floor(level / 2) + 50',
      effects: [{ type: 'applyStatus', statusId: 'guard', duration: 6 }],
    };
    const statusDefs: StatusDef[] = [{
      id: 'guard', name: '灵罡', kind: 'guard', category: 'buff', damageTakenSpell: 0.35,
    }];
    const battle = fixture([], [guard]);
    battle.unit('player').attrs.magicAtk = 500;
    const pet = battle.unit('pet');
    pet.skills = [guard.id];
    pet.attrs.hp = 200;
    const petCommand = () => automaticCommands(
      battle.snapshot(), 'player', [guard], id => battle.queryCommands(id), { statusDefs },
    ).find(entry => entry.unitId === 'pet')!.command;
    expect(battle.queryCommands('pet').skills[0].costs.mp).toBe(80);
    const guarded = petCommand();
    battle.unit('player').attrs.physicalAtk = 5000;
    expect(petCommand()).toEqual(guarded);
    expect(guarded.type).toBe('attack');
    pet.attrs.mp = 79;
    expect(petCommand().type).toBe('attack');
    pet.attrs.mp = 100;
    battle.applyStatus('pet', 'guard', 6);
    expect(petCommand().type).toBe('attack');
  });
  it('凌风掠影按力量和速度估值，识别人物 NPC 半伤并沿用动态费用预检', () => {
    const wind = BEAST_SKILLS.find(skill => skill.id === 'beast.wind-strike')!;
    const battle = fixture([], [wind]);
    const pet = battle.unit('pet');
    pet.skills = [wind.id];
    pet.combatFacts = { strength: 300 };
    pet.attrs.speed = 150;
    const choosePet = () => automaticCommands(
      battle.snapshot(), 'player', [wind], id => battle.queryCommands(id),
    ).find(entry => entry.unitId === 'pet')!.command;
    const value = () => rankAutoActions(
      observeAutoBattle(battle.snapshot(), 'player', []), 'pet', [wind], [], battle.queryCommands('pet'),
    ).find(candidate => candidate.command.type === 'skill')!.benefits.offense;
    expect(choosePet()).toMatchObject({ type: 'skill', skillId: wind.id });
    const beastDamage = value();
    battle.unit('enemy').combatFacts = { isCharacter: 1 };
    expect(value()).toBe(beastDamage / 2);
    expect(battle.queryCommands('pet').skills[0].costs.mp).toBe(80);
    pet.attrs.mp = 79;
    expect(choosePet().type).toBe('attack');
  });
  it('大乘红尘正常构筑会进攻，而不是反复施放剑意增益', () => {
    const lingxiao = towerReferenceBuild('lingxiao', '大乘');
    const youdu = towerReferenceBuild('youdu', '大乘');
    youdu.cultivator.id = '00000000-0000-4000-8000-000000000003';
    youdu.beasts = undefined;
    const input = compileRankingBattle([lingxiao, youdu], 42);
    const battle = createBattle({ ...input, ruleset: daoyouRulesetV6 });
    const ownerId = lingxiao.cultivator.id;
    const commands = automaticCommands(
      battle.snapshot(),
      ownerId,
      input.skills ?? [],
      (id) => battle.queryCommands(id),
      { statusDefs: input.statusDefs },
    );
    const playerCommand = commands.find(
      ({ unitId }) => unitId === ownerId,
    )?.command;
    expect(playerCommand).toMatchObject({
      type: 'skill',
      skillId: 'lingxiao.skill.triple',
    });
    const ranked = rankAutoActions(
      observeAutoBattle(battle.snapshot(), ownerId, input.statusDefs ?? []),
      ownerId,
      input.skills ?? [],
      input.statusDefs ?? [],
      battle.queryCommands(ownerId),
    );
    expect(ranked[0].benefits.offense).toBeGreaterThan(0);
    for (const skillId of [
      'lingxiao.skill.sword_aura',
      'lingxiao.skill.clarity',
    ]) {
      expect(
        ranked.find(
          ({ command }) =>
            command.type === 'skill' && command.skillId === skillId,
        )?.score,
      ).toBeLessThan(ranked[0].score);
    }
    const trace = simulateRankingBattle(input);
    const playerActions = trace.rounds.flatMap(({ commands }) =>
      commands
        .filter(({ unitId }) => unitId === ownerId)
        .map(({ command }) => command),
    );
    const buffCount = playerActions.filter(
      (command) =>
        command.type === 'skill' &&
        ['lingxiao.skill.sword_aura', 'lingxiao.skill.clarity'].includes(
          command.skillId,
        ),
    ).length;
    expect(playerActions.length - buffCount).toBeGreaterThan(buffCount);
  });
  it('只控制本人和在场灵兽，确定性且不修改 RNG、快照或战报', () => {
    const battle = fixture();
    const before = battle.snapshot();
    const log = structuredClone(battle.log());
    const result = choose(battle);
    expect(result.map((e) => e.unitId)).toEqual(['player', 'pet']);
    expect(result[0].command).toEqual({
      type: 'skill',
      skillId: 'strike',
      targets: ['enemy'],
    });
    expect(choose(battle)).toEqual(result);
    expect(battle.snapshot()).toEqual(before);
    expect(battle.log()).toEqual(log);
  });
  it('低血治疗、倒地复活优先，不对满血目标治疗', () => {
    const battle = fixture();
    battle.unit('ally').attrs.hp = 200;
    expect(choose(battle)[0].command).toEqual({
      type: 'skill',
      skillId: 'heal',
      targets: ['ally'],
    });
    battle.unit('ally').attrs.hp = 0;
    battle.unit('ally').flags.downed = true;
    expect(choose(battle)[0].command).toEqual({
      type: 'skill',
      skillId: 'revive',
      targets: ['ally'],
    });
  });
  it('无蓝降级普攻，只有捕捉也不会自动捕捉，保留已提交手动指令', () => {
    const battle = fixture();
    battle.unit('player').attrs.mp = 0;
    expect(choose(battle)[0].command).toEqual({
      type: 'attack',
      target: 'enemy',
    });
    expect(choose(fixture(['capture']))[0].command).toEqual({
      type: 'attack',
      target: 'enemy',
    });
    battle.submit('player', { type: 'defend' });
    expect(choose(battle)[0].command).toEqual({ type: 'defend' });
  });
  it('不重复施加已有状态，无合法敌人时防御', () => {
    const battle = fixture(['ward']);
    expect(choose(battle)[0].command.type).toBe('skill');
    battle.applyStatus('player', 'guard', 3);
    expect(choose(battle)[0].command.type).toBe('attack');
    battle.unit('enemy').flags.escaped = true;
    expect(choose(battle)[0].command).toEqual({ type: 'defend' });
  });
  it('小幅属性增益不会挤掉有效输出，估值不改变观察快照', () => {
    const battle = fixture(['ward', 'strike']);
    const observation = observeAutoBattle(battle.snapshot(), 'player', []);
    const before = structuredClone(observation);
    const candidates = rankAutoActions(
      observation,
      'player',
      skills,
      [
        {
          id: 'guard',
          name: '护体',
          kind: 'guard',
          category: 'buff',
          attrMods: { physicalAtk: 1 },
        },
      ],
      battle.queryCommands('player'),
    );
    expect(candidates[0].command).toMatchObject({
      type: 'skill',
      skillId: 'strike',
    });
    expect(
      candidates.find(
        (c) => c.command.type === 'skill' && c.command.skillId === 'ward',
      )!.benefits.control,
    ).toBeCloseTo(0.12);
    expect(observation).toEqual(before);
  });
  it('普通增益排在有效攻击和必要治疗之后', () => {
    const attack: SkillDef = {
      id: 'small-attack',
      name: '攻击',
      tags: ['physical'],
      targeting: { side: 'enemy' },
      effects: [{ type: 'fixedHit', power: 200 }],
    };
    const buff: SkillDef = {
      id: 'buff',
      name: '增益',
      tags: ['support'],
      targeting: { side: 'self' },
      effects: [
        { type: 'applyStatus', statusId: 'aura', duration: 5, self: true },
      ],
    };
    const definitions = [
      {
        id: 'aura',
        name: '增益',
        kind: 'aura',
        category: 'buff' as const,
        physicalDefenseIgnore: 0.1,
      },
    ];
    const battle = fixture(
      [attack.id, buff.id, 'heal'],
      [attack, buff, skills[0]],
    );
    const rank = () =>
      rankAutoActions(
        observeAutoBattle(battle.snapshot(), 'player', definitions),
        'player',
        [attack, buff, skills[0]],
        definitions,
        battle.queryCommands('player'),
      );
    expect(rank()[0].command).toMatchObject({
      type: 'skill',
      skillId: attack.id,
    });
    battle.unit('ally').attrs.hp = 200;
    expect(rank()[0].command).toMatchObject({ type: 'skill', skillId: 'heal' });
  });
  it('下回合休息与自身行动封锁状态只计算一次代价', () => {
    const attack: SkillDef = {
      id: 'resting-attack',
      name: '蓄力攻击',
      tags: ['physical'],
      targeting: { side: 'enemy' },
      effects: [
        { type: 'physicalHit', coeff: 2 },
        { type: 'skipNextAction' },
        { type: 'applyStatus', statusId: 'rest', duration: 1, self: true },
      ],
    };
    const definitions = [
      {
        id: 'rest',
        name: '休息',
        kind: 'rest',
        category: 'control' as const,
        selfRestriction: 'rest' as const,
      },
    ];
    const battle = fixture([attack.id], [attack]);
    const candidate = rankAutoActions(
      observeAutoBattle(battle.snapshot(), 'player', definitions),
      'player',
      [attack],
      definitions,
      battle.queryCommands('player'),
    ).find((entry) => entry.command.type === 'skill')!;
    expect(candidate.benefits.survival).toBe(-15);
    expect(candidate.benefits.control).toBe(0);
  });
  it('无蓝时不普攻隐身目标，有感知后可以攻击', () => {
    const battle = fixture([]);
    battle.applyStatus('enemy', 'stealth', 3);
    expect(choose(battle)[0].command).toEqual({ type: 'defend' });
    battle.applyStatus('player', 'reveal', 3);
    expect(choose(battle)[0].command).toEqual({
      type: 'attack',
      target: 'enemy',
    });
  });
  it('准备阶段参与伤害及自损估值，但不改变观察和真实战局', () => {
    const prepared: SkillDef = {
      id: 'prepared',
      name: '先自损后攻击',
      tags: ['spell'],
      targeting: { side: 'enemy' },
      preparation: {
        targetCount: 1,
        effects: [
          { type: 'modifyFact', key: 'ready', value: 1 },
          { type: 'loseHp', power: 100, targeting: { side: 'self' } },
        ],
      },
      effects: [
        {
          type: 'spellHit',
          power: 400,
          when: { expression: 'fact.ready == 1' },
        },
      ],
    };
    const b = fixture([prepared.id], [prepared]);
    const observation = observeAutoBattle(b.snapshot(), 'player', []);
    const before = structuredClone(observation),
      state = b.snapshot();
    const candidates = rankAutoActions(
      observation,
      'player',
      [prepared],
      [],
      b.queryCommands('player'),
    );
    const cast = candidates.find(
      (c) => c.command.type === 'skill' && c.command.skillId === prepared.id,
    )!;
    expect(cast.benefits.offense).toBeGreaterThan(0);
    expect(cast.benefits.survival).toBeLessThan(0);
    expect(observation).toEqual(before);
    expect(b.snapshot()).toEqual(state);
  });
});

describe('通用效用策略与观察边界', () => {
  it('资源蓄积只计算未溢出的收益，满资源不会重复蓄积', () => {
    const charge: SkillDef = {
      id: 'charge',
      name: '蓄势',
      tags: ['support'],
      targeting: { side: 'self' },
      effects: [{ type: 'modifyResource', resourceId: 'energy', amount: 100 }],
    };
    const battle = fixture(['charge'], [charge]);
    battle.unit('player').resources = [
      { id: 'energy', name: '能量', current: 0, max: 100 },
    ];
    const choose = () =>
      automaticCommands(battle.snapshot(), 'player', [charge], (id) =>
        battle.queryCommands(id),
      )[0].command;
    expect(choose()).toMatchObject({ type: 'skill', skillId: 'charge' });
    battle.unit('player').resources[0].current = 100;
    expect(choose().type).toBe('attack');
  });
  for (const type of ['attack', 'defend', 'ruleset', 'automatic'] as const) {
    it(`NPC 的旧 ${type} 配置统一接入效用策略，玩家手动防御保留`, () => {
      const strong: SkillDef = {
        id: 'strong',
        name: '强击',
        tags: ['spell'],
        targeting: { side: 'enemy' },
        effects: [{ type: 'fixedHit', power: 600 }],
      };
      const attrs = {
        hp: 1000,
        maxHp: 1000,
        mp: 100,
        maxMp: 100,
        speed: 50,
        physicalAtk: 50,
        physicalDef: 50,
      };
      const host = new CombatV6PveHostSession({
        playerId: 'player',
        npcStrategies: { enemy: { type } },
        sourceProjectionVersions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        battleInput: {
          seed: 1,
          ruleset: daoyouRulesetV6,
          versions: {
            ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
            autoPolicyVersion: AUTO_POLICY_VERSION,
          },
          skills: [strong],
          units: [
            { id: 'player', name: '玩家', kind: 'player', side: 0, attrs },
            {
              id: 'enemy',
              name: '敌人',
              kind: 'npc',
              side: 1,
              attrs,
              skills: ['strong'],
            },
          ],
        },
      });
      host.submit('player', { type: 'defend' });
      host.resolveRound();
      expect(
        host.state.units.find((unit) => unit.id === 'enemy')?.lastCommand,
      ).toMatchObject({ type: 'skill', skillId: 'strong' });
      expect(
        host.state.units.find((unit) => unit.id === 'player')?.lastCommand,
      ).toEqual({ type: 'defend' });
    });
  }

  it('群体随机分支不会按每个目标重复展开整组效果', () => {
    const base: SkillDef = {
      id: 'area',
      name: '群攻',
      tags: ['spell'],
      targeting: { side: 'enemy', mode: 'all', count: 2 },
      effects: [
        {
          type: 'fixedHit',
          power: 100,
          targeting: { side: 'enemy', mode: 'all' },
        },
      ],
    };
    const random: SkillDef = {
      ...base,
      id: 'random-area',
      effects: [
        {
          type: 'randomBranch',
          branchId: 'always',
          chance: 1,
          successEffects: base.effects,
          failureEffects: [],
        },
      ],
    };
    const battle = fixture(['area', 'random-area'], [base, random]);
    const snapshot = battle.snapshot();
    snapshot.units.find((unit) => unit.id === 'ally')!.side = 1;
    const observation = observeAutoBattle(snapshot, 'player', []);
    const options = battle.queryCommands('player');
    for (const option of options.skills) {
      option.selectableTargetIds = ['enemy', 'ally'];
      option.targetCount = 2;
    }
    const candidates = rankAutoActions(
      observation,
      'player',
      [base, random],
      [],
      options,
    );
    const skillScore = (id: string) =>
      candidates.find(
        (c) => c.command.type === 'skill' && c.command.skillId === id,
      )!.score;
    expect(skillScore('random-area')).toBe(skillScore('area'));
  });
  it('改变敌方隐藏属性、技能、指令和 RNG，不影响观察和评分', () => {
    const battle = fixture();
    const before = battle.snapshot();
    const changed = structuredClone(before);
    const enemy = changed.units.find((unit) => unit.id === 'enemy')!;
    enemy.attrs.hp *= 100;
    enemy.attrs.maxHp *= 100;
    enemy.attrs.mp *= 10;
    enemy.attrs.maxMp *= 10;
    enemy.attrs.physicalDef = 999999;
    enemy.attrs.magicDef = 999999;
    enemy.skills = ['secret'];
    enemy.skillOverrides = { secret: skills[0] };
    enemy.command = { type: 'skill', skillId: 'secret', targets: ['player'] };
    enemy.lastCommand = { type: 'attack', target: 'player' };
    enemy.flags.defending = true;
    changed.rngState++;
    const observation = observeAutoBattle(before, 'player', []);
    const after = observeAutoBattle(changed, 'player', []);
    expect(after).toEqual(observation);
    expect(
      rankAutoActions(
        after,
        'player',
        skills,
        [],
        battle.queryCommands('player'),
      ),
    ).toEqual(
      rankAutoActions(
        observation,
        'player',
        skills,
        [],
        battle.queryCommands('player'),
      ),
    );
    enemy.attrs.hp /= 2;
    expect(observeAutoBattle(changed, 'player', [])).not.toEqual(observation);
  });
  it('灵兽法术估分不使用主人或敌人的防御', () => {
    const battle = fixture(['strike']);
    const pet = battle.unit('pet');
    pet.skills = ['strike'];
    pet.attrs.magicAtk = 500;
    pet.attrs.physicalAtk = 30;
    battle.unit('player').attrs.magicDef = 99999;
    battle.unit('player').attrs.physicalAtk = 99999;
    battle.unit('enemy').attrs.magicDef = 99999;
    battle.unit('enemy').attrs.physicalDef = 99999;
    battle.unit('enemy').attrs.dodge = 99999;
    const ranked = () =>
      rankAutoActions(
        observeAutoBattle(battle.snapshot(), 'player', []),
        'pet',
        skills,
        [],
        battle.queryCommands('pet'),
      );
    const before = ranked().find(
      (candidate) =>
        candidate.command.type === 'skill' &&
        candidate.command.skillId === 'strike',
    )!;
    battle.unit('enemy').attrs.magicDef = 0;
    battle.unit('player').attrs.magicDef = 0;
    const after = ranked().find(
      (candidate) =>
        candidate.command.type === 'skill' &&
        candidate.command.skillId === 'strike',
    )!;
    expect(before.score).toBe(after.score);
    expect(before.score).toBeGreaterThan(
      ranked().find((candidate) => candidate.command.type === 'attack')!.score,
    );
  });
  it('敌方气血比例低于两成时收尾加分，防御高低不改变普攻分差', () => {
    const battle = fixture([], skills, true);
    battle.unit('enemy2').attrs.hp = 100;
    const score = (id: string) =>
      rankAutoActions(
        observeAutoBattle(battle.snapshot(), 'player', []),
        'player',
        skills,
        [],
        battle.queryCommands('player'),
      ).find(
        (candidate) =>
          candidate.command.type === 'attack' && candidate.command.target === id,
      )!.score;
    const gap = score('enemy2') - score('enemy');
    battle.unit('enemy').attrs.physicalDef = 1;
    battle.unit('enemy2').attrs.physicalDef = 99999;
    expect(score('enemy2') - score('enemy')).toBe(gap);
    expect(gap).toBeGreaterThan(0);
  });
  it('只公开 NPC 的人物与生灵类别，不公开其属性事实', () => {
    const battle = fixture();
    const enemy = battle.unit('enemy');
    enemy.combatFacts = { isCharacter: 1, strength: 999, defenseTraining: 300 };
    const character = observeAutoBattle(battle.snapshot(), 'player', []).units.find(unit => unit.id === 'enemy')!;
    expect(character.combatFacts).toEqual({ isCharacter: 1, isBeast: 0 });
    enemy.combatFacts = { isBeast: 1, strength: 999, defenseTraining: 300 };
    const beast = observeAutoBattle(battle.snapshot(), 'player', []).units.find(unit => unit.id === 'enemy')!;
    expect(beast.combatFacts).toEqual({ isCharacter: 0, isBeast: 1 });
  });

  it('角色规则可覆盖通用评分，但只选择合法候选', () => {
    const battle = fixture(['heal', 'strike']);
    battle.unit('ally').attrs.hp = 800;
    const strategy = {
      version: 1 as const,
      rules: [
        {
          conditions: [{ type: 'allyHpBelow' as const, percent: 90 }],
          action: { type: 'skill' as const, skillId: 'heal' },
          target: 'lowestHpAlly' as const,
        },
      ],
    };
    const choose = () =>
      automaticCommands(
        battle.snapshot(),
        'player',
        skills,
        (id) => battle.queryCommands(id),
        { strategies: { player: strategy } },
      )[0].command;
    expect(choose()).toMatchObject({
      type: 'skill',
      skillId: 'heal',
      targets: ['ally'],
    });
    battle.unit('player').attrs.mp = 0;
    expect(choose().type).toBe('attack');
  });

  it('随机分支按概率估算，不把不可能发生的收益算进去', () => {
    const random: SkillDef = {
      id: 'random',
      name: '随机术',
      tags: ['spell'],
      targeting: { side: 'enemy' },
      effects: [
        {
          type: 'randomBranch',
          branchId: 'coin',
          chance: 0,
          successEffects: [{ type: 'fixedHit', power: 100000 }],
          failureEffects: [],
        },
      ],
    };
    const battle = fixture(['random'], [random]);
    const result = automaticCommands(
      battle.snapshot(),
      'player',
      [random],
      (id) => battle.queryCommands(id),
    );
    expect(result[0].command.type).toBe('attack');
  });

  it('普攻优于高耗低收益技能，不能只因技能可用就施放', () => {
    const weak: SkillDef = {
      ...skills[2],
      id: 'weak',
      costMp: 90,
      effects: [{ type: 'fixedHit', power: 1 }],
    };
    const battle = fixture(['weak'], [weak]);
    expect(
      automaticCommands(battle.snapshot(), 'player', [weak], (id) =>
        battle.queryCommands(id),
      )[0].command.type,
    ).toBe('attack');
  });

  it('人物与灵兽减少重复控制，不把尚未命中当作实际状态', () => {
    const seal: SkillDef = {
      id: 'seal',
      name: '封印',
      tags: ['spell'],
      targeting: { side: 'enemy' },
      effects: [{ type: 'applyStatus', statusId: 'sealed', duration: 3 }],
    };
    const definitions = [
      {
        id: 'sealed',
        name: '封印',
        kind: 'seal',
        category: 'control' as const,
        sealScope: 'all' as const,
      },
    ];
    const battle = fixture(['seal'], [seal]);
    battle.unit('pet').skills = ['seal'];
    const observation = observeAutoBattle(
      battle.snapshot(),
      'player',
      definitions,
    );
    const first = rankAutoActions(
      observation,
      'player',
      [seal],
      definitions,
      battle.queryCommands('player'),
    )[0];
    expect(first.command).toMatchObject({ type: 'skill', skillId: 'seal' });
    const independent = rankAutoActions(
      observation,
      'pet',
      [seal],
      definitions,
      battle.queryCommands('pet'),
    )[0];
    const coordinated = rankAutoActions(
      observation,
      'pet',
      [seal],
      definitions,
      battle.queryCommands('pet'),
      first.intents,
    ).find((candidate) => candidate.command.type === 'skill')!;
    expect(coordinated.score).toBeLessThan(independent.score);
    expect(coordinated.score).toBeGreaterThan(0);
    expect(battle.unit('enemy').statuses).toEqual([]);
  });

  it('公开禁复活状态阻止无效救援；已有同类控制不重复施加', () => {
    const battle = fixture();
    const snapshot = battle.snapshot();
    const ally = snapshot.units.find((unit) => unit.id === 'ally')!;
    ally.attrs.hp = 0;
    ally.flags.downed = true;
    ally.statuses = [
      {
        id: 'blocked',
        kind: 'blocked',
        remainingRounds: 3,
        sourceId: 'enemy',
        appliedRound: 1,
        speedMod: 0,
        attrMods: {},
        damageTakenPhysical: 1,
        damageTakenSpell: 1,
        healTaken: 1,
        healDealt: 1,
        stacks: 1,
      },
    ];
    const definitions = [
      { id: 'blocked', name: '禁复活', kind: 'blocked', blocksRevive: true },
    ];
    const candidates = rankAutoActions(
      observeAutoBattle(snapshot, 'player', definitions),
      'player',
      skills,
      definitions,
      battle.queryCommands('player'),
    );
    expect(candidates[0].command).not.toMatchObject({
      type: 'skill',
      skillId: 'revive',
    });
  });
});

describe('百兽崖默认战术的开局与人数节奏', () => {
  function setup(pathIndex: 0 | 1, enemyCount = 2, opponentKind: 'player' | 'npc' = 'player') {
    const player = towerReferenceBuild('xiaoyue', '金丹', '中期', pathIndex);
    const projection = projectCharacterToCombatV6({
      ...player, side: 0, slot: 0, resourcePolicy: 'full',
    });
    if (!projection.ok) throw new Error('百兽崖参考构筑编译失败');
    const attrs = { hp: 1000000, maxHp: 1000000, speed: 1, physicalAtk: 1, physicalDef: 100 };
    const enemies = Array.from({ length: enemyCount }, (_, index): CreateBattleInput['units'][number] => ({
      id: `enemy-${index}`,
      name: '敌人',
      kind: index === 0 ? opponentKind : index === 1 && opponentKind === 'player' ? 'pet' : 'npc',
      ...(index === 1 && opponentKind === 'player' ? { ownerId: 'enemy-0' } : {}),
      side: 1,
      slot: index,
      level: projection.unit.level,
      attrs,
    }));
    const battle = createBattle({
      seed: 42,
      versions: { ...COMBAT_V6_CHARACTER_BUILD_VERSIONS, autoPolicyVersion: AUTO_POLICY_VERSION },
      ruleset: daoyouRulesetV6,
      skills: projection.skills,
      statusDefs: projection.statusDefs,
      units: [
        { ...projection.unit, id: 'player', attrs: { ...projection.unit.attrs, ...attrs, speed: 1000, physicalAtk: 1000, mp: 10000, maxMp: 10000 } },
        { id: 'pet', name: '本人灵兽', kind: 'pet', ownerId: 'player', side: 0, attrs },
        ...enemies,
      ],
    });
    const choose = () => automaticCommands(
      battle.snapshot(), 'player', projection.skills, id => battle.queryCommands(id),
      { statusDefs: projection.statusDefs, strategies: { player: DEFAULT_AUTO_STRATEGIES[player.sect!.activePathId!] } },
    );
    function round() {
      const commands = choose();
      for (const { unitId, command } of commands) battle.submit(unitId, command);
      for (const enemy of battle.state.units.filter(unit => unit.side === 1))
        battle.submit(enemy.id, { type: 'defend' });
      battle.lockAndResolve();
      return commands.find(entry => entry.unitId === 'player')!.command;
    }
    const transformed = () => battle.unit('player').statuses.some(status => status.id === 'xiaoyue.status.transform');
    return { battle, choose, round, transformed };
  }

  for (const pathIndex of [0, 1] as const) {
    it.each(['player', 'npc'] as const)('道途' + pathIndex + '对%s两目标开局狮搏合付140法力，兽形内持续单攻', opponentKind => {
      const { battle, round, transformed } = setup(pathIndex, 2, opponentKind);
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      expect(battle.unit('player').attrs.mp).toBe(9860);
      expect(transformed()).toBe(true);
      expect(battle.log().filter(event => event.type === 'damage' && event.sourceId === 'player')).toHaveLength(1);
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      expect(battle.unit('player').attrs.mp).toBe(9780);
    });

    it('道途' + pathIndex + '面对三个敌人时在开局狮搏后使用鹏击', () => {
      const { battle, round } = setup(pathIndex, 3);
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      const before = battle.log().length;
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.eagle_strike' });
      expect(battle.log().slice(before).filter(event => event.type === 'damage' && event.sourceId === 'player')).toHaveLength(3);
      expect(battle.unit('player').attrs.mp).toBe(9740);
      expect(battle.unit('player').statuses.some(status => status.id === 'xiaoyue.status.rest')).toBe(true);
    });

    it('道途' + pathIndex + '首次合并化形用尽后，兽形自然结束时重新主动化形', () => {
      const { battle, round, transformed } = setup(pathIndex);
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      for (let turn = 0; turn < 10 && transformed(); turn++)
        expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      expect(transformed()).toBe(false);
      const mp = battle.unit('player').attrs.mp;
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.transform' });
      expect(battle.unit('player').attrs.mp).toBe(mp - 60);
      expect(transformed()).toBe(true);
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.lion_strike' });
      expect(battle.unit('player').attrs.mp).toBe(mp - 140);
    });

    it.each(['法力不足', '尚未学会狮搏'] as const)('道途' + pathIndex + '%s时回退主动兽形', reason => {
      const { battle, round, transformed } = setup(pathIndex);
      if (reason === '法力不足') battle.unit('player').attrs.mp = 139;
      else battle.unit('player').skills = battle.unit('player').skills.filter(id => id !== 'xiaoyue.skill.lion_strike');
      const mp = battle.unit('player').attrs.mp;
      expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.transform' });
      expect(battle.unit('player').attrs.mp).toBe(mp - 60);
      expect(transformed()).toBe(true);
    });
  }

  it('百相化形已有兽形时仍优先对残血目标使用连环击', () => {
    const { battle, round } = setup(0);
    round();
    battle.unit('enemy-0').attrs.hp = 200000;
    expect(round()).toMatchObject({ type: 'skill', skillId: 'xiaoyue.skill.chain_strike', targets: ['enemy-0'] });
  });
});

for (const definition of Object.values(COMBAT_V6_SECT_DEFINITIONS)) {
  for (const path of definition.paths) {
    it(`${definition.id}/${path.id} 默认战术可连续托管且指令可复现`, () => {
      const player = (id: string): CombatV6TrainingPlayerInput => ({
        cultivator: {
          id,
          name: id,
          realm: '渡劫',
          realm_stage: '圆满',
          attributes: {
            vitality: 50,
            strength: 50,
            spirit: 50,
            endurance: 50,
            speed: 50,
            willpower: 50,
          },
        },
        sect: {
          version: 1,
          sectId: definition.id,
          methods: Object.fromEntries(
            definition.methods.map((m) => [m.id, 60]),
          ),
          activePathId: path.id,
          meridianDepth: 0,
          meridianLoadouts: definition.paths.map((p) => ({
            pathId: p.id,
            nodeIds: [],
            revision: 0,
          })) as CombatV6TrainingPlayerInput['sect']['meridianLoadouts'],
        },
        equipment: {},
        manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
        autoStrategy: DEFAULT_AUTO_STRATEGIES[path.id],
      });
      const input = compileRankingBattle([player('a'), player('b')], 47);
      expect(input.autoStrategies).toEqual({
        a: DEFAULT_AUTO_STRATEGIES[path.id],
        b: DEFAULT_AUTO_STRATEGIES[path.id],
      });
      const battle = createBattle({ ...input, ruleset: daoyouRulesetV6 });
      for (let round = 0; round < 8 && !battle.finished; round++) {
        for (const id of ['a', 'b']) {
          const choose = () =>
            automaticCommands(
              battle.snapshot(),
              id,
              input.skills ?? [],
              (unitId) => battle.queryCommands(unitId),
              {
                statusDefs: input.statusDefs,
                strategies: input.autoStrategies,
              },
            );
          const commands = choose();
          expect(choose()).toEqual(commands);
          for (const { unitId, command } of commands) {
            if (command.type === 'skill') {
              const option = battle
                .queryCommands(unitId)
                .skills.find((s) => s.skillId === command.skillId)!;
              expect(option.executionReasons).toEqual([]);
              expect(
                command.targets.every((target) =>
                  option.selectableTargetIds.includes(target),
                ),
              ).toBe(true);
            }
            battle.submit(unitId, command);
          }
        }
        battle.lockAndResolve();
      }
    });
  }
}
