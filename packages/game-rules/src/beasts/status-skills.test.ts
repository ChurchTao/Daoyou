import { barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { expect, it } from 'vitest';
import { CommandType, StatusCategory } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
const extra: StatusDef[] = [
  {
    id: 'control',
    name: '控制',
    kind: 'control',
    category: StatusCategory.Control,
    sealScope: 'skills',
  },
  {
    id: 'debuff',
    name: '减益',
    kind: 'debuff',
    category: StatusCategory.Debuff,
  },
  {
    id: 'forbidden',
    name: '禁复活',
    kind: 'forbidden',
    category: StatusCategory.Debuff,
    blocksRevive: true,
  },
  {
    id: 'special',
    name: '特殊',
    kind: 'special',
    category: StatusCategory.Debuff,
    dispellable: false,
  },
  { id: 'buff', name: '增益', kind: 'buff', category: StatusCategory.Buff },
  {
    id: 'entry',
    name: '入场增益',
    kind: 'entry',
    category: StatusCategory.Buff,
    extendable: false,
  },
];
function input(own: string[] = [], enemy: string[] = []) {
  return {
    seed: 1,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset: createDaoyouRuleset({
      formulas: {
        normalAttackHitChance: () => 1,
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
        defendPhysicalFactor: 1,
        baseDamage: () => 100,
      },
    }),
    skills: [
      ...BEAST_SKILLS,
      {
        id: 'test.physical',
        name: '测试物攻',
        tags: ['physical'],
        targeting: { side: 'enemy' as const },
        effects: [{ type: 'strike', kind: 'physical' as const }],
      } as SkillDef,
    ].map((s) =>
      s.id.includes('poison')
        ? { ...s, hooks: s.hooks?.map((h) => ({ ...h, chance: 1 })) }
        : s,
    ),
    statusDefs: [...BEAST_STATUS_DEFS, ...extra],
    units: [
      {
        id: 'a',
        name: 'a',
        side: 0 as const,
        kind: 'player' as const,
        passives: own,
        skills: ['test.physical'],
        attrs: { hp: 1000, mp: 100, maxMp: 100, speed: 100 },
      },
      {
        id: 'b',
        name: 'b',
        side: 1 as const,
        kind: 'npc' as const,
        passives: enemy,
        attrs: { hp: 1000, mp: 100, maxMp: 100, speed: 1 },
      },
    ],
  };
}
function turn(
  b: ReturnType<typeof createBattle>,
  attack = false,
  skill = false,
) {
  b.submit(
    'a',
    attack
      ? skill
        ? {
            type: CommandType.Skill,
            skillId: 'test.physical',
            targets: ['b'],
          }
        : { type: CommandType.Attack, target: 'b' }
      : { type: CommandType.Defend },
  );
  b.submit('b', { type: CommandType.Defend });
  b.lockAndResolve();
}
it.each(['beast.poison.status', 'beast.advanced-poison.status'])('%s 按目标最大气血的 2% 扣血，无上限且穿透普通盾', id => {
  for (const [maxHp, damage] of [[10000, 200], [1000000, 20000]]) {
    const battle = createBattle(input([]));
    const target = battle.unit('b');
    Object.assign(target.attrs, { hp: maxHp, maxHp });
    placeBarrierInstance(target, { id: 'shield', name: '盾', kind: 'test', current: 500,
      remainingRounds: 3, appliedRound: 1, sourceId: 'b' });
    battle.applyStatus('b', id, 3, 'a');
    turn(battle);
    expect(target.attrs.hp).toBe(maxHp - damage);
    expect(target.attrs.mp).toBe(99);
    expect(barriersOf(target)[0]?.current).toBe(500);
  }
});

it('毒由普攻触发，三回合气血与法力损耗，刷新不叠层', () => {
  const b = createBattle(input(['beast.poison']));
  turn(b, true);
  expect(b.unit('b').attrs).toMatchObject({ hp: 880, mp: 99 });
  turn(b);
  turn(b);
  expect(b.unit('b').attrs).toMatchObject({ hp: 840, mp: 97 });
  expect(statusesOf(b.unit('b'))).toHaveLength(0);
  const active = createBattle(input(['beast.poison']));
  turn(active, true, true);
  expect(statusesOf(active.unit('b'))).toHaveLength(0);
  const refresh = createBattle(input(['beast.poison']));
  turn(refresh, true);
  turn(refresh, true);
  expect(statusesOf(refresh.unit('b'))).toHaveLength(1);
  expect(statusesOf(refresh.unit('b'))[0].remainingRounds).toBe(2);
});
it('净化与免疫保留不可驱散的禁复活状态', () => {
  for (const id of ['beast.miracle', 'beast.advanced-miracle']) {
    const b = createBattle(input([id]));
    for (const s of [
      'control',
      'debuff',
      'forbidden',
      'special',
      'beast.poison.status',
    ])
      b.applyStatus('a', s, 5, 'b');
    if (id === 'beast.miracle') {
      expect(statusesOf(b.unit('a'))).toHaveLength(5);
      turn(b);
      expect(b.unit('a').attrs.hp).toBe(980);
    }
    expect(
      statusesOf(b
        .unit('a')
        ).map((s) => s.id)
        .sort(),
    ).toEqual(['forbidden', 'special']);
  }
});
