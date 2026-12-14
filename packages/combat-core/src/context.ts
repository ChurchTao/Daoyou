/** 一场战斗的可变上下文。不要把 Host（时钟、UI）塞进来。 */
import { DamageOrigin, EventType } from "./enums.js"
import type { HookBus, HookContext } from "./hooks.js"
import type { SeededRng } from "./rng.js"
import type {
  ActionDefeat,
  ActionImpact,
  BattleEvent,
  BattleResult,
  BattleState,
  Ruleset,
  SkillDef,
  SkillId,
  StatusDef,
  StatusId,
  Unit,
  UnitId,
} from "./types.js"

export type FatalHit = Pick<HookContext, 'source' | 'skillId' | 'kind' | 'origin' | 'directPhysical'>;
type ReactionPolicy = { suppressHitHooks?: boolean; retaliation?: boolean };

/** The facts shared by live queries and a redacted observation. */
export type BattleReadContext = Pick<BattleContext,
  'skills' | 'statusDefs' | 'currentAction' | 'invocations' | 'pendingActionIds' | 'firstStandingPlayerId'> & {
    state: Pick<BattleState, 'round' | 'units'> & Partial<Pick<BattleState, 'result'>>
  }

export type BattleContext = {
  state: BattleState
  rng: SeededRng
  rules: Ruleset
  skills: ReadonlyMap<SkillId, SkillDef>
  statusDefs: ReadonlyMap<StatusId, StatusDef>
  hooks: HookBus
  emit: (event: BattleEvent) => void
  applyHpZero: (unit: Unit, cause: FatalHit) => boolean
  fatalTarget?: Unit
  checkEnd: (reason?: BattleResult["reason"]) => void
  reactions?: ({ definition: object; ownerId: UnitId } & ReactionPolicy)[]
  invokeAttackSkills: (source: Unit, skill: SkillDef, targets: Unit[]) => void
  invokeSkill?: (source: Unit, skillId: SkillId, targets: Unit[], options?: InvokedSkillOptions) => void
  invocations?: readonly ('skill' | 'attack-sequence')[]
  firstStandingPlayerId?: UnitId
  pendingActionIds?: Set<UnitId>
  turnOrderIds?: UnitId[]
  /** Includes child casts and native repeats. The tail closes before deferred work runs. */
  commandScope?: { sourceId: UnitId; interceptedTargetIds: Set<UnitId>; settlements?: (() => void)[] }
  /** 当前这次施法；OnHitCalc / when.skillIds 读这里。 */
  currentAction?: {
    standaloneInterceptions?: Set<UnitId>
    allyPetSkillUnused?: boolean
    normalTargetIds?: UnitId[]
    initialOwnedStatusKindsByTarget?: Record<UnitId, string[]>
    splashTargetIds?: Record<string, UnitId[]>
    initialSourceStatusIds?: string[]
    initialSourceAttrs?: Readonly<Unit['attrs']>
    initialSourceFacts?: Readonly<Record<string, number>>
    initialHpRatio?: number
    paidHpCost?: number
    paidBarrierId?: string
    paidMpCost?: number
    previousRoundIdle?: boolean
    defeats?: ActionDefeat[]
    physicalStrikeAttempts?: number
    marks?: Record<string, number | boolean>
    physicalSegments?: Array<import('./damage.js').StrikeInput>
    skillId: SkillId
    sourceId: UnitId
    primaryTargetId?: UnitId
    requestedPrimaryId?: UnitId
    targetIds: UnitId[]
    /** 独立气血恢复的行动内累计量；行动结束即销毁。 */
    hpRestoreGains: Record<string, number>
    /** Valid direct healing effects, including healing an already full target. */
    healedTargetIds?: UnitId[]
    impacts: Record<UnitId, ActionImpact & { directPhysicalHit?: true; receivedDirectHpDamage?: true }>
    beforeSpellRepeat?: {
      impacts: Readonly<Record<UnitId, Readonly<ActionImpact>>>
      defeatedIds: UnitId[]
      resourceBalances: Record<string, number>
    }
    /** 本次主目标非比例、非派生直接伤害的实际扣血。 */
    primaryHpDamage?: number
    hasPhysicalOrSpellImpact?: boolean
    damageFactorStatusesUsed?: Set<import('./types.js').StatusInstance>
    initialTargetStatuses: Record<UnitId, readonly string[]>
    /** 主效果产生 ActionFailed 后禁止 successEffects。 */
    spellRepeatFactor?: number
    failed: boolean
  }
}

export type InvokedSkillOptions = {
  waiveMpCost?: true;
  initialActionFacts?: Readonly<Record<string, number>>;
};

const MAX_REACTION_DEPTH = 32;

/** A synchronous response may trigger other responses, up to a finite depth. */
export function runReaction(ctx: BattleContext, definition: object, ownerId: UnitId, settle: () => void, policy?: ReactionPolicy): void {
  const active = ctx.reactions ??= [];
  if (active.length >= MAX_REACTION_DEPTH || active.some(response => response.definition === definition && response.ownerId === ownerId)) return;
  active.push({ definition, ownerId, ...policy });
  try {
    settle();
  } finally {
    active.pop();
  }
}

export function effectOrigin(ctx: BattleContext): DamageOrigin {
  return ctx.reactions?.some(response => response.suppressHitHooks) ? DamageOrigin.HookDerived : DamageOrigin.ActionDirect;
}

/** Mark the action before projecting its failure to the battle log. */
export function failAction(ctx: BattleContext, unitId: UnitId, reason: string): void {
  if (ctx.currentAction?.sourceId === unitId) ctx.currentAction.failed = true;
  ctx.emit({ type: EventType.ActionFailed, unitId, reason });
}

function reachedOutcome(outcome: ActionDefeat['outcome'], minimum: ActionDefeat['outcome']): boolean {
  return minimum === 'zero' || (minimum === 'defeated' ? outcome !== 'zero' : outcome === 'directPhysical');
}

export function hasActionDefeat(rows: readonly ActionDefeat[] | undefined, minimum: ActionDefeat['outcome'], targetId?: UnitId): boolean {
  return rows?.some(row => (targetId === undefined || row.targetId === targetId) && reachedOutcome(row.outcome, minimum)) ?? false;
}

export function actionDefeatIds(rows: readonly ActionDefeat[] | undefined, minimum: ActionDefeat['outcome']): UnitId[] {
  const ids: UnitId[] = [];
  for (const row of rows ?? []) if (reachedOutcome(row.outcome, minimum)) ids.push(row.targetId);
  return ids;
}
