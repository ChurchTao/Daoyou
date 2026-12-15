import { statusesOf } from '@daoyou/combat-core/units';
import { CommandType, EventType, HookName } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef } from '@daoyou/combat-core/types';
import {
  BEAST_SKILLS,
  BEAST_STATUS_DEFS,
} from '@daoyou/game-content/beasts';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { expect, it } from 'vitest';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
const physical: SkillDef = {
  id: 'test.physical',
  name: '主动物攻',
  tags: ['physical'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'physical' }],
};
function run(
  attacker: string | string[],
  enemy: string[] = [],
  basic = true,
  sneak = false,
  forced = true,
  seed = 1,
) {
  const passives = typeof attacker === 'string' ? [attacker] : attacker;
  const skills = [...BEAST_SKILLS, physical].map((s) =>
    s.id === passives[0] && forced
      ? {
          ...s,
          hooks: s.hooks?.map((h) =>
            h.on === HookName.AfterHit ? { ...h, chance: 1 } : h,
          ),
        }
      : s,
  );
  let rolls = 0;
  const b = createBattle({
    seed,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    skills,
    statusDefs: BEAST_STATUS_DEFS,
    ruleset: createDaoyouRuleset({
      formulas: {
        normalAttackHitChance: () => { rolls++; return 1; },
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
        defendPhysicalFactor: 1,
        baseDamage: () => 100,
      },
    }),
    units: [
      {
        id: 'a',
        name: 'a',
        side: 0,
        kind: 'player',
        passives: [...passives, ...(sneak ? ['beast.sneak-attack'] : [])],
        skills: [physical.id],
        attrs: { hp: 1000, speed: 100 },
      },
      {
        id: 'b',
        name: 'b',
        side: 1,
        kind: 'npc',
        passives: enemy,
        attrs: { hp: 1000, speed: 1 },
      },
    ],
  });
  b.submit(
    'a',
    basic
      ? { type: CommandType.Attack, target: 'b' }
      : { type: CommandType.Skill, skillId: physical.id, targets: ['b'] },
  );
  b.submit('b', { type: CommandType.Defend });
  b.lockAndResolve();
  expect(rolls).toBe(basic ? 1 : 0);
  return b;
}
it('普通与高级连击应用对应概率、伤害和物理代价', () => {
  for (const [id, chance, damage] of [
    ['beast.combo', 0.45, 75],
    ['beast.advanced-combo', 0.55, 80],
  ] as const) {
    const skill = BEAST_SKILLS.find(s => s.id === id)!;
    expect(skill.hooks?.[0]).toMatchObject({
      chance,
      effects: [{ type: 'strike', kind: 'physical', coeff: 1 }],
    });
    expect(skill.modifiers?.[0]).toMatchObject({ damagePenaltyFactor: damage / 100 });
    expect(run(id).unit('b').attrs.hp).toBe(1000 - 2 * damage);
    expect(run(id, [], false).unit('b').attrs.hp).toBe(1000 - damage);
    const counts = new Set<number>();
    for (let seed = 1; seed <= 32; seed++) {
      const b = run(id, [], true, false, false, seed);
      counts.add(
        b.log().filter((e) => e.type === EventType.Damage && e.sourceId === 'a')
          .length,
      );
      expect(run(id, [], true, false, false, seed).snapshot()).toEqual(
        b.snapshot(),
      );
    }
    expect([...counts].sort()).toEqual([1, 2]);
  }
});
it('连击和其他物理代价共同生效时只取最大降幅', () => {
  for (const [combo, stealth, damage] of [
    ['beast.combo', 'beast.stealth', 75],
    ['beast.advanced-combo', 'beast.advanced-stealth', 80],
  ] as const) {
    const passives = [
      combo,
      stealth,
      'beast.concentration',
      'beast.spell-resistance',
    ];
    const battle = run(passives);
    expect(statusesOf(battle.unit('a')).map((status) => status.id)).toContain(
      `${stealth}.status`,
    );
    expect(
      battle
        .log()
        .filter(
          (event) => event.type === EventType.Damage && event.sourceId === 'a',
        )
        .map((event) => event.amount),
    ).toEqual([damage, damage]);
    expect(run(passives, [], false).unit('b').attrs.hp).toBe(1000 - damage);
    expect(run([combo, stealth], [], false).unit('b').attrs.hp).toBe(
      1000 - damage,
    );
  }
});
it('反伤类阻止连击无需实际触发反伤', () => {
  for (const id of ['beast.reflection', 'beast.advanced-reflection']) {
    for (const sneak of [false, true])
      for (let seed = 1; seed <= 8; seed++) {
        const b = run('beast.advanced-combo', [id], true, sneak, true, seed);
        expect(
          b
            .log()
            .filter((e) => e.type === EventType.Damage && e.sourceId === 'a'),
        ).toHaveLength(1);
        if (sneak) expect(b.unit('a').attrs.hp).toBe(1000);
      }
  }
});
