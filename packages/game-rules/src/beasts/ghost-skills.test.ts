import { expect, it } from 'vitest';
import { statusesOf } from '@daoyou/combat-core/units';
import { CommandType, StatusCategory } from '@daoyou/combat-core/enums';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { type StatusDef } from '@daoyou/combat-core/types';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { beastDeathIds } from './progression.js';
const extra: StatusDef[] = [
  {
    id: 'ban',
    name: '禁复活',
    kind: 'ban',
    category: StatusCategory.Debuff,
    blocksRevive: true,
    defeatPolicy: 'persistWhenDead',
  },
  { id: 'buff', name: '增益', kind: 'buff', category: StatusCategory.Buff },
  {
    id: 'control',
    name: '控制',
    kind: 'control',
    category: StatusCategory.Control,
  },
];
function input(own = ['beast.ghost'], enemy: string[] = []) {
  return {
    seed: 1,
    versions: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS,
    ruleset: createDaoyouRuleset({
      formulas: {
        normalAttackHitChance: () => 1,
        physicalFluctuationMin: 1,
        physicalFluctuationMax: 1,
        fluctuationMin: 1,
        fluctuationMax: 1,
        defendPhysicalFactor: 1,
        baseDamage: () => 100,
      },
    }),
    skills: BEAST_SKILLS.map((s) =>
      s.id.includes('divine-revival')
        ? { ...s, hooks: s.hooks?.map((h) => ({ ...h, chance: 1 })) }
        : s,
    ),
    statusDefs: [...BEAST_STATUS_DEFS, ...extra],
    units: [
      {
        id: 'beast:pet',
        name: '灵兽',
        kind: 'pet' as const,
        ownerId: 'owner',
        side: 0 as const,
        passives: own,
        attrs: { hp: 1000, mp: 100, maxMp: 100, speed: 100 },
      },
      {
        id: 'reserve',
        name: '后备',
        kind: 'pet' as const,
        ownerId: 'owner',
        side: 0 as const,
        benched: true,
        attrs: { hp: 1000, speed: 90 },
      },
      {
        id: 'owner',
        name: '主人',
        kind: 'player' as const,
        side: 0 as const,
        attrs: { hp: 1000, speed: 80 },
      },
      {
        id: 'enemy',
        name: '敌人',
        kind: 'npc' as const,
        side: 1 as const,
        passives: enemy,
        skills: ['beast.spirit-flame'],
        attrs: { hp: 10000, mp: 1000, speed: 1 },
      },
    ],
  };
}
function turn(
  b: ReturnType<typeof createBattle>,
  attack = false,
  spell = false,
) {
  for (const u of b.snapshot().units)
    if (!u.flags.dead && !u.flags.downed && !u.flags.benched)
      b.submit(
        u.id,
        u.id === 'enemy' && attack
          ? spell
            ? {
                type: CommandType.Skill,
                skillId: 'beast.spirit-flame',
                targets: ['beast:pet'],
              }
            : { type: CommandType.Attack, target: 'beast:pet' }
          : { type: CommandType.Defend },
      );
  b.lockAndResolve();
}
it('魂生延迟复活、屏蔽涅槃并可恢复倒计时', () => {
  for (const id of ['beast.ghost', 'beast.advanced-ghost']) {
    const data = input([id, 'beast.advanced-divine-revival']);
    const b = createBattle(data);
    b.unit('beast:pet').attrs.hp = 50;
    b.unit('beast:pet').attrs.mp = 37;
    b.unit('beast:pet').wound = 200;
    turn(b, true);
    expect(b.unit('beast:pet').flags).toMatchObject({
      dead: true,
      reviveAtRound: 6,
    });
    const restored = restoreBattle(data, b.snapshot(), b.log());
    for (let i = 0; i < 3; i++) {
      turn(b);
      turn(restored);
      expect(b.unit('beast:pet').flags.dead).toBe(true);
    }
    turn(b);
    turn(restored);
    expect(b.unit('beast:pet').flags.dead).toBe(false);
    expect(b.unit('beast:pet').attrs).toMatchObject({ hp: 800, mp: 37 });
    expect(restored.snapshot()).toEqual(b.snapshot());
    expect(restored.log()).toEqual(b.log());
    b.unit('beast:pet').attrs.hp = 50;
    turn(b, true);
    expect(b.unit('beast:pet').flags.reviveAtRound).toBe(11);
    expect(beastDeathIds(b.log())).toEqual(['pet']);
  }
});
it('魂生死亡清除普通增益，禁复活持续到期后才允许复起', () => {
  const b = createBattle(input());
  const pet = b.unit('beast:pet');
  pet.attrs.hp = 1;
  b.applyStatus(pet.id, 'buff', 8);
  b.applyStatus(pet.id, 'ban', 5, 'enemy');
  turn(b, true);
  expect(statusesOf(pet).map(status => status.id)).toEqual(['ban']);
  for (let i = 0; i < 4; i++) turn(b);
  expect(pet.flags.dead).toBe(true);
  turn(b);
  expect(pet.flags.dead).toBe(false);
  expect(statusesOf(pet)).toEqual([]);
});

it('换宠取消等待复活，不在后备复活或出现两只出战宠', () => {
  const b = createBattle(input());
  b.unit('beast:pet').attrs.hp = 1;
  turn(b, true);
  b.submit('owner', { type: CommandType.Summon, petId: 'reserve' });
  b.submit('enemy', { type: CommandType.Defend });
  b.lockAndResolve();
  expect(b.unit('beast:pet').flags).toMatchObject({
    dead: true,
    benched: true,
  });
  expect(b.unit('beast:pet').flags.reviveAtRound).toBeUndefined();
  for (let i = 0; i < 5; i++) turn(b);
  expect(b.unit('beast:pet').flags.dead).toBe(true);
  expect(b.unit('reserve').flags.benched).toBe(false);
});
it('外部治疗与普通复活不能绕过魂生恢复限制', () => {
  const data = input();
  data.skills.push({
    id: 'test.heal',
    name: '治疗',
    tags: [],
    targeting: { side: 'enemy', includeDead: true },
    effects: [
      { type: 'heal', power: 500 },
      { type: 'revive', hp: 500 },
    ],
  });
  data.units.find((u) => u.id === 'enemy')!.skills!.push('test.heal');
  const b = createBattle(data);
  function heal() {
    b.submit('owner', { type: CommandType.Defend });
    if (!b.unit('beast:pet').flags.dead)
      b.submit('beast:pet', { type: CommandType.Defend });
    b.submit('enemy', {
      type: CommandType.Skill,
      skillId: 'test.heal',
      targets: ['beast:pet'],
    });
    b.lockAndResolve();
  }
  b.unit('beast:pet').attrs.hp = 300;
  heal();
  expect(b.unit('beast:pet').attrs.hp).toBe(300);
  b.unit('beast:pet').attrs.hp = 1;
  turn(b, true);
  heal();
  expect(b.unit('beast:pet').flags.dead).toBe(true);
});
