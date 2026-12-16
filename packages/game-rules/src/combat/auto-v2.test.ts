import { createBattle } from '@daoyou/combat-core/session';
import type { SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { appendStatusInstance } from '@daoyou/combat-core/units';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import {
  JIUJIE_SKILL_ID,
  JIUJIE_V6_DEFINITION,
} from '@daoyou/game-content/sects/jiujie';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import {
  AUTO_POLICY_VERSION,
  AutoRuleV2Schema,
  freezeAutoV2,
  type AutoConditionV2,
  type AutoPlanV2,
  type AutoPredicateV2,
  type AutoRuleV2,
  type AutoScopeV2,
  type AutoTargetV2,
} from '@daoyou/game-domain/combat/auto';
import { describe, expect, it } from 'vitest';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { validateArenaCommand } from './arena.js';
import {
  autoCatalogV2,
  clarityRule,
  validateAutoPolicyV2,
} from './auto-v2-catalog.js';
import { smartOptions } from './auto-v2-command.js';
import { createAutoV2Evaluator } from './auto-v2.js';
import { automaticCommands } from './auto.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { projectCharacterToCombatV6 } from './projection/project-character.js';

const cleanse = JIUJIE_SKILL_ID.ClarityRite;
const strike: SkillDef = {
  id: 'strike',
  name: '火球',
  costMp: 20,
  tags: ['spell'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'spell', power: 120 }],
};
const skills: SkillDef[] = [
  strike,
  BEAST_SKILLS.find((s) => s.id === 'beast.spirit-guard')!,
  {
    ...strike,
    id: 'fill',
    targeting: { side: 'enemy', mode: 'fill', count: 3, maxSelected: 1 },
  },
  { ...strike, id: 'multi', targeting: { side: 'enemy', count: 2 } },
  {
    ...strike,
    id: 'random',
    targeting: { side: 'enemy', mode: 'random', count: 1 },
  },
  {
    id: 'heal',
    name: '治疗',
    costMp: 30,
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 100 }],
  },
  {
    id: 'revive',
    name: '复活',
    tags: ['support'],
    targeting: {
      side: 'ally',
      onlyDowned: true,
      includeDowned: true,
      requireRevivable: true,
    },
    effects: [{ type: 'revive', hpRatio: 0.3 }],
  },
  JIUJIE_V6_DEFINITION.skills.find((s) => s.definition.id === cleanse)!
    .definition,
];
const statusDefs: StatusDef[] = [
  ...JIUJIE_V6_DEFINITION.statuses,
  ...BEAST_STATUS_DEFS,
  {
    id: 'fixedSeal',
    kind: 'fixedSeal',
    name: '不可解封印',
    isSeal: true,
    category: 'control',
    dispellable: false,
  },
  {
    id: 'weak',
    kind: 'weak',
    name: '虚弱',
    category: 'debuff',
    dispellable: true,
  },
  {
    id: 'lock',
    kind: 'book.seal',
    name: '书院封印',
    category: 'control',
    isSeal: true,
    dispellable: true,
  },
  {
    id: 'block',
    kind: 'block',
    name: '禁复活',
    blocksRevive: true,
    dispellable: false,
  },
  { id: 'confused', name: '乱神', kind: 'confused', commandPolicy: 'random' },
  { id: 'hide', kind: 'hide', name: '隐身', untargetable: true },
  { id: 'mark', kind: 'mark', name: '标记' },
  { id: 'forever', kind: 'mark', name: '常驻', untilBattleEnd: true },
];
function setup(petId = 'pet', petSkills = ['strike']) {
  const attrs = {
    maxHp: 1000,
    hp: 1000,
    mp: 200,
    maxMp: 200,
    speed: 50,
    physicalAtk: 80,
    physicalDef: 40,
    magicAtk: 100,
  };
  const battle = createBattle({
    seed: 42,
    versions: {
      ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      autoPolicyVersion: AUTO_POLICY_VERSION,
    },
    ruleset: daoyouRulesetV6,
    skills,
    statusDefs,
    units: [
      {
        id: 'me',
        name: '我',
        kind: 'player',
        side: 0,
        slot: 0,
        level: 60,
        skills: skills.map((s) => s.id),
        attrs,
      },
      {
        id: 'ally',
        name: '队友',
        kind: 'player',
        side: 0,
        slot: 1,
        level: 60,
        attrs,
      },
      {
        id: petId,
        name: '本宠',
        kind: 'pet',
        ownerId: 'me',
        side: 0,
        slot: 4,
        level: 60,
        skills: petSkills,
        attrs,
      },
      {
        id: 'reserve',
        name: '后备',
        kind: 'pet',
        ownerId: 'me',
        side: 0,
        slot: 5,
        level: 60,
        benched: true,
        attrs,
      },
      {
        id: 'enemy',
        name: '敌人',
        kind: 'player',
        side: 1,
        slot: 0,
        level: 60,
        attrs: { ...attrs, hp: 300 },
      },
      {
        id: 'other',
        name: '敌宠',
        kind: 'pet',
        ownerId: 'enemy',
        side: 1,
        slot: 4,
        level: 60,
        attrs: { ...attrs, hp: 800 },
      },
      {
        id: 'mob',
        name: '怪物',
        kind: 'npc',
        side: 1,
        slot: 1,
        level: 60,
        attrs: { ...attrs, hp: 100 },
      },
    ],
  });
  const evaluate = (id = 'me') =>
    createAutoV2Evaluator({
      state: battle.snapshot(),
      options: battle.queryCommands(id),
      mode: 'pvp',
      skills,
      statusDefs,
    });
  return { battle, evaluate };
}
function add(
  u: Unit,
  id: string,
  sourceId = 'me',
  stacks = 1,
  remainingRounds = 2,
) {
  appendStatusInstance(u, {
    id,
    kind: statusDefs.find((s) => s.id === id)!.kind,
    sourceId,
    remainingRounds,
    appliedRound: 1,
    stacks,
    speedMod: 0,
    attrMods: {},
    damageTakenPhysical: 1,
    damageTakenSpell: 1,
    healTaken: 1,
    healDealt: 1,
  });
}
const enemy: AutoScopeV2 = { relation: 'enemy', kind: 'any', life: 'standing' };
const ally: AutoScopeV2 = {
  relation: 'ally',
  kind: 'player',
  life: 'standing',
};
const low: AutoPredicateV2 = {
  type: 'hpRatio',
  test: { op: 'lte', value: 30 },
};
const marked: AutoPredicateV2 = {
  type: 'status',
  status: { by: 'kind', kind: 'mark' },
  present: true,
};
const units = (
  scope: AutoScopeV2,
  where: AutoPredicateV2[] = [],
  patch: Partial<Extract<AutoConditionV2, { type: 'units' }>> = {},
): Extract<AutoConditionV2, { type: 'units' }> => ({
  type: 'units',
  scope,
  where,
  quantifier: 'exists',
  ...patch,
});
const lowest: AutoTargetV2 = {
  scope: enemy,
  where: [],
  order: [{ key: 'hpRatio', direction: 'asc' }],
};
function rule(action: AutoRuleV2['action'], target?: AutoTargetV2): AutoRuleV2 {
  return AutoRuleV2Schema.parse({
    id: 'r',
    enabled: true,
    when: { always: true },
    action,
    target,
  });
}
const attack = (target: AutoTargetV2) => rule({ type: 'attack' }, target);
const skill = (skillId: string, target?: AutoTargetV2) =>
  rule({ type: 'skill', skillId }, target);

describe('V2 战术条件与目标池', () => {
  it('公开血线相同的对手按站位破同分，隐藏速度和绝对血量不影响选人', () => {
    const { battle, evaluate } = setup();
    const mob = battle.unit('mob');
    mob.attrs.hp = 300;
    const expected = { reason: 'matched', targets: ['enemy'] };
    expect(evaluate().select(attack(lowest))).toEqual(expected);
    mob.attrs.hp = 30;
    mob.attrs.maxHp = 100;
    mob.attrs.speed = 999;
    expect(evaluate().select(attack(lowest))).toEqual(expected);
    const self = { ...ally, relation: 'self' } as const;
    battle.unit('me').attrs.maxMp = 0;
    battle.unit('me').attrs.mp = 0;
    expect(
      evaluate().condition(
        units(self, [{ type: 'mpRatio', test: { op: 'eq', value: 0 } }]),
      ),
    ).toBe(false);
  });
  it('同一个目标同时满足筛选，跨条件允许不同单位，并支持或组、周期和战局', () => {
    const { battle, evaluate } = setup();
    add(battle.unit('other'), 'mark');
    const e = evaluate();
    expect(e.condition(units(enemy, [low, marked]))).toBe(false);
    expect(
      e.matches({
        any: [
          { all: [{ type: 'battle', mode: 'pve' }] },
          {
            all: [
              units(enemy, [low]),
              units(enemy, [marked]),
              { type: 'period', start: 1, every: 2 },
            ],
          },
        ],
      }),
    ).toBe(true);
    expect(e.select(attack({ ...lowest, where: [low, marked] }))).toEqual({
      reason: 'noTarget',
    });
  });
  it('同一状态实例满足来源、层数与时长，常驻不能当作即将结束', () => {
    const { battle, evaluate } = setup();
    const u = battle.unit('enemy');
    add(u, 'mark', 'me', 3, 1);
    add(u, 'mark', 'pet', 1, 3);
    add(u, 'forever', 'me', 3, 1);
    const e = evaluate();
    const p: AutoPredicateV2 = {
      ...marked,
      type: 'status',
      status: { by: 'kind', kind: 'mark' },
      present: true,
      source: 'self',
      stacks: { op: 'gte', value: 3 },
      remaining: { op: 'gte', value: 2 },
    };
    expect(e.condition(units(enemy, [p]))).toBe(false);
    expect(
      e.condition(
        units(enemy, [{ ...p, permanent: true, remaining: undefined }]),
      ),
    ).toBe(true);
    expect(
      e.condition(
        units(enemy, [{ ...p, remaining: undefined, source: 'ownPet' }]),
      ),
    ).toBe(false);
  });
  it('空集合全部为假，未知信息不通过否定，禁用真实敌方数值', () => {
    const { battle, evaluate } = setup();
    battle.unit('other').flags.escaped = true;
    const e = evaluate(),
      scope = { ...enemy, kind: 'pet' } as const;
    expect(e.condition(units(scope, [], { quantifier: 'all' }))).toBe(false);
    expect(e.condition(units(scope, [], { quantifier: 'none' }))).toBe(true);
    expect(
      e.condition(
        units(enemy, [{ type: 'hp', test: { op: 'eq', value: 0 } }], {
          quantifier: 'none',
        }),
      ),
    ).toBe(false);
    expect(
      e.condition(
        units(
          ally,
          [
            {
              type: 'resource',
              resourceId: 'unknown',
              test: { op: 'eq', value: 0 },
            },
          ],
          { quantifier: 'none' },
        ),
      ),
    ).toBe(false);
  });
  it('只选与优先在无宠时分开，NPC 不视为角色，排序不被更低的血量覆盖', () => {
    const { battle, evaluate } = setup();
    const preferred = attack({
      ...lowest,
      order: [{ key: 'kindFirst', kind: 'pet' }, ...lowest.order],
    });
    expect(evaluate().select(preferred)).toMatchObject({ targets: ['other'] });
    add(battle.unit('other'), 'hide');
    const e = evaluate();
    expect(e.select(preferred)).toMatchObject({ targets: ['mob'] });
    expect(
      e.select(attack({ ...lowest, scope: { ...enemy, kind: 'pet' } })),
    ).toEqual({ reason: 'noTarget' });
    expect(
      e.select(
        attack({
          ...lowest,
          scope: { ...enemy, kind: 'player' },
          where: [low],
        }),
      ),
    ).toMatchObject({ targets: ['enemy'] });
    expect(
      e.condition(
        units(enemy, [], {
          eligible: { type: 'attack' },
          quantifier: { count: { op: 'eq', value: 2 } },
        }),
      ),
    ).toBe(true);
  });
  it('主动多选先筛选再排序，补选只指定首目标，随机不能硬选', () => {
    const { evaluate } = setup();
    const e = evaluate();
    const t = { ...lowest, scope: { ...enemy, kind: 'pet' } } as const;
    expect(e.select(skill('multi', lowest))).toMatchObject({
      choices: [{ targets: ['mob', 'enemy'] }],
    });
    for (const id of ['multi', 'fill'])
      expect(e.select(skill(id, t))).toMatchObject({
        choices: [{ targets: ['other'] }],
      });
    expect(e.select(skill('random', t)).reason).toBe('noTarget');
    expect(e.select(skill('random'))).toMatchObject({
      choices: [{ engineSelected: true, targets: [] }],
    });
  });
  it('灵兽保护主人、等待复生不补召、后备不计入存活', () => {
    const { battle, evaluate } = setup();
    battle.unit('me').attrs.hp = 300;
    const scope = { ...ally, relation: 'owner' } as const;
    const pet = evaluate('pet');
    expect(pet.condition(units(scope, [low]))).toBe(true);
    expect(
      pet.select(rule({ type: 'protect' }, { ...lowest, scope })),
    ).toMatchObject({ targets: ['me'] });
    const u = battle.unit('pet');
    u.flags.dead = true;
    u.attrs.hp = 0;
    u.flags.reviveAtRound = 2;
    expect(
      evaluate().condition(
        units({ relation: 'ownPet', life: 'waiting', kind: 'pet' }),
      ),
    ).toBe(true);
    expect(evaluate().select(rule({ type: 'summonNext' })).reason).toBe(
      'unavailable',
    );
    delete u.flags.reviveAtRound;
    expect(evaluate().select(rule({ type: 'summonNext' })).reason).toBe(
      'matched',
    );
  });
  it('按规则顺序跳过停用、未命中和无目标项，命中即停止', () => {
    const { evaluate } = setup();
    const e = evaluate();
    const r = attack(lowest);
    const rows: AutoRuleV2[] = [
      { ...r, id: 'off', enabled: false },
      {
        ...r,
        id: 'mode',
        when: { any: [{ all: [{ type: 'battle', mode: 'pve' }] }] },
      },
      { ...skill('heal', lowest), id: 'wrong' },
      r,
      rule({ type: 'defend' }),
    ];
    expect(e.firstMatch(rows, {})).toMatchObject({
      skipped: [
        { ruleId: 'off', reason: 'disabled' },
        { ruleId: 'mode', reason: 'condition' },
        { ruleId: 'wrong', reason: 'noTarget' },
      ],
      match: { ruleId: 'r', result: { targets: ['mob'] } },
    });
    expect(e.firstMatch(rows.slice(0, 3), {}).match).toBeNull();
  });
  it('有不可解封印和可解除减益，不等于存在可解除封印', () => {
    const { battle, evaluate } = setup();
    const u = battle.unit('ally');
    const catalog = autoCatalogV2('character', skills, [], statusDefs);
    const template = AutoRuleV2Schema.parse(clarityRule(catalog, 'clarity'));
    expect(
      clarityRule(autoCatalogV2('common', [], [], []), 'unused'),
    ).toBeUndefined();
    add(u, 'fixedSeal');
    add(u, 'weak');
    expect(evaluate().select(template).choices).toBeUndefined();
    const query = units(ally, [
      {
        type: 'status',
        status: { by: 'category', category: 'seal' },
        present: true,
        eligibleFor: cleanse,
      },
    ]);
    expect(evaluate().condition(query)).toBe(false);
    add(u, 'lock');
    expect(evaluate().select(template)).toMatchObject({
      choices: [{ targets: ['ally'] }],
    });
    expect(evaluate().condition(query)).toBe(true);
  });
  it('九劫宁心诀使用引擎可解除集合和跨宗门封印语义', () => {
    const { battle, evaluate } = setup();
    const u = battle.unit('ally');
    add(u, 'block');
    const available = units(ally, [], {
      eligible: { type: 'changeStatuses', skillId: cleanse },
    });
    expect(evaluate().condition(available)).toBe(false);
    add(u, 'lock');
    const e = evaluate();
    expect(
      e.condition({
        ...available,
        where: [
          {
            type: 'status',
            status: { by: 'category', category: 'seal' },
            present: true,
          },
        ],
      }),
    ).toBe(true);
    expect(
      e.select(
        skill(cleanse, {
          scope: ally,
          where: [
            {
              type: 'eligibleStatuses',
              skillId: cleanse,
              test: { op: 'eq', value: 1 },
            },
          ],
          order: [],
        }),
      ),
    ).toMatchObject({ choices: [{ targets: ['ally'] }] });
  });
  it('治疗看有效缺血，倒地改查复活并排除禁复活', () => {
    const { battle, evaluate } = setup();
    const u = battle.unit('ally');
    u.attrs.hp = 350;
    const heal = units(ally, [], {
        eligible: { type: 'heal', skillId: 'heal' },
      }),
      revive = units({ ...ally, life: 'downed' }, [], {
        eligible: { type: 'revive', skillId: 'revive' },
      });
    expect(evaluate().condition(heal)).toBe(true);
    u.flags.downed = true;
    u.attrs.hp = 0;
    expect(evaluate().condition(heal)).toBe(false);
    expect(evaluate().condition(revive)).toBe(true);
    add(u, 'block');
    expect(evaluate().condition(revive)).toBe(false);
  });
  it('报价临界值、分类权限和重复求值不改变战局', () => {
    const { battle, evaluate } = setup();
    battle.unit('me').attrs.mp = 50;
    const before = battle.snapshot();
    const e = evaluate();
    const reserve = {
      type: 'reserveMp',
      skillId: 'strike',
      afterSkillId: 'heal',
      minimum: 0,
    } as const;
    expect(e.condition(reserve)).toBe(true);
    expect(e.condition({ ...reserve, minimum: 1 })).toBe(false);
    const pet = evaluate('pet');
    const spell = rule({ type: 'category', category: 'spell' });
    expect(pet.select(spell, { strike: 'namedOnly' }).reason).toBe(
      'unavailable',
    );
    expect(pet.select(skill('strike'), { strike: 'namedOnly' }).reason).toBe(
      'matched',
    );
    expect(pet.select(skill('strike'), { strike: 'forbidden' }).reason).toBe(
      'unavailable',
    );
    expect(pet.select(spell)).toEqual(pet.select(spell));
    expect(battle.snapshot()).toEqual(before);
  });
  it('能力目录拒绝错阵营、随机点选、无技能和主体冲突', () => {
    const catalog = autoCatalogV2('character', skills, [], statusDefs);
    const check = (r: AutoRuleV2) =>
      validateAutoPolicyV2(
        {
          mode: 'custom',
          rules: [r],
          fallback: { type: 'defend' },
          permissions: {},
        },
        catalog,
      );
    for (const r of [
      skill('heal', lowest),
      skill('random', lowest),
      skill('missing'),
      rule(
        { type: 'protect' },
        { ...lowest, scope: { ...ally, relation: 'self' } },
      ),
      rule({ type: 'category', category: 'spell' }),
    ])
      expect(check(r).length).toBeGreaterThan(0);
    expect(check(skill(cleanse, { ...lowest, scope: ally }))).toEqual([]);
  });
});

describe('冻结方案生成实战指令', () => {
  function scene(petSkills?: string[]) {
    const { battle } = setup('beast:main', petSkills);
    const plan: AutoPlanV2 = {
      name: '试阵',
      character: {
        mode: 'custom',
        rules: [],
        permissions: {},
        fallback: { type: 'defend' },
      },
      beasts: {
        common: {
          mode: 'attack',
          rules: [],
          permissions: {},
          fallback: { type: 'defend' },
        },
        byInstance: {},
      },
    };
    const choose = () =>
      automaticCommands(
        battle.snapshot(),
        'me',
        skills,
        (id) => battle.queryCommands(id),
        {
          statusDefs,
          strategies: { me: freezeAutoV2('jiujie.path.thunder', plan) },
        },
      ).map((e) => e.command);
    return { battle, plan, choose };
  }
  it('硬筛无宠时防御，偏好可转打角色，手动指令保留', () => {
    const { battle, plan, choose } = scene();
    plan.character.rules = [
      attack({ ...lowest, scope: { ...enemy, kind: 'pet' } }),
    ];
    expect(choose()[0]).toEqual({ type: 'attack', target: 'other' });
    battle.unit('other').flags.dead = true;
    expect(choose()[0]).toEqual({ type: 'defend' });
    plan.character.rules = [
      attack({ ...lowest, order: [{ key: 'kindFirst', kind: 'pet' }] }),
    ];
    expect(choose()[0]).toEqual({ type: 'attack', target: 'enemy' });
    battle.submit('me', { type: 'defend' });
    battle.submit('beast:main', { type: 'defend' });
    expect(choose()).toEqual([{ type: 'defend' }, { type: 'defend' }]);
  });
  it.each(['spell', 'active'] as const)(
    '%s 按个体覆盖，缺蓝或仅点名时退回普攻',
    (mode) => {
      const { battle, plan, choose } = scene();
      plan.beasts.common.mode = 'protectOwner';
      expect(choose()[1]).toEqual({ type: 'protect', target: 'me' });
      const pet = (plan.beasts.byInstance.main = {
        ...plan.beasts.common,
        mode,
      });
      expect(choose()[1]).toMatchObject({ type: 'skill', skillId: 'strike' });
      pet.permissions.strike = 'namedOnly';
      expect(choose()[1].type).toBe('attack');
      plan.beasts.byInstance.main = {
        ...pet,
        mode: 'custom',
        rules: [skill('strike', lowest)],
      };
      expect(choose()[1]).toEqual({
        type: 'skill',
        skillId: 'strike',
        targets: ['mob'],
      });
      battle.unit('beast:main').attrs.mp = 0;
      plan.beasts.byInstance.main = pet;
      expect(choose()[1].type).toBe('attack');
    },
  );
  it.each(['multi', 'fill', 'random'])('%s 使用内核可提交的目标', (skillId) => {
    const { battle, plan, choose } = scene();
    plan.character.rules = [
      skill(skillId, skillId === 'random' ? undefined : lowest),
    ];
    const [command] = choose();
    expect(command).toMatchObject({
      type: 'skill',
      skillId,
      targets:
        skillId === 'multi'
          ? ['mob', 'enemy']
          : skillId === 'fill'
            ? ['mob']
            : expect.arrayContaining([expect.any(String)]),
    });
    validateArenaCommand(battle, 'me', command);
    battle.submit('me', command);
    expect(battle.unit('me').command).toEqual(command);
  });
  it('辅助倾向识别灵罡护体，已有同类增益时转普攻', () => {
    const { battle, plan, choose } = scene(['beast.spirit-guard']);
    plan.beasts.common.mode = 'support';
    expect(choose()[1]).toEqual({
      type: 'skill',
      skillId: 'beast.spirit-guard',
      targets: ['beast:main'],
    });
    battle.applyStatus('beast:main', 'beast.spirit-guard.status', 4);
    expect(choose()[1].type).toBe('attack');
  });
  it.each([false, true])('等待复生时不补召，补召后下一轮使用后备个体方案（休息 %s）', resting => {
    const { battle, plan, choose } = scene();
    if (resting) battle.applyStatus('me', 'jiujie.status.rest', 1);
    plan.character.rules = [rule({ type: 'summonNext' })];
    plan.beasts.byInstance.reserve = { ...plan.beasts.common, mode: 'defend' };
    const pet = battle.unit('beast:main');
    pet.attrs.hp = 0;
    pet.flags.dead = true;
    pet.flags.reviveAtRound = 2;
    expect(choose()[0]).toEqual({ type: 'defend' });
    delete pet.flags.reviveAtRound;
    const commands = choose();
    expect(commands).toEqual([{ type: 'summon', petId: 'reserve' }]);
    battle.submit('me', commands[0]);
    for (const id of ['ally', 'enemy', 'other', 'mob'])
      battle.submit(id, { type: 'defend' });
    battle.lockAndResolve();
    expect(choose()[1]).toEqual({ type: 'defend' });
  });
  it('乱神时由内核强制普攻，休息时不主动找攻击目标', () => {
    const { battle, choose } = scene();
    battle.applyStatus('me', 'jiujie.status.rest', 1);
    expect(choose()[0]).toEqual({ type: 'defend' });
    expect(() => validateArenaCommand(battle, 'me', { type: 'defend' })).not.toThrow();
    expect(() => validateArenaCommand(battle, 'me', { type: 'skill', skillId: 'strike', targets: ['enemy'] })).toThrow('休息');
    expect(() => validateArenaCommand(battle, 'me', { type: 'flee' })).toThrow('休息');
    battle.lockAndResolve();
    battle.lockAndResolve();
    battle.applyStatus('me', 'confused', 2);
    const [command] = choose();
    expect(command.type).toBe('attack');
    validateArenaCommand(battle, 'me', command);
    battle.submit('me', command);
  });
  it('已移除的状态不能通过不存在条件触发攻击', () => {
    const { plan, choose } = scene();
    plan.character.rules = [
      attack({
        ...lowest,
        where: [
          {
            type: 'status',
            status: { by: 'id', statusId: 'removed' },
            present: false,
          },
        ],
      }),
    ];
    expect(choose()[0]).toEqual({ type: 'defend' });
  });
  it('智能策略同时检查原技能和替换技能', () => {
    const { battle } = scene();
    const options = battle.queryCommands('me');
    options.skills = [{ ...options.skills[0], resolvedSkillId: 'replacement' }];
    for (const id of [options.skills[0].skillId, 'replacement']) {
      expect(smartOptions(options, { [id]: 'forbidden' }).skills).toEqual([]);
      expect(smartOptions(options, { [id]: 'namedOnly' }).skills).toEqual([]);
    }
  });
});

it.each([0, 1] as const)(
  '九劫流派 %i 从实装目录生成解封规则并重读锁令',
  (index) => {
    const build = towerReferenceBuild('jiujie', '金丹', '中期', index);
    const path = build.sect!.activePathId!;
    const p = projectCharacterToCombatV6({
      ...build,
      side: 0,
      slot: 0,
      resourcePolicy: 'full',
    });
    if (!p.ok) throw new Error(path);
    const catalog = autoCatalogV2(
      'character',
      p.skills.filter((s) => p.unit.skills?.includes(s.id)),
      [],
      p.statusDefs,
    );
    const template = AutoRuleV2Schema.parse(
      JSON.parse(JSON.stringify(clarityRule(catalog, 'clarity'))),
    );
    const strategy = freezeAutoV2(path, {
      name: '解封',
      character: {
        mode: 'custom',
        permissions: {},
        rules: [template],
        fallback: { type: 'defend' },
      },
      beasts: {
        common: {
          mode: 'smart',
          permissions: {},
          rules: [],
          fallback: { type: 'smart' },
        },
        byInstance: {},
      },
    });
    expect(validateAutoPolicyV2(strategy.plan!.character, catalog)).toEqual([]);
    const { battle } = setup();
    const choose = () =>
      automaticCommands(
        battle.snapshot(),
        'me',
        skills,
        (id) => battle.queryCommands(id, 'current'),
        { statusDefs, strategies: { me: strategy } },
      )[0].command;
    add(battle.unit('ally'), 'weak');
    expect(choose().type).toBe('defend');
    add(battle.unit('ally'), 'lock');
    expect(choose()).toMatchObject({
      type: 'skill',
      skillId: cleanse,
      targets: ['ally'],
    });
  },
);
