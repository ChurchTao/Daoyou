import type { SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import {
  appendStatusInstance,
  canCollectCommand,
  statusesOf,
} from '@daoyou/combat-core/units';
import { BAILU_V6_DEFINITION } from '@daoyou/game-content/sects/bailu';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../combat/arena.js';
import {
  chooseInvasionEnemyCommands,
  INVASION_TAIQING_SKILL_ID,
} from './commands.js';
import { compileInvasionEncounter } from './encounter.js';

const skillId = INVASION_TAIQING_SKILL_ID;
const soul = BAILU_V6_DEFINITION.statuses.find(
  ({ id }) => id === 'bailu.status.soul',
)!;
const memory = BAILU_V6_DEFINITION.statuses.find(
  ({ id }) => id === 'bailu.status.memory',
)!;
const undispellable: StatusDef = {
  ...soul,
  id: 'test.fixed-seal',
  kind: 'test.fixed-seal',
  dispellable: false,
};
const artSeal: StatusDef = {
  ...soul,
  id: 'test.art-seal',
  kind: 'test.art-seal',
  sealScope: 'arts',
};
const rest: StatusDef = { id: 'rest', kind: 'rest', name: '休息', selfRestriction: 'rest' };
const slow: StatusDef = {
  id: 'test.slow',
  kind: 'test.slow',
  name: '迟缓',
  category: 'debuff',
};
const dispel: SkillDef = {
  id: 'test.dispel',
  name: '解封',
  tags: ['support'],
  targeting: { side: 'enemy' },
  effects: [
    {
      type: 'changeStatuses',
      selection: { match: { statusIds: [soul.id] } },
      change: { operation: 'remove' },
    },
  ],
};

function apply(unit: Unit, status: StatusDef) {
  appendStatusInstance(unit, {
    id: status.id,
    kind: status.kind,
    sourceId: 'player',
    appliedRound: 0,
    remainingRounds: 5,
    stacks: 1,
    speedMod: 0,
    attrMods: {},
    damageTakenPhysical: 1,
    damageTakenSpell: 1,
    healTaken: 1,
    healDealt: 1,
  });
}

function fixture() {
  const encounter = compileInvasionEncounter('金丹', 19, 7);
  const battle = arenaBattle({
    seed: 7,
    invasion: { teamId: 'test', wave: 19, endsAt: 0 },
    skills: [...encounter.skills, dispel],
    statusDefs: [
      ...encounter.statusDefs, rest,
      soul,
      memory,
      undispellable,
      artSeal,
      slow,
    ],
    units: [
      {
        id: 'player',
        name: '修士',
        side: 0,
        kind: 'player',
        attrs: { hp: 100_000, speed: 100_000 },
        skills: [dispel.id],
      },
      ...encounter.units,
    ],
  });
  const unitsOfRank = (rank: string) =>
    encounter.units.flatMap(({ id }) => {
      const source = encounter.sources[id];
      return source.kind === 'template' && source.rank === rank
        ? [battle.unit(id)]
        : [];
    });
  const commands = () => {
    const state = battle.snapshot();
    const enemies = state.units
      .filter((unit) => unit.side === 1 && canCollectCommand(unit, true))
      .map((unit) => ({
        unit,
        plan: encounter.plans[unit.id],
        source: encounter.sources[unit.id],
      }));
    return chooseInvasionEnemyCommands(state, enemies.reverse(), (id) =>
      battle.queryCommands(id, 'preselect'),
    );
  };
  return {
    battle,
    encounter,
    leader: unitsOfRank('leader')[0],
    elites: unitsOfRank('elite'),
    ordinary: unitsOfRank('ordinary'),
    commands,
  };
}

const castsTaiqing = ({
  command,
}: ReturnType<ReturnType<typeof fixture>['commands']>[number]) =>
  command.type === 'skill' && command.skillId === skillId;

describe('古魔太清诀', () => {
  it('只由主怪和精英获得，门槛按仍在场的受封怪物去重计数', () => {
    const { battle, encounter, leader, elites, ordinary, commands } = fixture();
    for (const unit of [leader, ...elites]) {
      expect(unit.skills).toContain(skillId);
      expect(encounter.appearances[unit.id].enemyHints?.actions).toContainEqual(
        expect.stringContaining('太清诀'),
      );
    }
    for (const unit of ordinary) expect(unit.skills).not.toContain(skillId);
    const [first, second, third, fourth] = ordinary;
    apply(first, soul);
    apply(first, memory);
    apply(second, soul);
    apply(third, undispellable);
    apply(third, slow);
    apply(fourth, soul);
    fourth.flags.dead = true;
    apply(battle.unit('player'), soul);
    expect(commands().some(castsTaiqing)).toBe(false);

    apply(third, soul);
    expect(commands().filter(castsTaiqing)).toEqual([
      {
        unitId: leader.id,
        command: {
          type: 'skill',
          skillId,
          targets: [first.id, second.id, third.id],
        },
      },
    ]);
  });

  it('主怪花一次正常行动无耗解开全阵可驱散封印，包括自身与第四只', () => {
    const { battle, leader, elites, ordinary, commands } = fixture();
    const sealed = [leader, ...ordinary.slice(0, 3)];
    for (const unit of sealed) apply(unit, soul);
    apply(sealed[1], memory);
    apply(sealed[1], slow);
    apply(sealed[2], undispellable);
    leader.attrs.mp = 0;
    expect(
      battle
        .queryCommands(leader.id)
        .skills.find((skill) => skill.skillId === skillId)?.costs,
    ).toMatchObject({ mp: 0, hp: 0, resources: [] });
    const chosen = commands();
    expect(chosen.filter(castsTaiqing).map(({ unitId }) => unitId)).toEqual([
      leader.id,
    ]);
    expect(chosen.some(({ unitId }) => unitId === elites[0].id)).toBe(true);
    for (const { unitId, command } of chosen) battle.submit(unitId, command);
    battle.submit('player', { type: 'defend' });
    battle.lockAndResolve();

    expect(
      sealed.map((unit) =>
        statusesOf(battle.unit(unit.id)).map((status) => status.id),
      ),
    ).toEqual([[], [slow.id], [undispellable.id], []]);
    expect(battle.unit(leader.id).attrs.mp).toBe(0);
    expect(battle.unit(leader.id).skillUses?.[skillId]).toBe(1);
    expect(
      battle
        .log()
        .filter(
          (event) => event.type === 'actionStart' && event.unitId === leader.id,
        ),
    ).toEqual([
      expect.objectContaining({
        command: expect.objectContaining({ type: 'skill', skillId }),
      }),
    ]);
    for (const unit of sealed.slice(0, 3)) apply(battle.unit(unit.id), soul);
    expect(
      commands()
        .filter(castsTaiqing)
        .map(({ unitId }) => unitId),
    ).toEqual([leader.id]);
  });

  it.each(['dead', 'art-sealed', 'resting'] as const)(
    '主怪 %s 时只由一名可施放的精英补位',
    (blocked) => {
      const { leader, elites, ordinary, commands } = fixture();
      expect(elites.length).toBeGreaterThanOrEqual(2);
      for (const unit of ordinary.slice(0, 3)) apply(unit, soul);
      if (blocked === 'dead') leader.flags.dead = true;
      else if (blocked === 'art-sealed') apply(leader, artSeal);
      else apply(leader, rest);
      apply(elites[0], rest);
      expect(
        commands()
          .filter(castsTaiqing)
          .map(({ unitId }) => unitId),
      ).toEqual([elites[1].id]);
    },
  );

  it('速度更快的单位先解除第三个封印时，太清诀重新判定并取消解封', () => {
    const { battle, leader, ordinary, commands } = fixture();
    const [first, second, third] = ordinary;
    for (const unit of [first, second, third]) apply(unit, soul);
    const chosen = commands();
    expect(chosen.filter(castsTaiqing)).toHaveLength(1);
    for (const { unitId, command } of chosen) battle.submit(unitId, command);
    battle.submit('player', {
      type: 'skill',
      skillId: dispel.id,
      targets: [third.id],
    });
    battle.lockAndResolve();

    expect(
      statusesOf(battle.unit(first.id)).map((status) => status.id),
    ).toContain(soul.id);
    expect(
      statusesOf(battle.unit(second.id)).map((status) => status.id),
    ).toContain(soul.id);
    expect(
      statusesOf(battle.unit(third.id)).map((status) => status.id),
    ).not.toContain(soul.id);
    expect(battle.log()).toContainEqual(
      expect.objectContaining({
        type: 'actionFailed',
        unitId: leader.id,
        reason: 'skill-condition',
      }),
    );
    expect(battle.unit(leader.id).skillUses?.[skillId]).toBeUndefined();
  });
});
