import { barriersOf } from '@daoyou/combat-core/units';
import {
  CommandType,
  EventType,
  FormulaFamily,
} from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import type { LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { automaticCommands } from '../combat/auto.js';
import { baseDamage, createDaoyouRuleset } from '../combat/daoyou/index.js';

const ruleset = createDaoyouRuleset({
  maxRounds: 200,
  formulas: {
    normalAttackHitChance: () => 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
  },
});
const definition = (id: string) =>
  structuredClone(BEAST_SKILLS.find((skill) => skill.id === id)!);
function actor(
  id: string,
  side: 0 | 1,
  extra: Partial<LineupUnit> = {},
): LineupUnit {
  return {
    id,
    name: id,
    side,
    kind: 'pet',
    level: 10,
    attrs: {
      hp: 10000,
      maxHp: 10000,
      mp: 1000,
      maxMp: 1000,
      physicalAtk: 100,
      physicalDef: 0,
      magicAtk: 100,
      speed: side === 0 ? 100 : 1,
    },
    ...extra,
  };
}
function battle(
  source: Partial<LineupUnit> = {},
  target: Partial<LineupUnit> = {},
  others: LineupUnit[] = [],
  overrides: SkillDef[] = [],
  activeRuleset = ruleset,
) {
  return createBattle({
    seed: 42,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset: activeRuleset,
    skills: [...BEAST_SKILLS, ...overrides],
    statusDefs: BEAST_STATUS_DEFS,
    units: [actor('source', 0, source), actor('target', 1, target), ...others],
  });
}
function cast(
  session: ReturnType<typeof battle>,
  id: string,
  source = 'source',
) {
  session.submit(source, {
    type: CommandType.Skill,
    skillId: id,
    targets: ['target'],
  });
  for (const unit of session.snapshot().units) {
    if (
      unit.id !== source &&
      !unit.flags.benched &&
      !unit.flags.dead &&
      !unit.flags.downed
    )
      session.submit(unit.id, { type: CommandType.Defend });
  }
  session.lockAndResolve();
}
const damages = (session: ReturnType<typeof battle>, source = 'source') =>
  session
    .log()
    .filter((event) => event.type === EventType.Damage)
    .filter((event) => event.sourceId === source);

describe('灵兽特殊技能首轮战斗', () => {
  it('摧山按攻击差计算额外伤害并夹取正差', () => {
    for (const [attack, defense, targetAttack, expected] of [
      [200, 0, 100, 420],
      [200, 0, 200, 100],
      [200, 0, 300, 50],
      [200, 250, 0, 45],
    ] as const) {
      const session = battle();
      const src = {
        ...session.unit('source'),
        attrs: { ...session.unit('source').attrs, physicalAtk: attack },
      };
      const dst = {
        ...session.unit('target'),
        attrs: {
          ...session.unit('target').attrs,
          physicalAtk: targetAttack,
          physicalDef: defense,
        },
      };
      expect(
        baseDamage({
          family: FormulaFamily.AttackDifference,
          kind: 'physical',
          source: src,
          target: dst,
          coeff: 1,
          power: 80,
          fury: false,
        }),
      ).toBe(expected);
    }
  });

  it.each([
    { mp: 30, targetAttack: 100, castsSkill: true },
    { mp: 30, targetAttack: 300, castsSkill: true },
    { mp: 29, targetAttack: 100, castsSkill: false },
  ])('摧山托管在法力 $mp、敌方物攻 $targetAttack 时按可见信息选招', ({ mp, targetAttack, castsSkill }) => {
    const skillId = 'beast.mountain-breaker';
    const source = actor('source', 0, { ownerId: 'owner', skills: [skillId] });
    source.attrs = { ...source.attrs, mp, physicalAtk: 200, hit: 200 };
    const target = actor('target', 1);
    target.attrs.physicalAtk = targetAttack;
    const session = battle(source, target, [actor('owner', 0, { kind: 'player' })]);

    const commands = automaticCommands(session.snapshot(), 'owner', BEAST_SKILLS, (id) =>
      session.queryCommands(id),
    );
    expect(commands.find((group) => group.unitId === 'source')?.command).toEqual(
      castsSkill
        ? { type: 'skill', skillId, targets: ['target'] }
        : { type: 'attack', target: 'target' },
    );
    for (const { unitId, command } of commands) session.submit(unitId, command);
    session.submit('target', { type: CommandType.Defend });
    session.lockAndResolve();
    expect(session.unit('source').attrs.mp).toBe(castsSkill ? 0 : mp);
  });

  it('善恶根据抽签计算伤害与治疗分支', () => {
    for (const [evil, critical, expected] of [
      [true, 0, 108],
      [true, 1, 162],
      [false, 0, 54],
      [false, 1, 108],
    ] as const) {
      const skill = definition('beast.karmic-retribution');
      if (skill.effects[0].type !== 'randomBranch')
        throw new Error('missing branch');
      skill.effects[0].chance = evil ? 1 : 0;
      const source = actor('source', 0, {
        skills: [skill.id],
        passives: ['beast.lifesteal'],
      });
      source.attrs.critRate = critical;
      const target = actor('target', 1);
      target.attrs.hp = 5000;
      const session = battle(source, target, [], [skill]);
      cast(session, skill.id);
      expect(session.unit('source').attrs.mp).toBe(980);
      if (evil) {
        // The defending target halves physical damage; an evil crit is 3x, never 4x.
        expect(damages(session)[0]).toMatchObject({ amount: expected });
      } else {
        expect(damages(session)).toHaveLength(0);
        expect(
          session.log().find((event) => event.type === EventType.Heal),
        ).toMatchObject({ targetId: 'target', amount: expected });
        expect(session.unit('source').attrs.hp).toBe(10000);
      }
    }
  });

  it('凝光按实际损失气血计算，留一血攻击的过量伤害不生成额外护盾', () => {
    const shield = definition('beast.radiant-barrier');
    shield.hooks![0].chance = 1;
    const hit: SkillDef = {
      id: 'test.nonfatal',
      name: '留一血',
      tags: ['physical'],
      targeting: { side: 'enemy' },
      effects: [{ type: 'strike', kind: 'fixed', power: 1000, cannotKill: true }],
    };
    const session = battle(
      { skills: [hit.id] },
      {
        attrs: { ...actor('target', 1).attrs, hp: 100 },
        passives: [shield.id],
      },
      [],
      [shield, hit],
    );
    cast(session, hit.id);
    expect(session.unit('target').attrs.hp).toBe(1);
    expect(
      session
        .log()
        .find(
          (event) =>
            event.type === 'barrierChanged' && event.reason === 'applied',
        ),
    ).toMatchObject({ after: 49 });
    expect(barriersOf(session.unit('target'))[0].current).toBe(41);
  });

  it('托管预检观照整条随机序列所需法力', () => {
    for (const mp of [10, 25, 30]) {
      const source = actor('source', 0, {
        skills: ['beast.all-seeing', 'beast.wildfire', 'beast.spirit-flame'],
        ownerId: 'owner',
      });
      source.attrs.physicalAtk = 10;
      source.attrs.mp = mp;
      const session = battle(source, {}, [
        actor('owner', 0, { kind: 'player' }),
      ]);
      expect(
        automaticCommands(session.snapshot(), 'owner', BEAST_SKILLS, (id) =>
          session.queryCommands(id),
        ).find((group) => group.unitId === 'source')?.command,
      ).toMatchObject({
        type: 'skill',
        skillId: mp >= 30 ? 'beast.all-seeing' : 'beast.spirit-flame',
      });
    }
  });
});
