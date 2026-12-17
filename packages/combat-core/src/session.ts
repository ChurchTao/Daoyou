import { startSkillCooldown } from './cooldown.js';
import { passiveSkills } from "./skills.js"
import { recoverHp } from "./damage.js"
import { applyEntryStatuses } from "./status.js"
import { materializeCommand, rememberCommand } from "./commands.js"
import type { BattleContext, FatalHit } from "./context.js"
import { freezeBattleDefinition, prepareBattleDefinition } from "./definitions.js"
import { BattlePhase, EventType, HookName, HpZeroOutcome, MatchWinner, ResultReason, StatusTick, Team } from "./enums.js"
import { BattleError, ErrorCode } from "./errors.js"
import { HookBus } from "./hooks.js"
import { clearRoundFlags, invokeAttackSkills, invokeSkill, lockCommands } from './action.js';
import { resolveRoundActions } from './pipeline.js';
import { commandOptions } from './query.js';
import { teamFled, teamWiped, unitById } from './unit-query.js';
import { SeededRng } from "./rng.js"
import { expireMemory } from './memory.js';
import { bindDataHooks, bindStatusReactions } from "./passives.js"
import { restorePassiveGrants } from './passive-borrowing.js'
import { restoreBarrierClocks } from './effect-instances.js'
import { bindResultModifiers } from './modifiers.js';
import { clearBarriers, tickBarriers } from "./barriers.js"
import { advanceStatusClock, applyStatus } from './status.js';
import { settleDefeatStatuses } from './status-removal.js';
import type {
  ActionDefeat,
  BattleEvent,
  BattleResult,
  BattleState,
  CombatV6CommandOptions,
  CommandQueryMode,
  Command,
  CreateBattleInput,
  SkillDef,
  StatusDef,
  Unit,
  UnitId,
} from "./types.js"
import { createUnit, canCollectCommand, restoreResourceBalances, snapshotUnit } from "./units.js"
import { validateLineup } from "./validate.js"

/**
 * 一场战斗的主机入口。Host 只做三件事：submit 指令、lockAndResolve 推进回合、读 events。
 * 端游模型是「全员同时锁指令，再按速度串行结算」，不是我方回合/敌方回合。
 */
export class BattleSession {
  private readonly ctx: BattleContext
  private readonly afterDown: (owner: Unit) => void
  private readonly events: BattleEvent[]
  private cursor = 0

  constructor(
    input: CreateBattleInput,
    restored?: { state: BattleState; events: BattleEvent[] },
  ) {
    const rng = new SeededRng(input.seed)
    const restoredState = restored && structuredClone(restored.state)
    const units = restoredState?.units ?? input.units.map(createUnit)
    for (const unit of units) {
      if (restored) for (const definition of Object.values(unit.skillOverrides)) freezeBattleDefinition(definition)
      Object.freeze(unit.skillOverrides)
    }
    const skills = new Map<string, SkillDef>((input.skills ?? []).map(s => [s.id, prepareBattleDefinition(s)]))
    if (restored) for (const unit of units) {
      restorePassiveGrants(unit, skills)
      restoreResourceBalances(unit)
      restoreBarrierClocks(unit)
    }
    const statusDefs = new Map<string, StatusDef>((input.statusDefs ?? []).map(s => [s.id, prepareBattleDefinition(s)]))
    const events: BattleEvent[] = restored ? structuredClone(restored.events) : []
    this.events = events

    const ctx: BattleContext = {
      rng,
      rules: input.ruleset,
      skills,
      statusDefs,
      hooks: new HookBus(),
      state: restoredState ?? {
            round: 1,
            phase: BattlePhase.Command,
            units,
            rngState: rng.state,
            versions: { ...input.versions },
          },
      emit: (event) => { events.push(event) },
      applyHpZero: (unit, cause) => this.applyHpZero(unit, cause),
      checkEnd: (reason) => this.finishIfNeeded(reason),
      invokeAttackSkills: (source, skill, targets) => invokeAttackSkills(ctx, source, skill, targets),
      invokeSkill: (source, skillId, targets, options) => invokeSkill(ctx, source, skillId, targets, options),
    }
    this.ctx = ctx
    if (restored) rng.state = restored.state.rngState
    bindDataHooks(this.ctx)
    bindResultModifiers(this.ctx)
    this.afterDown = bindStatusReactions(ctx)

    if (!restored) {
      this.ctx.emit({
        type: EventType.BattleStart,
        seed: input.seed,
        unitIds: units.map((u) => u.id),
        versions: { ...input.versions },
      })
      for (const unit of units) {
        if (!unit.flags.benched) {
          unit.entryRound = this.ctx.state.round
          unit.spellActionsSinceEntry = 0
        }
        for (const id of unit.skills) {
          const initial = (unit.skillOverrides[id] ?? skills.get(id))?.initialCooldownRounds
          if (initial) startSkillCooldown(unit, id, this.ctx.state.round, initial)
        }
        applyEntryStatuses(this.ctx, unit)
      }
      for (const pet of units) {
        if (pet.kind !== 'pet' || pet.flags.benched) continue
        const owner = units.find(unit => unit.id === pet.ownerId)
        if (owner) this.ctx.hooks.emit(HookName.OnPetSummoned, { source: owner, target: pet, petEntryKind: 'initial' })
      }
      this.ctx.emit({ type: EventType.RoundStart, round: 1 })
      this.ctx.hooks.emit(HookName.OnRoundStart)
    }
    this.syncRng()
  }

  get state(): BattleState {
    return this.ctx.state
  }

  get hooks(): HookBus {
    return this.ctx.hooks
  }

  get finished(): boolean {
    return this.ctx.state.phase === BattlePhase.Ended
  }

  /** 开战以来的完整战报，UI/录像按顺序播放即可，不要重算规则。 */
  log(): readonly BattleEvent[] {
    return this.events
  }

  /** 取出尚未消费的事件；适合逐回合驱动动画。 */
  drain(): BattleEvent[] {
    const next = this.events.slice(this.cursor)
    this.cursor = this.events.length
    return next
  }

  /** 可序列化快照（含 RNG 状态），用于存档和对拍。 */
  snapshot(): BattleState {
    return {
      round: this.ctx.state.round,
      phase: this.ctx.state.phase,
      rngState: this.ctx.rng.state,
      versions: { ...this.ctx.state.versions },
      result: this.ctx.state.result ? { ...this.ctx.state.result } : undefined,
      units: this.ctx.state.units.map(snapshotUnit),
    }
  }

  unit(id: UnitId): Unit {
    return unitById(this.ctx.state, id)
  }

  queryCommands(unitId: UnitId, mode: CommandQueryMode = 'current'): CombatV6CommandOptions {
    return commandOptions(this.ctx, unitId, mode)
  }

  /** 仅指令阶段可调用；锁指令后不可再改。超时未提交的单位由 lockAndResolve 补默认普攻。 */
  submit(unitId: UnitId, command: Command): void {
    if (this.ctx.state.phase !== BattlePhase.Command) {
      throw new BattleError(ErrorCode.CommandsLocked, "当前不在指令阶段，无法下达指令")
    }
    const unit = unitById(this.ctx.state, unitId)
    if (!canCollectCommand(unit, this.ctx.rules.deferredPlayerCommands)) {
      throw new BattleError(ErrorCode.UnitCannotAct, `单位 ${unitId} 无法行动`)
    }
    const resolved = materializeCommand(this.ctx, unit, command)
    rememberCommand(this.ctx, unit, resolved)
    this.ctx.emit({ type: EventType.CommandAccepted, unitId, command: resolved })
    this.syncRng()
  }

  /**
   * 指令期结束：补齐未下达指令（超时默认普通攻击 / NPC AI），然后按速度结算整轮。
   */
  lockAndResolve(afterAction?: (state: BattleState, eventSeq: number) => void): void {
    if (this.ctx.state.phase === BattlePhase.Ended) return
    if (this.ctx.state.phase !== BattlePhase.Command) {
      throw new BattleError(ErrorCode.NotCommandPhase, "当前不在指令阶段")
    }

    this.ctx.state.phase = BattlePhase.Resolve
    lockCommands(this.ctx)
    resolveRoundActions(this.ctx, afterAction
      ? () => afterAction(this.snapshot(), this.events.length - 1)
      : undefined)

    if (!this.ctx.state.result) {
      advanceStatusClock(this.ctx, StatusTick.RoundEnd)
      tickBarriers(this.ctx)
    }

    this.ctx.emit({ type: EventType.RoundEnd, round: this.ctx.state.round })
    this.ctx.hooks.emit(HookName.OnRoundEnd)
    advanceStatusClock(this.ctx, 'afterRoundEnd')
    this.finishIfNeeded()

    if (this.ctx.state.result) {
      this.syncRng()
      return
    }

    if (this.ctx.state.round >= this.ctx.rules.maxRounds) {
      this.end({ winner: MatchWinner.Draw, reason: ResultReason.RoundLimit })
      this.syncRng()
      return
    }

    this.ctx.state.round += 1
    for (const unit of this.ctx.state.units) {
      expireMemory(unit, this.ctx.state.round);
      clearRoundFlags(unit);
    }
    this.ctx.state.phase = BattlePhase.Command
    this.ctx.emit({ type: EventType.RoundStart, round: this.ctx.state.round })
    for (const unit of this.ctx.state.units) {
      if (unit.flags.reviveAtRound !== undefined && unit.flags.reviveAtRound <= this.ctx.state.round && !unit.flags.benched && !unit.flags.escaped) {
        if (recoverHp(this.ctx, unit, unit, unit.attrs.maxHp, { mode: 'revive', natural: true }).revived) unit.flags.reviveAtRound = undefined
      }
    }
    this.ctx.hooks.emit(HookName.OnRoundStart)
    advanceStatusClock(this.ctx, StatusTick.RoundStart)
    this.finishIfNeeded()
    this.syncRng()
  }

  /** 测试/无操作主机：连续结算直到结束。 */
  runUntilEnd(maxRounds = this.ctx.rules.maxRounds): void {
    while (this.ctx.state.phase !== BattlePhase.Ended) {
      this.lockAndResolve()
      if (this.ctx.state.round > maxRounds + 1) break
    }
  }

  applyStatus(unitId: UnitId, statusId: string, duration: number, sourceId?: UnitId): void {
    const unit = unitById(this.ctx.state, unitId)
    applyStatus(this.ctx, unit, statusId, duration, sourceId ?? unitId)
  }

  /**
   * 先触发 onFatal（涅槃重生等可在此把气血拉回正），仍 <=0 才倒地/死亡。
   * 人物倒地可被复活；召唤兽/NPC 本场死亡，不能再召。
   */
  private applyHpZero(unit: Unit, { source, skillId, kind, origin, directPhysical }: FatalHit): boolean {
    if (unit.flags.dead || unit.flags.downed) return false
    const action = this.ctx.currentAction;
    const defeat: ActionDefeat = { targetId: unit.id, outcome: 'zero' };
    if (action && source?.id === action.sourceId) (action.defeats ??= []).push(defeat);
    const event = { source, target: unit, skillId, kind, origin };
    const previousFatalTarget = this.ctx.fatalTarget;
    this.ctx.fatalTarget = unit;
    try {
      this.ctx.hooks.emit(HookName.OnFatal, { ...event, directPhysical });
    } finally {
      this.ctx.fatalTarget = previousFatalTarget;
    }
    if (unit.attrs.hp > 0) return false
    const delay = passiveSkills(this.ctx.skills, unit).find(s => s.innate?.delayedRevivalRounds)?.innate?.delayedRevivalRounds
    const ban = source && passiveSkills(this.ctx.skills, source).some(s => s.innate?.preventDelayedRevival)
    if (delay && !ban) unit.flags.reviveAtRound = this.ctx.state.round + delay
    else unit.flags.reviveAtRound = undefined
    const outcome = this.ctx.rules.hpZeroOutcome(unit)
    this.ctx.hooks.emit(HookName.OnBeforeDown, { ...event });
    unit.attrs.hp = 0
    if (outcome === HpZeroOutcome.Downed) {
      unit.flags.downed = true
      this.ctx.emit({ type: EventType.UnitDowned, unitId: unit.id })
    } else {
      unit.flags.dead = true
      this.ctx.emit({ type: EventType.UnitDead, unitId: unit.id })
    }
    defeat.outcome = 'defeated';
    this.ctx.hooks.emit(HookName.OnDeath, { ...event });
    settleDefeatStatuses(this.ctx, unit, outcome)
    clearBarriers(this.ctx, unit)
    if (unit.flags.downed) {
      this.ctx.hooks.emit(HookName.AfterDown, { ...event });
      this.afterDown(unit);
    }
    this.finishIfNeeded(ResultReason.Wipe)
    // Downed reactions may revive the unit after its defeat was confirmed.
    const remainsDefeated = unit.flags.downed || unit.flags.dead;
    if (directPhysical && remainsDefeated) defeat.outcome = 'directPhysical';
    return remainsDefeated;
  }

  private finishIfNeeded(preferred?: BattleResult["reason"]): void {
    if (this.ctx.state.result) return
    if (this.ctx.state.units.some(unit => unit.pendingRetaliationFatal)) return
    const wiped0 = teamWiped(this.ctx.state, 0)
    const wiped1 = teamWiped(this.ctx.state, 1)
    if (wiped0 && wiped1) {
      this.end({
        winner: MatchWinner.Draw,
        reason: preferred === ResultReason.Flee ? ResultReason.Flee : ResultReason.Wipe,
      })
      return
    }
    if (wiped0) {
      const reason =
        preferred === ResultReason.Flee || teamFled(this.ctx.state, Team.A)
          ? ResultReason.Flee
          : ResultReason.Wipe
      this.end({ winner: Team.B, reason })
      return
    }
    if (wiped1) {
      const reason =
        preferred === ResultReason.Flee || teamFled(this.ctx.state, Team.B)
          ? ResultReason.Flee
          : ResultReason.Wipe
      this.end({ winner: Team.A, reason })
    }
  }

  private end(result: BattleResult): void {
    this.ctx.state.result = result
    this.ctx.state.phase = BattlePhase.Ended
    this.ctx.emit({ type: EventType.BattleEnd, winner: result.winner, reason: result.reason })
  }

  private syncRng(): void {
    this.ctx.state.rngState = this.ctx.rng.state
  }
}

export function restoreBattle(
  input: CreateBattleInput,
  state: BattleState,
  events: BattleEvent[],
): BattleSession {
  return new BattleSession(input, { state, events })
}

/** 开打入口。技能表同 id 后写覆盖（测试覆盖传承灵印概率）；单位 id 不可重复。 */
export function createBattle(input: CreateBattleInput): BattleSession {
  validateLineup(input.units)
  return new BattleSession(input)
}
