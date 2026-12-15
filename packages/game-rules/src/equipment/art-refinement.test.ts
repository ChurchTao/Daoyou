import { appendStatusInstance, barriersOf, placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { automaticCommands } from '../combat/auto.js';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import { describe, expect, it } from 'vitest';
import { CommandType, EffectType, EventType, SkillTag, StatusCategory, TargetSide } from '@daoyou/combat-core/enums';
import { createBattle } from '@daoyou/combat-core/session';
import { type SkillDef, type StatusDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_ARTS_V1, DAO_RAGE_RESOURCE_ID } from '@daoyou/game-content/equipment/special';

const art = (id: string) =>
  DAO_EQUIPMENT_ARTS_V1.find((a) => a.id === `dao_equipment.art.${id}`)!;
const idle: SkillDef = {
  id: 'test.idle',
  name: '停手',
  tags: [SkillTag.Support],
  targeting: { side: TargetSide.Self },
  effects: [],
};
const hit = (kind: 'physical' | 'spell' | 'fixed'): SkillDef => ({
  id: `test.${kind}`,
  name: kind,
  tags: [],
  targeting: { side: TargetSide.Enemy },
  effects: [
    {
      type:
        kind === 'physical'
          ? EffectType.PhysicalHit
          : kind === 'spell'
            ? EffectType.SpellHit
            : EffectType.FixedHit,
      power: 100,
    },
  ],
});
const ruleset = createDaoyouRuleset({
  formulas: {
    fluctuationMin: 1,
    fluctuationMax: 1,
    physicalFluctuationMin: 1,
    physicalFluctuationMax: 1,
    normalAttackHitChance: () => 1,
  },
});
function battle(statusDefs: StatusDef[] = [], extras: SkillDef[] = []) {
  return createBattle({
    seed: 17,
    versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    ruleset,
    skills: [
      ...DAO_EQUIPMENT_ARTS_V1.map((a) => a.skill),
      idle,
      hit('physical'),
      hit('spell'),
      hit('fixed'),
      ...extras,
    ],
    statusDefs: [
      ...DAO_EQUIPMENT_ARTS_V1.flatMap((a) => a.statusDefs ?? []),
      ...statusDefs,
    ],
    units: ['source', 'ally', 'beast', 'bench', 'enemy', 'enemy2'].map(
      (id, i) => ({
        id,
        name: id,
        side: i < 4 ? 0 : 1,
        kind: i === 2 || i === 3 ? 'pet' : 'player',
        ...(i === 2 || i === 3 ? { ownerId: 'source' } : {}),
        benched: i === 3,
        skills: [
          ...DAO_EQUIPMENT_ARTS_V1.map((a) => a.skill.id),
          idle.id,
          'test.physical',
          'test.spell',
          'test.fixed',
          ...extras.map((s) => s.id),
        ],
        resources: [
          { id: DAO_RAGE_RESOURCE_ID, name: '战意', current: 150, max: 150 },
        ],
        attrs: {
          hp: 1000,
          maxHp: 10000 + i * 1000,
          mp: 50,
          maxMp: 100,
          healPower: 900,
          speed: 100 - i * 10,
          physicalAtk: 500,
          magicAtk: 500,
          physicalDef: 100,
          magicDef: 100,
        },
      }),
    ),
  });
}
type Battle = ReturnType<typeof battle>;
function round(b: Battle, caster: string, skillId: string, target: string) {
  for (const u of b.state.units) {
    if (u.flags.benched || u.flags.downed || u.flags.dead) continue;
    b.submit(u.id, {
      type: CommandType.Skill,
      skillId: u.id === caster ? skillId : idle.id,
      targets: [u.id === caster ? target : u.id],
    });
  }
  b.lockAndResolve();
}
function seed(b: Battle, unit: string, def: StatusDef) {
  appendStatusInstance(b.unit(unit), {
    id: def.id,
    kind: def.kind,
    sourceId: 'enemy',
    remainingRounds: 20,
    appliedRound: 0,
    attrMods: {},
    speedMod: 0,
    damageTakenPhysical: def.damageTakenPhysical ?? 1,
    damageTakenSpell: def.damageTakenSpell ?? 1,
    healTaken: def.healTaken ?? 1,
    healDealt: 1,
    stacks: 1,
  });
}
const suppress: StatusDef = {
  id: 'test.seal',
  name: '封法',
  kind: 'tianyan.status.seal',
  category: StatusCategory.Control,
  sealScope: 'skills',
};
const debuff: StatusDef = {
  id: 'test.debuff',
  name: '减疗',
  kind: 'test.healing',
  category: StatusCategory.Debuff,
  healTaken: 0.5,
};

describe('refined equipment arts', () => {
  it('封印下器诀托管选取合法指令并在出手时复核', () => {
    for (const [scope, expected] of [
      ['skills', 'art'],
      ['attackAndSkills', 'art'],
      ['attack', 'skill'],
      ['arts', 'skill'],
      ['all', 'skip'],
    ] as const) {
      const seal: StatusDef = {
        id: 'seal',
        kind: 'seal',
        name: '封印',
        sealScope: scope,
      };
      const b = battle([seal]);
      const sword = art('diefeng').skill;
      const move = hit('physical');
      b.unit('source').skills = [sword.id, move.id];
      b.applyStatus('source', seal.id, 3, 'enemy');
      const state = b.snapshot();
      state.versions.autoPolicyVersion = AUTO_POLICY_VERSION;
      const [entry] = automaticCommands(
        state,
        'source',
        [move, sword],
        (id) => b.queryCommands(id),
        {
          statusDefs: [seal],
          strategies: {
            source: {
              version: 1,
              fallback: 'defend',
              rules: [move, sword].map((skill) => ({
                conditions: [],
                action: { type: 'skill', skillId: skill.id },
                target: 'best',
              })),
            },
          },
        },
      );
      expect(entry.command).toMatchObject(
        expected === 'skip'
          ? { type: 'defend' }
          : { type: 'skill', skillId: expected === 'art' ? sword.id : move.id },
      );
      b.submit('source', entry.command);
      b.lockAndResolve();
      expect(b.unit('source').skillUses?.[sword.id] ?? 0).toBe(
        expected === 'art' ? 1 : 0,
      );
      expect(b.unit('source').skillUses?.[move.id] ?? 0).toBe(
        expected === 'skill' ? 1 : 0,
      );
      if (expected === 'skip')
        expect(b.log()).toContainEqual(
          expect.objectContaining({
            type: 'actionSkip',
            unitId: 'source',
            reason: 'seal-all',
          }),
        );
    }
  });

  it('group cleanse heals each active ally by its own maximum, retains debuffs, excludes bench', () => {
    const b = battle([suppress, debuff]);
    for (const id of ['source', 'ally', 'beast', 'bench']) {
      seed(b, id, suppress);
      seed(b, id, debuff);
    }
    round(b, 'source', art('chengtian').skill.id, 'ally');
    for (const id of ['source', 'ally', 'beast']) {
      expect(b.unit(id).attrs.hp).toBe(
        1000 + b.unit(id).attrs.maxHp * 0.15 * 0.5,
      );
      expect(statusesOf(b.unit(id)).map((s) => s.id)).toEqual([debuff.id]);
    }
    expect(b.unit('bench').attrs.hp).toBe(1000);
    expect(statusesOf(b.unit('bench'))).toHaveLength(2);
  });
  it('strong status survives weaker group cast and persists beyond ordinary durations', () => {
    const b = battle();
    round(b, 'source', art('hanyue').skill.id, 'ally');
    round(b, 'source', art('hanyueyin').skill.id, 'source');
    expect(statusesOf(b.unit('ally')).map((s) => s.id)).toEqual([
      art('hanyue').statusDefs![0].id,
    ]);
    for (let i = 0; i < 6; i++) round(b, 'source', idle.id, 'source');
    expect(statusesOf(b.unit('ally'))).toHaveLength(1);
  });
  it('revives to 20%, obeys reduced healing and blocks forbidden revival', () => {
    const ban = {
      ...suppress,
      id: 'test.ban',
      sealScope: undefined,
      blocksRevive: true,
      persistWhenDowned: true,
    };
    for (const blocked of [false, true]) {
      const b = battle([ban, debuff]);
      const u = b.unit('ally');
      u.attrs.hp = 0;
      u.flags.downed = true;
      seed(b, 'ally', debuff);
      if (blocked) seed(b, 'ally', ban);
      round(b, 'source', art('huanhun').skill.id, 'ally');
      expect(u.attrs.hp).toBe(blocked ? 0 : 1100);
      expect(u.flags.downed).toBe(blocked);
    }
  });
  it('mass revival skips forbidden targets and charges self only after revival', () => {
    const ban: StatusDef = {
      id: 'ban',
      kind: 'ban',
      name: '禁复活',
      blocksRevive: true,
      persistWhenDowned: true,
    };
    const b = battle([ban]);
    const source = b.unit('source');
    source.attrs.hp = 5000;
    for (const id of ['ally', 'beast']) {
      b.unit(id).attrs.hp = 0;
      b.unit(id).flags.downed = true;
    }
    seed(b, 'beast', ban);
    b.unit('ally').wound = 2000;
    round(b, 'source', art('due').skill.id, 'ally');
    expect(b.unit('ally').attrs.hp).toBe(9000);
    expect(b.unit('beast').attrs.hp).toBe(0);
    expect(source.attrs.hp).toBe(1000);
    expect(source.attrs.mp).toBe(0);
    expect(source.resources[0].current).toBe(0);
    expect(b.unit('bench').attrs.hp).toBe(1000);
    const events = b.log();
    expect(
      events.findIndex((e) => e.type === EventType.UnitRevived),
    ).toBeLessThan(events.findIndex((e) => e.type === EventType.HpCost));
  });
  it('器诀按实际气血损失且排除护盾伤害扣蓝', () => {
    for (const shield of [0, 100, 10000]) {
      const b = battle();
      const u = b.unit('enemy');
      u.attrs.mp = u.attrs.maxMp = 10000;
      if (shield)
        placeBarrierInstance(u, {
          id: 'shield',
          name: '护盾',
          kind: 'shield',
          current: shield,
          remainingRounds: 5,
          sourceId: u.id,
          appliedRound: 0,
        });
      round(b, 'source', art('cuiling').skill.id, 'enemy');
      expect(10000 - u.attrs.mp).toBe(1000 - u.attrs.hp);
    }
  });
  it('rechecks revival eligibility after a faster enemy forbids the selected target', () => {
    const ban: StatusDef = {
      id: 'test.ban',
      kind: 'ban',
      name: '禁复活',
      blocksRevive: true,
      persistWhenDowned: true,
    };
    const forbid: SkillDef = {
      id: 'test.forbid',
      name: '封魂',
      tags: [SkillTag.Support],
      targeting: { side: TargetSide.Enemy, includeDowned: true },
      effects: [
        { type: EffectType.ApplyStatus, statusId: ban.id, duration: 3 },
      ],
    };
    const b = battle([ban], [forbid]);
    b.unit('source').attrs.hp = 5000;
    b.unit('enemy').attrs.speed = 200;
    b.unit('ally').attrs.hp = 0;
    b.unit('ally').flags.downed = true;
    expect(
      b
        .queryCommands('source')
        .skills.find((s) => s.skillId === art('due').skill.id)?.canExecuteNow,
    ).toBe(true);
    for (const u of b.state.units) {
      if (u.flags.benched || u.flags.downed) continue;
      b.submit(u.id, {
        type: CommandType.Skill,
        skillId:
          u.id === 'source'
            ? art('due').skill.id
            : u.id === 'enemy'
              ? forbid.id
              : idle.id,
        targets: [u.id === 'source' || u.id === 'enemy' ? 'ally' : u.id],
      });
    }
    b.lockAndResolve();
    expect(b.unit('source').resources[0].current).toBe(150);
    expect(b.unit('source').attrs.hp).toBe(5000);
    expect(b.unit('source').attrs.mp).toBe(50);
    expect(b.unit('ally').flags.downed).toBe(true);
  });
});
