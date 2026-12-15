import { barriersOf, placeBarrierInstance } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { CommandType, DamageKind, EffectType, EventType, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { BEAST_SKILLS } from '@daoyou/game-content/beasts';
import { beastDeathIds } from './progression.js';

const ruleset = createDaoyouRuleset({
  formulas: {
    normalAttackHitChance: () => 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
    fluctuationMin: 1,
    fluctuationMax: 1,
    defendPhysicalFactor: 1,
    baseDamage: ({ kind, power, source }) =>
      kind === DamageKind.Fixed
        ? Math.max(1, power)
        : kind === DamageKind.Physical
          ? source.attrs.physicalAtk
          : source.attrs.magicAtk,
  },
});
const hit: SkillDef = {
  id: 'test.physical',
  name: '物攻',
  tags: [SkillTag.Physical],
  targeting: { side: TargetSide.Enemy, count: 1 },
  effects: [{ type: EffectType.Strike, kind: 'physical' }],
};
const magic: SkillDef = {
  ...hit,
  id: 'test.spell',
  tags: [SkillTag.Spell],
  effects: [{ type: EffectType.Strike, kind: 'spell' }],
};
function create(
  own: string[] = [],
  enemy: string[] = [],
  forced = false,
  seed = 1,
) {
  const skills = BEAST_SKILLS.map(skill => forced && (own.includes(skill.id) || enemy.includes(skill.id))
    ? { ...skill, hooks: skill.hooks?.map(hook => hook.chance === undefined ? hook : { ...hook, chance: 1 }) }
    : skill);
  return createBattle({
    seed,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset,
    skills: [...skills, hit, magic],
    statusDefs: [
      {
        id: 'test.no-revive',
        name: '禁复活',
        kind: 'test.no-revive',
        blocksRevive: true,
      },
    ],
    units: [
      {
        id: 'beast:pet',
        name: '灵兽',
        kind: 'pet',
        ownerId: 'owner',
        side: 0,
        passives: own,
        skills: [hit.id, magic.id],
        attrs: {
          hp: 500,
          maxHp: 1000,
          speed: 100,
          physicalAtk: 100,
          magicAtk: 100,
        },
      },
      {
        id: 'enemy',
        name: '敌方',
        kind: 'npc',
        side: 1,
        passives: enemy,
        skills: [hit.id, magic.id],
        attrs: {
          hp: 1000,
          maxHp: 1000,
          speed: 10,
          physicalAtk: 100,
          magicAtk: 100,
        },
      },
      {
        id: 'owner',
        name: '主人',
        kind: 'player',
        side: 0,
        attrs: { hp: 1000, speed: 1 },
      },
    ],
  });
}
function resolve(
  b: ReturnType<typeof create>,
  actor = 'beast:pet',
  spell = false,
  basic = false,
) {
  const target = actor === 'enemy' ? 'beast:pet' : 'enemy';
  b.submit(actor, basic ? {type: CommandType.Attack, target} : {
    type: CommandType.Skill,
    skillId: spell ? magic.id : hit.id,
    targets: [target],
  });
  b.submit(target, { type: CommandType.Defend });
  b.submit('owner', { type: CommandType.Defend });
  b.lockAndResolve();
}
function barrier(b: ReturnType<typeof create>, id: string, power: number) {
  placeBarrierInstance(b.unit(id), {
    id: 'test.shield',
    kind: 'test',
    name: '护盾',
    current: power,
    remainingRounds: 10,
    appliedRound: 1,
    sourceId: id,
  });
}

describe('第二批经典传承灵印的真实内核交互', () => {
  it('噬血扣除护盾、排除过量伤害，且不能超出可恢复上限', () => {
    const shield = create(['beast.lifesteal']);
    barrier(shield, 'enemy', 60);
    resolve(shield);
    expect(shield.unit('beast:pet').attrs.hp).toBe(510);
    const lethal = create(['beast.lifesteal']);
    lethal.unit('enemy').attrs.hp = 20;
    resolve(lethal);
    expect(lethal.unit('beast:pet').attrs.hp).toBe(505);
    const capped = create(['beast.lifesteal']);
    capped.unit('beast:pet').attrs.hp = 899;
    capped.unit('beast:pet').wound = 100;
    resolve(capped);
    expect(capped.unit('beast:pet').attrs.hp).toBe(900);
  });
  it('反震不递归、阻止连击、不对护盾部分和过量伤害反震', () => {
    const both = create(
      ['beast.reflection', 'beast.combo'],
      ['beast.reflection'],
      true,
    );
    resolve(both, 'beast:pet', false, true);
    expect(both.log().filter((e) => e.type === EventType.Damage)).toHaveLength(
      2,
    );
    const shield = create([], ['beast.reflection'], true);
    barrier(shield, 'enemy', 60);
    resolve(shield);
    expect(shield.unit('beast:pet').attrs.hp).toBe(490);
    const tiny = create([], ['beast.reflection'], true);
    barrier(tiny, 'enemy', 97);
    resolve(tiny);
    expect(tiny.unit('beast:pet').attrs.hp).toBe(500);
    expect(tiny.log().filter(event => event.type === EventType.Damage)).toHaveLength(1);
    const full = create([], ['beast.reflection'], true);
    barrier(full, 'enemy', 100);
    resolve(full);
    expect(full.unit('beast:pet').attrs.hp).toBe(500);
    const lethal = create([], ['beast.reflection'], true);
    lethal.unit('enemy').attrs.hp = 20;
    resolve(lethal);
    expect(lethal.unit('beast:pet').attrs.hp).toBe(495);
  });
  it('涅槃重生在致命伤后结算并保留后续触发机会', () => {
    for (const [id, hp] of [
      ['beast.divine-revival', 600],
      ['beast.advanced-divine-revival', 1000],
    ] as const) {
      const b = create([id], [], true);
      b.unit('beast:pet').attrs.hp = 1;
      resolve(b, 'enemy');
      expect(b.unit('beast:pet').attrs.hp).toBe(hp);
      expect(b.unit('beast:pet').flags.dead).toBe(false);
      expect(beastDeathIds(b.log())).toEqual([]);
      b.unit('enemy').attrs.physicalAtk = 2000;
      resolve(b, 'enemy');
      expect(b.unit('beast:pet').attrs.hp).toBe(hp);
      expect(
        b.log().filter((e) => e.type === EventType.UnitRevived),
      ).toHaveLength(2);
    }
  });
  it('涅槃重生受禁复活与伤势限制，非致命伤害不触发', () => {
    const blocked = create(['beast.divine-revival'], [], true);
    blocked.unit('beast:pet').attrs.hp = 1;
    blocked.applyStatus('beast:pet', 'test.no-revive', 5);
    resolve(blocked, 'enemy');
    expect(beastDeathIds(blocked.log())).toEqual(['pet']);
    expect(blocked.unit('beast:pet').attrs.hp).toBe(0);
    const wounded = create(['beast.advanced-divine-revival'], [], true);
    wounded.unit('beast:pet').attrs.hp = 1;
    wounded.unit('beast:pet').wound = 200;
    resolve(wounded, 'enemy');
    expect(wounded.unit('beast:pet').attrs.hp).toBe(800);
    const safe = create(['beast.divine-revival'], [], true);
    resolve(safe, 'enemy');
    expect(safe.log().some((e) => e.type === EventType.UnitRevived)).toBe(
      false,
    );
  });
});

describe('第三阶段：慧根、偷袭、耐法', () => {
  it('偷袭阻止指定受击效果并保留涅槃重生', () => {
    for (const retaliation of [
      'beast.counter',
      'beast.advanced-counter',
      'beast.reflection',
      'beast.advanced-reflection',
    ]) {
      for (const [id, damage] of [
        ['beast.sneak-attack', 105],
        ['beast.advanced-sneak-attack', 110],
      ] as const) {
        const b = create([id], [retaliation, 'beast.divine-revival'], true);
        resolve(b);
        expect(b.unit('enemy').attrs.hp).toBe(1000 - damage);
        expect(b.unit('beast:pet').attrs.hp).toBe(500);
        b.unit('enemy').attrs.hp = 1;
        resolve(b);
        expect(b.unit('enemy').attrs.hp).toBe(600);
        expect(
          b
            .log()
            .filter(
              (e) => e.type === EventType.Damage && e.sourceId === 'enemy',
            ),
        ).toHaveLength(0);
      }
    }
  });
});
