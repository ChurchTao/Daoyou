import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { isStanding, passiveIds } from '@daoyou/combat-core';
import { createBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { env } from 'node:process';
import { expect, it } from 'vitest';
import { createEmptySectCombatProgressV6 } from '../sects/build-state.js';
import { compileSectDefinitionV6 } from '../sects/compiler.js';
import { MERIDIAN_LEVELS } from '../sects/progression.js';
import { AUTO_POLICY_VERSION, automaticCommands } from './auto.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { chooseEnemyCommand } from './enemies/commands.js';

const schools = ['lingxiao', 'xiaoyue', 'guanghan'] as const;
type School = (typeof schools)[number];
const strikes = {
  lingxiao: ['triple', 'formation'],
  xiaoyue: ['lion_strike', 'eagle_strike'],
  guanghan: ['blade', 'radiance'],
};
const idle: SkillDef = {
  id: 'test.idle',
  name: '静候',
  tags: ['support'],
  targeting: { side: 'self' },
  effects: [],
};
const full = env.PHYSICAL_REPORT === '1';
const hp = 1000000;
type Scene = {
  level: number;
  count: number;
  def: number;
  rage: number;
  fixed: boolean;
  low?: boolean;
};

function lineup(school: School, index: number, scene: Scene) {
  const { level, count, def, rage } = scene;
  const definition = COMBAT_V6_SECT_DEFINITIONS[school];
  const path = definition.paths[index];
  const progress = createEmptySectCombatProgressV6(
    school,
    path.id,
    Object.fromEntries(definition.methods.map((m) => [m.id, level])),
  );
  progress.meridianDepth = MERIDIAN_LEVELS.filter((n) => n <= level)
    .length as typeof progress.meridianDepth;
  progress.meridianLoadouts[index].nodeIds = path.nodes
    .filter(
      (n) => !n.automatic && n.slot === 2 && n.layer <= progress.meridianDepth,
    )
    .map((n) => n.id);
  const result = compileSectDefinitionV6({
    definition,
    progress,
    characterLevel: level,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const p = result.projection;
  const strategy = defaultAutoStrategy(
    path.id,
    p.passiveSkillIds.includes('xiaoyue.passive.mobile.gather'),
  );
  if (!strategy) throw new Error(path.id);
  const actor: LineupUnit = {
    id: 's',
    name: path.name,
    side: 0,
    slot: 0,
    kind: 'player',
    level,
    attrs: {
      hp: 10000,
      maxHp: 10000,
      mp: 10000,
      maxMp: 10000,
      speed: 500,
      physicalAtk: level * 10,
      physicalDef: level * 5,
      critRate: 0.1,
      physicalFuryRate: 0,
    },
    resources: [
      { id: 'combat.resource.rage', name: '战意', current: rage, max: 150 },
    ],
    tags: p.unitTags,
    skills: p.activeSkillIds,
    passives: p.passiveSkillIds,
    skillLevels: p.skillLevels,
    skillOverrides: p.skillOverrides,
  };
  const targets: LineupUnit[] = Array.from({ length: count }, (_, slot) => ({
    id: 't' + slot,
    name: '木桩',
    level,
    kind: 'npc',
    side: 1,
    slot,
    skills: [idle.id],
    attrs: {
      hp,
      maxHp: scene.low ? hp * 4 : hp,
      mp: 3000,
      physicalDef: level * def,
      speed: 10,
      physicalAtk: 0,
    },
  }));
  const input = {
    versions: {
      ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      autoPolicyVersion: AUTO_POLICY_VERSION,
    },
    units: [actor, ...targets],
    skills: [...p.skills, idle],
    statusDefs: p.statusDefs,
    ruleset: daoyouRulesetV6,
  };
  return {
    input,
    strategy,
    frozen: freezeAutoV2(path.id),
    path: path.name,
    targets,
    main: school + '.skill.' + strikes[school][Number(count > 1)],
  };
}

function simulate(
  setup: ReturnType<typeof lineup>,
  seed: number,
  fixed: boolean,
) {
  const { input, frozen, targets, main } = setup;
  const battle = createBattle({ ...input, seed });
  const totals: number[] = [];
  const actions: string[] = [];
  const actor = battle.unit('s');
  for (let i = 0; i < 20; i++) {
    const query = (id: string) => battle.queryCommands(id, 'current');
    const cmd: Command =
      fixed &&
      query('s').skills.some((s) => s.skillId === main && s.canExecuteNow)
        ? { type: 'skill', skillId: main, targets: ['t0'] }
        : automaticCommands(battle.state, 's', input.skills, query, {
            statusDefs: input.statusDefs,
            strategies: { s: frozen },
          })[0].command;
    battle.submit('s', cmd);
    for (const t of targets)
      battle.submit(t.id!, { type: 'skill', skillId: idle.id, targets: [] });
    const start = battle.log().length;
    battle.lockAndResolve();
    let action = 'rest';
    for (const e of battle.log().slice(start)) {
      if (e.type === 'actionStart' && e.unitId === 's')
        action =
          e.command.type === 'skill'
            ? e.command.skillId.split('.').at(-1)!
            : e.command.type;
    }
    actions.push(action);
    totals.push(
      targets.reduce((sum, t) => {
        const u = battle.unit(t.id!);
        // 月凝把气血转存为冰量，只有实际击碎的部分才算输出。
        return (
          sum +
          hp -
          u.attrs.hp -
          barriersOf(u).reduce(
            (v, b) => v + (b.absorbsHealing ? b.current : 0),
            0,
          )
        );
      }, 0),
    );
  }
  return { totals, actions, hp: actor.attrs.hp, mp: actor.attrs.mp };
}

const standard = (count: number): Scene => ({
  level: 180,
  count,
  def: 5,
  rage: 0,
  fixed: false,
});
const scenes = [standard(1), standard(3), standard(7)];
if (full) {
  for (const count of [1, 7]) {
    for (const level of [69, 120]) scenes.push({ ...standard(count), level });
    for (const def of [8, 9]) scenes.push({ ...standard(count), def });
    scenes.push(
      { ...standard(count), rage: 130 },
      { ...standard(count), fixed: true },
    );
  }
  scenes.push({ ...standard(1), low: true }, standard(5), {
    ...standard(3),
    fixed: true,
  });
}

for (const school of schools)
  for (const index of [0, 1]) {
    it(
      school + ' 流派 ' + index + ' 固定种子打桩可复现，有效伤害单调累积',
      () => {
        for (const scene of scenes) {
          const setup = lineup(school, index, scene);
          const runs = Array.from({ length: full ? 100 : 1 }, (_, i) =>
            simulate(setup, 1001 + i, scene.fixed),
          );
          expect(runs[0]).toEqual(simulate(setup, 1001, scene.fixed));
          expect(
            runs.every(
              (r) =>
                r.totals[19] > 0 &&
                r.totals.every((v, i) => v >= (r.totals[i - 1] ?? 0)),
            ),
          ).toBe(true);
          if (!full) continue;
          const avg = (f: (r: (typeof runs)[number]) => number) =>
            Math.round(runs.reduce((sum, r) => sum + f(r), 0) / runs.length);
          const actions: Record<string, number> = {};
          for (const r of runs)
            for (const name of r.actions)
              actions[name] = (actions[name] ?? 0) + 1;
          const sorted = runs.map((r) => r.totals[19]).sort((a, b) => a - b);
          console.log(
            'PHYS ' +
              JSON.stringify({
                ...scene,
                path: setup.path,
                damage: [0, 2, 4, 9, 19].map((i) => avg((r) => r.totals[i])),
                hp: avg((r) => r.hp),
                mp: avg((r) => r.mp),
                p10: sorted[9],
                p90: sorted[89],
                actions,
                sample: runs[0].actions,
              }),
          );
        }
      },
      300000,
    );
  }

// 只比较起手一招。木桩不会倒地，不应触发保护、转火或击杀追击。
for (const school of schools)
  it(
    school + ' 主动点杀出手段数与伤害',
    () => {
      for (const index of [0, 1]) {
        const { input, path } = lineup(school, index, standard(1));
        const moves =
          school === 'xiaoyue'
            ? ['lion_strike', 'chain_strike']
            : [strikes[school][0]];
        for (const move of moves) {
          const hits =
            move === 'triple'
              ? index
                ? 3
                : 4
              : move === 'chain_strike'
                ? 6
                : move === 'blade'
                  ? 2
                  : 1;
          const values = Array.from({ length: full ? 500 : 1 }, (_, i) => {
            const b = createBattle({ ...input, seed: 1001 + i });
            b.submit('s', {
              type: 'skill',
              skillId: school + '.skill.' + move,
              targets: ['t0'],
            });
            b.submit('t0', { type: 'skill', skillId: idle.id, targets: [] });
            b.lockAndResolve();
            const events = b
              .log()
              .filter((e) => e.type === 'damage' && e.sourceId === 's');
            expect(events.length).toBe(hits);
            return hp - b.unit('t0').attrs.hp;
          }).sort((a, b) => a - b);
          if (full)
            console.log(
              'BURST ' +
                JSON.stringify({
                  path,
                  move,
                  mean: Math.round(
                    values.reduce((s, v) => s + v, 0) / values.length,
                  ),
                  p10: values[49],
                  p90: values[449],
                }),
            );
        }
      }
    },
    60000,
  );

function opening(school: School, index: number, count: number) {
  const { input, strategy, frozen } = lineup(school, index, standard(count));
  const b = createBattle({ ...input, seed: 1001 });
  const choose = (rules = strategy) =>
    automaticCommands(
      b.state,
      's',
      input.skills,
      (id) => b.queryCommands(id, 'current'),
      { statusDefs: input.statusDefs, ...(rules === strategy ? { strategies: { s: frozen } } : { templates: { s: rules } }) },
    )[0].command;
  return { actor: b.unit('s'), target: b.unit('t0'), choose };
}

it('红尘对少量满血目标使用断尘，三名怪物时临渊优先，混战保留残血点杀', () => {
  for (const path of [0, 1]) {
    for (const count of [1, 2])
      expect(opening('lingxiao', path, count).choose()).toMatchObject({
        skillId: 'lingxiao.skill.triple',
      });
    const { choose, target } = opening('lingxiao', path, 3);
    expect(choose()).toMatchObject({ skillId: 'lingxiao.skill.formation' });
    target.attrs.hp = hp / 4;
    expect(choose()).toMatchObject({ skillId: 'lingxiao.skill.formation' });
    expect(choose({ version: 1, rules: [], fallback: 'defend' })).toMatchObject(
      { type: 'defend' },
    );
    target.kind = 'player';
    expect(choose()).toMatchObject({
      skillId: 'lingxiao.skill.triple',
      targets: ['t0'],
    });
  }
});

it('万剑归一低于四成气血停止耗血，保留惊鸿出手', () => {
  const group = opening('lingxiao', 1, 3);
  group.actor.attrs.hp = 5000;
  group.target.attrs.hp = hp / 4;
  expect(group.choose()).toMatchObject({ skillId: 'lingxiao.skill.waiting' });
  const { actor, choose, target } = opening('lingxiao', 1, 1);
  target.attrs.hp = hp / 4;
  actor.attrs.hp = 4000;
  expect(choose()).toMatchObject({ skillId: 'lingxiao.skill.waiting' });
  actor.attrs.hp = 3999;
  expect(choose()).toMatchObject({ skillId: 'lingxiao.skill.shadow_strike' });
});

it('单敌时兽形末回合才主动连环，蓄羽三怪鹏击，混战保留积势与收割', () => {
  for (const path of [0, 1]) {
    const { actor, choose } = opening('xiaoyue', path, 1);
    const form = statusesOf(actor).find(
      (s) => s.id === 'xiaoyue.status.transform',
    )!;
    form.remainingRounds = 2;
    expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.lion_strike' });
    form.remainingRounds = 1;
    expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.chain_strike' });
  }
  const { target, choose } = opening('xiaoyue', 1, 3);
  expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.eagle_strike' });
  target.attrs.hp = hp / 4;
  expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.eagle_strike' });
  expect(choose({ version: 1, rules: [], fallback: 'defend' })).toMatchObject({
    type: 'defend',
  });
  target.kind = 'pet';
  expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.chain_strike' });
  target.attrs.hp = hp;
  expect(choose()).toMatchObject({ skillId: 'xiaoyue.skill.lion_strike' });
  expect(opening('xiaoyue', 1, 4).choose()).toMatchObject({
    skillId: 'xiaoyue.skill.eagle_strike',
  });
});

it('皓月只在纯怪群提前摇光，保留人物战、偃月控制与手选规则', () => {
  const { target, choose } = opening('guanghan', 0, 3);
  expect(choose()).toMatchObject({ skillId: 'guanghan.skill.radiance' });
  expect(choose({ version: 1, rules: [], fallback: 'defend' })).toMatchObject({
    type: 'defend',
  });
  target.kind = 'player';
  expect(choose()).toMatchObject({ skillId: 'guanghan.skill.blade' });
  expect(opening('guanghan', 1, 3).choose()).toMatchObject({
    skillId: 'guanghan.skill.freeze',
  });
});

const liveReport = env.PHYSICAL_LIVE === '1';
const builds = () =>
  schools.flatMap((school) =>
    [0, 1].map((index) => lineup(school, index, standard(3))),
  );
type Build = ReturnType<typeof lineup>;
const uniqueDefs = <T extends { id: string }>(defs: T[]) => [
  ...new Map(defs.map((d) => [d.id, d])).values(),
];
type Mode =
  | 'noLion'
  | 'sweep'
  | 'pair'
  | 'stamina'
  | 'duel'
  | 'armor'
  | 'pets'
  | 'union'
  | 'group'
  | 'guarded'
  | 'support';

function encounter(
  left: Build,
  right: Build | number,
  mode: Mode,
  reverse = false,
) {
  const pets = ['pets', 'union', 'support'].includes(mode);
  const players =
    typeof right === 'number'
      ? [left]
      : reverse
        ? [right, left]
        : [left, right];
  const units: LineupUnit[] = [];
  const strategies: Record<string, Build['strategy']> = {};
  const frozen: Record<string, Build['frozen']> = {};
  const focus = reverse ? 'p1' : 'p0';
  for (const [i, p] of players.entries()) {
    const side = i === 0 ? 0 : 1;
    const id = 'p' + i;
    const u = p.input.units[0];
    // 仅在对照组中把群攻移到收割之前，保留正式规则作为后备。
    frozen[id] = p.frozen;
    strategies[id] =
      mode === 'sweep' || mode === 'pair'
        ? {
            ...p.strategy,
            rules: [
              {
                conditions: [
                  {
                    type: 'enemyCountAtLeast',
                    count: mode === 'sweep' ? 3 : 2,
                  },
                ],
                action: { type: 'skill', skillId: p.main },
                target: 'best',
                onlyWhenMatched: true,
              },
              ...p.strategy.rules,
            ],
          }
        : p.strategy;
    units.push({
      ...u,
      // 同面板消融对照，隔离狮魄的固定附伤，不改变其他经脉或出招。
      passives:
        mode === 'noLion'
          ? u.passives?.filter((k) => k !== 'xiaoyue.passive.mobile.lion_power')
          : u.passives,
      id,
      side,
      attrs: {
        ...u.attrs,
        ...(mode === 'stamina' ? { hp: 15000, maxHp: 15000 } : {}),
        physicalDef: mode === 'armor' ? 1440 : 900,
      },
    });
    if (pets)
      units.push({
        id: 'pet' + i,
        kind: 'pet',
        name: '攻宠',
        side,
        slot: 1,
        ownerId: id,
        level: 180,
        attrs: {
          hp: 5000,
          maxHp: 5000,
          mp: 1000,
          maxMp: 1000,
          physicalAtk: 1400,
          physicalDef: 750,
          speed: 450,
        },
        passives: [
          'beast.combo',
          'beast.critical',
          'beast.regeneration',
          'beast.poison',
        ],
      });
  }
  if (typeof right === 'number')
    for (let i = 0; i < right; i++)
      units.push({
        id: 'n' + i,
        name: '守卫',
        kind: 'npc',
        level: 180,
        side: 1,
        slot: i,
        attrs: {
          hp: 4500,
          maxHp: 4500,
          physicalAtk: 1100,
          physicalDef: mode === 'guarded' ? 1440 : 900,
          speed: 400,
        },
      });
  const skills = uniqueDefs([
    ...players.flatMap((p) => p.input.skills),
    ...(pets ? BEAST_SKILLS : []),
  ]);
  const statusDefs = uniqueDefs([
    ...players.flatMap((p) => p.input.statusDefs),
    ...(pets ? BEAST_STATUS_DEFS : []),
  ]);
  const input = { ...left.input, skills, statusDefs, units };
  return (seed: number) => {
    const battle = createBattle({ ...input, seed });
    const query = (id: string) => battle.queryCommands(id, 'current');
    const actor = battle.unit(focus);
    const enemies = battle.state.units.filter((u) => u.side !== actor.side);
    let first = 0,
      rounds = 0,
      borrowed = 0,
      firstActor = '',
      stolen = false,
      union = 0;
    const casts: Record<string, number> = {};
    while (!battle.state.result && rounds < 40) {
      rounds++;
      for (const id of Object.keys(strategies)) {
        for (const entry of automaticCommands(battle.state, id, skills, query, {
          ...(mode === 'sweep' || mode === 'pair' ? { templates: strategies } : { strategies: frozen }),
          statusDefs,
        })) {
          const cmd: Command =
            mode === 'union' && rounds === 1 && entry.unitId === focus
              ? {
                  type: 'skill',
                  skillId: 'xiaoyue.skill.beast_union',
                  targets: [],
                }
              : entry.command;
          battle.submit(entry.unitId, cmd);
        }
      }
      for (const npc of enemies)
        if (npc.kind === 'npc' && isStanding(npc)) {
          const cmd = chooseEnemyCommand(
            battle.state,
            npc,
            { version: 1, actions: [], bindings: {} },
            query(npc.id),
          );
          if (cmd) battle.submit(npc.id, cmd);
        }
      const start = battle.log().length;
      battle.lockAndResolve();
      for (const e of battle.log().slice(start)) {
        if (e.type !== 'actionStart') continue;
        if (!firstActor && strategies[e.unitId]) firstActor = e.unitId;
        if (e.unitId !== focus) continue;
        const key =
          e.command.type === 'skill'
            ? e.command.skillId.split('.').at(-1)!
            : e.command.type;

        casts[key] = (casts[key] ?? 0) + 1;
        if (key === 'beast_union') union++;
      }
      if (
        mode === 'pets' &&
        players.some((p) =>
          p.input.units[0].passives?.includes('xiaoyue.passive.mobile.gather'),
        )
      ) {
        for (const id of Object.keys(strategies)) {
          const u = battle.unit(id);
          if (
            u.passives.includes('xiaoyue.passive.mobile.gather') &&
            passiveIds(u).some((k) => k.startsWith('beast.'))
          )
            stolen = true;
        }
      }
      if (mode === 'union' && rounds === 1)
        borrowed = passiveIds(actor).filter((id) =>
          id.startsWith('beast.'),
        ).length;
      if (!first && enemies.some((u) => !isStanding(u))) first = rounds;
    }
    const win = battle.state.result?.winner === actor.side;
    const loss = battle.state.result?.winner === 1 - actor.side;
    const remaining = enemies.reduce(
      (sum, u) =>
        sum +
        (isStanding(u)
          ? u.attrs.hp +
            barriersOf(u).reduce(
              (v, b) => v + (b.absorbsHealing ? b.current : 0),
              0,
            )
          : 0),
      0,
    );
    return {
      win,
      loss,
      rounds,
      first,
      stolen,
      fast: firstActor === focus,
      hp: isStanding(actor) ? actor.attrs.hp : 0,
      remaining,
      union,
      borrowed,
      casts,
    };
  };
}

function compare(left: Build, right: Build | number, mode: Mode) {
  const run = encounter(left, right, mode);
  const mirror =
    typeof right === 'number' ? null : encounter(left, right, mode, true);
  const rows = Array.from({ length: liveReport ? 100 : 1 }, (_, i) =>
    mirror ? [run(1001 + i), mirror(1001 + i)] : [run(1001 + i)],
  ).flat();
  expect(rows[0]).toEqual(run(1001));
  expect(rows.every((r) => r.win || r.loss || r.rounds === 40)).toBe(true);
  if (mirror && mode !== 'union')
    expect(rows.filter((r) => r.fast)).toHaveLength(rows.length / 2);
  expect(rows.every((r) => !r.win || (r.first > 0 && r.remaining === 0))).toBe(
    true,
  );
  if (mode === 'union')
    expect(rows.every((r) => r.union === 0 || r.borrowed >= 1)).toBe(true);
  if (!liveReport) return;
  type Row = (typeof rows)[number];
  const wins = rows.filter((r) => r.win);
  const avg = (
    a: Row[],
    key: keyof Pick<Row, 'rounds' | 'hp' | 'first' | 'remaining' | 'borrowed'>,
  ) =>
    a.length
      ? Number((a.reduce((s, r) => s + r[key], 0) / a.length).toFixed(2))
      : null;
  const casts: Record<string, number> = {};
  for (const r of rows)
    for (const [k, v] of Object.entries(r.casts))
      casts[k] = (casts[k] ?? 0) + v;
  console.log(
    'LIVE ' +
      JSON.stringify({
        mode,
        a: left.path,
        b: typeof right === 'number' ? right : right.path,
        n: rows.length,
        w: wins.length,
        l: rows.filter((r) => r.loss).length,
        fast: rows.filter((r) => r.fast).length,
        fw: wins.filter((r) => r.fast).length,
        rounds: avg(rows, 'rounds'),
        clear: avg(wins, 'rounds'),
        hp: avg(wins, 'hp'),
        kill: rows.filter((r) => r.first).length,
        first: avg(
          rows.filter((r) => r.first),
          'first',
        ),
        left: avg(rows, 'remaining'),
        borrowed: avg(rows, 'borrowed'),
        stolen: rows.filter((r) => r.stolen).length,
        inherited: rows.filter((r) => r.borrowed > 0).length,
        casts,
      }),
  );
}

for (const mode of [
  'noLion',
  'sweep',
  'pair',
  'stamina',
  'duel',
  'armor',
  'pets',
  'union',
  'group',
  'guarded',
  'support',
] as const)
  it(
    '实战 ' + mode + ' 固定种子复现终局，获胜方完成清场',
    () => {
      const paths = builds();
      for (const [i, a] of paths.entries()) {
        if (['group', 'guarded', 'support', 'sweep', 'pair'].includes(mode)) {
          if ((mode === 'sweep' || mode === 'pair') && i >= 4) continue;
          for (const count of [3, 5, 7]) compare(a, count, mode);
        } else if (mode === 'noLion') {
          if (
            a.input.units[0].passives?.includes(
              'xiaoyue.passive.mobile.lion_power',
            )
          )
            for (const b of paths) if (a !== b) compare(a, b, mode);
        } else if (mode === 'union') {
          if (a.input.units[0].skills?.includes('xiaoyue.skill.beast_union'))
            for (const b of paths) if (a !== b) compare(a, b, mode);
        } else for (const b of paths.slice(i + 1)) compare(a, b, mode);
      }
    },
    300000,
  );
