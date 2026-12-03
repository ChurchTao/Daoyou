import type {
  BattleState,
  LineupUnit,
  SkillDef,
  StatusDef,
} from '@daoyou/combat-core/types';
import { canCollectCommand, isStanding } from '@daoyou/combat-core/units';
import type { RealmType } from '@daoyou/constants/realms';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import {
  EXORCISM_SKILLS,
  EXORCISM_STATUS_DEFS,
} from '@daoyou/game-content/dungeon/exorcism';
import { HUNT_SKILLS, HUNT_STATUSES } from '@daoyou/game-content/hunts';
import type { CombatV6SectId } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_GENERATOR_VERSION } from '@daoyou/game-domain/equipment';
import type { HuntEvent } from '@daoyou/game-domain/hunts';
import {
  INVASION_ROUND_LIMIT,
  type InvasionCard,
} from '@daoyou/game-domain/invasion';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { projectBeastRoster } from '../beasts/projection.js';
import { arenaBattle } from '../combat/arena.js';
import { automaticCommands } from '../combat/auto.js';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import { characterBattleSkills } from '../combat/projection/character-battle-skills.js';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { NATURAL_RECOVERY_CONFIG } from '../condition/index.js';
import { generateDaoEquipmentV1 } from '../equipment/generator.js';
import { equipmentRealm } from '../equipment/realm.js';
import { HUNT_REALMS } from '../hunts/config.js';
import { huntEnemies, huntNpcCommand } from '../hunts/content.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { compileInvasionEncounter, invasionCardDrop } from './index.js';

const teams = [
  ['lingxiao', 'xiaoyue', 'youdu', 'wanqiao'],
  ['jiujie', 'tianyan', 'bailu', 'wuxiang'],
  ['lingxiao', 'tianyan', 'jiujie', 'youdu'],
] as const satisfies readonly (readonly CombatV6SectId[])[];

const weeks = ['2026-11-30', '2026-12-07', '2026-12-14'] as const;
const realms = ['筑基', '金丹', '化神', '渡劫'] as const;
const PREVIOUS_REVISION = 'invasion-enemies.v2';

function sampleTeam(
  realm: RealmType,
  members: number,
  style: number,
  high: boolean,
  lineup: readonly CombatV6SectId[] = teams[style],
) {
  const skills = new Map(
    [...BEAST_SKILLS, ...HUNT_SKILLS, ...EXORCISM_SKILLS].map((skill) => [
      skill.id,
      skill,
    ]),
  );
  const statuses = new Map(
    [...BEAST_STATUS_DEFS, ...HUNT_STATUSES, ...EXORCISM_STATUS_DEFS].map(
      (status) => [status.id, status],
    ),
  );
  const allies = lineup.slice(0, members).flatMap((sect, slot) => {
    const player = towerReferenceBuild(sect, realm, high ? '圆满' : '中期');
    const id = `00000000-0000-4000-8000-00000000000${slot + 1}`;
    player.cultivator.id = id;
    const pet = player.beasts!.beasts[0];
    pet.ownerCultivatorId = id;
    pet.id = `00000000-0000-4000-8000-00000000001${slot + 1}`;
    player.beasts!.lineup.carriedBeastIds = [pet.id];
    player.beasts!.lineup.leadBeastId = pet.id;
    const initial = projectCharacterToCombatV6({ ...player, slot, side: 0 });
    if (!initial.ok) throw new Error(JSON.stringify(initial.diagnostics));
    if (high) {
      const level = initial.unit.level;
      const equipmentLevel = [170, 150, 130, 110, 90, 70, 50, 30, 10].find(
        (candidate) => equipmentRealm(candidate).requiredLevel <= level,
      )!;
      for (const [equipmentSlot, item] of Object.entries(
        player.equipment ?? {},
      )) {
        const generated = generateDaoEquipmentV1({
          id: item.id,
          templateId: item.templateId,
          equipmentLevel,
          baseQuality: 1,
          seed: 128 + slot,
          createdAt: item.createdAt,
          generatorVersion: DAO_EQUIPMENT_GENERATOR_VERSION,
        });
        if (!generated.ok)
          throw new Error(JSON.stringify(generated.diagnostics));
        Object.assign(player.equipment!, {
          [equipmentSlot]: generated.instance,
        });
      }
    }
    const projected = projectCharacterToCombatV6({ ...player, slot, side: 0 });
    if (!projected.ok) throw new Error(JSON.stringify(projected.diagnostics));
    for (const status of projected.statusDefs) statuses.set(status.id, status);
    return [
      characterBattleSkills(projected.unit, projected.skills, skills),
      ...projectBeastRoster(
        player.beasts,
        id,
        0,
        slot,
        projected.unit.level,
        'full',
      ),
    ];
  });
  return {
    allies,
    skills: [...skills.values()],
    statusDefs: [...statuses.values()],
  };
}

function withDefinitions<T extends { id: string }>(base: T[], extra: T[] = []) {
  return [
    ...new Map([...base, ...extra].map((item) => [item.id, item])).values(),
  ];
}

function submitReferenceCommands(
  battle: ReturnType<typeof arenaBattle>,
  state: BattleState,
  skills: SkillDef[],
  statusDefs: StatusDef[],
  encounter: ReturnType<typeof compileInvasionEncounter> | undefined,
  mode: 'auto' | 'deliberate' | 'defend',
) {
  const foes = state.units.filter(
    (entry) => entry.side === 1 && isStanding(entry),
  );
  const charged = foes.some((entry) =>
    entry.statuses.some(({ id }) => id === 'enemy.charged-sweep.ready'),
  );
  for (const owner of state.units.filter(
    (unit) => unit.side === 0 && unit.kind === 'player',
  )) {
    for (const { unitId, command } of automaticCommands(
      state,
      owner.id,
      skills,
      (id) => battle.queryCommands(id),
      { statusDefs },
    )) {
      if (mode === 'defend') {
        battle.submit(unitId, { type: 'defend' });
        continue;
      }
      const unit = state.units.find(({ id }) => id === unitId)!;
      if (mode === 'deliberate' && encounter && isStanding(unit)) {
        const options = battle.queryCommands(unitId);
        const marked = unit.statuses.some(({ id }) => id === 'hunt.demon.mark');
        if (
          options.canDefend &&
          (marked || charged) &&
          unit.attrs.hp < unit.attrs.maxHp * 0.65
        ) {
          battle.submit(unitId, { type: 'defend' });
          continue;
        }
        const skill =
          command.type === 'skill'
            ? (unit.skillOverrides[command.skillId] ??
              skills.find(({ id }) => id === command.skillId))
            : undefined;
        const hit = skill?.effects.find(
          ({ type }) =>
            type === 'physicalHit' ||
            type === 'spellHit' ||
            type === 'fixedHit',
        );
        const physical =
          command.type === 'attack' || hit?.type === 'physicalHit';
        let legal: readonly string[] = [];
        if (command.type === 'attack') legal = options.attackTargetIds;
        else if (
          command.type === 'skill' &&
          skill?.targeting.side === 'enemy' &&
          hit
        )
          legal =
            options.skills.find(({ skillId }) => skillId === command.skillId)
              ?.selectableTargetIds ?? [];
        const priority = (target: (typeof foes)[number]) => {
          const tags = new Set(
            encounter.plans[target.id].actions.flatMap(
              (action) => action.tags ?? [],
            ),
          );
          const preparing = target.statuses.some(
            ({ id }) =>
              id === 'enemy.charged-spell.ready' ||
              id === 'enemy.charged-sweep.ready',
          );
          const source = encounter.sources[target.id];
          const defended =
            hit?.type !== 'fixedHit' &&
            source.kind === 'template' &&
            source.traits?.some(
              (trait) =>
                trait ===
                  (physical ? 'physical-resistant' : 'spell-resistant') ||
                trait === 'dual-thin' ||
                trait === 'dual-resistant',
            );
          return (
            (preparing ? 3 : 0) +
            (tags.has('control') ? 1.3 : 0) +
            (tags.has('healing') ? 1.1 : 0) +
            (tags.has('burst') ? 0.6 : 0) -
            (defended ? 1.6 : 0) -
            target.attrs.hp / target.attrs.maxHp
          );
        };
        const targets = foes
          .filter(({ id }) => legal.includes(id))
          .sort((a, b) => priority(b) - priority(a));
        if (targets.length && command.type === 'attack') {
          battle.submit(unitId, { ...command, target: targets[0].id });
          continue;
        }
        if (targets.length && command.type === 'skill') {
          battle.submit(unitId, {
            ...command,
            targets: targets
              .slice(0, command.targets.length)
              .map(({ id }) => id),
          });
          continue;
        }
      }
      battle.submit(unitId, command);
    }
  }
}

function simulateRun(
  realm: RealmType,
  members: number,
  style: number,
  high: boolean,
  week: string,
) {
  const { allies, skills, statusDefs } = sampleTeam(
    realm,
    members,
    style,
    high,
  );
  const suppliesPerUnit = high ? 15 : 9;
  const supplies = new Map(allies.map((unit) => [unit.id!, suppliesPerUnit]));
  const rounds: number[] = [];
  let card: InvasionCard | undefined;
  let carry = allies;
  for (let wave = 1; wave <= 60; wave++) {
    const invasion = {
      teamId: 'balance',
      wave,
      endsAt: 0,
    };
    const seed = createHash('sha256')
      .update(`invasion:battle:${week}:${wave}`)
      .digest()
      .readUInt32LE();
    const generationSeed = createHash('sha256')
      .update(`invasion:enemies:${week}:${realm}:${wave}`)
      .digest()
      .readUInt32LE();
    const encounter = compileInvasionEncounter(realm, wave, generationSeed, {
      week,
    });
    const battleSkills = withDefinitions(skills, encounter.skills);
    const battleStatuses = withDefinitions(statusDefs, encounter.statusDefs);
    const battle = arenaBattle({
      invasion,
      seed,
      skills: battleSkills,
      statusDefs: battleStatuses,
      units: [
        ...carry.map((unit) =>
          card && unit.kind === 'player'
            ? {
                ...unit,
                passives: [...(unit.passives ?? []), `invasion.card.${card}`],
              }
            : unit,
        ),
        ...encounter.units,
      ],
    });
    while (!battle.finished) {
      const state = battle.snapshot();
      for (const unit of state.units.filter(
        (unit) => unit.side === 1 && canCollectCommand(unit, true),
      )) {
        const command = chooseEnemyCommand(
          state,
          unit,
          encounter.plans[unit.id],
          battle.queryCommands(unit.id),
        );
        if (command) battle.submit(unit.id, command);
      }
      submitReferenceCommands(
        battle,
        state,
        battleSkills,
        battleStatuses,
        encounter,
        high ? 'deliberate' : 'auto',
      );
      battle.lockAndResolve();
    }
    const result = battle.snapshot();
    if (result.result?.winner !== 0)
      return {
        cleared: wave - 1,
        rounds,
        failedRound: result.round,
        reason: result.result?.reason,
      };
    rounds.push(result.round);
    const roll = createHash('sha256')
      .update(`invasion:card:${week}:${wave}`)
      .digest();
    card = invasionCardDrop(
      roll.readUInt32LE(0) / 2 ** 32,
      roll.readUInt32LE(4) / 2 ** 32,
      wave,
    );
    carry = allies.map((unit): LineupUnit => {
      const after = result.units.find(({ id }) => id === unit.id)!;
      const { maxHp, maxMp } = unit.attrs;
      const health = isStanding(after) ? after.attrs.hp : 0;
      // Give characters the full 30-second rest window. Pet treatment is a
      // separate limited supply in the sample; it does not recover naturally.
      const player = unit.kind === 'player';
      const hp =
        health +
        (player
          ? Math.floor((maxHp! * NATURAL_RECOVERY_CONFIG.hpPerHour) / 120)
          : 0);
      const mp =
        after.attrs.mp +
        (player
          ? Math.floor((maxMp! * NATURAL_RECOVERY_CONFIG.mpPerHour) / 120)
          : 0);
      const stock = supplies.get(unit.id!)!;
      const useSupply =
        stock > 0 &&
        (!player || hp > 0) &&
        (hp / maxHp! < 0.72 || mp / maxMp! < 0.55);
      if (useSupply) supplies.set(unit.id!, stock - 1);
      return {
        ...unit,
        attrs: {
          ...unit.attrs,
          hp: Math.min(maxHp!, hp + (useSupply ? Math.floor(maxHp! * 0.4) : 0)),
          mp: Math.min(maxMp!, mp + (useSupply ? Math.floor(maxMp! * 0.4) : 0)),
        },
      };
    });
    if (carry.some((unit) => unit.kind === 'player' && unit.attrs.hp <= 0))
      return { cleared: wave, rounds, failedRound: 0, reason: 'admission' };
  }
  return { cleared: 60, rounds, failedRound: 0, reason: 'sample-ceiling' };
}

function median(samples: number[]) {
  const ordered = samples.toSorted((a, b) => a - b);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] +
      ordered[Math.floor(ordered.length / 2)]) /
    2
  );
}

function simulateComparison(
  realm: RealmType,
  style: number,
  formation: number,
  invasionWave?: number,
  options: {
    revision?: string;
    members?: number;
    high?: boolean;
    defend?: boolean;
    deliberate?: boolean;
    lineup?: readonly CombatV6SectId[];
    seed?: number;
  } = {},
) {
  const members = options.members ?? 3;
  const { allies, skills, statusDefs } = sampleTeam(
    realm,
    members,
    style,
    options.high ?? false,
    options.lineup,
  );
  const hunt: HuntEvent = {
    id: 'comparison',
    realm,
    level: getRealmStageLevel(realm, '中期'),
    bossId: (['demon', 'heretic', 'beast'] as const)[formation],
    nodeId: '',
    locationName: '',
    startsAt: 0,
    expiresAt: 0,
  };
  const invasion =
    invasionWave === undefined
      ? undefined
      : { teamId: 'comparison', wave: invasionWave, endsAt: 0 };
  const seed = options.seed ?? 913 + style * 3 + formation;
  const encounter =
    invasion &&
    compileInvasionEncounter(realm, invasion.wave, seed, {
      legacyFormation: options.revision ? formation : undefined,
      revision: options.revision,
    });
  const enemies = encounter ? encounter.units : huntEnemies(hunt, members);
  const battleSkills = withDefinitions(skills, encounter?.skills);
  const battleStatuses = withDefinitions(statusDefs, encounter?.statusDefs);
  const battle = arenaBattle({
    seed,
    invasion,
    skills: battleSkills,
    statusDefs: battleStatuses,
    units: [...allies, ...enemies],
  });
  let firstDown: number | undefined;
  while (!battle.finished) {
    const state = battle.snapshot();
    const runtime = { state, events: battle.log() };
    for (const unit of state.units.filter(
      (unit) => unit.side === 1 && canCollectCommand(unit, true),
    )) {
      const command = encounter
        ? chooseEnemyCommand(
            state,
            unit,
            encounter.plans[unit.id],
            battle.queryCommands(unit.id),
          )
        : huntNpcCommand(runtime, unit.id);
      if (command) battle.submit(unit.id, command);
    }
    submitReferenceCommands(
      battle,
      state,
      battleSkills,
      battleStatuses,
      encounter || undefined,
      options.defend ? 'defend' : options.deliberate ? 'deliberate' : 'auto',
    );
    battle.lockAndResolve();
    if (
      !firstDown &&
      battle.state.units.some(
        (unit) =>
          unit.side === 0 && unit.kind === 'player' && !isStanding(unit),
      )
    )
      firstDown = state.round;
  }
  const alliedResult = battle.state.units.filter((unit) => unit.side === 0);
  const hpBefore = allies.reduce((sum, unit) => sum + unit.attrs.hp, 0);
  const mpBefore = allies.reduce((sum, unit) => sum + (unit.attrs.mp ?? 0), 0);
  return {
    won: battle.state.result?.winner === 0,
    rounds: battle.state.round,
    firstDown,
    hpLoss:
      1 - alliedResult.reduce((sum, unit) => sum + unit.attrs.hp, 0) / hpBefore,
    mpLoss:
      1 - alliedResult.reduce((sum, unit) => sum + unit.attrs.mp, 0) / mpBefore,
  };
}

describe('古魔第六波的讨伐对标', () => {
  it.each(HUNT_REALMS)(
    '%s 三人队面对两种敌阵',
    (realm) => {
      const summarize = (wave?: number) => {
        const fights = teams.flatMap((_, style) =>
          [0, 1, 2].map((formation) =>
            simulateComparison(realm, style, formation, wave, {
              revision: PREVIOUS_REVISION,
            }),
          ),
        );
        return {
          victories: fights.filter(({ won }) => won).length,
          rounds: median(fights.map(({ rounds }) => rounds)),
          hpLoss: median(fights.map(({ hpLoss }) => hpLoss)),
          mpLoss: median(fights.map(({ mpLoss }) => mpLoss)),
        };
      };
      const hunt = summarize();
      const sixthWave = summarize(6);
      console.log(realm, { hunt, sixthWave });
      expect(
        Math.abs(sixthWave.victories - hunt.victories),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(sixthWave.rounds - hunt.rounds)).toBeLessThanOrEqual(2);
      expect(Math.abs(sixthWave.hpLoss - hunt.hpLoss)).toBeLessThanOrEqual(0.1);
      expect(Math.abs(sixthWave.mpLoss - hunt.mpLoss)).toBeLessThanOrEqual(
        0.08,
      );
    },
    30_000,
  );
});

describe('新版古魔的入门与后段威胁', () => {
  it('后段受到持续伤害与失守压力，满状态队伍仍有第一轮的应对机会', () => {
    const waves = [6, 16, 30].map((wave) => {
      const fights = [2, 3, 4].flatMap((members) =>
        teams.map((_, style) =>
          simulateComparison('金丹', style, style, wave, {
            members,
            high: members === 4,
          }),
        ),
      );
      const defending = teams.map((_, style) =>
        simulateComparison('金丹', style, style, wave, {
          members: 4,
          high: true,
          defend: true,
        }),
      );
      return {
        wave,
        won: fights.filter((fight) => fight.won).length,
        rounds: median(fights.map((fight) => fight.rounds)),
        openingDowns: fights.filter((fight) => fight.firstDown === 1).length,
        earliestPassiveDeath: Math.min(
          ...defending.map((fight) => fight.firstDown ?? 31),
        ),
        passiveLossesBeforeWarning: defending.filter(
          (fight) => !fight.won && fight.rounds < 24,
        ).length,
      };
    });
    console.log('古魔新版强度样本', JSON.stringify(waves));
    expect(waves[0].won).toBeGreaterThan(waves[2].won);
    expect(waves[2].openingDowns).toBe(0);
    expect(waves[2].earliestPassiveDeath).toBeLessThan(
      waves[0].earliestPassiveDeath,
    );
    expect(waves[2].passiveLossesBeforeWarning).toBeGreaterThan(0);
  }, 30_000);

  it('八宗轮换同一席位时，不同敌阵有不同的有利构筑', () => {
    const fixed = [
      ['lingxiao', 'tianyan', 'xiaoyue'],
      ['xiaoyue', 'jiujie', 'wuxiang'],
    ] as const;
    const schools = [...new Set(teams.flat())];
    const samples = [16, 24, 30].flatMap((wave) =>
      [913, 914, 915].map((seed) => ({ wave, seed })),
    );
    const results = fixed.flatMap((core, roster) =>
      schools.map((school) => ({
        school,
        roster,
        outcomes: samples.map(({ wave, seed }) =>
          simulateComparison('金丹', 0, 0, wave, {
            members: 4,
            high: true,
            deliberate: true,
            lineup: [...core, school],
            seed,
          }),
        ),
      })),
    );
    console.log(
      '古魔换席样本',
      JSON.stringify(
        results.map(({ school, roster, outcomes }) => ({
          school,
          roster,
          wins: outcomes.map(({ won }) => Number(won)).join(''),
          hpLoss: outcomes.map(({ hpLoss }) => Math.round(hpLoss * 100)),
        })),
      ),
    );
    expect(
      results.filter(({ outcomes }) => outcomes.some(({ won }) => won)).length,
    ).toBeGreaterThan(1);
    expect(
      new Set(
        results.map(({ outcomes }) =>
          outcomes.map(({ won }) => Number(won)).join(''),
        ),
      ).size,
    ).toBeGreaterThan(1);
  }, 30_000);

  it('第 30 波对照不同角色分工的参考队', () => {
    const lineups = [
      ['xiaoyue', 'jiujie', 'wuxiang', 'tianyan'],
      ['jiujie', 'tianyan', 'wanqiao', 'bailu'],
      ['lingxiao', 'xiaoyue', 'jiujie', 'wuxiang'],
      ['youdu', 'tianyan', 'bailu', 'wuxiang'],
    ] as const;
    const results = lineups.map((lineup) => ({
      lineup,
      wins: Array.from({ length: 12 }, (_, index) => {
        const seed = 1061 + index;
        return simulateComparison('金丹', 0, 0, 30, {
          members: 4,
          high: true,
          deliberate: true,
          lineup,
          seed,
        }).won;
      }),
    }));
    console.log(
      '古魔第 30 波配队',
      JSON.stringify(
        results.map(({ lineup, wins }) => ({
          lineup,
          wins: wins.map(Number).join(''),
        })),
      ),
    );
    expect(
      results.some(
        ({ lineup, wins }) =>
          !lineup.some((school) => school === 'youdu') && wins.some(Boolean),
      ),
    ).toBe(true);
  }, 30_000);
});

describe('古魔连续波次定标', () => {
  it('同一敌阵下，高配构筑与更多队员可以推进更深', () => {
    const byPartySize = [2, 3, 4].map((members) => {
      const results = [false, true].map((high) => {
        const samples = realms.flatMap((realm, index) =>
          teams.map((_, style) =>
            simulateRun(
              realm,
              members,
              style,
              high,
              weeks[(style + index) % weeks.length],
            ),
          ),
        );
        return {
          median: median(samples.map(({ cleared }) => cleared)),
          samples,
        };
      });
      console.log(
        members,
        JSON.stringify(
          results.map(({ median, samples }) => ({
            median,
            waves: samples.map(({ cleared, failedRound, reason }) => [
              cleared,
              failedRound,
              reason,
            ]),
            opening: medianOfOpening(samples),
          })),
        ),
      );
      const [standard, high] = results;
      expect(high.median).toBeGreaterThan(standard.median);
      expect(
        results.every(({ samples }) =>
          samples.every(
            ({ rounds, failedRound }) =>
              failedRound <= INVASION_ROUND_LIMIT &&
              rounds.every((round) => round <= INVASION_ROUND_LIMIT),
          ),
        ),
      ).toBe(true);
      return { standard: standard.median, high: high.median };
    });
    const [duo, trio, full] = byPartySize;
    expect(trio.standard).toBeGreaterThan(duo.standard);
    expect(full.standard).toBeGreaterThan(trio.standard);
    expect(trio.high).toBeGreaterThan(duo.high);
    expect(full.high).toBeGreaterThan(trio.high);
  }, 120_000);
});

function medianOfOpening(samples: ReturnType<typeof simulateRun>[]) {
  return median(samples.flatMap(({ rounds }) => rounds.slice(0, 3)));
}
