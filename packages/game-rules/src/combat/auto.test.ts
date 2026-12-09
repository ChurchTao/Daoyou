import { describe, expect, it } from 'vitest';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-content/equipment/special';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { projectCharacterToCombatV6 } from './projection/project-character.js';
import { compileRankingBattle } from './ranking/battle.js';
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
  it('天衍默认流派在四成气血切换恢复策略', () => {
    for (const { pathIndex, mark } of [
      { path: '衍法', pathIndex: 0 as const, mark: 'fire' },
      { path: '执衡', pathIndex: 1 as const, mark: 'metal' },
    ]) {
      const { battle, ownerId, select } = lowHpTianyan(pathIndex, mark);
      const actor = battle.unit(ownerId);
      // Make the ordinary estimate distinct from the authored water rotation.
      actor.attrs.physicalAtk = 100000;
      actor.attrs.hp = actor.attrs.maxHp * 0.4 - 1;
      expect(select()).toEqual(select(false));
      expect(select()).toMatchObject({ type: 'attack' });
      actor.attrs.hp += 1;
      expect(select()).toMatchObject({
        type: 'skill',
        skillId: 'tianyan.skill.water',
      });
    }
  });
  it('天衍为受伤队友铺金并用水法凝露', () => {
    for (const { pathIndex, kind } of [
      { pathIndex: 0 as const, kind: 'player' as const },
      { pathIndex: 1 as const, kind: 'npc' as const },
    ]) {
      const { battle, ownerId, select, resolve } = lowHpTianyan(
        pathIndex,
        'water',
        true,
      );
      const actor = battle.unit(ownerId);
      actor.attrs.hp = actor.attrs.maxHp;
      const ally = battle.unit('wounded-ally');
      ally.kind = kind;
      const before = ally.attrs.hp;

      expect(resolve()).toMatchObject({
        type: 'skill',
        skillId: 'tianyan.skill.metal',
      });
      expect(
        actor.statuses.some(
          (status) => status.id === 'tianyan.status.mark.metal',
        ),
      ).toBe(true);
      expect(select()).toMatchObject({
        type: 'skill',
        skillId: 'tianyan.skill.water',
      });
      resolve();
      expect(battle.unit('wounded-ally').attrs.hp).toBeGreaterThan(before);
    }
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
              condition.resourceId === DAO_RAGE_RESOURCE_ID ||
                path.resources?.some(resource => resource.id === condition.resourceId),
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
          'bailu.path.edict': ['bailu.skill.qingxin', 'bailu.skill.hushen', 'bailu.skill.jinsheng', 'bailu.skill.shiyi'],
          'jiujie.path.law': ['jiujie.skill.tribulation'],
          'jiujie.path.thunder': ['jiujie.skill.tribulation', 'jiujie.skill.absorb'],
          'bailu.path.song': ['bailu.skill.hushen'],
          'lingxiao.path.zhanchen': ['lingxiao.skill.rage_finisher', 'lingxiao.skill.long_drive', 'lingxiao.skill.shadow_strike'],
          'lingxiao.path.guiyi': ['lingxiao.skill.rage_finisher', 'lingxiao.skill.long_drive', 'lingxiao.skill.shadow_strike'],
          'youdu.path.soul_judge': ['youdu.skill.soul_seal', 'youdu.skill.dispel'],
          'wuxiang.path.compassion': ['wuxiang.skill.ward', 'wuxiang.skill.open_vessel', 'wuxiang.skill.overload', 'wuxiang.skill.stars', 'wuxiang.skill.burn'],
          'wuxiang.path.wrath': ['wuxiang.skill.ward', 'wuxiang.skill.open_vessel', 'wuxiang.skill.overload', 'wuxiang.skill.burn', 'wuxiang.skill.burn', 'wuxiang.skill.burn'],
          'wanqiao.path.resonance': ['wanqiao.skill.rage_finisher', 'wanqiao.skill.rage_finisher', 'wanqiao.skill.harmony'],
          'wanqiao.path.subtlety': ['wanqiao.skill.rage_finisher', 'wanqiao.skill.rage_finisher', 'wanqiao.skill.harmony'],
          'daleiyin.path.mercy': ['daleiyin.skill.last_lamp', 'daleiyin.skill.dharma_rain'],
          'daleiyin.path.vigil': ['daleiyin.skill.last_lamp', 'daleiyin.skill.take_burdens'],
          'xiaoyue.path.blood': ['xiaoyue.skill.rage_eagle', 'xiaoyue.skill.chain_strike'],
          'xiaoyue.path.bond': ['xiaoyue.skill.rage_eagle', 'xiaoyue.skill.chain_strike'],
        };
        expect(unlearned).toEqual(expectedUnlearned[path.id] ?? []);
      }
    }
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
});

describe('通用效用策略与观察边界', () => {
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
});
