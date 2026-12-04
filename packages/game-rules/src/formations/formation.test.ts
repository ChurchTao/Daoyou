import { SeededRng } from '@daoyou/combat-core/rng';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { formationManual, FORMATIONS } from '@daoyou/game-content/formations';
import {
  FormationEffectsSchema,
  FormationIdSchema,
  FormationSnapshotSchema,
} from '@daoyou/game-domain/formations';
import { describe, expect, it, vi } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import {
  addItems,
  InventoryItemSchema,
  ItemGrantSchema,
} from '../inventory/index.js';
import { inventoryStackIdentity } from '../inventory/stack-key.js';
import { rewardItemName } from '../rewards/items.js';
import {
  canEditFormation,
  compileFormation,
  formationStudy,
  freezeFormation,
  orderedFormationMembers,
} from './index.js';

const members = Array.from(
  { length: 4 },
  (_, index) => `00000000-0000-4000-8000-00000000000${index + 1}`,
);
const selection = { formationId: 'qixing', seats: members } as const;
const owner = members[2];

describe('组队阵法', () => {
  it('十种阵法使用同一个物品定义，只有同阵秘籍共用堆叠键', () => {
    const manuals = FormationIdSchema.options.map(formationManual);
    expect(new Set(manuals.map((item) => item.definitionId)).size).toBe(1);
    expect(
      new Set(
        manuals.map((item) =>
          inventoryStackIdentity(item.definitionId, item.instanceData),
        ),
      ).size,
    ).toBe(10);
    for (const grant of manuals) {
      expect(ItemGrantSchema.parse(grant)).toEqual(grant);
      const { name, seats } = FORMATIONS[grant.instanceData.formationId];
      expect(rewardItemName(grant)).toBe(name);
      expect(new Set(seats.map((seat) => seat.name)).size).toBe(4);
      for (const seat of seats)
        expect(FormationEffectsSchema.safeParse(seat.effects).success).toBe(
          true,
        );
    }
    expect(
      ItemGrantSchema.safeParse({ ...manuals[0], instanceData: undefined })
        .success,
    ).toBe(false);
    expect(
      ItemGrantSchema.safeParse({ ...manuals[0], definitionId: 'unrelated' })
        .success,
    ).toBe(false);
    expect(
      ItemGrantSchema.safeParse({
        ...manuals[0],
        instanceData: { formationId: 'invalid' },
      }).success,
    ).toBe(false);
  });

  it('发放秘籍时保留所载阵法，同阵合并且异阵分开', () => {
    const grants = [
      formationManual('qixing'),
      formationManual('yanxing'),
      formationManual('qixing'),
    ];
    const bag = grants.reduce<ReturnType<typeof addItems>>(
      (items, grant, index) =>
        addItems(
          items,
          grant,
          'bag',
          false,
          () => `manual-${index}`,
          inventoryStackIdentity(grant.definitionId, grant.instanceData),
        ),
      [],
    );
    expect(
      bag.map(({ quantity, instanceData }) => ({ quantity, instanceData })),
    ).toEqual([
      { quantity: 2, instanceData: { formationId: 'qixing' } },
      { quantity: 1, instanceData: { formationId: 'yanxing' } },
    ]);
  });

  it('研习扣一册，已学阵法和库房物品无法再次研习', () => {
    const grant = formationManual('qixing');
    const item = InventoryItemSchema.parse({
      ...grant,
      id: 'manual',
      location: 'bag',
      slotIndex: 1,
      quantity: 2,
      revision: 1,
      stackKey: inventoryStackIdentity(grant.definitionId, grant.instanceData),
    });
    expect(formationStudy(item, [])).toEqual({
      ok: true,
      formationId: 'qixing',
      remaining: [{ ...item, quantity: 1, revision: 2 }],
    });
    expect(formationStudy({ ...item, quantity: 1 }, [])).toMatchObject({
      ok: true,
      remaining: [],
    });
    expect(formationStudy(item, ['qixing']).ok).toBe(false);
    expect(formationStudy({ ...item, location: 'storage' }, []).ok).toBe(false);
  });

  it('只接受同队四角色四席及队内已学阵法，并核对当前队长的参队角色', () => {
    expect(
      freezeFormation(selection, members.slice(0, 3), ['qixing']),
    ).toBeUndefined();
    expect(
      freezeFormation(
        { ...selection, seats: [owner, owner, ...members.slice(0, 2)] },
        members,
        ['qixing'],
      ),
    ).toBeUndefined();
    expect(freezeFormation(selection, members, ['wulei'])).toBeUndefined();
    expect(
      freezeFormation({ ...selection, formationId: null }, members, ['qixing']),
    ).toBeUndefined();
    expect(
      FormationSnapshotSchema.parse(
        freezeFormation(selection, members, ['qixing']),
      ).seats[2],
    ).toMatchObject({ cultivatorId: owner, name: '天权' });
    const roster = members.map((cultivatorId, index) => ({
      userId: `user-${index}`,
      cultivatorId,
    }));
    expect(canEditFormation('user-0', roster[1], roster)).toBe(false);
    expect(canEditFormation('user-1', roster[1], roster)).toBe(true);
    expect(
      canEditFormation('user-1', { ...roster[1], cultivatorId: owner }, roster),
    ).toBe(false);
    expect(
      orderedFormationMembers(
        [members[0], members[2], members[3], 'replacement'],
        members,
      ),
    ).toEqual([members[0], 'replacement', members[2], members[3]]);
  });
});

const spell: SkillDef = {
  id: 'spell',
  name: '法术',
  tags: ['spell'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'spellHit', power: 100 }],
};
const fixed: SkillDef = {
  id: 'fixed',
  name: '固定伤害',
  tags: ['spell'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'fixedHit', power: 100 }],
};
const ruleset = {
  ...daoyouRulesetV6,
  decideCommand: () => ({ type: 'defend' as const }),
  formulas: {
    ...daoyouRulesetV6.formulas,
    fluctuationMin: 1,
    fluctuationMax: 1,
    baseDamage: () => 100,
  },
};
const attrs = { hp: 5000, speed: 100, physicalAtk: 100, physicalDef: 0 };
const units: LineupUnit[] = [
  ...members.map((id, slot): LineupUnit => ({
    id,
    name: id,
    slot,
    kind: 'player',
    side: 0,
    attrs,
  })),
  {
    id: 'lead',
    name: '首发',
    kind: 'pet',
    ownerId: owner,
    side: 0,
    slot: 2,
    attrs: { ...attrs, speed: 150 },
    skills: ['spell', 'fixed'],
  },
  {
    id: 'reserve',
    name: '备宠',
    kind: 'pet',
    ownerId: owner,
    side: 0,
    slot: 2,
    benched: true,
    attrs: { ...attrs, speed: 125 },
    skills: ['spell', 'fixed'],
  },
  {
    id: 'ally-pet',
    name: '队友灵兽',
    kind: 'pet',
    ownerId: members[0],
    side: 0,
    slot: 0,
    attrs,
    skills: ['spell'],
  },
  { id: 'foe', name: '敌人', kind: 'npc', side: 1, slot: 0, attrs },
];
const frozen = freezeFormation(selection, members, ['qixing'])!;
const compiled = compileFormation(frozen, units, 0);
const input = {
  ...compiled,
  skills: [...compiled.skills, spell, fixed],
  statusDefs: [{ id: 'temporary', kind: 'temporary', name: '临时增益' }],
  seed: 17,
  versions: {
    engineVersion: 'combat-v6',
    rulesetVersion: 'test',
    contentVersion: 'test',
    projectionVersion: 'test',
  } as const,
  ruleset,
};

it('首发与备宠独立吃主人阵效，收回换上及恢复都不会重乘', () => {
  const battle = createBattle(input);
  expect(battle.unit(owner).attrs.speed).toBe(92);
  expect(battle.unit('lead').attrs.speed).toBe(138);
  expect(battle.unit('reserve').attrs.speed).toBe(115);
  expect(battle.unit('ally-pet').attrs.speed).toBe(100);
  expect(units.find((unit) => unit.id === 'lead')?.attrs.speed).toBe(150);

  const strike = (host: typeof battle, pet: string, skillId: string) => {
    const start = host.log().length;
    host.submit(pet, { type: 'skill', skillId, targets: ['foe'] });
    host.lockAndResolve();
    return host
      .log()
      .slice(start)
      .find((event) => event.type === 'damage' && event.sourceId === pet);
  };
  expect(strike(battle, 'lead', 'spell')).toMatchObject({ amount: 110 });
  battle.applyStatus('lead', 'temporary', 8);
  battle.submit(owner, { type: 'recall' });
  battle.lockAndResolve();
  expect(battle.unit('lead').statuses).toEqual([]);
  battle.submit(owner, { type: 'summon', petId: 'reserve' });
  battle.lockAndResolve();
  expect(strike(battle, 'reserve', 'spell')).toMatchObject({ amount: 110 });
  expect(strike(battle, 'reserve', 'fixed')).toMatchObject({ amount: 100 });
  battle.submit(owner, { type: 'summon', petId: 'lead' });
  battle.lockAndResolve();
  expect(battle.unit('lead').attrs.speed).toBe(138);
  expect(
    battle.unit('lead').passives.filter((id) => id.startsWith('formation.')),
  ).toHaveLength(1);

  const restored = restoreBattle(input, structuredClone(battle.snapshot()), [
    ...battle.log(),
  ]);
  for (const host of [battle, restored]) {
    host.unit(owner).flags.downed = true;
    host.unit(owner).attrs.hp = 0;
    expect(strike(host, 'lead', 'spell')).toMatchObject({ amount: 110 });
  }
  expect(restored.snapshot()).toEqual(battle.snapshot());
  expect(restored.log()).toEqual(battle.log());
});

it('青雷位修士与灵兽在同一封印命中流程中各自取得 0.90 倍率', () => {
  const seal: SkillDef = {
    id: 'seal',
    name: '封印',
    tags: ['spell', 'seal'],
    targeting: { side: 'enemy' },
    effects: [
      { type: 'applyStatus', statusId: 'sealed', duration: 1, hit: 'seal' },
    ],
  };
  const side = compileFormation(
    freezeFormation({ ...selection, formationId: 'wulei' }, members, [
      'wulei',
    ])!,
    units.map((unit) =>
      unit.id === 'foe' ? { ...unit, skills: [seal.id] } : unit,
    ),
    0,
  );
  const roll = vi.spyOn(SeededRng.prototype, 'chance');
  try {
    const battle = createBattle({
      ...input,
      units: side.units,
      skills: [...side.skills, seal],
      statusDefs: [{ id: 'sealed', name: '封印', kind: 'seal', isSeal: true }],
      ruleset: {
        ...ruleset,
        formulas: { ...ruleset.formulas, sealHitChance: () => 0.6 },
      },
    });
    for (const target of [members[0], 'ally-pet']) {
      roll.mockClear();
      battle.submit('foe', {
        type: 'skill',
        skillId: seal.id,
        targets: [target],
      });
      battle.lockAndResolve();
      expect(
        roll.mock.calls.some(([chance]) => Math.abs(chance - 0.54) < 1e-10),
      ).toBe(true);
    }
  } finally {
    roll.mockRestore();
  }
});

it('九宫以各自面板计算治疗强度，防护席只降低直接物法承伤', () => {
  const side = compileFormation(
    freezeFormation({ ...selection, formationId: 'jiugong' }, members, [
      'jiugong',
    ])!,
    units.map((unit) => {
      if (unit.id === 'foe') return { ...unit, skills: ['spell', 'fixed'] };
      if (unit.id === members[3])
        return { ...unit, attrs: { ...unit.attrs, healPower: 100 } };
      return unit;
    }),
    0,
  );
  const battle = createBattle({
    ...input,
    units: side.units,
    skills: [...side.skills, spell, fixed],
  });
  expect(battle.unit(members[3]).attrs).toMatchObject({
    speed: 103,
    healPower: 108,
  });
  for (const [skillId, expected] of [
    ['spell', 92],
    ['fixed', 100],
  ] as const) {
    const start = battle.log().length;
    battle.submit('foe', { type: 'skill', skillId, targets: ['ally-pet'] });
    battle.lockAndResolve();
    expect(
      battle
        .log()
        .slice(start)
        .find(
          (event) => event.type === 'damage' && event.targetId === 'ally-pet',
        ),
    ).toMatchObject({ amount: expected });
  }
});
