import { expect, it } from 'vitest';
import { CommandType, DamageKind, EventType } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { BEAST_SKILLS } from '@daoyou/game-content/beasts';

const groupIds = [
  'beast.thunderstorm',
  'beast.mountain-crush',
  'beast.flood',
  'beast.wildfire',
];
const ruleset = createDaoyouRuleset({
  formulas: {
    spellHitChance: () => 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    baseDamage: ({ kind, power, coeff }) =>
      kind === DamageKind.Fixed ? Math.max(1, power) : 100 * coeff,
  },
});
function input(level = 60, passives: string[] = [], reflection = false) {
  return {
    seed: 42,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset,
    skills: BEAST_SKILLS.map((skill) =>
      reflection && skill.id === 'beast.spell-reflection'
        ? { ...skill, hooks: skill.hooks?.map((h) => ({ ...h, chance: 1 })) }
        : skill,
    ),
    units: [
      {
        id: 'caster',
        name: '群法灵兽',
        side: 0 as const,
        kind: 'pet' as const,
        ownerId: 'owner',
        level,
        skills: groupIds,
        passives,
        attrs: { hp: reflection ? 10 : 1000, mp: 100, maxMp: 100, speed: 100 },
      },
      {
        id: 'owner',
        name: '主人',
        side: 0 as const,
        kind: 'player' as const,
        attrs: { hp: 1000 },
      },
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `enemy${i}`,
        name: '敌方',
        side: 1 as const,
        kind: 'npc' as const,
        passives: reflection ? ['beast.spell-reflection'] : [],
        attrs: { hp: 1000, speed: 1 },
      })),
    ],
  };
}
function resolve(b: ReturnType<typeof createBattle>, skillId = groupIds[0]) {
  b.submit('caster', {
    type: CommandType.Skill,
    skillId,
    targets: ['enemy2', 'enemy2'],
  });
  for (const unit of b.snapshot().units)
    if (unit.id !== 'caster' && !unit.flags.dead)
      b.submit(unit.id, { type: CommandType.Defend });
  b.lockAndResolve();
}
it('群法按级别限制人数，保留主目标并按实际费用结算', () => {
  for (const skillId of groupIds) {
    for (const [level, count] of [
      [29, 1],
      [30, 2],
      [59, 2],
      [60, 3],
      [180, 3],
    ]) {
      const b = createBattle(input(level));
      expect(
        b.queryCommands('caster').skills.find((s) => s.skillId === skillId)
          ?.targetCount,
      ).toBe(count);
      resolve(b, skillId);
      const damage = b
        .log()
        .filter((e) => e.type === EventType.Damage && e.sourceId === 'caster');
      expect(damage).toHaveLength(count);
      expect(damage[0].targetId).toBe('enemy2');
      expect(new Set(damage.map((e) => e.targetId)).size).toBe(count);
      expect(b.unit('caster').attrs.mp).toBe(80);
    }
  }
});
it('群法遇到反震致死时停止剩余目标和命中', () => {
  const b = createBattle(input(60, [], true));
  resolve(b);
  expect(
    b
      .log()
      .filter((e) => e.type === EventType.Damage && e.sourceId === 'caster'),
  ).toHaveLength(1);
  expect(b.unit('caster').flags.dead).toBe(true);
});

it('法术连击只追加一次同目标半伤法术且不重复付费', () => {
  for (const id of ['beast.spell-combo', 'beast.advanced-spell-combo']) {
    const data = input(60, [id]);
    data.skills = data.skills.map((s) =>
      s.id === id
        ? { ...s, innate: { spellRepeat: { chance: 1, factor: 0.5 } } }
        : s,
    );
    const b = createBattle(data);
    resolve(b);
    const damage = b
      .log()
      .filter((e) => e.type === EventType.Damage && e.sourceId === 'caster');
    expect(damage.map((e) => e.targetId)).toEqual([
      'enemy2',
      'enemy0',
      'enemy1',
      'enemy2',
      'enemy0',
      'enemy1',
    ]);
    expect(damage.map((e) => e.amount)).toEqual([80, 80, 80, 40, 40, 40]);
    expect(b.unit('caster').attrs.mp).toBe(80);
    expect(
      b.log().filter((e) => e.type === EventType.MechanicTriggered),
    ).toHaveLength(1);
  }
});
