import { placeBarrierInstance, statusesOf } from '@daoyou/combat-core/units';
import { createHash } from 'node:crypto';
import { createBattle, effectiveAttrs } from '@daoyou/combat-core';
import type {
  Command,
  LineupUnit,
  SkillDef,
  StatusDef,
} from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { DAO_RAGE_RESOURCE_ID as Rage } from '@daoyou/game-content/equipment/special';
import {
  DALEIYIN_PATH_ID as Path,
  DALEIYIN_SKILL_ID as Skill,
  DALEIYIN_STATUS_ID as Status,
  DALEIYIN_V6_DEFINITION as definition,
} from '@daoyou/game-content/sects/daleiyin';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { AUTO_POLICY_VERSION, automaticCommands } from '../combat/auto.js';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileCurrentSectCombatV6 } from './index.js';
import { canSelectMeridianNode } from './meridian-selection.js';

const seal: StatusDef = {
  id: 'test.seal',
  kind: 'test.seal',
  name: '试封',
  school: 'test',
  category: 'control',
  isSeal: true,
  sealScope: 'skills',
};
const special: StatusDef = {
  ...seal,
  name: '试镇',
  id: 'test.special',
  kind: 'test.special',
  transferable: true,
  dispellable: false,
};
const weaken: StatusDef = {
  id: 'test.weaken',
  kind: 'test.weaken',
  name: '试弱',
  category: 'debuff',
};
const lock: StatusDef = {
  id: 'test.lock',
  kind: 'test.lock',
  name: '试禁',
  category: 'debuff',
  blocksRevive: true,
  dispellable: false,
  persistWhenDowned: true,
};
const strike: SkillDef = {
  id: 'test.strike',
  name: '试伤',
  tags: ['spell'],
  targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'fixed', power: 1000 }],
};

function project(pathId: string, picks: number[], level = 90) {
  const path = definition.paths.find((path) => path.id === pathId)!;
  const progress = createEmptySectCombatProgressV6(
    definition.id,
    pathId,
    Object.fromEntries(definition.methods.map((method) => [method.id, level])),
  );
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(
    (loadout) => loadout.pathId === pathId,
  )!.nodeIds = picks.map(
    (slot, index) =>
      path.nodes.find((node) => node.layer === index + 1 && node.slot === slot)!
        .id,
  );
  const compiled = compileCurrentSectCombatV6({
    progress,
    characterLevel: 180,
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.projection;
}

function ally(
  id: string,
  slot: number,
  kind: 'player' | 'pet' = 'player',
): LineupUnit {
  return {
    id,
    name: id,
    kind,
    side: 0,
    slot,
    level: 90,
    attrs: { hp: 6000, maxHp: 6000, speed: 100, physicalDef: 460 },
    resources: [{ id: Rage, current: 0, max: 150 }],
  };
}

function fixture(
  path: string = Path.Mercy,
  picks: number[] = [],
  extraUnits: LineupUnit[] = [ally('a', 1)],
  level = 90,
  ruleset = daoyouRulesetV6,
) {
  const projection = project(path, picks, level);
  const skills = [...projection.skills, strike];
  const statusDefs = [...projection.statusDefs, seal, special, weaken, lock];
  const battle = createBattle({
    ruleset,
    seed: 31,
    skills,
    statusDefs,
    versions: {
      ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      autoPolicyVersion: AUTO_POLICY_VERSION,
    },
    units: [
      {
        id: 's',
        name: '大雷音宗',
        kind: 'player',
        side: 0,
        slot: 0,
        level: 180,
        tags: projection.unitTags,
        skills: projection.activeSkillIds,
        passives: projection.passiveSkillIds,
        skillLevels: projection.skillLevels,
        skillOverrides: projection.skillOverrides,
        attrs: {
          hp: 9000,
          maxHp: 9000,
          mp: 1000,
          maxMp: 1000,
          speed: 1000,
          healPower: 180,
        },
        resources: [{ id: Rage, current: 130, max: 150 }],
      },
      ...extraUnits,
      {
        id: 'e',
        name: '对手',
        kind: 'player',
        side: 1,
        slot: 0,
        skills: [strike.id],
        attrs: { hp: 10000, maxHp: 10000, speed: 10 },
      },
    ],
  });
  return { battle, skills, statusDefs };
}
const cast = (skillId: string, ...targets: string[]): Command => ({
  type: 'skill',
  skillId,
  targets,
});
type Battle = ReturnType<typeof createBattle>;
function round(battle: Battle, commands: Record<string, Command>, replay?: Parameters<Battle['lockAndResolve']>[0]) {
  for (const unit of battle.state.units)
    if (!unit.flags.downed || commands[unit.id])
      battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  battle.lockAndResolve(replay);
}
function down(battle: Battle, id: string) {
  const target = battle.unit(id);
  target.attrs.hp = 0;
  target.flags.downed = true;
}
const option = (battle: Battle, id: string) =>
  battle
    .queryCommands('s', 'current')
    .skills.find((skill) => skill.skillId === id)!;

describe('大雷音宗', () => {
  it.each([
    [1, 3], [59, 3], [60, 4], [69, 4], [70, 5], [89, 5], [90, 6], [180, 6],
  ])('寂灭雷音心法 %i 级按实际锁定的 %i 名敌人报价和扣费', (level, targets) => {
    const enemies = Array.from({ length: 6 }, (_, i) => ({
      ...ally('t' + i, i + 1), side: 1 as const,
    }));
    const { battle } = fixture(Path.Mercy, [], enemies, level);
    const source = battle.unit('s');
    source.attrs.magicAtk = 500;
    const mp = 28 + 16 * targets;
    source.attrs.mp = mp - 1;
    expect(option(battle, Skill.Bell)).toMatchObject({
      targetCount: targets, costs: { mp }, canExecuteNow: false,
    });
    source.attrs.mp = mp;
    expect(option(battle, Skill.Bell).canExecuteNow).toBe(true);
    round(battle, { s: cast(Skill.Bell, 't5') });
    const hits = battle.log().filter(e => e.type === 'damage' && e.sourceId === 's');
    expect(hits).toHaveLength(targets);
    expect(hits[0]).toMatchObject({ targetId: 't5' });
    expect(battle.log().filter(e => e.type === 'statusApplied' && e.statusId === Status.Bell))
      .toMatchObject([{ unitId: 't5' }]);
    expect(source.attrs.mp).toBe(0);
  });

  it('寂灭雷音首目标全额吸收时，副目标掉血也不会触发春雷余响', () => {
    const { battle } = fixture(Path.Vigil, [2, 2, 2, 1], [{ ...ally('t', 1), side: 1 }]);
    battle.unit('s').attrs.magicAtk = 500;
    placeBarrierInstance(battle.unit('e'), {
      id: 'test.shield', kind: 'test.shield', name: '护盾', current: 2000,
      remainingRounds: 2, sourceId: 'e', appliedRound: 1, damageKinds: ['spell'],
    });
    round(battle, { s: cast(Skill.Bell, 'e') });
    expect(battle.unit('e').attrs.hp).toBe(10000);
    expect(battle.unit('t').attrs.hp).toBeLessThan(6000);
    expect(battle.log().filter(e => e.type === 'statusApplied' &&
      (e.statusId === Status.Bell || e.statusId === Status.StrongBell))).toHaveLength(0);
  });

  it.each([[400, 373, 280], [2000, 146, 113]])(
    '寂灭雷音对法防 %i 的主副目标先扣防保底，再算附伤、倍率和修炼',
    (magicDef, primary, secondary) => {
      const { battle } = fixture(Path.Mercy, [], [{ ...ally('t', 1), side: 1 }], 90, {
        ...daoyouRulesetV6,
        formulas: { ...daoyouRulesetV6.formulas, fluctuationMin: 1, fluctuationMax: 1 },
      });
      const source = battle.unit('s');
      source.attrs.magicAtk = 500;
      source.attrs.healPower = 9999;
      source.attrs.spellCultivate = 12;
      for (const id of ['e', 't']) battle.unit(id).attrs.magicDef = magicDef;
      // 攻防差 350 或 75，心法附伤 72。修炼差 12 对应 ×1.1 后加 25。
      round(battle, { s: cast(Skill.Bell, 't') });
      expect(battle.log().filter(e => e.type === 'damage')).toMatchObject([
        { targetId: 't', amount: primary }, { targetId: 'e', amount: secondary },
      ]);
      expect(source.attrs.mp).toBe(940);
    },
  );

  it('为六卷生成新构筑，第七层左右自动，三条支路均争取同一流派终点', () => {
    const paths = [
      [Path.Mercy, Skill.Rain, Skill.Transfer],
      [Path.Vigil, Skill.Transfer, Skill.Rain],
    ] as const;
    for (const [path, terminal, other] of paths) {
      const definitionPath = definition.paths.find((item) => item.id === path)!;
      expect(definition.methods).toHaveLength(6);
      for (const column of [1, 2, 3]) {
        const picks = Array<number>(6).fill(column);
        const selected = definitionPath.nodes
          .filter((node) => node.layer < 7 && node.slot === column)
          .map((node) => node.id);
        const seventh = definitionPath.nodes.filter((node) => node.layer === 7);
        expect(
          seventh.map((node) =>
            canSelectMeridianNode(definitionPath, selected, node),
          ),
        ).toEqual([false, true, false]);
        expect(project(path, picks).activeSkillIds).not.toContain(terminal);
        const result = project(path, [...picks, 2]);
        expect(result.activeSkillIds).toContain(terminal);
        expect(result.activeSkillIds).not.toContain(other);
        expect(result.panel).toHaveLength(project(path, picks).panel.length);
      }
    }
  });

  it.each([[59, 3], [60, 4], [69, 4], [70, 5], [89, 5], [90, 6]])(
    '地涌金泉心法 %i 级最多治疗 %i 人', (level, count) => {
      const { battle } = fixture(Path.Mercy, [], Array.from({ length: 6 }, (_, i) => ally('a' + i, i + 1)), level);
      for (const unit of battle.state.units.filter(unit => unit.side === 0)) unit.attrs.hp = 1000;
      expect(option(battle, Skill.Heal)).toMatchObject({ targetCount: count, costs: { mp: 35 + 23 * count } });
      round(battle, { s: cast(Skill.Heal, 'a0') });
      expect(battle.log().filter(event => event.type === 'heal')).toHaveLength(count);
    },
  );

  it.each([[1, 1061], [2, 954], [3, 795], [4, 636], [5, 530], [6, 530]])(
    '地涌金泉 %i 人按实际人数分灵，48 级法修折算 20 级', (count, amount) => {
      const { battle } = fixture(Path.Mercy, [], Array.from({ length: count }, (_, i) => ally('a' + i, i + 1)), 100);
      Object.assign(battle.unit('s').attrs, { healPower: 300, spellCultivate: 48 });
      for (let i = 0; i < count; i++) battle.unit('a' + i).attrs.hp = 3000;
      round(battle, { s: cast(Skill.Heal, 'a0') });
      expect(battle.unit('a0').attrs.hp).toBe(3000 + amount);
    },
  );

  it('同沐只提高五到六人的分灵，每人按自己的血线结算', () => {
    for (const count of [4, 5, 6]) {
      const { battle } = fixture(Path.Mercy, [3, 2, 1], Array.from({ length: count }, (_, i) => ally('a' + i, i + 1)));
      for (let i = 0; i < count; i++) battle.unit('a' + i).attrs.hp = i ? 3000 : 1200;
      round(battle, { s: cast(Skill.Heal, 'a0') });
      expect(battle.unit('a0').attrs.hp).toBe(1200 + (count === 4 ? 466 : 427));
      expect(battle.unit('a1').attrs.hp).toBe(3000 + (count === 4 ? 437 : 400));
    }
  });

  it('承露复用地涌金泉未分灵、未乘血线的基数，每项单独取整', () => {
    const { battle } = fixture(Path.Vigil, [1, 1, 1, 1, 1, 1, 2]);
    Object.assign(battle.unit('s').attrs, { hp: 5000, healPower: 300, spellCultivate: 48 });
    battle.applyStatus('a', special.id, 5, 'e');
    battle.applyStatus('a', weaken.id, 3, 'e');
    round(battle, { s: cast(Skill.Transfer, 'a') });
    expect(battle.unit('s').attrs.hp).toBe(5000 + 2 * 112);
  });

  it('按真正受伤的存活单位人数报价和衰减，而且在没有目标时不扣费', () => {
    const { battle } = fixture(
      Path.Mercy,
      [],
      [ally('a', 1), ally('b', 2), ally('c', 3), ally('pet', 4, 'pet')],
    );
    expect(option(battle, Skill.Heal)).toMatchObject({
      canExecuteNow: false,
      selectableTargetIds: [],
    });
    for (const unit of battle.state.units.filter((unit) => unit.side === 0))
      unit.attrs.hp -= 1000;
    expect(option(battle, Skill.Heal)).toMatchObject({
      costs: { mp: 150 },
      targetCount: 6,
    });
    round(battle, { s: cast(Skill.Heal, 'a') });
    expect(battle.unit('a').attrs.hp).toBe(5337);
    expect(battle.unit('pet').attrs.hp).toBe(5337);
    expect(battle.unit('s').attrs.mp).toBe(850);
  });

  it('金身在人物对战加重首目标物防，并保留同名状态的一份最大值', () => {
    const { battle } = fixture(
      Path.Vigil,
      [1],
      [ally('a', 1), ally('b', 2), ally('c', 3)],
    );
    round(battle, { s: cast(Skill.Guard, 'a') });
    expect(effectiveAttrs(battle.unit('a')).physicalDef).toBe(608);
    expect(effectiveAttrs(battle.unit('b')).physicalDef).toBe(585);
    expect(battle.unit('s').attrs.mp).toBe(888);
    round(battle, { s: cast(Skill.Guard, 'b') });
    expect(effectiveAttrs(battle.unit('a')).physicalDef).toBe(608);
    expect(
      statusesOf(battle
        .unit('a')
        ).filter((status) => status.kind === Status.Guard),
    ).toHaveLength(1);
  });

  it('复活按气血分摊，来源先倒地时改回全额伤害，死亡禁锢阻止选中', () => {
    for (const casterHp of [9000, 1]) {
      const { battle } = fixture();
      down(battle, 'a');
      battle.unit('s').attrs.hp = casterHp;
      round(battle, { s: cast(Skill.Revive, 'a'), e: cast(strike.id, 'a') });
      expect(battle.unit('a').attrs.hp).toBe(1120);
      expect(battle.unit('s').attrs.hp).toBe(Math.max(0, casterHp - 300));
    }
    const { battle } = fixture();
    down(battle, 'a');
    battle.applyStatus('a', lock.id, 5, 'e');
    expect(option(battle, Skill.Revive).canExecuteNow).toBe(false);
    expect(option(battle, Skill.Ultimate).canExecuteNow).toBe(false);
  });

  it.each([
    { maxHp: 6000, expectedHp: 1255 },
    { maxHp: 1800, expectedHp: 0 },
  ])(
    '延灯只为受击后仍存活的队友回血（气血上限 $maxHp）',
    ({ maxHp, expectedHp }) => {
      const { battle } = fixture(Path.Mercy, [2, 2, 2, 2, 2, 2]);
      battle.unit('a').attrs.maxHp = maxHp;
      down(battle, 'a');
      round(battle, { s: cast(Skill.Revive, 'a'), e: cast(strike.id, 'a') });
      expect(battle.unit('a').attrs.hp).toBe(expectedHp);
      expect(Boolean(battle.unit('a').flags.downed)).toBe(expectedHp === 0);
    },
  );

  it('解封有目标气血保底，承接保留来源与时长，镇形只允许承接', () => {
    const { battle, statusDefs } = fixture(Path.Vigil, [2, 2, 2, 2, 2, 2, 2]);
    battle.unit('a').attrs.hp = 100;
    battle.applyStatus('a', seal.id, 5, 'e');
    expect(option(battle, Skill.Cleanse).targetNotes).toEqual({ a: '试封' });
    const timeline = startReplayTimeline(battle.state, statusDefs, battle.log().length - 1);
    const play = (id: string) => {
      const trace = replayRound(timeline, battle.state, statusDefs, battle.log().length - 1);
      round(battle, { s: cast(id, 'a') }, trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
    };
    play(Skill.Cleanse);
    expect(battle.unit('a').attrs.hp).toBe(1);
    battle.applyStatus('a', special.id, 5, 'e');
    expect(option(battle, Skill.Cleanse).canExecuteNow).toBe(false);
    battle.applyStatus('a', weaken.id, 3, 'e');
    battle.applyStatus('a', lock.id, 3, 'e');
    expect(option(battle, Skill.Transfer)).toMatchObject({
      targetNotes: { a: '试镇、试弱' },
      costs: { mp: 100 },
    });
    play(Skill.Transfer);
    expect(statusesOf(battle.unit('s'))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: special.id,
          sourceId: 'e',
          remainingRounds: 5,
        }),
        expect.objectContaining({
          id: weaken.id,
          sourceId: 'e',
          remainingRounds: 3,
        }),
      ]),
    );
    expect(statusesOf(battle.unit('a')).map((status) => status.id)).toEqual([
      lock.id,
    ]);
    expect(
      battle
        .log()
        .filter(
          (event) =>
            event.type === 'statusRemoved' && event.reason === 'transferred',
        ),
    ).toHaveLength(2);
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    expect([hash(battle.log()), hash(timeline), battle.snapshot().rngState]).toMatchInlineSnapshot(`
      [
        "65a60cb955d66c7864d5d182bb1bdc756e639ce7d2e96cecdb50216b01bb7b55",
        "548ffbbcd33a84b9b805c75ca408ca82135f12c3a709917708d2de6407f109ad",
        1831565844,
      ]
    `);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), statusDefs));
  });

  it('第七层群疗覆盖人物与灵兽并按实际缺口结算，战意绝技返战意并跳过下一次行动', () => {
    const rain = fixture(
      Path.Mercy,
      [2, 2, 2, 2, 2, 2, 2],
      [ally('a', 1), ally('pet', 2, 'pet')],
    ).battle;
    rain.unit('a').attrs.hp = 4700;
    rain.unit('pet').attrs.hp = 3000;
    round(rain, { s: cast(Skill.Rain) });
    expect(rain.unit('a').attrs.hp).toBe(6000);
    expect(rain.unit('pet').attrs.hp).toBe(4350);
    expect(option(rain, Skill.Rain).cooldownRemaining).toBe(7);

    const ultimate = fixture(Path.Mercy, [], [ally('a', 1)], 170).battle;
    down(ultimate, 'a');
    round(ultimate, { s: cast(Skill.Ultimate, 'a') });
    expect(ultimate.unit('a').attrs.hp).toBe(6000);
    expect(
      ultimate.unit('a').resources.find((resource) => resource.id === Rage)
        ?.current,
    ).toBe(60);
    round(ultimate, { s: cast(Skill.Bell, 'e') });
    expect(ultimate.log()).toContainEqual(
      expect.objectContaining({
        type: 'actionSkip',
        unitId: 's',
        reason: 'rest',
      }),
    );
  });

  it('固定种子群疗按实回人数返法力与缩短冷却', () => {
    const summaries = [Skill.Heal, Skill.Rain].map(skillId => {
      const { battle, statusDefs } = fixture(Path.Mercy, [2, 2, 2, 2, 3, 3, 2],
        [ally('a', 1), ally('b', 2), ally('c', 3), ally('pet', 4, 'pet')]);
      for (const unit of battle.state.units.filter(unit => unit.side === 0)) unit.attrs.hp = 1300;
      const timeline = startReplayTimeline(battle.state, statusDefs, battle.log().length - 1);
      const trace = replayRound(timeline, battle.state, statusDefs, battle.log().length - 1);
      round(battle, { s: cast(skillId, 'a') }, trace.capture);
      trace.finish(battle.snapshot(), battle.log().length - 1);
      const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
      expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(battle.snapshot(), statusDefs));
      return [[hash(battle.log()), hash(timeline), battle.snapshot().rngState],
        battle.log().flatMap(event => event.type === 'mpRestore' ? [event.amount] : []), option(battle, skillId).cooldownRemaining];
    });
    expect(summaries).toMatchInlineSnapshot(`
      [
        [
          [
            "8c7af06c4d36b4fc198e697733cec4a2505c1632e07df9cb641909337a394cf5",
            "2b6c582cd99fb59bcb3db152c6df189fe661a82a776847f91940883b15b81c28",
            31,
          ],
          [
            12,
          ],
          undefined,
        ],
        [
          [
            "ae4197a9b50c6810f0c278dbd4565728e8a58adf74f2f71b6fa8028a9021a903",
            "7d39f11f3b140641e82324c44e2bbda090236fd61c0a168e97754732decda892",
            31,
          ],
          [
            10,
          ],
          6,
        ],
      ]
    `);
  });

  it('敌方公开血条相同时，隐藏伤势不改变默认托管目标', () => {
    const { battle, skills, statusDefs } = fixture(Path.Mercy, [], [{ ...ally('e2', 1), side: 1 }]);
    battle.unit('e').attrs.hp = 3000;
    battle.unit('e2').attrs.hp = 2400;
    const choose = () => automaticCommands(battle.state, 's', skills,
      id => battle.queryCommands(id, 'current'), { statusDefs, strategies: { s: defaultAutoStrategy(Path.Mercy) } })[0].command;
    const bell = choose();
    expect(bell).toMatchObject(cast(Skill.Bell, 'e'));
    battle.unit('e').wound = 5000;
    expect(choose()).toEqual(bell);
    battle.unit('s').attrs.mp = 0;
    expect(choose()).toMatchObject({ type: 'attack', target: 'e' });
  });

  it('默认托管选择群疗终点，也会在出手窗口重核队友状态', () => {
    const { battle, skills, statusDefs } = fixture(
      Path.Mercy,
      [2, 2, 2, 2, 2, 2, 2],
      [ally('a', 1), ally('b', 2)],
    );
    for (const unit of battle.state.units.filter((unit) => unit.side === 0))
      unit.attrs.hp = 1000;
    const [action] = automaticCommands(
      battle.state,
      's',
      skills,
      (id) => battle.queryCommands(id, 'current'),
      { statusDefs, strategies: { s: defaultAutoStrategy(Path.Mercy) } },
    );
    expect(action.command).toMatchObject({
      type: 'skill',
      skillId: Skill.Rain,
      reselectPolicy: Path.Mercy,
    });
    battle.unit('b').attrs.hp = 6000;
    round(battle, { s: action.command });
    expect(battle.log()).toContainEqual(
      expect.objectContaining({
        type: 'actionStart',
        unitId: 's',
        command: expect.objectContaining({
          type: 'skill',
          skillId: Skill.Heal,
        }),
      }),
    );
  });
});
