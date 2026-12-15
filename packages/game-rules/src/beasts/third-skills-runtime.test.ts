import { removeStatusInstances, statusesOf } from '@daoyou/combat-core/units';
import { HookName } from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { expect, it } from 'vitest';
import { automaticCommands } from '../combat/auto.js';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';

const ruleset = createDaoyouRuleset({
  maxRounds: 200,
  formulas: {
    normalAttackHitChance: () => 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    defendPhysicalFactor: 1,
    baseDamage: (input) =>
      input.kind === 'fixed'
        ? input.power
        : (input.kind === 'physical'
            ? input.source.attrs.physicalAtk - input.target.attrs.physicalDef
            : input.source.attrs.magicAtk - input.target.attrs.magicDef) *
            input.coeff +
          input.power,
  },
});
const definition = (id: string) =>
  structuredClone(BEAST_SKILLS.find((skill) => skill.id === id)!);
function guaranteedCombo() {
  const combo = definition('beast.combo');
  combo.hooks!.find((hook) => hook.on === HookName.AfterHit)!.chance = 1;
  return combo;
}
const cast = (skillId: string, target = 'target'): Command => ({
  type: 'skill',
  skillId,
  targets: [target],
});
const attack: Command = { type: 'attack', target: 'target' };
function actor(
  id: string,
  side: 0 | 1,
  extra: Partial<LineupUnit> = {},
): LineupUnit {
  return {
    id,
    name: id,
    kind: 'pet',
    side,
    level: 10,
    combatFacts: { magic: 220, strength: 100 },
    tags: [`beastSpecies.${id}`],
    attrs: {
      hp: 10000,
      maxHp: 10000,
      mp: 1000,
      maxMp: 1000,
      physicalAtk: 100,
      magicAtk: 100,
      physicalDef: 0,
      magicDef: 0,
      speed: side ? 1 : 100,
    },
    ...extra,
  };
}
function input(
  source: Partial<LineupUnit> = {},
  target: Partial<LineupUnit> = {},
  others: LineupUnit[] = [],
  overrides: SkillDef[] = [],
  seed = 42,
) {
  return {
    seed,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset,
    skills: [...BEAST_SKILLS, ...overrides],
    statusDefs: [
      ...BEAST_STATUS_DEFS,
      {
        id: 'test.speed',
        name: '变速',
        kind: 'test.speed',
        category: 'buff' as const,
        speedMod: 200,
      },
    ],
    units: [actor('source', 0, source), actor('target', 1, target), ...others],
  };
}
function resolve(
  session: ReturnType<typeof createBattle>,
  command: Command = attack,
) {
  for (const unit of session.snapshot().units) {
    if (
      unit.flags.benched ||
      unit.flags.dead ||
      unit.flags.downed ||
      unit.flags.escaped
    )
      continue;
    session.submit(
      unit.id,
      unit.id === 'source' ? command : { type: 'defend' },
    );
  }
  session.lockAndResolve();
}
function damage(session: ReturnType<typeof createBattle>) {
  return session
    .log()
    .filter((event) => event.type === 'damage' && event.sourceId === 'source');
}

it('号令按仍在场的存活异种计数', () => {
  for (const [id, add] of [
    ['beast.coordination', 3],
    ['beast.advanced-coordination', 5],
  ] as const) {
    const others = [
      actor('a', 0),
      actor('b', 0, { tags: ['beastSpecies.a'] }),
      actor('same', 0, { tags: ['beastSpecies.source'] }),
      actor('reserve', 0, { benched: true }),
      actor('c', 0),
    ];
    const session = createBattle(input({ passives: [id] }, {}, others));
    resolve(session);
    expect(damage(session)[0].amount).toBe(100 + add);
    session.unit('a').flags.dead = true;
    session.unit('b').flags.dead = true;
    resolve(session);
    expect(damage(session).at(-1)!.amount).toBe(
      101 + (id.includes('advanced') ? 1 : 0),
    );
    session.unit('a').flags.dead = false;
    resolve(session);
    expect(damage(session).at(-1)!.amount).toBe(100 + add);
    expect(definition(id).innate?.sealHitTakenFactor).toBe(1.1);
  }
});

it('横扫受连击全局代价但不触发普攻连击或毒，反震致死中断剩余目标', () => {
  const combo = guaranteedCombo();
  const poison = definition('beast.poison');
  poison.hooks![0].chance = 1;
  const session = createBattle(
    input(
      { skills: ['beast.sweeping-strike'], passives: [combo.id, poison.id] },
      {},
      [actor('e2', 1), actor('e3', 1)],
      [combo, poison],
    ),
  );
  resolve(session, cast('beast.sweeping-strike'));
  expect(damage(session).map((event) => event.amount)).toEqual([48, 26, 26]);
  expect(statusesOf(session.unit('target'))).toEqual([]);
  const reflection = definition('beast.advanced-reflection');
  reflection.hooks![0].chance = 1;
  const lethal = createBattle(
    input(
      {
        skills: ['beast.sweeping-strike'],
        attrs: { ...actor('source', 0).attrs, hp: 20 },
      },
      { passives: [reflection.id] },
      [actor('e2', 1), actor('e3', 1)],
      [reflection],
    ),
  );
  resolve(lethal, cast('beast.sweeping-strike'));
  expect(damage(lethal)).toHaveLength(1);
  expect(lethal.unit('source').flags.dead).toBe(true);
});

it('灵息激发受绝灵拒绝，自动战斗仅在能支付后续法术时蓄势且不重复开启', () => {
  const denied = createBattle(
    input({ skills: ['beast.spirit-surge'], passives: ['beast.denial'] }),
  );
  resolve(denied, cast('beast.spirit-surge', 'source'));
  expect(statusesOf(denied.unit('source'))).toEqual([]);
  const session = createBattle(
    input(
      {
        skills: ['beast.spirit-surge', 'beast.spirit-flame'],
        ownerId: 'owner',
      },
      {},
      [actor('owner', 0, { kind: 'player' })],
    ),
  );
  const choose = () =>
    automaticCommands(
      session.snapshot(),
      'owner',
      BEAST_SKILLS,
      (id) => session.queryCommands(id),
      { statusDefs: BEAST_STATUS_DEFS },
    ).find((command) => command.unitId === 'source')!.command;
  expect(choose()).toMatchObject({
    type: 'skill',
    skillId: 'beast.spirit-surge',
  });
  resolve(session, choose());
  expect(choose()).toMatchObject({
    type: 'skill',
    skillId: 'beast.spirit-flame',
  });
  removeStatusInstances(session.unit('source'), statusesOf(session.unit('source')));
  session.unit('source').attrs.mp = 60;
  expect(choose()).not.toMatchObject({
    type: 'skill',
    skillId: 'beast.spirit-surge',
  });
});

it('风起龙游按当前有效速度差增伤', () => {
  for (const [kind, amount] of [
    ['physical', 110],
    ['spell', 132],
    ['fixed', 201],
  ] as const) {
    const id = kind === 'spell' ? 'beast.spirit-flame' : 'beast.wind-strike';
    const session = createBattle(
      input({ skills: [id], passives: ['beast.wind-pursuit'] }),
    );
    resolve(session, kind === 'physical' ? attack : cast(id));
    expect(damage(session)[0].amount).toBe(amount);
    const equal = createBattle(
      input(
        { passives: ['beast.wind-pursuit'] },
        { attrs: { ...actor('target', 1).attrs, speed: 100 } },
      ),
    );
    resolve(equal);
    expect(damage(equal)[0].amount).toBe(100);
  }
});

it('新增技能随机数与状态在完整战局快照恢复后保持一致', () => {
  const data = input(
    {
      skills: [
        'beast.eightfold-flame',
        'beast.spirit-surge',
        'beast.sweeping-strike',
      ],
      passives: ['beast.golden-strike', 'beast.wind-pursuit'],
    },
    { passives: ['beast.flight', 'beast.fortune'] },
    [actor('e2', 1), actor('ally', 0)],
  );
  const session = createBattle(data);
  resolve(session, cast('beast.spirit-surge', 'source'));
  const restored = restoreBattle(data, session.snapshot(), [...session.log()]);
  for (const command of [
    cast('beast.eightfold-flame'),
    cast('beast.sweeping-strike'),
    attack,
  ]) {
    resolve(session, command);
    resolve(restored, command);
    expect(restored.snapshot()).toEqual(session.snapshot());
    expect(restored.log()).toEqual(session.log());
  }
});
