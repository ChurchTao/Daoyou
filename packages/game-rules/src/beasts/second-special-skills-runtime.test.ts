import { statusesOf } from '@daoyou/combat-core/units';
import {
  CommandType,
  DamageKind,
  EventType,
  StatusCategory,
} from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import {
  createDaoyouRuleset,
  daoyouFormulas,
} from '../combat/daoyou/index.js';

const ruleset = createDaoyouRuleset({
  maxRounds: 200,
  formulas: {
    ...daoyouFormulas,
    normalAttackHitChance: () => 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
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
    combatFacts: { strength: 240 },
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
function input(
  source: Partial<LineupUnit> = {},
  target: Partial<LineupUnit> = {},
  others: LineupUnit[] = [],
  overrides: SkillDef[] = [],
  activeRuleset = ruleset,
) {
  return {
    seed: 42,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset: activeRuleset,
    skills: [...BEAST_SKILLS, ...overrides],
    statusDefs: [
      ...BEAST_STATUS_DEFS,
      {
        id: 'test.speed',
        name: '加速',
        kind: 'test.speed',
        category: StatusCategory.Buff,
        speedMod: 60,
      },
    ],
    units: [actor('source', 0, source), actor('target', 1, target), ...others],
  };
}
const skill = (skillId: string, target = 'target'): Command => ({
  type: CommandType.Skill,
  skillId,
  targets: [target],
});
const attack = (target = 'source'): Command => ({
  type: CommandType.Attack,
  target,
});
function resolve(
  session: ReturnType<typeof createBattle>,
  commands: Record<string, Command> = {},
) {
  for (const unit of session.snapshot().units)
    if (
      !unit.flags.benched &&
      !unit.flags.dead &&
      !unit.flags.downed &&
      !unit.flags.escaped
    )
      session.submit(
        unit.id,
        commands[unit.id] ?? { type: CommandType.Defend },
      );
  session.lockAndResolve();
}
const damages = (session: ReturnType<typeof createBattle>, source = 'source') =>
  session
    .log()
    .filter((event) => event.type === EventType.Damage)
    .filter((event) => event.sourceId === source);
const mpDamages = (session: ReturnType<typeof createBattle>) =>
  session
    .log()
    .filter((event) => event.type === EventType.MpDamage)
    .filter((event) => event.targetId === 'target');

describe('灵兽特殊技能第二轮战斗', () => {
  it('凌风固定伤害按人物事实和速度结算', () => {
    for (const [kind, isCharacter, expected] of [
      ['pet', 0, 393],
      ['player', 0, 196],
      ['npc', 1, 196],
      ['npc', 0, 393],
    ] as const) {
      const session = createBattle(
        input(
          { skills: ['beast.wind-strike'] },
          {
            kind,
            combatFacts: { isCharacter },
            attrs: {
              ...actor('target', 1).attrs,
              physicalDef: 9000,
              magicDef: 9000,
              resistSpellCultivate: 60,
            },
          },
        ),
      );
      resolve(session, { source: skill('beast.wind-strike') });
      expect(damages(session)[0]).toMatchObject({
        amount: expected,
        kind: DamageKind.Fixed,
      });
      expect(session.unit('source').attrs.mp).toBe(945);
    }
  });

  it('摧心九成物伤与即刻扣蓝按实际入血结算，持续扣蓝在下一回合开始且仅一次', () => {
    const session = createBattle(input({ skills: ['beast.mind-shatter'] }));
    resolve(session, { source: skill('beast.mind-shatter'), target: attack() });
    expect(damages(session)[0]).toMatchObject({ amount: 117 });
    expect(session.unit('source').attrs.mp).toBe(985);
    expect(mpDamages(session).map((event) => event.amount)).toEqual([20, 21]);
    const events = session.log();
    const first = events.findIndex(
      (event) =>
        event.type === EventType.MpDamage && event.targetId === 'target',
    );
    const roundStart = events.findIndex(
      (event) => event.type === EventType.RoundStart && event.round === 2,
    );
    const second = events.findLastIndex(
      (event) =>
        event.type === EventType.MpDamage && event.targetId === 'target',
    );
    expect(first).toBeLessThan(roundStart);
    expect(second).toBeGreaterThan(roundStart);
    resolve(session);
    expect(statusesOf(session.unit('target'))).toEqual([]);
    expect(mpDamages(session).map((event) => event.amount)).toEqual([20, 21]);
  });

  it('摧心持续扣蓝取最高且可恢复快照', () => {
    for (const strongFirst of [true, false]) {
      const data = input(
        {
          skills: ['beast.mind-shatter'],
          combatFacts: { strength: strongFirst ? 480 : 120 },
        },
        {},
        [
          actor('ally', 0, {
            skills: ['beast.mind-shatter'],
            attrs: { ...actor('ally', 0).attrs, speed: 50 },
            combatFacts: { strength: strongFirst ? 120 : 480 },
          }),
        ],
      );
      const session = createBattle(data);
      resolve(session, {
        source: skill('beast.mind-shatter'),
        ally: skill('beast.mind-shatter'),
        target: attack(),
      });
      expect(mpDamages(session).map((event) => event.amount)).toEqual([
        20, 20, 41,
      ]);
      expect(statusesOf(session.unit('target'))).toMatchObject([
        { priority: 41, tickMpPower: 41, remainingRounds: 1 },
      ]);
      const restored = restoreBattle(data, session.snapshot(), [
        ...session.log(),
      ]);
      session.unit('source').combatFacts!.strength = 1200;
      restored.unit('source').combatFacts!.strength = 1200;
      resolve(session);
      resolve(restored);
      expect(mpDamages(session).map((event) => event.amount)).toEqual([
        20, 20, 41,
      ]);
      expect(restored.snapshot()).toEqual(session.snapshot());
      expect(restored.log()).toEqual(session.log());
    }
  });

  it('出其不意群攻与法连全程共享同一加成，同技能下一回合重新可用', () => {
    const repeat = definition('beast.spell-combo');
    repeat.innate!.spellRepeat!.chance = 1;
    const data = input(
      {
        level: 60,
        skills: ['beast.wildfire'],
        passives: ['beast.unanticipated', repeat.id],
      },
      {},
      [actor('second', 1), actor('third', 1)],
      [repeat],
    );
    const session = createBattle(data);
    resolve(session, { source: skill('beast.wildfire') });
    const restored = restoreBattle(data, session.snapshot(), [
      ...session.log(),
    ]);
    resolve(session, { source: skill('beast.wildfire') });
    resolve(restored, { source: skill('beast.wildfire') });
    expect(damages(session).map((event) => event.amount)).toEqual([
      156, 156, 156, 78, 78, 78, 156, 156, 156, 78, 78, 78,
    ]);
    expect(session.unit('source').attrs.mp).toBe(960);
    expect(restored.snapshot()).toEqual(session.snapshot());
    expect(restored.log()).toEqual(session.log());
  });

  it('观照子技能独立判断同队记录，外层不攻击，法连沿用子技能判定', () => {
    const repeat = definition('beast.spell-combo');
    repeat.innate!.spellRepeat!.chance = 1;
    const session = createBattle(
      input(
        {
          skills: [
            'beast.all-seeing',
            'beast.spirit-flame',
            'beast.water-attack',
          ],
          passives: ['beast.unanticipated', repeat.id],
        },
        {},
        [
          actor('first', 0, {
            skills: ['beast.spirit-flame'],
            attrs: { ...actor('first', 0).attrs, speed: 200 },
          }),
        ],
        [repeat],
      ),
    );
    resolve(session, {
      source: skill('beast.all-seeing'),
      first: skill('beast.spirit-flame'),
    });
    expect(damages(session).map((event) => event.amount)).toEqual([
      120, 60, 138, 69,
    ]);
    expect(session.unit('source').attrs.mp).toBe(980);
    expect(session.unit('source').skillsUsedThisRound?.skillIds).toEqual([
      'beast.all-seeing',
      'beast.spirit-flame',
      'beast.water-attack',
    ]);
  });
});
