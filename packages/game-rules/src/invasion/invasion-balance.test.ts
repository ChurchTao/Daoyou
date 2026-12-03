import type { LineupUnit } from '@daoyou/combat-core/types';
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
import {
  compileInvasionEncounter,
  invasionCardDrop,
  invasionFormation,
} from './index.js';

const teams = [
  ['lingxiao', 'xiaoyue', 'youdu', 'wanqiao'],
  ['jiujie', 'tianyan', 'bailu', 'wuxiang'],
  ['lingxiao', 'tianyan', 'jiujie', 'youdu'],
] as const satisfies readonly (readonly CombatV6SectId[])[];

const weeks = ['2026-11-30', '2026-12-07', '2026-12-14'] as const;
const realms = ['筑基', '金丹', '化神', '渡劫'] as const;

function sampleTeam(
  realm: RealmType,
  members: number,
  style: number,
  high: boolean,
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
  const allies = teams[style].slice(0, members).flatMap((sect, slot) => {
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
    const encounter = compileInvasionEncounter(
      realm,
      wave,
      invasionFormation(week, wave),
      generationSeed,
    );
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
      const foes = state.units.filter(
        (entry) => entry.side === 1 && isStanding(entry),
      );
      const charged = foes.some((entry) =>
        entry.statuses.some(
          ({ id }) =>
            id === 'enemy.charged-spell.ready' ||
            id === 'enemy.charged-sweep.ready',
        ),
      );
      const marked = state.units.find(
        (entry) =>
          entry.side === 0 &&
          isStanding(entry) &&
          entry.statuses.some(({ id }) => id === 'hunt.demon.mark'),
      );
      for (const owner of state.units.filter(
        (unit) => unit.side === 0 && unit.kind === 'player',
      )) {
        for (const { unitId, command } of automaticCommands(
          state,
          owner.id,
          battleSkills,
          (id) => battle.queryCommands(id),
          { statusDefs: battleStatuses },
        )) {
          const unit = state.units.find(({ id }) => id === unitId)!;
          const options = battle.queryCommands(unitId);
          if (high && isStanding(unit)) {
            if (
              (unit.id === marked?.id || charged) &&
              unit.attrs.hp < unit.attrs.maxHp * 0.65
            ) {
              battle.submit(unitId, { type: 'defend' });
              continue;
            }
            const skill =
              command.type === 'skill'
                ? (unit.skillOverrides[command.skillId] ??
                  battleSkills.find(({ id }) => id === command.skillId))
                : undefined;
            const physical =
              command.type === 'attack' || skill?.tags.includes('physical');
            const offensive =
              command.type === 'attack' ||
              (skill?.targeting.side === 'enemy' &&
                skill.effects.some(
                  ({ type }) => type === 'physicalHit' || type === 'spellHit',
                ));
            const allowed =
              command.type === 'attack'
                ? options.attackTargetIds
                : command.type === 'skill'
                  ? options.skills.find(
                      ({ skillId }) => skillId === command.skillId,
                    )?.selectableTargetIds
                  : undefined;
            if (offensive && allowed) {
              const priority = (target: typeof unit) => {
                const threat = target.skills.some(
                  (id) =>
                    id === 'invasion.v2.seal' || id === 'invasion.v2.heal',
                )
                  ? 2
                  : target.skills.includes('invasion.v2.boost')
                    ? 1
                    : 0;
                const defense = physical ? 'physicalDef' : 'magicDef';
                // The last minion uses the realm's unmodified defense.
                const defended =
                  target.attrs[defense] >
                  encounter.units.at(-1)!.attrs[defense];
                return (
                  threat -
                  (defended ? 2 : 0) -
                  target.attrs.hp / target.attrs.maxHp
                );
              };
              const targets = foes
                .filter(({ id }) => allowed.includes(id))
                .sort((a, b) => priority(b) - priority(a));
              if (targets.length) {
                battle.submit(
                  unitId,
                  command.type === 'attack'
                    ? { type: 'attack', target: targets[0].id }
                    : {
                        ...command,
                        targets: targets
                          .slice(0, command.targets.length)
                          .map(({ id }) => id),
                      },
                );
                continue;
              }
            }
          }
          battle.submit(unitId, command);
        }
      }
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
) {
  const { allies, skills, statusDefs } = sampleTeam(realm, 3, style, false);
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
  const seed = 913 + style * 3 + formation;
  const encounter =
    invasion && compileInvasionEncounter(realm, invasion.wave, formation, seed);
  const enemies = encounter ? encounter.units : huntEnemies(hunt, 3);
  const battleSkills = withDefinitions(skills, encounter?.skills);
  const battleStatuses = withDefinitions(statusDefs, encounter?.statusDefs);
  const battle = arenaBattle({
    seed,
    invasion,
    skills: battleSkills,
    statusDefs: battleStatuses,
    units: [...allies, ...enemies],
  });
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
    for (const player of state.units.filter(
      (unit) => unit.side === 0 && unit.kind === 'player',
    )) {
      for (const { unitId, command } of automaticCommands(
        state,
        player.id,
        battleSkills,
        (id) => battle.queryCommands(id),
        { statusDefs: battleStatuses },
      ))
        battle.submit(unitId, command);
    }
    battle.lockAndResolve();
  }
  const alliedResult = battle.state.units.filter((unit) => unit.side === 0);
  const hpBefore = allies.reduce((sum, unit) => sum + unit.attrs.hp, 0);
  const mpBefore = allies.reduce((sum, unit) => sum + (unit.attrs.mp ?? 0), 0);
  return {
    won: battle.state.result?.winner === 0,
    rounds: battle.state.round,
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
            simulateComparison(realm, style, formation, wave),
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
