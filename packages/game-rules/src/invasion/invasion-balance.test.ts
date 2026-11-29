import type { LineupUnit } from '@daoyou/combat-core/types';
import { canCollectCommand, isStanding } from '@daoyou/combat-core/units';
import type { RealmType } from '@daoyou/constants/realms';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import {
  EXORCISM_SKILLS,
  EXORCISM_STATUS_DEFS,
} from '@daoyou/game-content/dungeon/exorcism';
import { HUNT_SKILLS, HUNT_STATUSES } from '@daoyou/game-content/hunts';
import {
  INVASION_SKILLS,
  INVASION_STATUSES,
  INVASION_WAVE_SKILLS,
  INVASION_WAVE_STATUSES,
} from '@daoyou/game-content/invasion';
import type { CombatV6SectId } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_GENERATOR_VERSION } from '@daoyou/game-domain/equipment';
import type { InvasionCard } from '@daoyou/game-domain/invasion';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { projectBeastRoster } from '../beasts/projection.js';
import { arenaBattle } from '../combat/arena.js';
import { automaticCommands } from '../combat/auto.js';
import { characterBattleSkills } from '../combat/projection/character-battle-skills.js';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { NATURAL_RECOVERY_CONFIG } from '../condition/index.js';
import { generateDaoEquipmentV1 } from '../equipment/generator.js';
import { equipmentRealm } from '../equipment/realm.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import {
  invasionCardDrop,
  invasionEnemies,
  invasionFormation,
  invasionNpcCommand,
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
    [
      ...BEAST_SKILLS,
      ...INVASION_SKILLS,
      ...INVASION_WAVE_SKILLS,
      ...HUNT_SKILLS,
      ...EXORCISM_SKILLS,
    ].map((skill) => [skill.id, skill]),
  );
  const statuses = new Map(
    [
      ...BEAST_STATUS_DEFS,
      ...INVASION_STATUSES,
      ...INVASION_WAVE_STATUSES,
      ...HUNT_STATUSES,
      ...EXORCISM_STATUS_DEFS,
    ].map((status) => [status.id, status]),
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
    const battle = arenaBattle({
      invasion,
      seed,
      skills,
      statusDefs,
      units: [
        ...carry.map((unit) =>
          card && unit.kind === 'player'
            ? {
                ...unit,
                passives: [...(unit.passives ?? []), `invasion.card.${card}`],
              }
            : unit,
        ),
        ...invasionEnemies(realm, members, wave, invasionFormation(week, wave)),
      ],
    });
    while (!battle.finished) {
      const state = battle.snapshot();
      const events = battle.log();
      const runtime = { state, events };
      for (const unit of state.units.filter(
        (unit) => unit.side === 1 && canCollectCommand(unit, true),
      ))
        battle.submit(unit.id, invasionNpcCommand(runtime, unit.id, wave));
      const foes = state.units.filter(
        (entry) => entry.side === 1 && isStanding(entry),
      );
      const charged = foes.some((entry) =>
        entry.statuses.some(
          ({ id }) =>
            id === 'invasion.warning' || id === 'invasion.v2.sweep-warning',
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
          skills,
          (id) => battle.queryCommands(id),
          { statusDefs },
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
                  skills.find(({ id }) => id === command.skillId))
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
                const defended = target.statuses.some(
                  ({ id }) =>
                    id.endsWith(physical ? '.ward.physical' : '.ward.spell') ||
                    id.endsWith('.ward.dual'),
                );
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

describe('古魔连续波次定标', () => {
  it.each([2, 3, 4])(
    '%i 人合法进阶与参考构筑',
    (members) => {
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
      expect(results[1].median).toBeGreaterThanOrEqual(27);
      expect(results[1].median).toBeLessThanOrEqual(33);
      expect(results[0].median).toBeLessThan(results[1].median);
      expect(
        results[1].samples
          .flatMap(({ rounds }) => rounds)
          .every((round) => round <= 12),
      ).toBe(true);
    },
    120_000,
  );
});

function medianOfOpening(samples: ReturnType<typeof simulateRun>[]) {
  return median(samples.flatMap(({ rounds }) => rounds.slice(0, 3)));
}
