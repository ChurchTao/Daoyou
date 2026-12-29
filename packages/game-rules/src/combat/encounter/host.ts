import { supportsTrainingAssistants } from '@daoyou/game-content/combat/training';
import { withAssistants } from '../assistants.js';
import { withAutoPermissions } from '../auto-v2-command.js';
import { daoyouRulesetV6 } from '../daoyou/index.js';
import type {
  CompiledPveEncounter,
  PveRestoredState,
  CombatV6EncounterTraceV1,
  CombatV6TrainingHostV1,
  CombatV6TrainingRuntimeSnapshotV1,
  CompileCombatV6TrainingEncounterV1Input,
  CompileCombatV6TrainingEncounterV1Result,
  CompiledCombatV6TrainingEncounterV1,
  TrainingEncounterOutcome,
} from '@daoyou/game-domain/combat';

import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import { combatSkillLabel } from '../seal-description.js';
import { chooseEnemyCommand } from '../enemies/commands.js';
import { automaticCommands } from '../auto.js';

import {
  controlledUnits,
  validateCommandGroup,
  validatePetCommand,
} from '../controlled-commands.js';

import {
  replayRound,
  startReplayTimeline,
} from '../replay-timeline.js';

import type { CombatV6ReplayTimeline } from '@daoyou/game-domain/combat/replay';

import { BattlePhase, CommandType, MatchWinner, ResultReason, Team } from '@daoyou/combat-core/enums';

import { createBattle, restoreBattle, type BattleSession } from '@daoyou/combat-core/session';

import { allowedDuringRest, isResting, isStanding, canCollectCommand } from '@daoyou/combat-core/units';

import { type BattleEvent, type Command, type SkillDef, type Unit } from '@daoyou/combat-core/types';


import { compileCombatV6TrainingEncounterV1 } from './compiler.js';
import { withCombatV6SkillPreviews } from '../skill-previews.js';


export const TrainingHostErrorCode = {
  NotCommandPhase: 'training-not-command-phase',
  UnknownUnit: 'training-unknown-unit',
  UnitNotControlled: 'training-unit-not-controlled',
  UnitCannotAct: 'training-unit-cannot-act',
  UnknownSkill: 'training-unknown-skill',
  UnknownTarget: 'training-unknown-target',
  UnsupportedCommand: 'training-unsupported-command',
  PlayerCommandMissing: 'training-player-command-missing',
} as const;

export class TrainingHostError extends Error {
  constructor(
    readonly code: (typeof TrainingHostErrorCode)[keyof typeof TrainingHostErrorCode],
    message: string,
  ) {
    super(message);
    this.name = 'TrainingHostError';
  }
}

export type CreateCombatV6TrainingHostV1Result =
  | {
      ok: true;
      host: CombatV6TrainingHostSessionV1;
      diagnostics: CompileCombatV6TrainingEncounterV1Result['diagnostics'];
      versions: CompiledCombatV6TrainingEncounterV1['battleInput']['versions'];
    }
  | Extract<CompileCombatV6TrainingEncounterV1Result, { ok: false }>;

export { supportsTrainingAssistants };

export function createCombatV6TrainingHostV1(
  input: CompileCombatV6TrainingEncounterV1Input,
  slots: readonly (string | null)[] = [],
): CreateCombatV6TrainingHostV1Result {
  const result = compileCombatV6TrainingEncounterV1(input);
  if (!result.ok) return result;
  if (supportsTrainingAssistants(input.encounterId) && slots.some(Boolean)) {
    const c = result.compiled;
    const enriched = withAssistants(
      {
        ...c.battleInput,
        enemyPlans: c.enemyPlans,
        enemySources: c.enemySources,
        unitAppearances: c.unitAppearances,
      },
      slots,
    );
    c.automaticOwners = enriched.assistantStrategies;
    c.unitAppearances = enriched.unitAppearances!;
    Object.assign(c.battleInput, {
      units: enriched.units,
      skills: enriched.skills,
      statusDefs: enriched.statusDefs,
    });
  }
  return {
    ok: true,
    host: new CombatV6TrainingHostSessionV1(result.compiled),
    diagnostics: result.diagnostics,
    versions: result.versions,
  };
}

export function restoreCombatV6TrainingHostV1(
  runtime: CombatV6TrainingRuntimeSnapshotV1,
): CreateCombatV6TrainingHostV1Result {
  if (runtime.state.versions.engineVersion !== COMBAT_V6_CHARACTER_BUILD_VERSIONS.engineVersion) {
    return {
      ok: false,
      diagnostics: [{ severity: 'error', code: 'PVE_ENGINE_VERSION_MISMATCH', message: '训练战局属于旧版战斗规则' }],
      versions: runtime.state.versions,
    };
  }
  const compiled = {
    ...runtime.input,
    battleInput: { ...runtime.input.battleInput, ruleset: daoyouRulesetV6 },
  };
  return {
    ok: true,
    host: new CombatV6TrainingHostSessionV1(compiled, runtime),
    diagnostics: [],
    versions: compiled.battleInput.versions,
  };
}

/** Shared command orchestration. Source-specific compilation and serialization stay outside. */
export class CombatV6PveHostSession {
  protected readonly timeline: CombatV6ReplayTimeline;
  readonly playerId: string;
  readonly playerAutoStrategy: CompiledPveEncounter['playerAutoStrategy'];
  protected readonly battle: BattleSession;
  protected readonly initialUnits: CompiledCombatV6TrainingEncounterV1['battleInput']['units'];
  protected readonly skills: SkillDef[];
  protected readonly statusDefs: NonNullable<
    CompiledCombatV6TrainingEncounterV1['battleInput']['statusDefs']
  >;
  protected readonly rounds: CombatV6EncounterTraceV1['rounds'] = [];

  constructor(
    private readonly encounter: CompiledPveEncounter,
    restored?: PveRestoredState,
    unitAppearances?: CombatV6ReplayTimeline['unitAppearances'],
  ) {
    const compiled = encounter;
    if (restored && restored.state.versions.engineVersion !== COMBAT_V6_CHARACTER_BUILD_VERSIONS.engineVersion)
      throw new Error('PVE_ENGINE_VERSION_MISMATCH');
    this.playerId = compiled.playerId;
    this.playerAutoStrategy =
      restored &&
      restored.state.versions.autoPolicyVersion !== AUTO_POLICY_VERSION
        ? undefined
        : compiled.playerAutoStrategy;
    const plans = compiled.enemyPlans;
    const owners = new Set([compiled.playerId, ...Object.keys(compiled.automaticOwners ?? {})]);
    if (
      !plans ||
      compiled.battleInput.units.some(
        (unit) =>
          !owners.has(unit.ownerId ?? unit.id!) &&
          plans[unit.id!]?.version !== 1,
      )
    )
      throw new Error('战局缺少冻结的 NPC 行动方案');
    this.initialUnits = clone(compiled.battleInput.units);
    this.skills = clone(compiled.battleInput.skills ?? []);
    this.statusDefs = clone(compiled.battleInput.statusDefs ?? []);
    const input = { ...compiled.battleInput, ruleset: withAutoPermissions(
      compiled.battleInput.ruleset,
      { ...compiled.automaticOwners, [this.playerId]: this.playerAutoStrategy },
    ) };
    this.battle = restored
      ? restoreBattle(input, restored.state, restored.events)
      : createBattle(input);
    this.timeline = restored
      ? clone(restored.timeline)
      : startReplayTimeline(
          this.battle.snapshot(),
          this.statusDefs,
          this.battle.log().length - 1,
          unitAppearances,
        );
    if (restored) this.rounds.push(...clone(restored.rounds));
  }

  get finished(): boolean {
    return this.battle.finished;
  }
  get state() {
    return this.battle.snapshot();
  }

  currentCommands(unitId: string) {
    return this.battle.queryCommands(unitId, 'current');
  }

  preselectCommands(unitId = this.playerId) {
    const options = this.battle.queryCommands(unitId, 'preselect');
    return unitId === this.playerId
      ? withCombatV6SkillPreviews(this.battle.state, this.skills, this.statusDefs, options)
      : options;
  }

  controlledCommandOptions() {
    return controlledUnits(this.battle.state, this.playerId).map((unit) =>
      this.preselectCommands(unit.id),
    );
  }

  submitGroup(entries: Array<{ unitId: string; command: Command }>) {
    try {
      validateCommandGroup(this.battle.state, this.playerId, entries, 'standing');
    } catch (error) {
      throw new TrainingHostError(
        TrainingHostErrorCode.UnitNotControlled,
        error instanceof Error ? error.message : '指令组无效',
      );
    }
    for (const entry of entries)
      this.validateCommand(entry.unitId, entry.command);
    for (const entry of entries) this.battle.submit(entry.unitId, clone(entry.command));
  }

  submit(unitId: string, command: Command): void {
    this.validateCommand(unitId, command);
    this.battle.submit(unitId, clone(command));
  }

  resolveRound(
    afterAction?: (
      state: ReturnType<BattleSession['snapshot']>,
      eventSeq: number,
    ) => void,
  ): BattleEvent[] {
    if (this.battle.finished) return [];
    if (this.battle.state.phase !== BattlePhase.Command)
      throw new TrainingHostError(
        TrainingHostErrorCode.NotCommandPhase,
        '当前不在训练指令阶段',
      );
    if (
      controlledUnits(this.battle.state, this.playerId).some(
        // 倒地真人可跳过预选；仍要等存活灵兽的指令。
        (unit) => canCollectCommand(unit) && !unit.command,
      )
    )
      throw new TrainingHostError(
        TrainingHostErrorCode.PlayerCommandMissing,
        '玩家尚未提交本回合指令',
      );

    const npcs = this.battle.state.units
      .filter(
        (unit) =>
          unit.id !== this.playerId &&
          unit.ownerId !== this.playerId &&
          isStanding(unit),
      )
      .sort(stableUnitOrder);
    const state = this.battle.snapshot();
    const owners = new Set<string>();
    for (const unit of npcs) {
      const plan = this.encounter.enemyPlans[unit.id];
      if (plan) {
        const command = chooseEnemyCommand(
          state,
          unit,
          plan,
          this.preselectCommands(unit.id),
        );
        if (command && !unit.command) this.battle.submit(unit.id, command);
      } else if (Object.hasOwn(this.encounter.automaticOwners ?? {}, unit.ownerId ?? unit.id)) {
        owners.add(unit.ownerId ?? unit.id);
      }
    }
    // 自动单位不能从真人预选推断目标。只清理决策快照，不动实际战局。
    for (const unit of state.units) delete unit.command;
    const npcCommands = [...owners].flatMap((ownerId) =>
      automaticCommands(
        state,
        ownerId,
        this.skills,
        (id) => this.currentCommands(id),
        { statusDefs: this.statusDefs, strategies: this.encounter.automaticOwners },
      ),
    );
    for (const entry of npcCommands) {
      if (
        !this.battle.state.units.find((unit) => unit.id === entry.unitId)
          ?.command
      )
        this.battle.submit(entry.unitId, entry.command);
    }

    const round = this.battle.state.round;
    const commands = this.battle.state.units
      .filter((unit) => canCollectCommand(unit, true) && unit.command)
      .sort(stableUnitOrder)
      .map((unit) => ({ unitId: unit.id, command: clone(unit.command!) }));
    const before = this.battle.log().length;
    const recording = replayRound(
      this.timeline,
      this.battle.snapshot(),
      this.statusDefs,
      before - 1,
    );
    this.battle.lockAndResolve((state, seq) => {
      recording.capture(state, seq);
      afterAction?.(state, seq);
    });
    recording.finish(this.battle.snapshot(), this.battle.log().length - 1);
    this.rounds.push({ round, commands });
    return clone(this.battle.log().slice(before));
  }

  snapshot() {
    return this.battle.snapshot();
  }

  protected recordedState(): PveRestoredState {
    return clone({
      state: this.battle.snapshot(),
      rounds: this.rounds,
      events: [...this.battle.log()],
      timeline: this.timeline,
    });
  }

  protected traceData() {
    return clone({
      seed: this.encounter.battleInput.seed,
      combatVersions: this.encounter.battleInput.versions,
      sourceProjectionVersions: this.encounter.sourceProjectionVersions,
      initialUnits: this.initialUnits,
      skills: this.skills,
      statusDefs: this.statusDefs,
      rounds: this.rounds,
      events: [...this.battle.log()],
      timeline: this.timeline,
      finalState: this.finished ? this.snapshot() : undefined,
      outcome: this.finished
        ? trainingEncounterOutcome(this.battle.state, this.playerId)
        : undefined,
    });
  }

  private validateCommand(unitId: string, command: Command): void {
    if (this.battle.state.phase !== BattlePhase.Command)
      throw new TrainingHostError(
        TrainingHostErrorCode.NotCommandPhase,
        '当前不在训练指令阶段',
      );
    const unit = this.battle.state.units.find(
      (candidate) => candidate.id === unitId,
    );
    if (!unit)
      throw new TrainingHostError(
        TrainingHostErrorCode.UnknownUnit,
        `未知训练单位：${unitId}`,
      );
    if (
      unitId !== this.playerId &&
      !(unit.kind === 'pet' && unit.ownerId === this.playerId)
    )
      throw new TrainingHostError(
        TrainingHostErrorCode.UnitNotControlled,
        `单位 ${unitId} 不由玩家控制`,
      );
    if (!canCollectCommand(unit, this.encounter.battleInput.ruleset.deferredPlayerCommands))
      throw new TrainingHostError(
        TrainingHostErrorCode.UnitCannotAct,
        `单位 ${unitId} 当前不能提交指令`,
      );
    if (isResting(unit) && !allowedDuringRest(command.type))
      throw new TrainingHostError(TrainingHostErrorCode.UnsupportedCommand, '休息期间仅可防御、召唤或召还灵兽');
    if (command.type === CommandType.Summon || command.type === CommandType.Recall) {
      try {
        validatePetCommand(this.battle.queryCommands(unitId, 'preselect'), command);
      } catch (error) {
        throw new TrainingHostError(
          TrainingHostErrorCode.UnsupportedCommand,
          error instanceof Error ? error.message : '召唤指令无效',
        );
      }
    }
    if (
      ![
        CommandType.Attack,
        CommandType.Skill,
        CommandType.Defend,
        CommandType.Protect,
        CommandType.Flee,
        CommandType.Summon,
        CommandType.Recall,
      ].includes(command.type as never)
    )
      throw new TrainingHostError(
        TrainingHostErrorCode.UnsupportedCommand,
        `不支持指令：${command.type}`,
      );
    if (
      command.type === CommandType.Skill &&
      !unit.skills.includes(command.skillId)
    )
      throw new TrainingHostError(
        TrainingHostErrorCode.UnknownSkill,
        `未拥有${combatSkillLabel(unit.kind)} ${command.skillId}`,
      );
    const ids =
      command.type === CommandType.Skill
        ? command.targets
        : command.type === CommandType.Attack ||
            command.type === CommandType.Protect
          ? [command.target]
          : [];
    for (const id of ids)
      if (!this.battle.state.units.some((candidate) => candidate.id === id))
        throw new TrainingHostError(
          TrainingHostErrorCode.UnknownTarget,
          `未知目标：${id}`,
        );
  }
}

export class CombatV6TrainingHostSessionV1
  extends CombatV6PveHostSession
  implements CombatV6TrainingHostV1
{
  constructor(
    private readonly compiled: CompiledCombatV6TrainingEncounterV1,
    restored?: CombatV6TrainingRuntimeSnapshotV1,
  ) {
    super(
      compiled.automaticOwners
        ? {
            ...compiled,
            battleInput: {
              ...compiled.battleInput,
              ruleset: { ...daoyouRulesetV6, fleeLeaderId: compiled.playerId },
            },
          }
        : compiled,
      restored,
      compiled.unitAppearances,
    );
  }

  runtimeSnapshot(): CombatV6TrainingRuntimeSnapshotV1 {
    const { battleInput, ...compiled } = this.compiled;
    const { units, skills, statusDefs, seed, versions } = battleInput;
    const frozen = { units, skills, statusDefs, seed, versions };
    return clone({
      schemaVersion: 1 as const,
      hostVersion: 'combat_v6_training_runtime_v2' as const,
      input: { ...compiled, battleInput: frozen },
      timeline: this.timeline,
      state: this.battle.snapshot(),
      rounds: this.rounds,
      events: [...this.battle.log()],
    });
  }

  trace(): CombatV6EncounterTraceV1 {
    const finished = this.battle.finished;
    return clone({
      schemaVersion: 1 as const,
      hostVersion: 'combat_v6_encounter_host_v1' as const,
      encounterId: this.compiled.encounterId,
      timeline: this.timeline,
      tier: this.compiled.tier,
      seed: this.compiled.seed,
      combatVersions: this.compiled.battleInput.versions,
      sourceProjectionVersions: this.compiled.sourceProjectionVersions,
      initialUnits: this.initialUnits,
      skills: this.skills,
      statusDefs: this.statusDefs,
      rounds: this.rounds,
      events: [...this.battle.log()],
      finalState: finished ? this.battle.snapshot() : undefined,
      outcome: finished
        ? trainingEncounterOutcome(this.battle.state, this.playerId)
        : undefined,
    });
  }
}

export function trainingEncounterOutcome(
  state: ReturnType<BattleSession['snapshot']>,
  playerId: string,
): TrainingEncounterOutcome | undefined {
  if (!state.result) return undefined;
  const player = state.units.find((unit) => unit.id === playerId);
  if (player?.flags.escaped || state.result.reason === ResultReason.Flee)
    return 'aborted';
  if (state.result.winner === MatchWinner.Draw) return 'draw';
  return state.result.winner === Team.A ? 'victory' : 'defeat';
}

function stableUnitOrder(a: Unit, b: Unit): number {
  return a.side - b.side || a.slot - b.slot || a.id.localeCompare(b.id);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
