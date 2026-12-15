import { createBattle } from '@daoyou/combat-core/session';
import type { Command, LineupUnit } from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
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
import { compileRankingBattle } from './ranking/battle.js';

const schools = ['jiujie', 'wuxiang', 'wanqiao', 'daleiyin'] as const;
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
  p.autoStrategy = defaultAutoStrategy(progress.activePathId);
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
            expect(hits).toEqual(Array(7).fill(level === 120 ? 1000 : 1225));
          if (d === 600 && name === 'fivefold_judgment')
            expect(hits).toEqual([level === 120 ? 2180 : 2720]);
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
      p.autoStrategy = defaultAutoStrategy(p.sect!.activePathId);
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
function equip(p: ReturnType<typeof build>, level: number) {
  for (const [slot, item] of Object.entries(p.equipment ?? {})) {
    const g = generateDaoEquipmentV1({
      id: item.id,
      templateId: item.templateId,
      equipmentLevel: level - 10,
      baseQuality: 1,
      seed: 128,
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
