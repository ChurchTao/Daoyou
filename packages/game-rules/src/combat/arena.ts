import { withAutoPermissions } from './auto-v2-command.js';
import { combatSkillLabel } from './seal-description.js';
import { publicUnitAppearances } from './unit-appearance.js';
import {
  type CombatV6DisplayEvent,
  COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
} from '@daoyou/game-domain/combat';

import { ARENA_PUBLIC_VIEW } from '@daoyou/game-domain/combat/arena';
import type {
  ArenaState,
  ArenaSnapshot,
} from '@daoyou/game-domain/combat/arena';
import { createBattle, restoreBattle, type BattleSession } from '@daoyou/combat-core/session';
import {
  type BattleEvent,
  type BattleState,
  type Command,
} from '@daoyou/combat-core/types';
import { selfRestriction } from '@daoyou/combat-core/seal';
import { allowedDuringRest, statusesOf, canCollectCommand } from '@daoyou/combat-core/units';
import { INVASION_ROUND_LIMIT } from '@daoyou/game-domain/invasion';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { isPvpLineup, PVP_FATIGUE_RULESET_VERSION } from './pvp.js';
import { huntParticipantSucceeded } from '../hunts/settlement.js';
import { controlledUnits, validatePetCommand } from './controlled-commands.js';
import { privateMemoryStatusIds } from './memory-statuses.js';
import { diffUnits } from './playback.js';
import {
  combatV6Display,
  combatV6Units,
  visibleUnitNames,
} from './presentation.js';
import { replayRound } from './replay-timeline.js';
import { withCombatV6SkillPreviews } from './skill-previews.js';

const invasionArenaRuleset = { ...daoyouRulesetV6, maxRounds: INVASION_ROUND_LIMIT };

export function arenaBattle(
  runtime: Pick<ArenaState, 'seed' | 'units' | 'skills' | 'statusDefs'> &
    Partial<Pick<ArenaState, 'state' | 'events' | 'invasion' | 'autoStrategies'>>,
) {
  const input = {
    seed: runtime.seed,
    units: runtime.units,
    skills: runtime.skills,
    statusDefs: runtime.statusDefs,
    versions: runtime.state?.versions ?? {
      ...COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
      rulesetVersion: isPvpLineup(runtime.units) ? PVP_FATIGUE_RULESET_VERSION : COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS.rulesetVersion,
    },
    ruleset: withAutoPermissions(runtime.invasion ? invasionArenaRuleset : daoyouRulesetV6, runtime.autoStrategies),
  };
  if (runtime.state) {
    // AUTO policy changes do not change the battle engine or frozen content.
    const actual = runtime.state.versions;
    const expected = COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS;
    if (
      actual.engineVersion !== expected.engineVersion ||
      ![expected.rulesetVersion, PVP_FATIGUE_RULESET_VERSION].includes(actual.rulesetVersion) ||
      actual.contentVersion !== expected.contentVersion ||
      actual.projectionVersion !== expected.projectionVersion
    )
      throw new Error('ARENA_VERSION_MISMATCH');
    return restoreBattle(input, runtime.state, runtime.events ?? []);
  }
  return createBattle(input);
}

export function arenaWaitingUnits(runtime: ArenaState) {
  return runtime.state.units.filter((unit) => canCollectCommand(unit, true));
}

/** Sealed participants can submit until the same deadline as their teammates. */
export function arenaCommandsReady(runtime: ArenaState): boolean {
  return arenaWaitingUnits(runtime).every(unit => !!runtime.commands[unit.id]);
}

export function arenaDefaultCommand(
  runtime: ArenaState,
  unitId: string,
): Command {
  const unit = runtime.state.units.find((u) => u.id === unitId)!;
  if (statusesOf(unit).some(instance => {
    const def = runtime.statusDefs.find(status => status.id === instance.id);
    return def && selfRestriction(def, 'attack');
  })) return { type: 'defend' };
  const target = runtime.state.units
    .filter(
      (u) =>
        u.side !== unit.side &&
        !u.flags.dead &&
        !u.flags.downed &&
        !u.flags.escaped &&
        !u.flags.benched,
    )
    .sort((a, b) => a.slot - b.slot || a.id.localeCompare(b.id))[0];
  return { type: 'attack', target: target?.id };
}

export function validateArenaCommand(
  battle: BattleSession,
  unitId: string,
  command: Command,
) {
  const options = battle.queryCommands(unitId, 'preselect');
  if (!options.canSubmit) throw new Error('当前单位不能下令');
  if (options.restRounds && !allowedDuringRest(command.type)) throw new Error('休息期间仅可防御、召唤或召还灵兽');
  validatePetCommand(options, command);
  if (
    command.type === 'attack' &&
    command.target &&
    !options.attackTargetIds.includes(command.target)
  )
    throw new Error('攻击目标无效');
  if (
    command.type === 'protect' &&
    !options.protectTargetIds.includes(command.target)
  )
    throw new Error('保护目标无效');
  if (command.type === 'skill') {
    const skill = options.skills.find((s) => s.skillId === command.skillId);
    if (
      !skill ||
      !command.targets.length ||
      new Set(command.targets).size !== command.targets.length ||
      command.targets.some((id) => !skill.selectableTargetIds.includes(id)) ||
      command.targets.length > skill.targetCount
    )
      throw new Error(`${combatSkillLabel(battle.unit(unitId).kind)}或目标无效`);
  }
}

/** Public bars use basis points, never disguised exact attributes. */
export function arenaUnits(
  state: BattleState,
  runtime: Pick<ArenaState, 'statusDefs'>,
  viewerId: string,
) {
  const viewerSide =
    viewerId === ARENA_PUBLIC_VIEW
      ? 0
      : state.units.find((u) => u.id === viewerId)!.side;
  return projectReplayUnits(
    combatV6Units(state, runtime.statusDefs),
    viewerId,
    viewerSide,
  );
}

export function projectReplayUnits(
  units: ReturnType<typeof combatV6Units>,
  viewerId: string,
  viewerSide: 0 | 1,
) {
  return units.map((unit) => {
    const side = (unit.side === viewerSide ? 0 : 1) as 0 | 1;
    if (unit.id === viewerId || unit.ownerId === viewerId)
      return { ...unit, side };
    return {
      ...unit,
      side,
      publicBars: true,
      statuses: unit.statuses.filter(status => !privateMemoryStatusIds.has(status.id)),
      hp: Math.floor((unit.hp / Math.max(1, unit.maxHp)) * 10000),
      maxHp: 10000,
      mp: Math.floor((unit.mp / Math.max(1, unit.maxMp)) * 10000),
      maxMp: 10000,
      attributes: undefined,
      wound: 0,
      resources:
        unit.kind === 'player'
          ? unit.resources.filter(
              (resource) => resource.id === DAO_RAGE_RESOURCE_ID,
            )
          : [],
      barriers: unit.barriers.map((b) => ({
        ...b,
        current: Math.floor((b.current / Math.max(1, unit.maxHp)) * 10000),
      })),
    };
  });
}

const privateArenaEventTypes = new Set<BattleEvent['type']>([
  'battleStart',
  'commandAccepted',
  'commandDefaulted',
  'mpCost',
  'hpCost',
  'resourceChanged',
  'wound',
  'woundChanged',
  'barrierChanged',
  'chanceResolved',
]);

function isPublicArenaEvent(event: BattleEvent): boolean {
  return !privateArenaEventTypes.has(event.type);
}

/** Filter before assigning the public cursor; private commands cannot create gaps. */
export function arenaEvents(events: readonly BattleEvent[]) {
  return events
    .filter(isPublicArenaEvent)
    .map((event, seq) => {
      const publicEvent = { ...event } as Record<string, unknown>;
      for (const key of [
        'hp',
        'generationSeed',
        'hpAfter',
        'mpAfter',
        'maxHpAfter',
        'recoverableHpAfter',
      ])
        delete publicEvent[key];
      return { seq, event: publicEvent as CombatV6DisplayEvent };
    });
}

export function arenaView(
  runtime: ArenaState,
  viewerId: string,
  now: number,
  afterEventSeq = -1,
): ArenaSnapshot {
  const viewer = runtime.participants.find((p) => p.unitId === viewerId);
  const spectator = viewerId === ARENA_PUBLIC_VIEW;
  if (!viewer && !spectator) throw new Error('ARENA_FORBIDDEN');
  const events = arenaEvents(runtime.events);
  const state = runtime.state;
  const result = state.result;
  const visibleSkills = new Set(
    state.units
      .filter((u) => u.id === viewerId || u.ownerId === viewerId)
      .flatMap((u) => u.skills),
  );
  const visibleStatuses = new Set(
    state.units.flatMap((u) => statusesOf(u).map((s) => s.id)),
  );
  for (const { event } of events)
    if ('statusId' in event && event.statusId) visibleStatuses.add(event.statusId);
  const display = combatV6Display(
    runtime.skills
      .filter((s) => visibleSkills.has(s.id))
      .map(
        (skill) =>
          state.units.find((unit) => unit.id === viewerId)?.skillOverrides[
            skill.id
          ] ?? skill,
      ),
    runtime.statusDefs,
  );
  for (const { event } of events)
    if (event.type === 'actionStart' && event.command.type === 'skill')
      visibleSkills.add(event.command.skillId);
  const outcome =
    runtime.stage !== 'finished'
      ? undefined
      : !result
        ? 'aborted'
        : result.winner === 'draw'
          ? runtime.invasion && result.reason === 'round-limit'
            ? 'defeat'
            : 'draw'
          : result.winner === (viewer?.side ?? 0)
            ? runtime.hunt &&
              viewer &&
              !huntParticipantSucceeded(state, viewer.unitId)
              ? 'defeat'
              : 'victory'
            : 'defeat';
  const battle =
    !spectator && runtime.stage === 'collecting' && !runtime.commands[viewerId]
      ? arenaBattle(runtime)
      : undefined;
  const commandOptions = battle
    ? withCombatV6SkillPreviews(
        state,
        runtime.skills,
        runtime.statusDefs,
        battle.queryCommands(viewerId, 'preselect'),
      )
    : undefined;
  return {
    hunt: runtime.hunt,
    invasion: runtime.invasion,
    playerFormation: runtime.playerFormation,
    sessionId: runtime.battleId,
    revision: runtime.revision,
    expiresAt: new Date(runtime.expiresAt).toISOString(),
    combatVersions: state.versions,
    roomId: runtime.roomId,
    controlledUnitId: viewerId,
    spectator,
    round: state.round,
    phase: state.phase,
    stage: runtime.stage,
    outcome,
    units: arenaUnits(state, runtime, viewerId),
    events: afterEventSeq < 0 ? events : events.slice(afterEventSeq + 1),
    latestEventSeq: events.length - 1,
    commandOptions,
    pendingCommand: undefined,
    controlledCommandOptions: battle
      ? controlledUnits(state, viewerId).map((unit) =>
          unit.id === viewerId && commandOptions
            ? commandOptions
            : battle.queryCommands(unit.id, 'preselect'),
        )
      : undefined,
    display: {
      unitAppearances: publicUnitAppearances(
        runtime.timeline.unitAppearances,
        visibleUnitNames(state, runtime.events, viewerId),
      ),
      ...display,
      unitNames: visibleUnitNames(state, runtime.events, viewerId),
      skills: Object.fromEntries(
        runtime.skills
          .filter((s) => visibleSkills.has(s.id))
          .map((s) => [s.id, s.name]),
      ),
      statuses: Object.fromEntries(
        runtime.statusDefs
          .filter((s) => visibleStatuses.has(s.id))
          .map((s) => [s.id, s.name]),
      ),
    },
    serverNow: now,
    commandOpensAt: runtime.playbackEndsAt,
    commandDeadlineAt:
      runtime.stage === 'playback'
        ? Math.min(runtime.playbackEndsAt + 30000, runtime.expiresAt)
        : runtime.deadlineAt,
    playbackEndsAt: runtime.playbackEndsAt,
    submittedUnitIds: Object.keys(runtime.commands),
    terminalReason: runtime.terminalReason,
  };
}

export function resolveArena<
  TView extends ArenaSnapshot,
  TRuntime extends ArenaState<TView>,
>(
  runtime: TRuntime,
  now: number,
  makeView: (
    runtime: TRuntime,
    viewerId: string,
    now: number,
    afterEventSeq?: number,
  ) => TView,
): TRuntime {
  const next = structuredClone(runtime);
  const cooperative = !!(next.invasion || next.hunt);
  const recording = cooperative
    ? undefined
    : replayRound(
        next.timeline,
        next.state,
        next.statusDefs,
        next.events.length - 1,
      );
  const battle = arenaBattle(next);
  const commands = arenaWaitingUnits(next).map((unit) => ({
    unitId: unit.id,
    command:
      next.commands[unit.id]?.command ?? arenaDefaultCommand(next, unit.id),
  }));
  for (const entry of commands) battle.submit(entry.unitId, entry.command);
  if (recording) next.rounds.push({ round: next.state.round, commands });
  const fromSeq = next.events.filter(isPublicArenaEvent).length - 1;
  let publicSeq = fromSeq;
  let nextEventIndex = next.events.length;
  const initialUnits = combatV6Units(next.state, next.statusDefs);
  const frames = new Map(
    [...next.participants.map((p) => p.unitId), ARENA_PUBLIC_VIEW].map((id) => {
      const side = id === ARENA_PUBLIC_VIEW ? 0 : initialUnits.find(unit => unit.id === id)!.side;
      return [id, {
        side,
        previous: projectReplayUnits(initialUnits, id, side),
        frames: [] as NonNullable<ArenaSnapshot['playback']>['frames'],
      }];
    }),
  );
  const capture = (state: BattleState, eventSeq: number) => {
    const events = battle.log();
    const previousSeq = publicSeq;
    while (nextEventIndex <= eventSeq) {
      if (isPublicArenaEvent(events[nextEventIndex])) publicSeq++;
      nextEventIndex++;
    }
    if (publicSeq === previousSeq) return;
    const units = combatV6Units(state, next.statusDefs);
    for (const [id, value] of frames) {
      const visibleUnits = projectReplayUnits(units, id, value.side);
      value.frames.push(diffUnits(value.previous, visibleUnits, publicSeq, state.round));
      value.previous = visibleUnits;
    }
  };
  battle.lockAndResolve((state, seq) => {
    recording?.capture(state, seq);
    capture(state, seq);
  });
  next.state = battle.snapshot();
  const finalEventSeq = battle.log().length - 1;
  recording?.finish(next.state, finalEventSeq);
  capture(next.state, finalEventSeq);
  next.events = [...battle.log()];
  next.revision++;
  next.playbackEndsAt =
    now + Math.max(1, frames.values().next().value!.frames.length) * 1000;
  next.stage = battle.finished ? 'finished' : 'playback';
  next.deadlineAt = next.playbackEndsAt;
  if (battle.finished) {
    next.terminalReason = 'battle-ended';
    next.terminalAt = now;
  }
  next.lastResults = Object.fromEntries(
    [...next.participants.map((p) => p.unitId), ARENA_PUBLIC_VIEW].map((id) => [
      id,
      {
        ...makeView(next, id, now, cooperative ? fromSeq : undefined),
        playback: {
          format: 'delta-v1' as const,
          fromEventSeq: fromSeq,
          frames: frames.get(id)!.frames,
        },
      },
    ]),
  );
  return next;
}
