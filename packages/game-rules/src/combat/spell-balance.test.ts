import { createBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit } from '@daoyou/combat-core/types';
import {
  barriersOf,
  isStanding,
  placeBarrierInstance,
  statusesOf,
} from '@daoyou/combat-core/units';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { DaoyouRule } from '@daoyou/game-content/combat/tuning';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_GENERATOR_VERSION } from '@daoyou/game-domain/equipment';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { env } from 'node:process';
import { expect, it } from 'vitest';
import { generateDaoEquipmentV1 } from '../equipment/generator.js';
import { MERIDIAN_LEVELS } from '../sects/progression.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { automaticCommands } from './auto.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { chooseEnemyCommand } from './enemies/commands.js';
import { compileRankingBattle } from './ranking/battle.js';

const schools = [
  'jiujie',
  'wuxiang',
  'wanqiao',
  'daleiyin',
  'lingxiao',
  'xiaoyue',
  'guanghan',
  'tianyan',
] as const;
const paths = Array.from({ length: 8 }, (_, i) => i);
// Vitest injects the report flag. Routine runs use a small deterministic sample.
const full = env.SPELL_REPORT === '1';
function record(...row: unknown[]) {
  if (full) console.log('ROW ' + JSON.stringify(row));
}
function build(i: number, id: number, level = 120, pet = 0, lane = 2) {
  const { realm, stage } = getLevelRealmStage(level);
  const sect = schools[Math.floor(i / 2)];
  const index = (i % 2) as 0 | 1;
  const p = towerReferenceBuild(sect, realm, stage, index);
  if (i < 8 || sect === 'tianyan')
    p.cultivator.attributes = towerReferenceBuild(
      'jiujie',
      realm,
      stage,
    ).cultivator.attributes;
  p.cultivator.id =
    '00000000-0000-4000-8000-' + String(100 + id).padStart(12, '0');
  if (!pet) p.beasts = undefined;
  else {
    const b = p.beasts!.beasts[0];
    b.ownerCultivatorId = p.cultivator.id;
    b.id = '00000000-0000-4000-8000-' + String(200 + id).padStart(12, '0');
    p.beasts!.lineup = {
      carriedBeastIds: [b.id],
      leadBeastId: b.id,
      revision: 0,
    };
  }
  const progress = p.sect!;
  p.autoStrategy = freezeAutoV2(progress.activePathId!);
  const path = COMBAT_V6_SECT_DEFINITIONS[sect].paths[index];
  progress.meridianDepth = MERIDIAN_LEVELS.filter((n) => lane > 0 && level >= n)
    .length as typeof progress.meridianDepth;
  progress.meridianLoadouts[index].nodeIds = path.nodes
    .filter(
      (n) =>
        n.layer <= progress.meridianDepth &&
        n.slot === (n.layer === 7 ? 2 : lane) &&
        !n.automatic,
    )
    .map((n) => n.id);
  return p;
}
type Match = ReturnType<typeof compileRankingBattle>;
function auto(b: ReturnType<typeof createBattle>, m: Match) {
  const state = b.state;
  return state.units
    .filter((u) => u.kind === 'player')
    .flatMap((u) =>
      automaticCommands(
        state,
        u.id,
        m.skills!,
        (id) => b.queryCommands(id, 'current'),
        { statusDefs: m.statusDefs, strategies: m.autoStrategies },
      ),
    );
}
function fight(m: Match, seed: number) {
  const b = createBattle({ ...m, seed, ruleset: daoyouRulesetV6 });
  while (!b.finished) {
    for (const e of auto(b, m)) b.submit(e.unitId, e.command);
    b.lockAndResolve();
  }
  return b.state;
}
it.each(
  paths.slice(0, 7).flatMap((i) => [120, 180].map((level) => [i, level])),
)(
  'duel %i %i',
  (i, level) => {
    for (const pet of [0, 1])
      for (const j of paths.slice(i + 1)) {
        const counts = [0, 0, 0, 0];
        for (const reverse of [false, true]) {
          const m = compileRankingBattle(
            [
              contestant(reverse ? j : i, 1, level, pet),
              contestant(reverse ? i : j, 2, level, pet),
            ],
            1,
          );
          expect(m.units).toHaveLength(pet ? 4 : 2);
          for (let k = 0; k < (full ? 250 : 1); k++) {
            const s = fight(m, 100003 + 7919 * k);
            const w = s.result!.winner;
            counts[w === 0 || w === 1 ? (reverse ? 1 - w : w) : 2]++;
            counts[3] += s.round;
          }
        }
        expect(counts[3]).toBeGreaterThan(0);
        record('duel', level, pet, i, j, ...counts);
      }
  },
  3600000,
);

const basic = [
  ['fivefold_judgment', 'thunder_prison'],
  ['strike', 'pierce'],
  ['pierce', 'chorus'],
  ['bell_strike', 'bell_strike'],
];
function dummy(
  slot: number,
  magicDef: number,
  hp = 10000000,
  physicalAtk = 0,
): LineupUnit {
  return {
    id: 't' + slot,
    kind: 'npc',
    slot,
    side: 1,
    level: 120,
    name: '靶' + slot,
    attrs: { hp, mp: 3000, physicalAtk, physicalDef: 500, speed: 10, magicDef },
  };
}
function fixture(i: number, level = 120, lane = 2, high = false) {
  const p = build(i, 1, level, 0, lane);
  if (high) equip(p, level);
  const m = compileRankingBattle([p, build(0, 2, level)], 1);
  m.units = m.units.slice(0, 1);
  m.versions = {
    ...m.versions,
    rulesetVersion: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS.rulesetVersion,
  };
  return m;
}
function cast(
  b: ReturnType<typeof createBattle>,
  id: string,
  names: string[],
): Command {
  const q = b.queryCommands(id, 'current');
  for (const name of names) {
    const s = q.skills.find(
      (x) => x.skillId.endsWith('.' + name) && x.canExecuteNow,
    );
    if (s)
      return {
        type: 'skill',
        skillId: s.skillId,
        targets: s.selectableTargetIds.slice(0, 1),
      };
  }
  return { type: 'defend' };
}
it.each(paths)('growth %i', (i) => {
  for (const l of [30, 60, 70, 90, 120, 150, 180]) {
    const m = fixture(i, l);
    const u = m.units[0];
    const a = u.attrs;
    expect(u.level).toBe(l);
    record(
      'stats',
      i,
      l,
      a.magicAtk,
      a.magicDef,
      a.hp,
      a.mp,
      a.speed,
      a.spellCultivate,
      a.physicalDef,
      a.healPower,
      u.skillLevels?.[
        schools[Math.floor(i / 2)] + '.skill.' + basic[Math.floor(i / 2)][0]
      ],
      l === 120 ? u.resources : [],
    );
  }
});
it.each([0, 2, 4, 6].flatMap((i) => [120, 180].map((level) => [i, level])))(
  'panel %i %i',
  (i, level) => {
    const m = fixture(i, level, 0);
    const u = m.units[0];
    u.attrs = {
      hp: 50000,
      mp: 50000,
      magicAtk: 1000,
      speed: 200,
      physicalAtk: 0,
      physicalDef: 0,
    };
    const ruleset = {
      ...daoyouRulesetV6,
      formulas: {
        ...daoyouRulesetV6.formulas,
        fluctuationMin: 1,
        fluctuationMax: 1,
      },
    };
    for (const d of full ? [300, 600, 900, 1200, 1500, 1800] : [600])
      for (const n of full ? [1, 2, 3, 5, 7, 10] : [1, 7]) {
        const units = [u, ...Array.from({ length: n }, (_, j) => dummy(j, d))];
        for (const name of [
          [
            'thunder_prison',
            'fivefold_judgment',
            'sky_rumble',
            'twin_thunder',
            'heavenly_tribulation',
          ],
          ['pierce', 'strike', 'stars', 'burn', 'overload'],
          ['chorus', 'pierce', 'resonate', 'rage_finisher'],
          ['bell_strike'],
        ][i / 2]) {
          const b = createBattle({ ...m, units, ruleset, seed: 413 });
          const id = u.id!;
          for (const r of b.unit(id).resources)
            if (
              r.id.endsWith('rage') ||
              ['resonate', 'rage_finisher'].includes(name)
            )
              r.current = r.max ?? 0;
          const c = cast(b, id, [name]);
          if (c.type !== 'skill') throw Error(name);
          b.submit(id, c);
          b.lockAndResolve();
          const hits = b
            .log()
            .flatMap((e) =>
              e.type === 'damage' && e.sourceId === id ? [e.amount] : [],
            );
          expect(hits.length).toBeGreaterThan(0);
          if (d === 600 && name === 'thunder_prison' && n === 7)
            expect(hits).toEqual(Array(7).fill(level === 120 ? 600 : 675));
          if (d === 600 && name === 'fivefold_judgment')
            expect(hits).toEqual([level === 120 ? 1440 : 1710]);
          record('panel', level, i, d, n, name, hits);
        }
      }
  },
);

function rotation(i: number, n: number, round: number, policy: number) {
  const s = Math.floor(i / 2);
  const main = basic[s][Number(n > 1)];
  if (policy === 1) return [main, 'resonate'];
  const setup = ['draw_lightning', 'open_vessel', 'harmony', 'bell_strike'][s];
  if ((round - 1) % (s === 0 ? 6 : 7) === 0) return [setup, 'resonate', main];
  if (s === 1)
    return [round % 3 === 1 ? (n === 1 ? 'burn' : 'stars') : main, main];
  return ['resonate', main];
}
function trial(
  m: Match,
  i: number,
  n: number,
  def: number,
  policy: number,
  seed: number,
  scene = 0,
  mana = 3000,
) {
  const units = [
    m.units[0],
    ...Array.from({ length: n }, (_, j) => {
      const boss = scene === 2 && j === 0;
      return dummy(
        j,
        boss ? 1450 : def,
        scene ? (boss ? 10500 : 2600) : 10000000,
        scene ? (boss ? 1550 : 900) : 0,
      );
    }),
  ];
  for (const t of units.slice(1)) {
    t.attrs.mp = mana;
    if (scene && m.units[0].level === 180) {
      // Same encounter ratios, scaled from 120 to 180 for the late-game comparison.
      t.level = 180;
      t.attrs.hp *= 1.5;
      t.attrs.physicalAtk *= 1.5;
      t.attrs.magicDef = (t.attrs.magicDef ?? 0) * 1.5;
      t.attrs.mp *= 1.5;
    }
  }
  const b = createBattle({ ...m, units, seed, ruleset: daoyouRulesetV6 });
  const id = units[0].id!;
  let first = 0;
  const timeline: number[] = [];
  const actions: string[] = [];
  let rounds = 0;
  let peak = 0;
  let last = 0;
  while (!b.finished && rounds < 20) {
    rounds++;
    const c = policy
      ? cast(b, id, rotation(i, n, rounds, policy))
      : auto(b, m)[0]?.command;
    if (c) b.submit(id, c);
    const start = b.log().length;
    b.lockAndResolve();
    for (const e of b.log().slice(start)) {
      if (e.type === 'actionStart' && e.unitId === id)
        actions.push(
          e.command.type === 'skill'
            ? e.command.skillId.split('.').at(-1)!
            : e.command.type,
        );
      if (
        e.type === 'damage' &&
        e.targetId.startsWith('t') &&
        !e.hpAfter &&
        !first
      )
        first = rounds;
    }
    const damage = units
      .slice(1)
      .reduce((t, u) => t + u.attrs.hp - b.unit(u.id!).attrs.hp, 0);
    peak = Math.max(peak, damage - last);
    last = damage;
    if ([1, 3, 5, 10, 20].includes(rounds)) timeline.push(damage);
  }
  const mp = b
    .log()
    .reduce(
      (t, e) => t + (e.type === 'mpCost' && e.unitId === id ? e.amount : 0),
      0,
    );
  const drain = b
    .log()
    .reduce(
      (t, e) => t + (e.type === 'mpDamage' && e.sourceId === id ? e.amount : 0),
      0,
    );
  return {
    timeline,
    actions,
    mp,
    drain,
    peak,
    first,
    rounds,
    win: b.state.result?.winner === 0,
    hp: b.unit(id).attrs.hp,
  };
}
function mean(values: number[]) {
  return values.length
    ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) /
        100
    : null;
}
it.each(paths)(
  'cycle %i',
  (i) => {
    const cases = full
      ? [
          [30, 2],
          [60, 2],
          [70, 2],
          [90, 2],
          [120, 2],
          [150, 2],
          [180, 2],
          [180, 1],
          [180, 3],
        ]
      : [[120, 2]];
    for (const [level, lane] of cases) {
      const m = fixture(i, level, lane);
      for (const n of full && level === 120 ? [1, 2, 3, 5, 7, 10] : [1, 7]) {
        for (const policy of level === 120 ? [0, 1, 2] : [0]) {
          const count = full ? (level === 120 ? 50 : 20) : 1;
          const runs = Array.from({ length: count }, (_, k) =>
            trial(m, i, n, level * 9, policy, 100003 + 7919 * k),
          );
          expect(
            runs.every((x) => x.timeline.length === 5 && x.timeline[4] > 0),
          ).toBe(true);
          record(
            'cycle',
            i,
            level,
            lane,
            n,
            policy,
            ...runs[0].timeline.map((_, t) =>
              mean(runs.map((x) => x.timeline[t])),
            ),
            mean(runs.map((x) => x.mp)),
            mean(runs.map((x) => x.peak)),
            runs[0].actions,
          );
        }
      }
    }
  },
  600000,
);
it.each(paths.flatMap((i) => [120, 180].map((level) => [i, level])))(
  'wave %i %i',
  (i, level) => {
    const m = fixture(i, level, 2, level === 180);
    for (const [scene, n] of [
      [1, 5],
      [1, 7],
      [2, 3],
    ]) {
      const runs = Array.from({ length: full ? 500 : 1 }, (_, k) =>
        trial(m, i, n, 850, 0, 100003 + 7919 * k, scene),
      );
      const won = runs.filter((x) => x.win);
      expect(runs.every((x) => x.rounds > 0)).toBe(true);
      record(
        'wave',
        level,
        i,
        scene,
        n,
        won.length,
        mean(won.map((x) => x.rounds)),
        mean(runs.filter((x) => x.first).map((x) => x.first)),
        mean(won.map((x) => x.hp)),
        runs.filter((x) => x.hp <= 0).length,
        runs.filter((x) => x.first).length,
      );
    }
  },
  600000,
);

// Keep the two Tianyan paths out of the rotations specific to the original four schools.
const tianyanPaths = [0, 1].map(path => 2 * schools.indexOf('tianyan') + path);
it('衍法对高法防单敌用土印接淬锋，法力只够一招时直接点杀', () => {
  const m = fixture(tianyanPaths[0], 120);
  const enemy = dummy(0, 1450);
  const b = createBattle({ ...m, units: [m.units[0], enemy], seed: 100003, ruleset: daoyouRulesetV6 });
  const actor = b.unit(m.units[0].id!);
  b.applyStatus(actor.id, 'tianyan.status.mark.water', 1);
  const select = () => auto(b, m)[0].command;
  actor.attrs.mp = 100;
  expect(select()).toMatchObject({ skillId: 'tianyan.skill.metal' });
  actor.attrs.mp = actor.attrs.maxMp;
  const first = select();
  expect(first).toMatchObject({ skillId: 'tianyan.skill.earth' });
  b.submit(actor.id, first);
  b.lockAndResolve();
  expect(select()).toMatchObject({ skillId: 'tianyan.skill.metal' });
});
it.each(tianyanPaths.flatMap(i => [120, 180].map(level => [i, level])))(
  '天衍自动战斗 %i %i', (i, level) => {
    const m = fixture(i, level, 2, level === 180);
    for (const [scene, n] of [[1, 7], [2, 3]]) {
      const runs = Array.from({ length: full ? 40 : 4 }, (_, k) =>
        trial(m, i, n, 850, 0, 100003 + 7919 * k, scene));
      const wins = runs.filter(run => run.win);
      record('tianyan', level, i, scene, wins.length, mean(wins.map(run => run.rounds)),
        runs.filter(run => run.hp <= 0).length, runs.find(run => !run.win)?.actions, runs[0].actions);
      // Keep the 120 Hetu boss design target and the existing Luoshu regression floor.
      const baseline = scene === 1 || level === 180 ? 40 : i === tianyanPaths[0] ? 32 : 38;
      expect(wins.length).toBeGreaterThanOrEqual(full ? baseline : runs.length / 2);
    }
    if (!full) return;
    for (const pet of [0, 1]) {
      const counts = [0, 0, 0];
      for (const opponent of paths.slice(0, 6)) {
        for (const side of [0, 1]) {
          const match = compileRankingBattle([
            contestant(side ? opponent : i, 1, level, pet),
            contestant(side ? i : opponent, 2, level, pet),
          ], 1);
          for (let k = 0; k < 10; k++) {
            const winner = fight(match, 100003 + 7919 * k).result!.winner;
            counts[winner === side ? 0 : winner === 1 - side ? 1 : 2]++;
          }
        }
      }
      record('tianyan-duel', level, i, pet, ...counts);
    }
  }, 60000,
);

function team(i: number, reverse: boolean, level: number) {
  const m = compileRankingBattle(
    [
      contestant(reverse ? 2 : i, 1, level),
      contestant(reverse ? i : 2, 2, level),
    ],
    1,
  );
  for (const [slot, sect] of (['lingxiao', 'youdu'] as const).entries()) {
    const pair = [1, 2].map((side) => {
      const { realm, stage } = getLevelRealmStage(level);
      const p = towerReferenceBuild(sect, realm, stage, 0);
      if (level === 180) equip(p, level);
      p.autoStrategy = freezeAutoV2(p.sect!.activePathId!);
      p.cultivator.id = build(0, 10 * (slot + 1) + side).cultivator.id;
      p.beasts = undefined;
      return p;
    });
    const other = compileRankingBattle([pair[0], pair[1]], 1);
    Object.assign(m.autoStrategies!, other.autoStrategies);
    m.units.push(...other.units.map((u) => ({ ...u, slot: slot + 1 })));
    for (const s of other.skills!)
      if (!m.skills!.some((x) => x.id === s.id)) m.skills!.push(s);
    for (const s of other.statusDefs!)
      if (!m.statusDefs!.some((x) => x.id === s.id)) m.statusDefs!.push(s);
  }
  return m;
}
it.each(paths.flatMap((i) => [120, 180].map((level) => [i, level])))(
  'team %i %i',
  (i, level) => {
    const rows = [];
    for (const reverse of [false, true]) {
      const m = team(i, reverse, level);
      const id = m.units[Number(reverse)].id!;
      for (let k = 0; k < (full ? 250 : 1); k++) {
        const b = createBattle({
          ...m,
          seed: 100003 + 7919 * k,
          ruleset: daoyouRulesetV6,
        });
        while (!b.finished) {
          for (const e of auto(b, m)) b.submit(e.unitId, e.command);
          b.lockAndResolve();
        }
        let heal = 0,
          damage = 0,
          kills = 0;
        for (const e of b.log()) {
          if (e.type === 'heal' && e.sourceId === id) heal += e.amount;
          if (e.type === 'damage' && e.sourceId === id) {
            damage += e.amount;
            if (e.hpAfter === 0) kills++;
          }
        }
        const w = b.state.result!.winner;
        rows.push({
          win: w === Number(reverse),
          draw: w !== 0 && w !== 1,
          damage,
          heal,
          kills,
          hp: b.unit(id).attrs.hp,
          round: b.state.round,
        });
      }
    }
    expect(rows.every((x) => x.round > 0)).toBe(true);
    record(
      'team',
      level,
      i,
      rows.filter((x) => x.win).length,
      rows.filter((x) => x.draw).length,
      mean(rows.map((x) => x.round)),
      mean(rows.map((x) => x.damage)),
      mean(rows.map((x) => x.heal)),
      mean(rows.map((x) => x.kills)),
      rows.filter((x) => x.hp > 0).length,
    );
  },
  600000,
);

// Keep the pet allocation identical for both sides in the cross-path matrix.
function contestant(i: number, id: number, level: number, pet = 0) {
  const p = build(i, id, level, pet);
  if (level === 180) equip(p, level);
  return p;
}
function geared(i: number, id: number, level: number, pet: boolean) {
  const p = build(i, id, level, Number(pet));
  if (p.beasts) {
    const a = p.beasts.beasts[0].allocatedAttributes;
    if (i < 4) {
      a.constitution += level;
      a.strength -= level;
    } else {
      a.constitution -= level;
      a.strength += level;
    }
  }
  equip(p, level);
  return p;
}
function equip(p: ReturnType<typeof build>, level: number, seed = 128) {
  for (const [slot, item] of Object.entries(p.equipment ?? {})) {
    const g = generateDaoEquipmentV1({
      id: item.id,
      templateId: item.templateId,
      equipmentLevel: level - 10,
      baseQuality: 1,
      seed,
      createdAt: item.createdAt,
      generatorVersion: DAO_EQUIPMENT_GENERATOR_VERSION,
    });
    if (!g.ok) throw Error(JSON.stringify(g.diagnostics));
    Object.assign(p.equipment!, { [slot]: g.instance });
  }
}
it.each(paths)(
  'gear %i',
  (i) => {
    for (const level of [120, 180]) {
      const m = compileRankingBattle(
        [geared(i, 1, level, false), build(0, 2, level)],
        1,
      );
      m.versions.rulesetVersion =
        COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS.rulesetVersion;
      const a = m.units[0].attrs;
      const averages = [];
      for (const n of [1, 7]) {
        const runs = Array.from({ length: full ? 100 : 1 }, (_, k) =>
          trial(m, i, n, level * 9, 0, 100003 + 7919 * k),
        );
        averages.push(mean(runs.map((x) => x.timeline[4])));
      }
      expect(averages[0]).toBeGreaterThan(0);
      record(
        'gear',
        i,
        level,
        a.magicAtk,
        a.magicDef,
        a.hp,
        a.speed,
        ...averages,
      );
    }
    for (const pet of [false, true]) {
      let wins = 0,
        draws = 0;
      for (const reverse of [false, true]) {
        const m = compileRankingBattle(
          [
            geared(reverse ? 2 : i, 1, 180, pet),
            geared(reverse ? i : 2, 2, 180, pet),
          ],
          1,
        );
        for (let k = 0; k < (full ? 250 : 1); k++) {
          const w = fight(m, 100003 + 7919 * k).result!.winner;
          if (w === Number(reverse)) wins++;
          if (w !== 0 && w !== 1) draws++;
        }
      }
      record('end', i, pet, wins, draws);
    }
  },
  600000,
);

// Same seven enemies, varying only the initial MP pool or the player's command.
it.each([
  [0, 3000, 0],
  [1, 3000, 0],
  [1, 0, 0],
  [1, 3000, 1],
  [2, 3000, 0],
  [4, 3000, 0],
])(
  'pressure %i %i %i',
  (i, mana, policy) => {
    const m = fixture(i);
    const runs = Array.from({ length: full ? 3000 : 1 }, (_, k) =>
      trial(m, i, 7, 850, policy, 100003 + 7919 * k, 1, mana),
    );
    const wins = runs.filter((x) => x.win);
    const times = wins.map((x) => x.rounds).sort((a, b) => a - b);
    expect(runs.every((x) => x.first > 0)).toBe(true);
    if (i === 1) expect(runs[0].actions[0]).toBe('thunder_prison');
    record(
      'pressure',
      i,
      mana,
      policy,
      wins.length,
      mean(times),
      times[Math.floor(times.length / 2)],
      times[Math.floor(times.length * 0.9)],
      mean(runs.map((x) => x.drain)),
      mean(runs.map((x) => x.mp)),
      runs[0].actions,
    );
  },
  600000,
);
it.each([6, 7])('healing %i', (i) => {
  const m = fixture(i);
  for (const n of [1, 3, 5]) {
    const u = m.units[0];
    const allies = Array.from({ length: n }, (_, j) => ({
      ...dummy(j + 1, 500, 100),
      id: 'a' + j,
      side: 0 as const,
      kind: 'player' as const,
    }));
    for (const ally of allies) Object.assign(ally.attrs, { maxHp: 10000 });
    const b = createBattle({
      ...m,
      units: [u, ...allies, dummy(0, 500)],
      ruleset: daoyouRulesetV6,
    });
    const id = u.id!;
    b.submit(id, cast(b, id, ['rain_heal']));
    b.lockAndResolve();
    const hits = b
      .log()
      .flatMap((e) =>
        e.type === 'heal' && e.sourceId === id && e.amount > 0
          ? [e.amount]
          : [],
      );
    expect(hits).toHaveLength(n);
    record('heal', i, n, hits);
  }
});

// Distinguish a successful freeze application from actually losing an action.
it.each([2, 3])(
  'control %i',
  (i) => {
    for (const j of [0, 4]) {
      const results = [];
      for (const reverse of [false, true]) {
        const m = compileRankingBattle(
          [build(reverse ? j : i, 1), build(reverse ? i : j, 2)],
          1,
        );
        const id = m.units[Number(reverse)].id!;
        const target = m.units[Number(!reverse)].id!;
        for (let k = 0; k < (full ? 250 : 1); k++) {
          const b = createBattle({
            ...m,
            seed: 100003 + 7919 * k,
            ruleset: daoyouRulesetV6,
          });
          while (!b.finished) {
            for (const e of auto(b, m)) b.submit(e.unitId, e.command);
            b.lockAndResolve();
          }
          const ice = b
            .log()
            .filter(
              (e) =>
                e.type === 'statusApplied' &&
                e.unitId === target &&
                e.statusId.startsWith('wuxiang.status.ice'),
            ).length;
          const skips = b
            .log()
            .flatMap((e) =>
              e.type === 'actionSkip' && e.unitId === target ? [e.reason] : [],
            );
          const casts = b
            .log()
            .flatMap((e) =>
              e.type === 'actionStart' &&
              e.unitId === id &&
              e.command.type === 'skill'
                ? [e.command.skillId]
                : [],
            );
          results.push({ ice, skips, casts });
        }
      }
      expect(results.length).toBe(full ? 500 : 2);
      const counts = (ids: string[]) =>
        Object.fromEntries(
          [...new Set(ids)].map((id) => [
            id,
            ids.filter((x) => x === id).length,
          ]),
        );
      record(
        'control',
        i,
        j,
        results.filter((x) => x.ice).length,
        counts(results.flatMap((x) => x.skips)),
        counts(results.flatMap((x) => x.casts)),
      );
    }
  },
  600000,
);

// Both Jiujie paths against the same opponent and pet, swapping sides.
it.each([0, 1])(
  'paired %i',
  (path) => {
    let wins = 0,
      draws = 0,
      casts = 0,
      drained = 0;
    for (const reverse of [false, true]) {
      const m = compileRankingBattle(
        [
          build(reverse ? 2 : path, 1, 120, 1),
          build(reverse ? path : 2, 2, 120, 1),
        ],
        1,
      );
      const id = m.units.find(
        (u) => u.kind === 'player' && u.side === Number(reverse),
      )!.id!;
      for (let k = 0; k < (full ? 1500 : 1); k++) {
        const b = createBattle({
          ...m,
          seed: 100003 + 7919 * k,
          ruleset: daoyouRulesetV6,
        });
        while (!b.finished) {
          for (const e of auto(b, m)) {
            const c = e.command;
            const rumble =
              e.unitId === id &&
              c.type === 'skill' &&
              c.skillId === 'jiujie.skill.sky_rumble';
            if (rumble) casts++;
            b.submit(e.unitId, c);
          }
          b.lockAndResolve();
        }
        const w = b.state.result!.winner;
        if (w === Number(reverse)) wins++;
        if (w !== 0 && w !== 1) draws++;
        for (const e of b.log())
          if (e.type === 'mpDamage' && e.sourceId === id) drained += e.amount;
      }
    }
    expect(casts).toBe(0);
    expect(drained).toBe(0);
    record('paired', path, wins, draws, casts, drained);
  },
  600000,
);

it('魔心对三个以上敌人积寂念再群攻，双目标保留烈念点杀', () => {
  const m = fixture(3);
  for (const n of [1, 2, 3, 7]) {
    const { actions } = trial(m, 3, n, 1080, 0, 100003);
    if (n >= 3) expect(actions.slice(0, 2)).toEqual(['pierce', 'stars']);
    else expect(actions[0]).toBe('strike');
  }
});

// Keep the uncapped offensive and defensive stats. Isolate the level 121–180
// speed gain against the two paths tied with Jiujie at 811 speed.
it.each([0, 1])(
  'initiative %i',
  (i) => {
    for (const j of [6, 7])
      for (const pet of [0, 1]) {
        let wins = 0,
          draws = 0;
        for (const reverse of [false, true]) {
          const m = compileRankingBattle(
            [
              contestant(reverse ? j : i, 1, 180, pet),
              contestant(reverse ? i : j, 2, 180, pet),
            ],
            1,
          );
          const player = m.units.find(
            (u) => u.kind === 'player' && u.side === Number(reverse),
          )!;
          const opponent = m.units.find(
            (u) => u.kind === 'player' && u.side !== player.side,
          )!;
          expect(player.attrs.speed).toBe(opponent.attrs.speed);
          player.attrs.speed -= 30;
          for (let k = 0; k < (full ? 250 : 1); k++) {
            const w = fight(m, 100003 + 7919 * k).result!.winner;
            if (w === Number(reverse)) wins++;
            if (w !== 0 && w !== 1) draws++;
          }
        }
        expect(wins + draws).toBeLessThanOrEqual(full ? 500 : 2);
        record('initiative', i, j, pet, wins, draws);
      }
  },
  600000,
);

// 同面板、无经脉。蓄念和积息实际出手，只统计最后一招。
// 澄心单独预置，测量净化成功后的必连收益。
function finisher(
  i: number,
  level: number,
  defense: number,
  targets: number,
  sequence: string[],
  options: {
    primaryHp?: number;
    clarity?: boolean;
    scale?: number;
    overflow?: number;
  } = {},
) {
  const m = fixture(i, level, 0);
  const u = m.units[0];
  if (options.overflow !== undefined) {
    const skill = u.skillOverrides?.find((s) => s.id.endsWith('.resonate'));
    const group = skill?.effects.find((e) => e.type === 'withTargets');
    if (!group?.snapshots) throw Error('鲲翻沧海缺少溢伤参数');
    group.snapshots.overflowScale = options.overflow;
  }
  u.attrs = {
    hp: 50000,
    mp: 50000,
    magicAtk: options.scale ? scaledAttack(options.scale) : 1000,
    physicalAtk: 0,
    physicalDef: 0,
    speed: 200,
  };
  const b = createBattle({
    ...m,
    seed: 413,
    units: [
      u,
      ...Array.from({ length: targets }, (_, j) =>
        dummy(j, defense, j === 0 ? options.primaryHp : undefined),
      ),
    ],
    ruleset: {
      ...daoyouRulesetV6,
      formulas: {
        ...daoyouRulesetV6.formulas,
        fluctuationMin: 1,
        fluctuationMax: 1,
      },
    },
  });
  if (options.clarity) b.applyStatus(u.id!, 'jiujie.status.clarity', 3, u.id!);
  let last = 0;
  for (const name of sequence) {
    const c = cast(b, u.id!, [name]);
    if (c.type !== 'skill') throw Error(name);
    last = b.log().length;
    b.submit(u.id!, c);
    b.lockAndResolve();
  }
  return b
    .log()
    .slice(last)
    .reduce(
      (sum, e) =>
        sum + (e.type === 'damage' && e.sourceId === u.id ? e.amount : 0),
      0,
    );
}

it.each([120, 180])(
  '法系定位 %i 级，七靶常态、蓄念群爆、满息点杀和高防',
  (level) => {
    const sample = (def: number) => [
      finisher(0, level, def, 7, ['thunder_prison']),
      finisher(2, level, def, 7, ['stars']),
      finisher(4, level, def, 7, ['chorus']),
      finisher(6, level, def, 7, ['bell_strike']),
      finisher(2, level, def, 7, [
        'open_vessel',
        'pierce',
        'pierce',
        'pierce',
        'stars',
      ]),
      finisher(0, level, def, 1, ['fivefold_judgment']),
      finisher(2, level, def, 1, ['strike']),
      finisher(4, level, def, 1, ['pierce']),
      finisher(2, level, def, 1, [
        'open_vessel',
        'strike',
        'strike',
        'strike',
        'burn',
      ]),
      finisher(4, level, def, 1, ['blood_refill', 'resonate']),
    ];
    const normal = sample(600);
    const high = sample(1500);
    const spill = finisher(4, level, 600, 7, ['blood_refill', 'resonate'], {
      primaryHp: 2600,
    });
    const chain = finisher(0, level, 600, 7, ['thunder_prison'], {
      clarity: true,
    });
    const empty = finisher(2, level, 600, 1, ['burn']);
    const two = finisher(2, level, 600, 1, ['strike', 'strike', 'burn']);
    record('role', level, normal, high, spill, chain, empty, two);
    const [
      storm,
      stars,
      chorus,
      bell,
      burst,
      judgment,
      strike,
      pierce,
      burn,
      resonate,
    ] = normal;
    expect(storm).toBeGreaterThan(Math.max(stars, chorus, bell));
    expect(chain).toBeGreaterThan(storm);
    expect(burst).toBeGreaterThan(chain);
    // 主目标只计实际可扣气血，四个副目标各承受全额溢伤。
    expect(spill).toBe(resonate + 4 * (resonate - 2600));
    const effective = spill - (resonate - 2600);
    expect(effective).toBeGreaterThan(storm);
    expect(effective).toBe(2600 + 4 * (resonate - 2600));
    expect(Math.min(judgment, pierce)).toBeGreaterThan(Math.max(strike, empty));
    // 常态单法与群法分工。相同面板、常规法防下零息裂云应高于五雷。
    expect(pierce).toBeGreaterThan(judgment);
    expect(two).toBeGreaterThan(Math.max(judgment, pierce));
    expect(burn).toBeGreaterThan(two);
    expect(resonate).toBeGreaterThan(burn);
    expect(high[4] / burst).toBeGreaterThan(
      Math.max(high[0] / storm, high[2] / chorus),
    );
  },
);

// 固定面板、无其他法攻来源时，等效换算法攻可隔离系数影响，不修改共享规则。
function scaledAttack(scale: number) {
  return (1000 * scale) / DaoyouRule.playerSpellAttackScale;
}

it.runIf(full).each([1.7, 1.6, 1.5])(
  '双霆两回合 %f',
  (scale) => {
    const m = fixture(0, 180, 0);
    const u = m.units[0];
    u.attrs = {
      hp: 50000,
      mp: 50000,
      magicAtk: scaledAttack(scale),
      physicalAtk: 0,
      physicalDef: 0,
      speed: 200,
    };
    for (const coeff of [null, 0.8, 1, 1.3, 1.45, 1.5]) {
      const name = coeff === null ? 'fivefold_judgment' : 'twin_thunder';
      const skillOverrides = u.skillOverrides!.map((s) =>
        coeff !== null && s.id.endsWith('.twin_thunder')
          ? {
              ...s,
              effects: s.effects.map((e) =>
                e.type === 'strike' ? { ...e, coeff } : e,
              ),
            }
          : s,
      );
      const totals = [];
      const counts = Array<number>(6).fill(0);
      for (let k = 0; k < 2000; k++) {
        const b = createBattle({
          ...m,
          units: [{ ...u, skillOverrides }, dummy(0, 600)],
          seed: 100003 + 7919 * k,
          ruleset: daoyouRulesetV6,
        });
        for (let round = 0; round < 2; round++) {
          const command = cast(b, u.id!, [name]);
          if (round === 0 || coeff === null) {
            if (command.type !== 'skill') throw Error(name);
            b.submit(u.id!, command);
          }
          b.lockAndResolve();
        }
        const hits = b
          .log()
          .flatMap((e) =>
            e.type === 'damage' && e.sourceId === u.id ? [e.amount] : [],
          );
        counts[hits.length - 1]++;
        totals.push(hits.reduce((sum, x) => sum + x, 0));
      }
      expect(counts.reduce((a, b) => a + b)).toBe(totals.length);
      totals.sort((a, b) => a - b);
      record(
        name,
        scale,
        coeff,
        mean(totals),
        totals[999],
        totals[1899],
        counts,
      );
    }
  },
  120000,
);

it.runIf(full).each([1.7, 1.6, 1.5])('法攻系数对照 %f', (scale) => {
  for (const defense of [600, 1200, 1500]) {
    const hit = (i: number, n: number, sequence: string[]) =>
      finisher(i, 180, defense, n, sequence, { scale });
    const judgment = hit(0, 1, ['fivefold_judgment']);
    const storm = hit(0, 7, ['thunder_prison']);
    const stars = hit(2, 7, [
      'open_vessel',
      'pierce',
      'pierce',
      'pierce',
      'stars',
    ]);
    const burn = hit(2, 1, [
      'open_vessel',
      'strike',
      'strike',
      'strike',
      'burn',
    ]);
    const sequence = ['blood_refill', 'resonate'];
    const primary = hit(4, 1, sequence);
    record(
      'scale',
      scale,
      defense,
      judgment,
      storm,
      stars,
      burn,
      primary,
      hit(6, 7, ['bell_strike']),
    );
    for (const primaryHp of [600, 2600, 4400]) {
      const damage = [0.5, 1].map((overflow) => {
        const total = finisher(4, 180, defense, 7, sequence, {
          scale,
          overflow,
          primaryHp,
        });
        const extra = Math.max(0, primary - primaryHp);
        expect(total).toBe(primary + 4 * Math.floor(extra * overflow));
        return total - extra;
      });
      record('spill', scale, defense, primaryHp, ...damage);
    }
  }
});

// 对照组和试验组共用默认策略与种子，分别记录技能兑现次数和对局结果。
it
  .runIf(full)
  .each(
    paths.flatMap((i) =>
      [1.7, 1.65, 1.6, 1.5, ...([0, 1, 4, 5].includes(i) ? ['special'] : [])].map(
        (variant) => [i, variant] as const,
      ),
    ),
  )(
  '综合定位 %i %s',
  (i, variant) => {
    const original = DaoyouRule.playerSpellAttackScale;
    try {
      const scale = typeof variant === 'number' ? variant : original;
      Object.assign(DaoyouRule, { playerSpellAttackScale: scale });
      for (const mode of ['solo', 'pet', 'team']) {
        const totals: Record<string, number> = {};
        const add = (key: string, amount = 1) => {
          totals[key] = (totals[key] ?? 0) + amount;
        };
        for (const j of mode === 'team' ? [2] : paths.filter((j) => j !== i)) {
          for (const reverse of [false, true]) {
            const side = Number(reverse);
            const pet = Number(mode === 'pet');
            const m =
              mode === 'team'
                ? team(i, reverse, 180)
                : compileRankingBattle(
                    [
                      contestant(reverse ? j : i, 1, 180, pet),
                      contestant(reverse ? i : j, 2, 180, pet),
                    ],
                    1,
                  );
            const id = m.units.find(
              (u) => u.side === side && u.kind === 'player',
            )!.id!;
            if (variant === 'special' && (i === 4 || i === 5)) {
              for (const skill of m.units.find((u) => u.id === id)!
                .skillOverrides!) {
                if (
                  ![
                    'wanqiao.skill.resonate',
                    'wanqiao.skill.rage_finisher',
                  ].includes(skill.id)
                )
                  continue;
                const effect = skill.effects.find(
                  (e) => e.type === 'withTargets',
                );
                if (!effect?.snapshots) throw Error(skill.id);
                effect.snapshots.overflowScale = skill.id.endsWith('.resonate')
                  ? 0.5
                  : 0.625;
              }
            }
            for (let k = 0; k < (mode === 'team' ? 100 : 50); k++) {
              const b = createBattle({
                ...m,
                seed: 100003 + 7919 * k,
                ruleset: daoyouRulesetV6,
              });
              while (!b.finished) {
                for (const e of auto(b, m)) {
                  let command = e.command;
                  // 仅替换已持有澄心时再次选择宁心的指令，模拟手动兑现必连。
                  if (
                    variant === 'special' &&
                    i < 2 &&
                    e.unitId === id &&
                    command.type === 'skill' &&
                    command.skillId.endsWith('.clarity_rite') &&
                    statusesOf(b.unit(id)).some(
                      (s) => s.id === 'jiujie.status.clarity',
                    )
                  ) {
                    const group =
                      b.queryCommands(id, 'current').attackTargetIds.length >=
                      2;
                    const hit = cast(
                      b,
                      id,
                      group ? ['thunder_prison'] : ['fivefold_judgment'],
                    );
                    if (hit.type === 'skill') command = hit;
                  }
                  b.submit(e.unitId, command);
                }
                b.lockAndResolve();
              }
              add('games');
              add('rounds', b.state.round);
              if (b.state.result!.winner === side) add('wins');
              if (b.unit(id).attrs.hp > 0) add('alive');
              const unique = new Set<string>();
              for (const e of b.log()) {
                if (e.type === 'actionStart' && e.unitId === id) {
                  add('turns');
                  if (e.command.type === 'skill') {
                    add(e.command.skillId.split('.').at(-1)!);
                    unique.add('cast');
                  }
                }
                if (e.type === 'actionSkip') {
                  if (e.unitId === id) add('skip.' + e.reason);
                  else if (
                    b.unit(e.unitId).side !== side &&
                    e.reason === 'seal-all'
                  ) {
                    add('enemySkip');
                    unique.add('skip');
                  }
                }
                if (e.type === 'unitRevived' && b.unit(e.unitId).side === side)
                  add('teamRevives');
                if (e.type === 'mpCost' && e.unitId === id)
                  add('spent', e.amount);
                // 非绑定状态可能没有 sourceId。己方只有受测者能施加本宗状态。
                if (e.type === 'statusApplied') {
                  const foe = b.unit(e.unitId).side !== side;
                  if (
                    (i === 2 || i === 3) &&
                    foe &&
                    e.statusId.startsWith('wuxiang.status.ice')
                  )
                    unique.add('ice');
                  if (
                    i < 2 &&
                    foe &&
                    e.statusId === 'jiujie.status.tribulation_mark'
                  )
                    unique.add('mark');
                  if (e.unitId === id && e.statusId === 'jiujie.status.clarity')
                    add('clarity');
                }
                if (
                  e.type === 'statusRemoved' &&
                  e.unitId === id &&
                  e.statusId === 'jiujie.status.clarity' &&
                  e.reason === 'consumed'
                )
                  add('used');
                if (!('sourceId' in e) || e.sourceId !== id) continue;
                if (e.type === 'mechanicTriggered') {
                  if (e.mechanicId.endsWith('.repeat')) {
                    add('repeat');
                    unique.add('combo');
                  }
                  if (e.mechanicId === 'wanqiao.overflow_damage') {
                    add('splashes');
                    unique.add('spill');
                  }
                }
                if (e.type === 'mpDamage') {
                  add('drain', e.amount);
                  if (e.amount > 0 && b.unit(e.targetId).kind === 'player') {
                    unique.add('drained');
                    if (e.mpAfter === 0) unique.add('empty');
                  }
                }
                if (e.type === 'heal') add('healing', e.amount);
                if (e.type === 'barrierChanged' && e.reason === 'absorbed')
                  add('absorbed', e.before - e.after);
                if (e.type === 'damage' && e.hpAfter === 0) add('downs');
              }
              for (const key of unique) add('with.' + key);
            }
          }
        }
        expect(totals.games).toBe(mode === 'team' ? 200 : 700);
        record('impact', i, variant, mode, totals);
      }
    } finally {
      Object.assign(DaoyouRule, { playerSpellAttackScale: original });
    }
  },
  600000,
);

// 同一残局只换踏雷的首招，统计实际发生的削蓝、敌方技能出手和胜负。
it.runIf(full).each([25, 160, 100])(
  '削蓝窗口 %i',
  (mana) => {
    for (const first of ['sky_rumble', 'thunder_prison']) {
      let wins = 0,
        casts = 0,
        drain = 0,
        failed = 0,
        enemySkills = 0,
        emptied = 0;
      for (const reverse of [false, true]) {
        const m = team(1, reverse, 180);
        const side = Number(reverse);
        const id = m.units[side].id!;
        for (let k = 0; k < 100; k++) {
          const b = createBattle({
            ...m,
            seed: 100003 + 7919 * k,
            ruleset: daoyouRulesetV6,
          });
          for (const t of b.state.units)
            if (t.side !== side)
              t.attrs.mp = mana === 25 ? Math.floor(t.attrs.maxMp / 4) : mana;
          for (const e of auto(b, m))
            b.submit(
              e.unitId,
              e.unitId === id ? cast(b, id, [first]) : e.command,
            );
          b.lockAndResolve();
          for (const e of b.log()) {
            if (e.type === 'actionStart') {
              if (
                e.unitId === id &&
                e.command.type === 'skill' &&
                e.command.skillId.endsWith('.' + first)
              )
                casts++;
              if (b.unit(e.unitId).side !== side && e.command.type === 'skill')
                enemySkills++;
            }
            if (e.type === 'mpDamage' && e.sourceId === id) {
              drain += e.amount;
              if (e.amount > 0 && !e.mpAfter) emptied++;
            }
            if (e.type === 'actionFailed' && b.unit(e.unitId).side !== side)
              failed++;
          }
          while (!b.finished) {
            for (const e of auto(b, m)) b.submit(e.unitId, e.command);
            b.lockAndResolve();
          }
          if (b.state.result!.winner === side) wins++;
        }
      }
      expect(casts).toBeGreaterThan(0);
      record(
        'mana',
        mana,
        first,
        casts,
        drain,
        emptied,
        enemySkills,
        failed,
        wins,
      );
    }
  },
  600000,
);

// 双霆在真实经脉下可能额外法连。木桩提高气血，避免提前击倒截断段数。
it.runIf(full).each([0, 1])(
  '双霆经脉 %i',
  (i) => {
    const m = fixture(i, 180, 2, true);
    const u = m.units[0];
    for (const coeff of [0.8, 1.3, 1.45, null]) {
      const skillOverrides = u.skillOverrides!.map((s) =>
        coeff !== null && s.id.endsWith('.twin_thunder')
          ? {
              ...s,
              effects: s.effects.map((e) =>
                e.type === 'strike' ? { ...e, coeff } : e,
              ),
            }
          : s,
      );
      const totals = [];
      let chains = 0,
        singles = 0;
      for (let k = 0; k < 1000; k++) {
        const b = createBattle({
          ...m,
          units: [{ ...u, skillOverrides }, dummy(0, 1620)],
          seed: 100003 + 7919 * k,
          ruleset: daoyouRulesetV6,
        });
        for (let r = 0; r < 2; r++) {
          if (!r || coeff === null)
            b.submit(
              u.id!,
              cast(b, u.id!, [
                coeff === null ? 'fivefold_judgment' : 'twin_thunder',
              ]),
            );
          b.lockAndResolve();
        }
        const hits = b
          .log()
          .filter((e) => e.type === 'damage' && e.sourceId === u.id);
        if (hits.length === 1) singles++;
        if (
          b
            .log()
            .some(
              (e) =>
                e.type === 'mechanicTriggered' &&
                e.mechanicId.endsWith('.repeat'),
            )
        )
          chains++;
        totals.push(10000000 - b.unit('t0').attrs.hp);
      }
      expect(Math.min(...totals)).toBeGreaterThan(0);
      record(
        'pathTwin',
        i,
        coeff,
        mean(totals),
        totals.sort((a, b) => a - b)[949],
        chains,
        singles,
      );
    }
  },
  120000,
);

// 固定阵容的机会成本。只在临时战局中限制可净化类别，或给万窍指定首招与队友。
it.runIf(full).each([0, 1, 4, 5])(
  '组队取舍 %i',
  (i) => {
    for (const option of i < 2
      ? ['default', 'control']
      : ['default', 'pine_chord', 'clear_chime']) {
      const removed: Record<string, number> = {};
      let wins = 0,
        chains = 0,
        opener = 0,
        attacks = 0;
      for (const reverse of [false, true]) {
        const side = Number(reverse);
        const m = team(i, reverse, 180);
        const unit = m.units[side];
        const id = unit.id!;
        const ally = m.units.find((u) => u.side === side && u.slot === 1)!.id!;
        if (option === 'control') {
          const effect = unit
            .skillOverrides!.find((s) => s.id === 'jiujie.skill.clarity_rite')
            ?.effects.find((e) => e.type === 'changeStatuses');
          if (!effect?.selection.match) throw Error(option);
          effect.selection.match.categories = ['control'];
        }
        for (let k = 0; k < 100; k++) {
          const b = createBattle({
            ...m,
            seed: 100003 + 7919 * k,
            ruleset: daoyouRulesetV6,
          });
          while (!b.finished) {
            for (const e of auto(b, m)) {
              if (
                i >= 4 &&
                option !== 'default' &&
                b.state.round === 1 &&
                e.unitId === id
              ) {
                const c = cast(b, id, [option]);
                if (c.type !== 'skill') throw Error(option);
                b.submit(id, { ...c, targets: [ally] });
              } else b.submit(e.unitId, e.command);
            }
            b.lockAndResolve();
          }
          let cleansing = false;
          for (const e of b.log()) {
            if (e.type === 'actionStart') {
              cleansing = false;
              if (e.unitId === id && e.command.type === 'skill') {
                cleansing = e.command.skillId.endsWith('.clarity_rite');
                if (e.command.skillId.endsWith('.' + option)) opener++;
                if (
                  e.command.skillId.endsWith('.thunder_prison') ||
                  e.command.skillId.endsWith('.fivefold_judgment')
                )
                  attacks++;
              }
            }
            if (
              cleansing &&
              e.type === 'statusRemoved' &&
              e.reason === 'dispel'
            )
              removed[e.statusId] = (removed[e.statusId] ?? 0) + 1;
            if (
              e.type === 'mechanicTriggered' &&
              e.sourceId === id &&
              e.mechanicId.endsWith('.repeat')
            )
              chains++;
          }
          if (b.state.result!.winner === side) wins++;
        }
      }
      if (option === 'pine_chord' || option === 'clear_chime')
        expect(opener).toBe(200);
      if (i < 2) expect(attacks).toBeGreaterThan(0);
      record('trade', i, option, wins, opener, attacks, chains, removed);
    }
  },
  120000,
);

// 物理参照沿用各自的力量构筑，装备和修习条件与法系保持同档。
it
  .runIf(full)
  .each(paths.flatMap((i) => [0, 1].map((pet) => [i, pet] as const)))(
  '物法对照 %i %i',
  (i, pet) => {
    const original = DaoyouRule.playerSpellAttackScale;
    try {
      for (const scale of [1.7, 1.65, 1.5]) {
        Object.assign(DaoyouRule, { playerSpellAttackScale: scale });
        for (const level of pet ? [180] : [120, 180]) {
          for (const j of [8, 9, 10, 11]) {
            let wins = 0,
              draws = 0,
              rounds = 0;
            for (const reverse of [false, true]) {
              const players: Parameters<typeof compileRankingBattle>[0] = [
                build(reverse ? j : i, 1, level, pet),
                build(reverse ? i : j, 2, level, pet),
              ];
              for (const p of players) equip(p, level);
              const m = compileRankingBattle(players, 1);
              for (let k = 0; k < 50; k++) {
                const b = fight(m, 100003 + 7919 * k);
                const winner = b.result!.winner;
                rounds += b.round;
                if (winner === Number(reverse)) wins++;
                if (winner !== 0 && winner !== 1) draws++;
              }
            }
            expect(rounds).toBeGreaterThan(0);
            record('physical', i, j, scale, level, wins, draws, rounds, pet);
          }
        }
      }
    } finally {
      Object.assign(DaoyouRule, { playerSpellAttackScale: original });
    }
  },
  600000,
);

it('佛心面对三个敌人第二回合直接耗念，五靶仍先开藏', () => {
  for (const n of [3, 5]) {
    const run = trial(fixture(2), 2, n, 1080, 0, 100003);
    expect(run.actions.slice(0, 2)).toEqual([
      'pierce',
      n === 3 ? 'stars' : 'open_vessel',
    ]);
  }
});

it('天籁优先给未出手的物理队友朔风，手动配置仍优先共潮生', () => {
  const m = team(4, false, 180);
  const b = createBattle({ ...m, seed: 100003, ruleset: daoyouRulesetV6 });
  const id = m.units[0].id!;
  const ally = m.units.find((u) => u.side === 0 && u.slot === 1)!;
  b.unit(ally.id!).attrs.physicalAtk = 9000;
  const select = () => auto(b, m).find((e) => e.unitId === id)!.command;
  expect(select()).toMatchObject({
    type: 'skill',
    skillId: 'wanqiao.skill.pine_chord',
    targets: [ally.id],
  });
  m.autoStrategies![id] = freezeAutoV2(m.autoStrategies![id]!.pathId, {
    name: '共潮生优先',
    character: {
      mode: 'customFirst',
      permissions: { 'wanqiao.skill.harmony': 'namedOnly' },
      fallback: { type: 'attack' },
      rules: [{
        id: 'harmony', enabled: true, when: { always: true },
        action: { type: 'skill', skillId: 'wanqiao.skill.harmony' },
      }],
    },
    beasts: {
      common: { mode: 'smart', rules: [], permissions: {}, fallback: { type: 'smart' } },
      byInstance: {},
    },
  });
  expect(select()).toMatchObject({
    type: 'skill',
    skillId: 'wanqiao.skill.harmony',
  });
  expect(select()).not.toHaveProperty('reselectPolicy');
});

it('金刚遇到危急队友先群疗，不让物防抢占救援', () => {
  const m = team(7, false, 180);
  const b = createBattle({ ...m, seed: 100003, ruleset: daoyouRulesetV6 });
  b.unit(m.units.find((u) => u.side === 0 && u.slot === 1)!.id!).attrs.hp = 10;
  expect(auto(b, m)[0].command).toMatchObject({
    type: 'skill',
    skillId: 'daleiyin.skill.rain_heal',
  });
});

it('满息点杀按公开血条与护盾选目标，不因敌方隐藏生命上限改变选择', () => {
  const m = team(5, false, 180);
  const b = createBattle({ ...m, seed: 100003, ruleset: daoyouRulesetV6 });
  const source = b.state.units[0];
  source.resources.find((r) => r.id === 'wanqiao.resource.chime')!.current = 7;
  const [low, next] = b.state.units.filter((u) => u.side !== source.side);
  Object.assign(low.attrs, { hp: 100, maxHp: 1000 });
  Object.assign(next.attrs, { hp: 200, maxHp: 1000 });
  const pick = () => auto(b, m)[0].command;
  expect(pick()).toMatchObject({ targets: [low.id] });
  placeBarrierInstance(low, {
    id: 'test.shield',
    kind: 'test.shield',
    name: '盾',
    current: 5000,
    remainingRounds: 3,
    sourceId: low.id,
    appliedRound: 1,
  });
  expect(pick()).toMatchObject({ targets: [next.id] });
  Object.assign(next.attrs, { hp: 20000, maxHp: 100000 });
  expect(pick()).toMatchObject({ targets: [next.id] });
});

it('入微按本回合次序改为给慢速物理主力提速', () => {
  const m = team(5, false, 180);
  const b = createBattle({ ...m, seed: 100003, ruleset: daoyouRulesetV6 });
  const source = b.state.units[0];
  const ally = b.state.units.find(
    (u) => u.side === source.side && u.slot === 1,
  )!;
  ally.attrs.physicalAtk = 9000;
  ally.attrs.speed = 1;
  source.attrs.speed = 9000;
  b.submit(source.id, auto(b, m)[0].command);
  b.lockAndResolve();
  expect(b.log()).toContainEqual(
    expect.objectContaining({
      type: 'actionStart',
      unitId: source.id,
      command: expect.objectContaining({
        type: 'skill',
        skillId: 'wanqiao.skill.clear_chime',
        targets: [ally.id],
      }),
    }),
  );
});

it('踏雷有两名队友可协同时优先对半血人物施加断脉', () => {
  const m = team(1, false, 180);
  const b = createBattle({ ...m, seed: 100003, ruleset: daoyouRulesetV6 });
  const target = b.state.units[1];
  target.attrs.hp = Math.floor(target.attrs.maxHp / 2);
  expect(auto(b, m)[0].command).toMatchObject({
    skillId: 'jiujie.skill.thunder_edict',
    targets: [target.id],
  });
});

// 物法横评使用同档装备与分系主属性，辅助宗门只作为固定队友。
const crossFull = env.CROSS_REPORT === '1';
const casters = [0, 1, 2, 3, 4, 5];
const fighters = [8, 9, 10, 11, 12, 13];
function crossBuild(i: number, id: number, level: number, mode: string) {
  const p = build(i, id, level, Number(mode === 'pet'));
  // 塔的默认模板未把广寒列入力量加点，横评中与其余两物理宗门统一。
  if (i >= 12)
    p.cultivator.attributes = build(8, id, level).cultivator.attributes;
  if (i < 6 && mode === 'endurance') {
    const a = p.cultivator.attributes;
    [a.endurance, a.willpower] = [a.willpower, a.endurance];
  }
  equip(p, level, mode === 'gear32' ? 32 : mode === 'gear512' ? 512 : 128);
  p.autoStrategy = freezeAutoV2(p.sect!.activePathId!);
  return p;
}
function crossMatch(
  i: number,
  j: number,
  level: number,
  reverse: boolean,
  mode: string,
) {
  const m = compileRankingBattle(
    [
      crossBuild(reverse ? j : i, 1, level, mode),
      crossBuild(reverse ? i : j, 2, level, mode),
    ],
    1,
  );
  if (['speed', 'defense', 'flat'].includes(mode))
    for (const u of m.units) u.attrs.speed = 500;
  if (mode === 'defense') {
    const caster = m.units[Number(reverse)],
      fighter = m.units[Number(!reverse)];
    caster.attrs.physicalDef = fighter.attrs.magicDef!;
  }
  if (mode === 'flat')
    for (const u of m.units) {
      Object.assign(u.attrs, {
        physicalDef: 900,
        magicDef: 900,
        hp: 10000,
        maxHp: 10000,
        mp: 10000,
        maxMp: 10000,
        critRate: 0.1,
        spellCritRate: 0.1,
        physicalAtk: u.side === Number(reverse) ? 0 : 1800,
        magicAtk: u.side === Number(reverse) ? 1800 : 0,
      });
    }
  if (mode === 'health') {
    for (const u of m.units) {
      u.attrs.hp *= 2;
      u.attrs.maxHp = u.attrs.hp;
    }
  }
  if (mode === 'lead') m.units[Number(reverse)].attrs.speed = 1250;
  if (mode === 'team') {
    for (const [slot, sect] of (['daleiyin', 'youdu'] as const).entries()) {
      const ally = (side: number) => {
        const { realm, stage } = getLevelRealmStage(level);
        const p = towerReferenceBuild(sect, realm, stage, 0);
        p.cultivator.id = build(0, 10 * (slot + 1) + side, level).cultivator.id;
        p.autoStrategy = freezeAutoV2(p.sect!.activePathId!);
        p.beasts = undefined;
        equip(p, level);
        return p;
      };
      const other = compileRankingBattle([ally(1), ally(2)], 1);
      Object.assign(m.autoStrategies!, other.autoStrategies);
      m.units.push(...other.units.map((u) => ({ ...u, slot: slot + 1 })));
      for (const s of other.skills!)
        if (!m.skills!.some((x) => x.id === s.id)) m.skills!.push(s);
      for (const s of other.statusDefs!)
        if (!m.statusDefs!.some((x) => x.id === s.id)) m.statusDefs!.push(s);
    }
  }
  return m;
}
for (const mode of [
  'solo',
  'mid',
  'pet',
  'speed',
  'team',
  'defense',
  'flat',
  'lead',
  'endurance',
  'gear32',
  'gear512',
  'health',
] as const)
  it.each(crossFull ? casters : [0])(
    '跨系 ' + mode + ' %i 换边自动对战',
    (i) => {
      const level = mode === 'mid' ? 120 : 180;
      for (const j of crossFull ? fighters : [12]) {
        const stats = {
          mode,
          i,
          j,
          w: 0,
          l: 0,
          d: 0,
          rounds: 0,
          first: 0,
          one: 0,
          acted: 0,
        };
        for (const reverse of [false, true]) {
          const m = crossMatch(i, j, level, reverse, mode);
          const side = Number(reverse);
          expect(m.units.length).toBe(
            mode === 'team' ? 6 : mode === 'pet' ? 4 : 2,
          );
          const seeds = crossFull ? (mode === 'team' ? 25 : 50) : 1;
          for (let k = 0; k < seeds; k++) {
            const b = createBattle({
              ...m,
              seed: 1001 + k,
              ruleset: daoyouRulesetV6,
            });
            let first = false,
              acted = false;
            while (!b.finished) {
              for (const e of auto(b, m)) b.submit(e.unitId, e.command);
              const start = b.log().length;
              b.lockAndResolve();
              if (!acted)
                acted = b
                  .log()
                  .slice(start)
                  .some(
                    (e) =>
                      e.type === 'actionStart' &&
                      b.unit(e.unitId).kind === 'player' &&
                      b.unit(e.unitId).side === side &&
                      b.unit(e.unitId).slot === 0,
                  );
              if (!first)
                for (const e of b.log().slice(start)) {
                  if (
                    e.type === 'actionStart' &&
                    b.unit(e.unitId).kind === 'player' &&
                    b.unit(e.unitId).slot === 0
                  ) {
                    first = true;
                    if (b.unit(e.unitId).side === side) stats.first++;
                    break;
                  }
                }
            }
            const w = b.state.result!.winner;
            if (w === side) stats.w++;
            else if (w === 1 - side) stats.l++;
            else stats.d++;
            stats.rounds += b.state.round;
            if (b.state.round === 1) stats.one++;
            if (acted) stats.acted++;
          }
        }
        expect(stats.w + stats.l + stats.d).toBe(
          crossFull ? (mode === 'team' ? 50 : 100) : 2,
        );
        if (crossFull) console.log('CROSS ' + JSON.stringify(stats));
      }
    },
    600000,
  );
it('跨系参照角色经脉与主攻方向', () => {
  for (const i of [...casters, ...fighters]) {
    const m = crossMatch(i, i === 0 ? 8 : 0, 180, false, 'solo');
    const a = m.units[0].attrs;
    const {
      hp,
      mp,
      physicalAtk,
      magicAtk,
      physicalDef,
      magicDef,
      speed,
      critRate,
      spellCritRate,
    } = a;
    expect(m.autoStrategies?.[m.units[0].id!]).toBeDefined();
    expect(i < 6 ? magicAtk! : physicalAtk).toBeGreaterThan(
      i < 6 ? physicalAtk : magicAtk!,
    );
    if (crossFull)
      console.log(
        'PANEL ' +
          JSON.stringify({
            i,
            hp,
            mp,
            physicalAtk,
            magicAtk,
            physicalDef,
            magicDef,
            speed,
            critRate,
            spellCritRate,
          }),
      );
  }
});

// 同一批守卫使用相同双防，静桩显式空行动，避免默认普攻污染承伤和战意。
for (const mode of ['dummy', 'hard', 'wave'] as const)
  it.each(crossFull ? [...casters, ...fighters] : [0, 11])(
    '跨系 ' + mode + ' %i 统一靶场',
    (i) => {
      const m = crossMatch(i, i === 0 ? 8 : 0, 180, false, 'solo');
      m.versions = {
        ...m.versions,
        rulesetVersion: COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS.rulesetVersion,
      };
      const idle = 'test.cross_idle';
      m.skills!.push({
        id: idle,
        name: '静候',
        tags: ['support'],
        targeting: { side: 'self' },
        effects: [],
      });
      const live = mode === 'wave';
      const def = mode === 'hard' ? 1800 : 1350;
      const id = m.units[0].id!;
      for (const n of crossFull
        ? mode === 'hard'
          ? [1, 7]
          : live
            ? [3, 5, 7]
            : [1, 3, 5, 7]
        : [3]) {
        const enemies = Array.from({ length: n }, (_, slot) => {
          const u = dummy(slot, def, live ? 4500 : 1000000, live ? 1450 : 0);
          u.level = 180;
          u.attrs.physicalDef = def;
          u.attrs.speed = 400;
          u.skills = live ? [] : [idle];
          return u;
        });
        const samples = crossFull ? 50 : 1;
        const sums = [0, 0, 0, 0, 0];
        let wins = 0,
          clear = 0,
          mp = 0,
          hp = 0;
        const casts: Record<string, number> = {};
        for (let k = 0; k < samples; k++) {
          const b = createBattle({
            ...m,
            units: [m.units[0], ...enemies],
            seed: 1001 + k,
            ruleset: daoyouRulesetV6,
          });
          let rounds = 0;
          while (!b.finished && rounds < (live ? 40 : 20)) {
            rounds++;
            for (const e of auto(b, m)) b.submit(e.unitId, e.command);
            for (const t of enemies) {
              const u = b.unit(t.id!);
              if (!isStanding(u)) continue;
              const q = b.queryCommands(u.id, 'current');
              if (!q.canSubmit) continue;
              const cmd: Command | undefined = live
                ? chooseEnemyCommand(
                    b.state,
                    u,
                    { version: 1, actions: [], bindings: {} },
                    q,
                  )
                : { type: 'skill', skillId: idle, targets: [] };
              if (cmd) b.submit(u.id, cmd);
            }
            const start = b.log().length;
            b.lockAndResolve();
            for (const e of b.log().slice(start))
              if (e.type === 'actionStart' && e.unitId === id) {
                const key =
                  e.command.type === 'skill'
                    ? e.command.skillId.split('.').at(-1)!
                    : e.command.type;
                casts[key] = (casts[key] ?? 0) + 1;
              }
            const checkpoint = [1, 3, 5, 10, 20].indexOf(rounds);
            if (checkpoint !== -1)
              sums[checkpoint] += enemies.reduce((s, t) => {
                const u = b.unit(t.id!);
                return (
                  s +
                  t.attrs.hp -
                  u.attrs.hp -
                  barriersOf(u).reduce(
                    (v, x) => v + (x.absorbsHealing ? x.current : 0),
                    0,
                  )
                );
              }, 0);
          }
          if (!live) expect(rounds).toBe(20);
          if (b.state.result?.winner === 0) {
            wins++;
            clear += rounds;
            hp += b.unit(id).attrs.hp;
          }
          mp += m.units[0].attrs.mp! - b.unit(id).attrs.mp;
        }
        expect(Object.keys(casts).length).toBeGreaterThan(0);
        if (crossFull)
          console.log(
            'FIELD ' +
              JSON.stringify({
                mode,
                i,
                n,
                wins,
                clear,
                hp,
                mp: Math.round(mp / samples),
                damage: live
                  ? undefined
                  : sums.map((v) => Math.round(v / samples)),
                casts,
              }),
          );
      }
    },
    600000,
  );
