/**
 * 梦幻回合制战斗内核。Host 用 createBattle / submit / lockAndResolve；
 * 内容、Daoyou 公式和角色投影均由 core 上层注入。
 */
export { createBattle, restoreBattle, BattleSession } from "./session.js"
export { SeededRng } from "./rng.js"
export { evalExpr, skillLevelOf } from "./expr.js"
export { queueCapacity, resourceQueue } from './resources.js'
export { DEFAULT_ATTRS, createUnit, effectiveSpeed, effectiveAttrs, healTakenFactor, isStanding, isActionable, resourceOf, recoverableHp } from "./units.js"
export { passiveSkills, isActiveAttackSkill, isInvokableAttackSkill, isStrikeEffect, skillOf } from "./skills.js"
export { makeEnv, selectEffectBranch } from "./effects.js"
export { isStatusImmune, isCleansableStatus, isOrdinarySchoolSeal, canTransferStatus } from "./status.js"
export { dispelCandidates, enemyNegativeStatuses, ordinaryBuffsForDispel, statusProvidesDefense } from './status.js'
export { standingUnits, enemiesOf, alliesOf, unitById } from "./query.js"
export { acceptsHpRecovery } from './unit-query.js'
export { compareLowestHp, effectTargetCount, injuredAllyTargets, selectableAllyTargets, expandTargetSelection, poolFor, quoteEffectTargets, rankTargets } from './targeting.js'
export { BattleError, ErrorCode } from "./errors.js"
export {
  BattlePhase,
  CommandPolicy,
  CommandType,
  DamageKind,
  DamageOrigin,
  EffectType,
  EventType,
  ExprFn,
  ExprVar,
  FailReason,
  failDetail,
  FormulaFamily,
  HookAim,
  HookName,
  HpZeroOutcome,
  MatchWinner,
  oppositeSide,
  ResultReason,
  SkipReason,
  SkillTag,
  StatusCategory,
  StatusFlag,
  StatusHit,
  StatusRemoveReason,
  StatusTick,
  TargetMode,
  TargetSide,
  Team,
  TickKind,
  UnitKind,
} from "./enums.js"
export { ATTR_NAMES, BUILTIN_SKILL_ID, MIN_DAMAGE, MIN_HP } from "./constants.js"

export type {
  Attrs,
  AttrName,
  BarrierState,
  BattleEvent,
  BattleResult,
  BattleState,
  Command,
  CommandPolicyView,
  CombatV6VersionStamp,
  CombatV6CommandOptions,
  CombatV6SkillCommandOption,
  CombatResourceState,
  CreateBattleInput,
  DecideCommandInput,
  EffectWhen,
  Expr,
  ExprEnv,
  FormulaSet,
  SchoolTerm,
  SplashSpec,
  StrikeFormulaInput,
  LineupUnit,
  Ruleset,
  RandomBranchEffect,
  Side,
  SkillDef,
  SkillEffect,
  SkillId,
  SkillHook,
  SkillTargeting,
  StatusDef,
  StatusApplyResult,
  StatusId,
  StatusInstance,
  Unit,
  UnitFlags,
  UnitId,
} from "./types.js"

export { isUntargetableBy } from "./unit-query.js";
