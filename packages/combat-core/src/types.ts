/**
 * 战斗领域类型。字符串枚举的取值见 enums.ts，这里只描述结构。
 */
import type { AttrName } from './constants.js';
import type { BattleMemory, MemoryLifetime, MemoryValueType } from './memory.js';
import type {
  BattlePhase,
  CommandPolicy,
  DamageKind,
  DamageOrigin,
  DefeatPolicy,
  FormulaFamily,
  HookAim,
  HookName,
  HpZeroOutcome,
  ResultReason,
  SealScope,
  Side,
  SkillTag,
  StatusCategory,
  StatusFlag,
  StatusRemoveReason,
  TargetMode,
  TargetSide,
  UnitKind,
} from './enums.js';
import {
  CommandType,
  CostHpFrom,
  EffectType,
  EventType,
  MatchWinner,
  StatusHit,
  StatusTick,
  TickKind,
} from './enums.js';

export type { AttrName } from './constants.js';
export type {
  BattlePhase,
  CommandPolicy,
  CommandType,
  CostHpFrom,
  DamageKind,
  DamageOrigin,
  DefeatPolicy,
  EffectType,
  EventType,
  FormulaFamily,
  HookAim,
  HookName,
  HpZeroOutcome,
  ResultReason,
  SealScope,
  Side,
  SkillTag,
  StatusCategory,
  StatusFlag,
  StatusHit,
  StatusTick,
  TargetMode,
  TargetSide,
  TickKind,
  UnitKind,
} from './enums.js';

export type UnitId = string;
export type SkillId = string;
export type StatusId = string;
export type StatusApplyResult =
  'applied' | 'miss' | 'immune' | 'rejected' | 'intercepted';

export type ChangedStatuses = {
  count: number;
  ordinarySealCount: number;
  currentRoundSealCount: number;
  byTarget?: ReadonlyMap<UnitId, number>;
};
export type HealingOutcome = { restoredCount: number; restoredPlayerCount: number };
export type AttackOutcome = { hitCount: number; defeatCount: number; primaryHit: boolean; primaryDefeated: boolean;
  primaryHpDamage: number; hitTargetIds: UnitId[] };
export type StrikeFacts = {
  segment?: number;
  dispelledBeforeImpact?: number;
  impactDispelLimit?: number;
  /** amount is the settled damage before absorption, HP capping and overkill. */
  targetDamage?: { amount: number; hpDamage: number; brokeControlBarrier?: boolean; overkill: number; defeated: boolean };
};

export type SpellImpactStatusEffects = {
  primaryOnly?: boolean;
  changes: { selection: StatusSelection; change?: Extract<StatusMutationSpec, { operation: 'remove' }>;
    report?: true; defensiveResultAdd?: Expr; resultFactorCeil?: number }[];
};

export type SpellStrikeOverrides = {
  expression?: Expr; when?: EffectWhen; coeff?: Expr; power?: Expr; resultFactor?: Expr; resultFactorMultiplier?: Expr; defenseIgnore?: Expr;
  resultPercent?: Expr; magicAttackAdd?: Expr; critChanceAdd?: Expr; postSplashPower?: Expr;
};

export type PassiveBorrowing = {
  candidates: { skillId: SkillId; equivalents?: SkillId[] }[];
  requiresAny: SkillId[];
  maxCount: number;
  factKey: string;
  eventNames: { grantPrefix: string; releasePrefix: string };
};

export type CombatResourceState = {
  id: string;
  name: string;
  current: number;
  /** null 表示本场累计资源没有玩法层数上限。 */
  max: number | null;
  /** Zero-based positions within a shared ordered resource pool. */
  positions?: number[];
};

/** Ordered balances derive their count from positions. The display shape still includes a count. */
export type UnitResource = Pick<CombatResourceState, 'id' | 'name' | 'max'> & (
  | { current: number; positions?: never }
  | { positions: number[]; current?: never }
);

/** Shared attribution and round clock of a combat effect instance. */
type TimedEffect = {
  id: string;
  kind: string;
  remainingRounds: number;
  sourceId: UnitId;
  appliedRound: number;
};

export type BarrierState = Omit<TimedEffect, 'remainingRounds'> & {
  instance?: number;
  damageKinds?: DamageKind[];
  /** Standalone clock and pending status link. Attached barriers inherit both structurally. */
  remainingRounds?: number;
  linkedStatusId?: StatusId;
  absorbsHealing?: boolean;
  reserveHp?: boolean;
  breakStatus?: { id: string; duration: number; skillLevel: number };
  expireSameRound?: boolean;
  untilBattleEnd?: boolean;
  decayPerRound?: number;
  name: string;
  current: number;
};

/** 数值或表达式。可用 skillLevel / targets / 单位属性 / floor min max。 */
export type Expr = number | string;

export type Attrs = { [K in AttrName]: number };

export type Command = (
  | { type: typeof CommandType.Attack; target: UnitId }
  | { type: typeof CommandType.Skill; skillId: SkillId; targets: UnitId[] }
  | { type: typeof CommandType.Defend }
  | { type: typeof CommandType.Protect; target: UnitId }
  | { type: typeof CommandType.Item; itemId: string; target: UnitId }
  | { type: typeof CommandType.Summon; petId: string }
  | { type: typeof CommandType.Recall }
  | { type: typeof CommandType.Catch; target: UnitId }
  | { type: typeof CommandType.Flee }
  | { type: typeof CommandType.Auto }
) & { reselectPolicy?: string };

export type SkillPayment =
  | { type: 'hp'; amount: number }
  | { type: 'barrier'; id: string; instance?: number };

export type BattleResult = {
  winner: Side | typeof MatchWinner.Draw;
  reason: ResultReason;
};

/** 战斗、快照与回放共同携带的首版版本契约。 */
export type CombatV6VersionStamp = {
  /** Optional on archived battles predating the shared AUTO policy. */
  autoPolicyVersion?: string;
  engineVersion: 'combat-v6' | 'combat-v6.1' | 'combat-v6.2' | 'combat-v6.3' | 'combat-v6.4' | 'combat-v6.5' | 'combat-v6.6';
  rulesetVersion:
    | 'daoyou_rules_v1'
    | 'daoyou_rules_v2'
    | 'daoyou_rules_v3'
    | 'daoyou_rules_v4'
    | 'daoyou_rules_v5'
    | 'daoyou_rules_v6'
    | 'daoyou_rules_v7'
    | 'daoyou_rules_v8'
    | 'daoyou_rules_v9'
    | 'daoyou_rules_v10'
    | 'daoyou_rules_v11'
    | 'daoyou_rules_v12'
    | 'daoyou_rules_v13'
    | 'daoyou_rules_v14_pvp'
    | 'daoyou_rules_v15'
    | 'daoyou_rules_v15_pvp';
  contentVersion:
    | 'daoyou_wild_inventory_content_v1'
    | 'daoyou_wild_seeking_content_v2'
    | 'combat-v6-dungeon-v1'
    | 'combat-v6-exorcism-v1'
    | 'combat-v6-tower-v1'
    | 'combat-v6-tower-v2'
    | 'combat-v6-tower-v3'
    | 'combat-v6-tower-v4'
    | 'combat-v6-tower-v5'
    | 'combat-v6-tower-v6'
    | 'combat-v6-tower-v7'
    | 'combat-v6-tower-v8'
    | 'combat-v6-tower-v9'
    | 'combat-v6-ranking-v1'
    | 'combat-v6-sect-task-v1'
    | 'combat-v6-breakthrough-v1'
    | 'combat-v6-breakthrough-v2'
    | 'combat-v6-story-v1'
    | 'daoyou_wild_capture_content_v1'
    | 'daoyou_arena_beast_content_v1'
    | 'daoyou_training_beast_content_v1'
    | 'daoyou_wild_beast_content_v1'
    | 'daoyou_arena_content_v1'
    | 'empty_content_v1'
    | 'daoyou_sect_content_v1'
    | 'daoyou_sect_equipment_content_v1'
    | 'daoyou_sect_equipment_special_content_v1'
    | 'daoyou_character_build_content_v1'
    | 'daoyou_character_build_content_v2'
    | 'daoyou_character_build_content_v3'
    | 'daoyou_character_build_content_v4'
    | 'daoyou_character_build_content_v5'
    | 'daoyou_character_build_content_v6'
    | 'daoyou_character_build_content_v7'
    | 'daoyou_training_encounter_content_v1'
    | 'daoyou_wild_encounter_content_v1';
  projectionVersion:
    | 'arena_beast_v2'
    | 'training_beast_v2'
    | 'wild_beast_v2'
    | 'wild_individual_v3'
    | 'arena_beast_v1'
    | 'training_beast_v1'
    | 'wild_beast_v1'
    | 'arena_encounter_v1'
    | 'character_panel_v1'
    | 'character_panel_v2'
    | 'character_panel_v3'
    | 'character_training_v1'
    | 'character_sect_v1'
    | 'character_equipment_v1'
    | 'character_equipment_special_v1'
    | 'character_build_v1'
    | 'character_build_v2'
    | 'character_build_v3'
    | 'character_build_v4'
    | 'character_build_v5'
    | 'character_build_v6'
    | 'character_build_v7'
    | 'character_build_v8'
    | 'training_encounter_v1'
    | 'wild_encounter_v1';
};

/** 场上一条状态。kind 是覆盖键（失心和定身 kind 不同，可并存）。 */
export type StatusInstance = TimedEffect & {
  snapshotModifiers?: CombatModifier[];
  directStrikeFactor?: { factor: number; minTargets: number };
  lastDamageReactionRound?: number;
  /** Applied strength and periodic MP loss remain stable after snapshot restoration. */
  priority?: number;
  tickHpPower?: number;
  tickMpPower?: number;
  periodicHeal?: {
    power: number;
    immediate: boolean;
    redirectOnFull: boolean;
  };
  /** A periodic tick was advanced to an earlier point in this round. */
  advancedTickRound?: number;
  speedMod: number;
  attrMods: Partial<Attrs>;
  stackAttrMods?: Partial<Omit<Attrs, 'maxHp'>>;
  storedTargetId?: UnitId;
  /** 施加／刷新时的技能等级，供移除后的效果读取。 */
  appliedSkillLevel?: number;
  /** 自然到期转入下一状态时沿用施法等级。 */
  transitionSkillLevel?: number;
  /** 周期数值沿用施加时的技能等级，快照恢复不重新读取施法者技能。 */
  tickSkillLevel?: number;
  damageTakenPhysical: number;
  damageTakenSpell: number;
  healTaken: number;
  healDealt: number;
  stacks: number;
};

/** A protection payload belongs to its controlling status or occupies its own instance. */
export type EffectInstance =
  | { status: StatusInstance; barriers?: readonly BarrierState[] }
  | { barrier: BarrierState };

export type UnitFlags = {
  /** Shared by hostile-action guards; refreshing a status cannot reset this round's use. */
  hostileActionGuardRound?: number;
  statusImmunityThroughRound?: Record<string, number>;
  capturedBy?: UnitId;
  reviveAtRound?: number;
  revivedRound?: number;
  defending: boolean;
  protecting?: UnitId;
  auto: boolean;
  /** 人物 hp<=0：倒地，可被复活 */
  downed: boolean;
  /** 召唤兽/NPC hp<=0：本场死亡 */
  dead: boolean;
  escaped: boolean;
  /** 未出战的替补宠，不算场上存活 */
  benched: boolean;
};

export type Unit = {
  id: UnitId;
  name: string;
  side: Side;
  kind: UnitKind;
  slot: number;
  level: number;
  /** 召唤兽归属的人物 id */
  ownerId?: UnitId;
  attrs: Attrs;
  /** 本场独立伤势；不修改真实 maxHp。 */
  wound: number;
  skills: SkillId[];
  passives: SkillId[];
  /** Temporary passives in grant order, with the pool and donor that granted each one. */
  passiveGrants?: { skillId: SkillId; poolKey: string; donorId?: UnitId }[];
  skillLevels: Record<SkillId, number>;
  /** 本单位对底表的覆盖（经脉改横扫段数等）。查找走 skillOf，不要直接读整场表。 */
  skillOverrides: Record<SkillId, SkillDef>;
  /** 单位标签（鬼魂系等），给 when.foeTags 用，不是门派 id。 */
  tags: string[];
  /** Inputs projected from the build. In-battle writes use memory slots. */
  combatFacts?: Record<string, number>;
  memory?: BattleMemory;
  /** 最近一次实际入场及该次入场后已完成的主动法术数。 */
  entryRound?: number;
  spellActionsSinceEntry?: number;
  /** 所有伤害路径的实际掉血累计；不含护盾、过量伤害和技能气血成本。 */
  hpDamageThisRound?: { round: number; amount: number };
  /** 所有真实气血减少，包括技能代价、伤势及上限变化。 */
  hpLossThisRound?: { round: number; amount: number };
  /** 有界行动记忆；不保存招式历史列表。 */
  actionHistory?: {
    lastAttackTargetId?: UnitId;
    lastAttackKind?: DamageKind;
    lastIncomingAttack?: { sourceId: UnitId; skillId: SkillId };
  };
  skillUses?: Record<string, number>;
  /** Paid active-skill uses by this unit; all allied pets contribute to novelty. */
  skillsUsedThisRound?: { round: number; skillIds: SkillId[] };
  cooldowns?: Record<string, number>;
  /** 技能 ID → 同一目标下次可受术的回合，所有施法者共享。 */
  targetCooldowns?: Record<string, number>;
  resources: UnitResource[];
  /** 本场/本回合「只触发一次」的键。 */
  marks: string[];
  effectInstances: readonly EffectInstance[];
  periodicHealGroups?: { kind: string; appliedRound: number; recipients: UnitId[] }[];
  flags: UnitFlags;
  /** A reflected fatal hit completes only after this unit's current action. */
  pendingRetaliationFatal?: { sourceId: UnitId; skillId?: SkillId };
  command?: Command;
  barrierSequence?: number;
  lockedSkillPayment?: { skillId: SkillId; payment: SkillPayment };
  lastCommand?: Command;
  lastTargetId?: UnitId;
};

/** One action-owned record from reaching zero HP through defeat and direct-hit credit. */
export type ActionDefeat = { targetId: UnitId; outcome: 'zero' | 'defeated' | 'directPhysical' };
export type ActionImpact = { amount: number; spellHits: number };

/** 可序列化战局。rngState 必须一起存，否则录像对不上。 */
export type BattleState = {
  round: number;
  phase: BattlePhase;
  units: Unit[];
  result?: BattleResult;
  rngState: number;
  versions: CombatV6VersionStamp;
};

export type SkillDomain = 'skill' | 'art' | 'other';

export type CombatV6SkillCommandOption = {
  domain: SkillDomain;
  cooldownRemaining?: number;
  /** 仅列出因受术间隔受限的目标及剩余回合。 */
  targetCooldownRemaining?: Record<UnitId, number>;
  skillId: SkillId;
  resolvedSkillId?: SkillId;
  name: string;
  costs: {
    mp: number;
    hp: number;
    hpRange?: readonly [number, number];
    barrier?: { id: string; name: string };
    mpRange?: readonly [number, number];
    resources: Array<{ resourceId: string; amount: number }>;
  };
  canPreselect: boolean;
  preselectionReasons: string[];
  canExecuteNow: boolean;
  executionReasons: string[];
  selectableTargetIds: UnitId[];
  targetNotes?: Record<UnitId, string>;
  targetMode: TargetMode;
  targetCount: number;
};

export type CommandQueryMode = 'current' | 'preselect';

export type CombatV6CommandOptions = {
  unitId: UnitId;
  canSubmit: boolean;
  reasons: string[];
  attackTargetIds: UnitId[];
  protectTargetIds: UnitId[];
  restRounds?: number;
  canDefend: boolean;
  canFlee: boolean;
  summonablePets?: Array<{
    id: string;
    name: string;
    hp: number;
    maxHp: number;
    mp: number;
    maxMp: number;
  }>;
  canRecall?: boolean;
  skills: CombatV6SkillCommandOption[];
};

export type LineupUnit = {
  id?: UnitId;
  name: string;
  side: Side;
  kind: UnitKind;
  slot?: number;
  level?: number;
  ownerId?: UnitId;
  benched?: boolean;
  attrs: Partial<Attrs> & {
    hp: number;
    speed: number;
    physicalAtk: number;
    physicalDef: number;
  };
  skills?: SkillId[];
  passives?: SkillId[];
  skillLevels?: Record<SkillId, number>;
  /** 入场时的技能补丁，按 id 覆盖底表。 */
  skillOverrides?: SkillDef[];
  tags?: string[];
  combatFacts?: Record<string, number>;
  resources?: CombatResourceState[];
};

export type SkillTargeting = {
  maxHpRatio?: number;
  excludeBarrier?: boolean;
  fillPriority?: 'speed' | 'recoverableHp' | 'playerThenRecoverableHp';
  /** Fill available slots on targets that lack this status before refreshing it. */
  fillWithoutStatusKind?: string;
  excludeFillStatusKinds?: string[];
  /** Prefer the higher evaluated score when filling or taking the first eligible targets. */
  rankBy?: Expr;
  order?: 'lineup';
  extraWhenAffordable?: boolean;
  /** Maximum manually selected targets; fill chooses the remainder. */
  maxSelected?: number;
  /** After retargeting, reject an ineligible primary before filling any remaining seats. */
  requireSelectedPrimary?: boolean;
  excludeSelf?: boolean;
  excludeStatusKinds?: string[];
  excludeOwnedStatusKinds?: string[];
  excludeSealed?: boolean;
  requireSealAppliedThisRound?: true;
  side: TargetSide;
  requireKind?: UnitKind;
  requireKinds?: UnitKind[];
  /** Only the acting player's currently deployed pet. */
  requireOwnedPet?: boolean;
  /** explicit=只用指令目标；fill=指令目标优先再补满；all/random/lowestHp/lowestDef 由引擎选 */
  mode?: TargetMode;
  /** Prefer selectable allies with recoverable missing HP; retain the ordinary pool when none exist. */
  preferInjured?: boolean;
  /** Break lowest-HP ratio ties by recoverable missing HP before slot. */
  preferGreaterHpDeficit?: boolean;
  /** Keep selected targets, then choose the remaining fill targets randomly. */
  randomFill?: boolean;
  count?: Expr;
  /** 满足资源门槛时替换作用人数；后定义的已满足规则优先。 */
  countByResource?: Array<{ resourceId: string; min: number; count: Expr }>;
  /** 选满 count 之后，按概率再补 extraCount（雷动秒五） */
  extraChance?: Expr;
  extraTargetRolls?: Expr[];
  extraCount?: Expr;
  /** 倒地人物只能被复活类选中 */
  includeDowned?: boolean;
  onlyDowned?: boolean;
  requireRevivable?: boolean;
  recoveryTarget?: 'healable' | 'injured' | 'reviveNow' | 'injuredOrReviveNow';
  includeDead?: boolean;
  requireStatusIds?: StatusId[];
  requireStatusKinds?: string[];
};

/** 钩子/效果的通用过滤。引擎只做匹配，不要在这里写门派名。 */
export type EffectWhen = {
  currentActionSource?: boolean;
  targetKind?: UnitKind;
  invokedSkill?: boolean;
  limitKey?: string;
  statusImproved?: boolean;
  resolvedStatusIds?: StatusId[];
  resolvedStatusKinds?: string[];
  resolvedStatusWasSeal?: boolean;
  statusResults?: StatusApplyResult[];
  statusHit?: StatusHit;
  targetHasNegativeSpellResistance?: boolean;
  /** 不响应器诀调用的子技能；普通法连仍属于当前行动。 */
  rootActionOnly?: boolean;
  sameAttackTarget?: boolean;
  previousAttackKind?: DamageKind;
  repeatedIncomingSkill?: boolean;
  /** true excludes a spell repeat; false applies only during a spell repeat. */
  excludeSpellRepeat?: boolean;
  expression?: Expr;
  targetDowned?: boolean;
  targetDead?: boolean;
  excludeFoeKinds?: UnitKind[];
  targetOwnedStatus?: { kind: string; appliedThisRound?: boolean };
  removedStatusKind?: string;
  removedStatusIds?: StatusId[];
  removedStatusCategory?: StatusCategory;
  removedStatusDispellable?: boolean;
  removedStatusWasSeal?: boolean;
  /** 任一指定控制旗标符合即可。 */
  removedStatusFlags?: StatusFlag[];
  excludedRemovedStatusFlags?: StatusFlag[];
  statusRemovedByAlly?: boolean;
  dotStatusIds?: StatusId[];
  statusRemoveReason?: string;
  excludedStatusRemoveReasons?: string[];
  originalResourceCostMax?: number;
  oncePerActionTarget?: boolean;
  pvp?: boolean;
  teamUniqueTag?: string;
  targetEnemy?: boolean;
  /** 目标是其他友方，不含自己。 */
  targetOtherAlly?: boolean;
  targetHasStandingPet?: boolean;
  sourceHasStandingPet?: boolean;
  sourceKind?: UnitKind;
  /** A target status applied by the attacking pet's owner. */
  targetStatusFromSourceOwnerKinds?: string[];
  petEntryKind?: 'initial' | 'switch';
  actionSucceeded?: boolean;
  actionHealedTarget?: boolean;
  actionKilledTarget?: boolean;
  actionDirectPhysicalKill?: boolean;
  actionPhysicalHit?: boolean;
  afterIdleRound?: boolean;
  singleTargetPhysicalSkill?: boolean;
  sourceBarrierId?: string;
  /** 包括被致命恢复救回的目标。 */
  actionReducedTargetToZero?: boolean;
  sourceInitialHpRatioMin?: number;
  /** 行动开始、支付气血代价前的比例须严格低于该值。 */
  sourceInitialHpRatioBelow?: number;
  excludeSkillTags?: SkillTag[];
  excludePercentageDamage?: boolean;
  sourceMpRatioBelow?: number;
  sourceMpRatioAbove?: number;
  sourceHasBarrier?: boolean;
  targetHasBarrier?: boolean;
  sourceStatusCategories?: StatusCategory[];
  sourceStatusDispelClasses?: string[];
  sourceSealed?: boolean;
  /** Restrict the source-status class predicate to statuses applied by an enemy. */
  sourceStatusEnemyApplied?: boolean;
  sourceRemovableControl?: boolean;
  skillIds?: SkillId[];
  excludeSkillIds?: SkillId[];
  skillTags?: SkillTag[];
  requireStatusIds?: StatusId[];
  requireStatusKinds?: string[];
  requireAbsentStatusKinds?: string[];
  targetWithoutDelayedRevival?: boolean;
  targetSkillIds?: SkillId[];
  targetAbsentSkillIds?: SkillId[];
  targetAbsentStatusKinds?: string[];
  targetStatusCategories?: StatusCategory[];
  targetStatusDispelClasses?: string[];
  targetStatusEnemyApplied?: boolean;
  targetStatusStack?: {
    statusId?: StatusId;
    kind?: string;
    min?: number;
    max?: number;
  };
  initialTargetAbsentStatusKinds?: string[];
  sourceHpRatioBelow?: number;
  sourceHpRatioAbove?: number;
  targetHpRatioBelow?: number;
  targetHpRatioAbove?: number;
  /** primary=只对这次出手的首目标 */
  targetSlot?: 'primary' | 'secondary' | 'all' | 'normal';
  foeKind?: UnitKind;
  foeTags?: string[];
  sourceTags?: string[];
  oncePerBattle?: boolean;
  oncePerRound?: boolean;
  oncePerRoundTarget?: boolean;
  requireKind?: DamageKind;
  damageKinds?: DamageKind[];
  sourceResource?: { id: string; min?: number; max?: number };
  sourceQueueHasSpace?: string;
  /** 召唤者身上须带有其中一种状态。 */
  sourceDefending?: boolean;
  damageOrigins?: DamageOrigin[];
  retaliationDamage?: boolean;
  sourceStanding?: boolean;
  targetStanding?: boolean;
};

type StrikeEffectCore = {
  type: typeof EffectType.Strike;
  origin?: DamageOrigin;
  /** Commit a started attack group even if retaliation downs its source. */
  completeAfterSourceDown?: boolean;
  hits?: Expr;
  resultFactors?: number[];
  resultFactor?: Expr;
  /** 与原打击一起接受对应减免，区别于 modifyStrike.finalAdd。 */
  resultAddBeforeMitigation?: Expr;
  cannotKill?: boolean;
  beforeAttack?: SkillEffect[];
  afterStrike?: SkillEffect[];
  afterHits?: SkillEffect[];
  afterAttack?: SkillEffect[];
  /** Settles the group even when every strike was intercepted or skipped. */
  afterAttempt?: SkillEffect[];
} & (
  | {
      kind: 'physical';
      coeff?: Expr | number[];
      power?: Expr;
      attackFactors?: number[];
      /** Flat physical attack added after the attack multiplier, before defense. */
      attackAdd?: Expr;
      targetResultFactors?: number[];
      critMultiplier?: number;
      /** Adds to the default multiplier and applies the critical hit in the damage-result stage. */
      lateCritMultiplierAdd?: Expr;
      /** 按物理打击的基础数值恢复目标气血，不产生伤害响应。 */
      healInstead?: boolean;
      defenseIgnore?: Expr;
      /** Subtract only the explicitly supplied defense contribution before percentage ignore. */
      defenseSubtract?: Expr;
      /** Override the ordinary physical defending multiplier. */
      defendFactor?: number;
      mpDamageRatio?: number;
    }
  | {
      kind: 'spell';
      coeff?: Expr | number[];
      power?: Expr;
      /** Count for damage formulas that already account for the chosen seats. */
      formulaTargets?: Expr;
      primaryInGroup?: boolean;
      strikeOverrides?: SpellStrikeOverrides[];
      beforeImpact?: SpellImpactStatusEffects;
      resultPercent?: Expr;
      magicAttackAdd?: Expr;
      postSplashPower?: Expr;
      /** Evaluated from the previous strike immediately before allowing another segment. */
      continueAfterStrike?: Expr;
      critChanceAdd?: Expr;
      defenseIgnore?: Expr;
    }
  | {
      kind: 'fixed';
      power: Expr;
      spellCultivationCap?: never;
      percentageDamage?: boolean;
      targetHpFraction?: never;
    }
  | {
      kind: 'fixed';
      power: Expr;
      origin?: 'action-direct';
      /** Add the flat spell cultivation difference before applying this limit. */
      spellCultivationCap: Expr;
      percentageDamage?: never;
      targetHpFraction?: never;
    }
  | {
      kind: 'fixed';
      spellCultivationCap?: never;
      power?: never;
      percentageDamage?: never;
      /** Percentage damage with an optional cap. Zero damage produces no strike. */
      targetHpFraction: { basis: 'current' | 'max'; ratio: number; cap?: Expr };
    }
);

type EffectCore =
  | { type: typeof EffectType.InvokeSkill; skillId: SkillId; waiveMpCost?: true;
      initialActionFacts?: Readonly<Record<string, Expr>> }
  | { type: typeof EffectType.InvokeAttackSkills }
  | {
      type: typeof EffectType.Repeat;
      min: number;
      max: number;
      effects: SkillEffect[];
    }
  | {
      type: typeof EffectType.SampleCount;
      trials: Expr;
      chance: Expr;
      snapshots?: Record<string, Expr>;
      effects: SkillEffect[];
    }
  | { type: typeof EffectType.SampleEffects; perTarget?: boolean; choices: SkillEffect[][] }
  | { type: typeof EffectType.ModifyFact; key: string; affectTarget?: boolean; scope?: 'action' | 'targetFromSource';
      valueType?: MemoryValueType; lifetime?: MemoryLifetime } & (
      | { mode?: 'set'; value: Expr }
      | { mode: 'clear'; value?: never }
    )
  | { type: typeof EffectType.BorrowPassives; poolSkillId: SkillId; mode: 'each' | 'one'; branchId: string;
      chance: Expr; guaranteeOne?: boolean; donor?: 'groupFirst' }
  | { type: typeof EffectType.ReleaseBorrowedPassives; poolSkillId: SkillId; mode?: 'randomOne' }
  | { type: typeof EffectType.ModifyAttribute; attr: Exclude<AttrName, 'hp' | 'mp' | 'maxHp' | 'maxMp'>; amount: Expr }
  | { type: typeof EffectType.ModifyStatusStacks; statusId: StatusId; stacks: Expr; removeReason?: StatusRemoveReason }
  | {
      type: typeof EffectType.ModifyStatusDuration;
      maxRemaining?: number;
      self?: boolean;
      kinds?: string[];
      categories?: StatusCategory[];
      maxCount?: number;
      random?: boolean;
      amount: Expr;
      ownedOnly?: boolean;
    }
  | { type: typeof EffectType.AdvanceStatusTick; kind: string; ownedOnly?: boolean; afterAdvanced?: SkillEffect[] }
  | {
      type: typeof EffectType.RandomBranch;
      branchId: string;
      omitTarget?: boolean;
      chance: Expr;
      successEffects: SkillEffect[];
      failureEffects: SkillEffect[];
    }
  | StrikeEffectCore
  | {
      type: typeof EffectType.Heal;
      origin?: DamageOrigin;
      power: Expr;
      self?: boolean;
      fixedBase?: boolean;
      recordActionTargets?: boolean;
      basePower?: Expr;
      afterHealed?: SkillEffect[];
      afterHealing?: { when?: EffectWhen; effects: SkillEffect[] };
    }
  | {
      type: typeof EffectType.RestoreHp;
      power: Expr;
      self?: boolean;
      maxGainPerAction?: Expr;
      /** Effective HP restored to each target by this source and skill in one round. */
      maxGainPerRound?: Expr;
      /** Increment this owner's combat fact once only if the effect restores HP. */
      gainCounter?: string;
    }
  | { type: typeof EffectType.RestoreMp; power: Expr; self?: boolean }
  | {
      type: typeof EffectType.Revive;
      hp?: Expr;
      hpRatio?: Expr;
      natural?: boolean;
      chance?: { branchId: string; rate: Expr; omitTarget?: boolean };
      respectHealTaken?: boolean;
      afterRevived?: SkillEffect[];
      standingHeal?: Expr;
      afterRecovery?: SkillEffect[];
    }
  | {
      type: typeof EffectType.ApplyStatus;
      statusId: StatusId;
      duration: Expr;
      stacks?: Expr;
      stackLimit?: Expr;
      self?: boolean;
      storeTarget?: boolean;
      allowDowned?: boolean;
      /** 封印类走 sealHitChance，否则必中 */
      hit?: StatusHit;
      /** Base seal percentage for this application, before the ordinary modifiers. */
      sealBase?: Expr;
      sealBaseAdd?: Expr;
      skipIfImmune?: boolean;
      /** Multiplies the ordinary resolved seal chance; immunity still applies. */
      chanceFactor?: Expr;
      /** An already-resolved hit supplies delivery, but status immunity still applies. */
      delivery?: 'attached';
      refreshEqualPriority?: boolean;
      afterApplied?: SkillEffect[];
      afterResolved?: SkillEffect[];
      /** Reuse the hit and modifier context of another skill without starting an action. */
      statusSkill?: Pick<SkillDef, 'id' | 'name' | 'tags' | 'sealBase' | 'sealChanceCeil'>;
      sealLevelFallback?: Expr;
      forceSeal?: Expr;
      checkImmunityBeforeRoll?: boolean;
      origin?: DamageOrigin;
      appliedSnapshot?: {
        attrMods?: Partial<Record<Exclude<keyof Attrs, 'maxHp'>, Expr>>;
        modifiers?: CombatModifier[];
        includePhysicalDefenseModifiers?: boolean;
        when?: EffectWhen;
      };
      /** Value recorded on the status and supplied to its snapshot expressions. */
      applicationLevel?: Expr;
      durationBonus?: { branchId: string; chance: Expr; amount: Expr };
    }
  | { type: typeof EffectType.EmitMechanic; mechanicId: string; name: string; nameValues?: Record<string, Expr>; omitTarget?: boolean }
  | { type: typeof EffectType.DamageMp; power?: Expr; allowDowned?: boolean }
  | { type: typeof EffectType.SplashDamage; power: Expr; kind: DamageKind; beforeDamage?: SkillEffect[] }
  | { type: typeof EffectType.Wound; power?: Expr }
  | { type: typeof EffectType.RemoveWound; power: Expr }
  | {
      type: typeof EffectType.ApplyBarrier;
      fixedBase?: boolean;
      includeBarrierPower?: boolean;
      self?: boolean;
      refreshIfNotWeaker?: boolean;
      damageKinds?: BarrierState['damageKinds'];
      /** Follow-up after a positive amount passes the refresh policy, including mitigated creation. */
      afterAccepted?: SkillEffect[];
      linkedStatusId?: StatusId;
      linkToAppliedStatus?: boolean;
      absorbsHealing?: boolean;
      reserveHp?: boolean;
      untilBattleEnd?: boolean;
      expireSameRound?: boolean;
      breakStatus?: { id: string; duration: number };
      stack?: boolean;
      maxPower?: Expr;
      decayPerRound?: number;
      id: string;
      kind: string;
      name: string;
      power: Expr;
      duration: Expr;
    }
  | { type: typeof EffectType.ModifyStrike; factor?: Expr; add?: Expr; finalAdd?: Expr }
  | {
      type: typeof EffectType.WithTargets;
      select?: SkillTargeting | 'primary' | 'groupPrimary' | 'directPhysicalDefeats';
      perTarget?: boolean;
      excludeInherited?: boolean;
      excludeHitTargets?: boolean;
      additional?: SkillTargeting;
      fallback?: 'self';
      snapshots?: Record<string, Expr>;
      memberSnapshots?: Record<string, Expr>;
      /** Runs on the inherited targets after freezing the selected group. */
      beforeEffects?: SkillEffect[];
      effects: SkillEffect[];
    }
  | { type: typeof EffectType.ChooseEffects; choices: { when?: EffectWhen; effects: SkillEffect[] }[] }
  | { type: typeof EffectType.DamageBarrier; power: Expr; damageKind: DamageKind }
  | { type: typeof EffectType.ExtendBarrier; kind: string; amount: Expr; ownedOnly?: boolean; appliedRoundsAgo?: number; allUnits?: boolean }
  | { type: typeof EffectType.ModifyDefenseIgnore; factor?: Expr; add?: Expr }
  | { type: typeof EffectType.ModifyHeal; factor?: Expr; add?: Expr }
  | { type: typeof EffectType.ModifyBarrier; factor?: Expr; add?: Expr }
  | { type: typeof EffectType.ModifyWound; factor?: Expr; add?: Expr }
  | { type: typeof EffectType.SetCrit }
  | {
      type: typeof EffectType.ModifyResource;
      resourceId: string;
      amount: Expr;
      mode?: 'add' | 'set';
      affectTarget?: boolean;
    }
  | { type: typeof EffectType.ModifyChance; add?: Expr; factor?: Expr }
  | {
      type: typeof EffectType.ModifyResourceQueue;
      queueId: string;
      chance?: { branchId: string; rate: Expr };
    } & (
      | { operation: 'resize' | 'dropOldest' }
      | { operation: 'append'; resourceId: string; overflow?: 'ejectOldest' }
      | { operation: 'consumeColor'; resourceId: string }
    )
  | { type: typeof EffectType.ModifyCooldown; skillId: string; amount: Expr; timing?: 'afterCommand' }
  | { type: typeof EffectType.SpendHp; power: Expr }
  | StatusChangeEffect
  | { type: typeof EffectType.DepleteHp }
  | { type: typeof EffectType.LoseHp; power: Expr }
  | { type: typeof EffectType.SurviveFatal };

export type StatusFilter = {
  statusIds?: readonly StatusId[];
  kinds?: readonly string[];
  categories?: readonly StatusCategory[];
  dispelClasses?: readonly string[];
  excludeClasses?: readonly string[];
  excludePrefixes?: readonly string[];
  includeStatusFlags?: readonly StatusFlag[];
  excludeStatusFlags?: readonly StatusFlag[];
  dispellable?: true;
  schoolOnly?: true;
  source?: 'caster' | 'enemy';
  temporary?: true;
  unlinked?: true;
  sealScope?: SealScope;
  seal?: 'ordinary' | 'transferable';
  anyOf?: readonly StatusFilter[];
};

export type StatusRule = {
  match?: StatusFilter;
  order?: 'oldest' | 'age' | 'newest' | 'longest' | 'category' | 'cleanse' | 'defense';
  deprioritizeStatusIds?: readonly StatusId[];
  categoryPriority?: readonly StatusCategory[];
  random?: true;
};

export type StatusSelection = StatusRule & {
  maxCount?: Expr;
  targetCondition?: Expr;
  choices?: { targetCondition?: Expr; take: StatusRule[]; afterChanged?: SkillEffect[] }[];
};

type StatusMutationSpec =
  | { operation: 'remove'; reason?: 'consumed'; matchReplacement?: true; attributeToCaster?: false;
      immunityRounds?: number; chance?: Expr; chanceByClass?: Record<string, Expr>;
      chanceBranch?: ({ branchId: string } | { branchIdPrefix: string }) & { omitTarget?: boolean } }
  | { operation: 'transfer' }
  | { operation: 'copy'; durationAdd?: Expr };

export type StatusChange = { selection: StatusSelection; change?: StatusMutationSpec };

export type StatusChangeEffect = StatusChange & {
  type: typeof EffectType.ChangeStatuses;
  guard?: 'effect' | 'group' | 'target';
  fallbackSelf?: true;
  requireCandidates?: boolean;
  selfCleanseWhen?: Expr;
  afterChanged?: SkillEffect[];
  afterStatusGroup?: SkillEffect[];
};

export type SkillEffect = EffectCore & {
  roundFactKey?: string;
  when?: EffectWhen;
  targeting?: SkillTargeting;
  /** Extend the incoming selection with legal pool targets, preserving its existing seats. */
  expandTargets?: { count: Expr; recordActionTargets?: boolean };
};
export type StrikeEffect = Extract<SkillEffect, { type: typeof EffectType.Strike }>;
export type RandomBranchEffect = Extract<
  SkillEffect,
  { type: typeof EffectType.RandomBranch }
>;

export type ResourceGainReaction = {
  resourceId: string;
  when?: EffectWhen;
  effects: Extract<SkillEffect, { type: 'applyStatus' | 'restoreHp' | 'emitMechanic' }>[];
} & (
  | { on: 'reachedMax' }
  | { on: 'overflow'; maxUnitsPerRound?: number }
);

export type ResourceQueueDef = {
  id: string;
  resourceIds: string[];
  capacity: Expr;
  onEject?: Array<{
    resourceId: string;
    target: 'firstUnselected' | 'primary';
    effects: (Extract<StrikeEffect, { kind: 'spell' }> | Extract<SkillEffect, { type: 'emitMechanic' }>)[];
  }>;
};

export type SkillHook = {
  /** Lower orders settle first, with registrations kept in order for ties. */
  order?: number;
  timing?: 'afterCommand';
  /** This hook initiates an additional attack or skill. Passive reactions need no command. */
  followUpCommand?: 'attack' | 'skill' | 'invokedSkill';
  /** Reuse the triggering skill's level, identity and seal parameters. */
  effectSkill?: 'eventSkill' | { skillId: SkillId };
  /** Let effects settle in the current action, including its ordinary guards and responses. */
  useCurrentAction?: boolean | 'unrestricted';
  /** Lifecycle checks still run for unavailable owners and cancelled action windows. */
  synchronizeState?: boolean;
  requireSelectableTarget?: boolean;
  /** Keep trigger budgets on the owner, but apply effects as the triggering actor. */
  effectSource?: 'eventSource';
  on: HookName;
  divineRevival?: boolean;
  sourceIsEnemy?: boolean;
  /** Damage returned to an attacker; may be suppressed by its innate capability. */
  retaliation?: boolean;
  /** First-hit guard, bypassed by an attacker with ignoreParry. */
  parry?: boolean;
  chance?: Expr;
  when?: EffectWhen;
  targetIsSelf?: boolean;
  sourceIsSelf?: boolean;
  sourceIsOwnedPet?: boolean;
  targetIsOwnedPet?: boolean;
  requireKind?: DamageKind;
  /** hookSource=反击/反震打回来；hookTarget=连击再打原目标；others=其他敌人 */
  aim?: HookAim;
  /** Explicit hook target selection; takes precedence over aim. */
  targeting?: SkillTargeting;
  aimCount?: Expr;
  aimMode?: TargetMode;
  /** 概率钩子默认成功后消耗次数；onAttempt 用于每场只判定一次。 */
  limitConsumption?: 'onSuccess' | 'onAttempt';
  effects: SkillEffect[];
};

/** 师门技能项 N²·quad + N·linear + intercept。系数在内容表，算法在 rules。 */
export type SchoolTerm = {
  quad?: number;
  linear?: number;
  intercept?: number;
};

/** 群法分灵：1 - 人数×perTarget，不低于 floor。 */
export type SplashSpec = {
  perTarget: number;
  floor: number;
};

export type ResultModifier = {
  phase: 'strike' | 'strikeBase' | 'heal';
  holder: 'source' | 'target' | 'sourceOwner';
  order?: number;
  /** For a status modifier, the unit that applied the status must still have this passive. */
  applierPassive?: SkillId;
  when?: EffectWhen;
  holderWhen?: EffectWhen;
  actionRoll?: RoundChance;
  factor: Expr;
};

export type RoundChance = {
  chance: Expr;
  branchId: string;
  roundFactKey: string;
};

/** 技能声明。主动效果在 effects，被动在 hooks；引擎不认技能 id。 */
/** 连续修正由拥有该技能的单位提供；不在核心识别内容 ID。 */
export type CombatModifier = {
  spellRepeatChanceAdd?: Expr;
  /** Multiplies the damage-to-barrier conversion before computing HP remainder. */
  barrierDamageBonus?: Expr;
  /** Drains remaining barriers after ordinary absorption, without changing HP damage. */
  barrierDrainBonus?: Expr;
  /** Applied once before barriers, including periodic and derived damage. */
  allDamageTakenBonus?: Expr;
  hitAdd?: Expr;
  when?: EffectWhen;
  /** 同组队伍光环只取一次；来源倒地时失效。 */
  teamAura?: string;
  /** Applies only to this owner's standing pet while the owner is standing. */
  ownedPetAura?: boolean;
  sealChanceFactor?: Expr;
  sealHitAdd?: Expr;
  sealChanceCeilAdd?: Expr;
  /** Adjustment supplied by the seal target, after the caster's ceiling bonus. */
  sealChanceCeilTakenAdd?: Expr;
  sealAlwaysHit?: boolean;
  bypassNegativeSpellResistance?: boolean;
  sealChanceAdd?: Expr;
  statusDurationAdd?: { statusId: string; amount: Expr };
  ignoreSealStatusKinds?: string[];
  bypassImmunity?: { statusKinds: string[]; passiveIds: string[] };
  damageTakenAdd?: Expr;
  damageTakenBonus?: Expr;
  physicalFuryChanceAdd?: Expr;
  sealResistanceAdd?: Expr;
  damageBonus?: Expr;
  damageAdd?: Expr;
  /** Only the lowest applicable factor multiplies base damage before damage hooks. */
  damagePenaltyFactor?: number;
  /** Multiplies the complete strike result, including flat result additions. */
  damageResultFactor?: Expr;
  physicalAttackAdd?: Expr;
  physicalDefenseAdd?: Expr;
  magicDefenseAdd?: Expr;
  magicAttackAdd?: Expr;
  hitResourceFactor?: number;
  critChanceAdd?: Expr;
  critMultiplierAdd?: Expr;
  defenseIgnoreAdd?: Expr;
  protectedDamageBonus?: Expr;
  ignoreProtection?: boolean;
  /** Keep an attacker at 1 HP until its action ends after lethal fixed retaliation. */
  deferFatalRetaliation?: boolean;
  splash?: { factor: number; count: Expr };
  mirrorToTargetPet?: boolean;
  restExemptionChance?: Expr;
  waiveHpCostAndRequirement?: boolean;
  hpRequirement?: { min: number };
  targetCountAdd?: Expr;
  physicalHitsAdd?: number;
  lowHpBarrierId?: string;
  physicalAttackFactors?: number[];
  secondaryResultFactorAdd?: number;
  physicalGuardChanceAdd?: number;
  physicalGuardCounterAdd?: number;
  barrierPowerAdd?: Expr;
  resourceGain?: { resourceId: string; amount: Expr };
  divineRevivalChanceTakenAdd?: Expr;
  resetCooldownOnKill?: boolean;
  ignoreReviveBlock?: boolean;
};

export type SkillDef = {
  passiveBorrowing?: PassiveBorrowing;
  /** This action deals damage without entering attack history or invocation pools. */
  countsAsAttack?: false;
  resourceGainReactions?: ResourceGainReaction[];
  resourceQueues?: ResourceQueueDef[];
  /** Ordered effects after native strikes and spell repeats. */
  resolutionEffects?: SkillEffect[];
  requirement?: Expr;
  requirementReason?: string;
  modifiers?: CombatModifier[];
  cooldownRounds?: number;
  targetCooldownRounds?: number;
  initialCooldownRounds?: number;
  /** Use another learned action when the required form is absent. */
  fallbackWithoutStatus?: { skillId: SkillId; kind: StatusId };
  /** 折扣前资源标价，供跨系统效果读取。 */
  originalResourceCosts?: Array<{ resourceId: string; amount: Expr }>;
  /** Host freezes eligible targets/capacity; normal skill targeting and payment still apply. */
  capture?: {
    /** Set only for the standalone capture command. A skill with a capture effect stays a skill. */
    asCommand?: true;
    targetMpCosts: Record<UnitId, number>;
    capacity: number;
    chance: Expr;
  };
  id: SkillId;
  name: string;
  school?: string;
  costMp?: Expr;
  costHp?: Expr;
  requireFullHpCost?: boolean;
  /** At command acceptance, freeze this own barrier instance or the quoted HP amount. */
  barrierAlternativeCost?: string;
  /** 当前法力和战斗资源必须足以支付，才能预选。 */
  requireCurrentCosts?: boolean;
  randomHpCost?: { minPercent: number; maxPercent: number; basis: 'current' | 'max' };
  ignoreProtection?: boolean;
  failWithoutFallback?: boolean;
  /** Can act through the dispellable harmful states this skill removes. */
  selfCleanse?: boolean;
  excludeKillFollowUp?: boolean;
  costHpFrom?: CostHpFrom;
  requireHpRatio?: number;
  requireHpAboveRatio?: number;
  requireHpBelowRatio?: number;
  forbidRevivedRound?: boolean;
  description?: string;
  showActionName?: boolean;
  successCostHp?: Expr;
  successCostMp?: Expr;
  resourceRequirements?: Array<{ resourceId: string; min: number }>;
  resourceCosts?: Array<{ resourceId: string; amount: Expr }>;
  tags: SkillTag[];
  /** 特殊物理打击的公式覆盖，常规打击直接使用 kind。 */
  formula?: Exclude<FormulaFamily, DamageKind>;
  /** 二次师门项；没有则法术族只吃 power + 法伤法防差 */
  schoolTerm?: SchoolTerm;
  /** 群法分灵；没有则系数 1 */
  splash?: SplashSpec;
  /** 封印底（单位为 %，55 表示 55%）；缺省由 rules 的 sealChanceBase 决定 */
  sealBase?: number;
  sealChanceCeil?: number;
  targeting: SkillTargeting;
  /** 按 targeting 的最大候选人数预检法力；准备完成后截取实际人数并按 costMp 结算。
   * 准备阶段不得增加候选人数或法力标价；只用于先承受风险、再决定出手规模的技能。
   */
  preparation?: { effects: SkillEffect[]; targetCount: Expr };
  effects: SkillEffect[];
  /** 主效果没有产生 ActionFailed 时执行；合法 no-op 仍算成功。 */
  successEffects?: SkillEffect[];
  hooks?: SkillHook[];
  resultModifiers?: ResultModifier[];
  ownedPetProtection?: RoundChance;
  /** 同单位带了列出的技能则本被动不生效（高级连击 vs 连击） */
  conflicts?: SkillId[];
  /** 开战即生效的能力，不占状态栏（感知看破隐身、简易耗蓝） */
  innate?: {
    criticalExtraTakenFactor?: number;
    physicalBurst?: {
      chance: number;
      factor: number;
      derivedSkillIds?: string[];
    };
    negativeSpellResistance?: number;
    sealHitTakenFactor?: number;
    delayedRevivalRounds?: number;
    preventDelayedRevival?: boolean;
    rejectHpRecovery?: boolean;
    rejectBuffs?: boolean;
    damageToDelayedRevival?: number;
    damageFromDelayedRevival?: number;
    immuneStatusCategories?: StatusCategory[];
    immuneStatusKinds?: string[];
    buffDuration?: { factor: number; maxExtra: number };
    entryStatus?:
      | { statusId: string; minDuration: number; maxDuration: number }
      | { randomStatusIds: string[]; duration: number };
    revealStealth?: boolean;
    mpCostWaiverChance?: number;
    /** 施疗加成，在受疗倍率之前乘到治疗基数上。 */
    healDealtAdd?: number;
    mpCostFactor?: number;
    spellMpCostFactor?: number;
    suppressSpellRetaliation?: boolean;
    /** An active spell uses its own declaration before looking for a passive provider. */
    spellRepeat?: { chance: number; factor: number; guaranteeStatusId?: StatusId };
    spellFluctuation?: { min: number; max: number };
    suppressPhysicalRetaliation?: boolean;
    ignoreParry?: boolean;
  };
};

/** An effect list attached to a status at a defined settlement phase. */
export type StatusReaction = {
  skillId?: SkillId;
  oncePerRound?: boolean;
  consume?: boolean;
  when?: EffectWhen;
  effects: SkillEffect[];
};

/** 状态模板。字段是能力开关，不要为某个门派加专用字段。 */
export type StatusDef = {
  attrModsPerStack?: Partial<Record<Exclude<keyof Attrs, 'maxHp'>, Expr>>;
  resultModifiers?: ResultModifier[];
  consumeBeforeSkills?: SkillTag[];
  damageTakenSnapshot?: { physical?: Expr; spell?: Expr };
  uniqueTargetPerSource?: boolean;
  directStrikeFactor?: {
    factor: Expr;
    minTargets?: Expr;
    requireKind?: DamageKind;
    incoming?: boolean;
    ownApplicationOnly?: boolean;
    consumeAfterAction?: boolean;
  };
  afterOwnerDamaged?: {
    skillId: SkillId;
    oncePerRound?: boolean;
    when?: EffectWhen;
    effects: Extract<SkillEffect, { type: 'heal' }>[];
  };
  priorityTie?: 'replace';
  /** Use the status applier and application level after its owner actually falls. */
  onOwnerDowned?: { consume?: boolean; effects: Extract<SkillEffect, { type: 'revive' }>[] };
  /** Executes after the round-end event and before the final duration tick. */
  roundEndEffects?: { skillId: SkillId; effects: SkillEffect[] };
  /** Also consume these statuses on the same holder when this status is removed. */
  removeLinkedStatuses?: StatusId[];
  consumeOnSkippedAction?: boolean;
  physicalGuard?: { barrierId?: string; chance: number; slowerChance?: number };
  physicalKillFollowUp?: number;
  /** Adjust a newly created barrier on this holder. A refresh does not qualify. */
  reduceNewBarrier?: {
    percent: number;
    cap?: number;
    damageKinds?: DamageKind[];
    excludeHealingAbsorption?: boolean;
    consume?: boolean;
  };
  keepLongestDuration?: boolean;
  /** Ignore the first hostile root action against this unit each round. */
  interceptHostileAction?: boolean;
  /** Restrict an intercept to direct weapon/spell damage and seal attempts. */
  interceptDamageAndSealsOnly?: boolean;
  randomSkillTargets?: boolean;
  /** Command domain restricted by this status, independent of dispel and hit classification. */
  sealScope?: SealScope;
  /** Owner-side recovery and stealth costs, never an offensive seal. */
  selfRestriction?: 'rest' | 'spells' | 'skills' | 'defendOnly' | 'schoolSkills';
  protectsTarget?: boolean;
  snapshotModifiers?: boolean;
  modifiers?: CombatModifier[];
  school?: string;
  /** 对正常封印命中率作乘法修正，不改变基础命中率的上下限。 */
  sealHitTakenFactor?: number;
  /** 后续回合末由施法者支付；法力不足或施法者离场时移除此状态。 */
  upkeepMp?: { self: number; other: number };
  sourceBound?: boolean;
  transferToOwnerOnDefeat?: SkillId;
  /** Refresh the existing source's duration without reapplying its effects or snapshots. */
  refreshInPlace?: { emit?: boolean; updateLevel?: boolean; preserveAppliedRound?: boolean };
  maxDuration?: number;
  /** 普通护盾之后，以1点MP抵消1点伤害；多项取最高比例。 */
  mpShieldRatio?: number;
  damageTakenFromSource?: number;
  immuneToSeal?: boolean;
  /** Consume this status when a hostile seal would otherwise be applied. */
  consumeToBlockSeal?: boolean;
  /** The one-use ward only intercepts dispellable school seals. */
  consumeToBlockOrdinarySealOnly?: boolean;
  physicalDefenseIgnore?: number;
  /** 仅自然到期触发；驱散、替换、倒地不触发。 */
  onExpire?: { statusId: StatusId; duration: number };
  id: StatusId;
  name: string;
  /** 玩家可见说明。不参与战斗结算。 */
  description?: string;
  kind: string;
  category?: StatusCategory;
  /** Distinguishes ordinary seals from other control statuses. */
  isSeal?: boolean;
  blocksRevive?: boolean;
  /** 默认倒地保留、死亡清除。仅声明需要改变该行为的例外。 */
  defeatPolicy?: DefeatPolicy;
  /** 收回时保留，板凳期间暂停持续时间。 */
  persistWhenBenched?: boolean;
  /** 隐身。沿用冻结战局的字段名，预选不受限，出手时判定看破。 */
  untargetable?: boolean;
  revealStealth?: boolean;
  actFirst?: boolean;
  breakOnDamage?: boolean;
  /** Strict single-hit HP-loss threshold; barriers and excess damage do not count. */
  breakOnDamageAbove?: number;
  commandPolicy?: CommandPolicy;
  speedMod?: Expr;
  attrMods?: Partial<Record<AttrName, Expr>>;
  damageTakenPhysical?: number;
  damageTakenSpell?: number;
  ticks?: StatusTick;
  /** Round-end healing uses the ordinary outgoing/incoming healing pipeline. */
  periodicHeal?: {
    power: Expr;
    immediateWhen?: Expr;
    redirectOnFullWhen?: Expr;
    preferGreaterHpDeficit?: boolean;
    origin?: DamageOrigin;
  };
  /** Consumed after physical/spell action damage, including barriers; fixed damage is excluded. */
  consumeAfterDamagingAction?: boolean;
  onTick?: {
    preserveScheduleOnRefresh?: boolean;
    type: TickKind;
    ratioOfMaxHp?: number;
    ratioOfMaxMp?: number;
    hpCap?: Expr;
    mpCap?: Expr;
    hpPower?: Expr;
    mpPower?: Expr;
    /** Freeze the selected expression at application. Skill level is always retained. */
    snapshot?: 'hp' | 'mp';
    affectsBarriers?: boolean;
    damageMechanic?: { mechanicId: string; name: string };
  };
  /** 施加当回合结束也扣持续（复活当回合护体） */
  expireSameRound?: boolean;
  /** 承伤分流：目标留下 keep，其余 toCaster 打到状态来源 */
  redirectTaken?: { keep: number; toCaster: number; activeHostileOnly?: boolean };
  /** 受到治疗系数，1=不修正。销武/降疗走这里。 */
  healTaken?: number;
  healTakenPerStack?: number;
  /** 打出治疗系数，1=不修正。圣手整体削弱走这里。 */
  healDealt?: number;
  /** >1 时同 kind 可叠层（降疗），满层再替换最早的一层。 */
  maxStacks?: number;
  /** false 时普通 Dispel 不可移除；倒地和自然到期不受影响。 */
  dispellable?: boolean;
  /** Explicit exception for transferring an otherwise undispellable control. */
  transferable?: boolean;
  dispelClass?: string;
  extendable?: boolean;
  /** Same-kind statuses retain the strongest priority; equal strength retains the longer duration. */
  priority?: Expr;
  untilBattleEnd?: boolean;
  damageDealtPhysical?: number;
  damageDealtSpell?: number;
};

export type ActionScope = {
  skillId: SkillId;
  sourceId: UnitId;
  primaryTargetId?: UnitId;
  targetIds: UnitId[];
};

export type StrikeFormulaInput = {
  spellCultivationCap?: number;
  percentageDamage?: boolean;
  origin?: DamageOrigin;
  family: FormulaFamily;
  kind: DamageKind;
  source: Unit;
  target: Unit;
  coeff: number;
  power: number;
  /** Flat power after target-count scaling, before cultivation. */
  postSplashPower?: number;
  fury: boolean;
  furyMultiplier?: number;
  skillLevel?: number;
  /** 实际作用人数，给群法分灵用 */
  targetCount?: number;
  schoolTerm?: SchoolTerm;
  splash?: SplashSpec;
  defenseIgnore?: number;
};

export type FormulaSet = {
  fluctuationMin: number;
  fluctuationMax: number;
  /** 物理波动；缺省可与 fluctuationMin 相同（测试关闭波动时一并钉死） */
  physicalFluctuationMin: number;
  physicalFluctuationMax: number;
  critMultiplier: number;
  furyAtkMultiplier: number;
  defendPhysicalFactor: number;
  /** 按已解析的公式族分发。 */
  baseDamage(input: StrikeFormulaInput): number;
  /** Used by ordinary attacks. */
  normalAttackHitChance(source: Unit, target: Unit): number;
  /** Final seal chance ceiling after skill and target multipliers; defaults to 1. */
  sealChanceCeil?: number;
  sealHitChance(
    source: Unit,
    target: Unit,
    skillLevel?: number,
    sealBase?: number,
    additiveChance?: number,
    ceiling?: number,
  ): number;
  fleeChance(unit: Unit, enemies: Unit[]): number;
};

export type DecideCommandInput = {
  unit: Unit;
  state: BattleState;
  enemies: Unit[];
  allies: Unit[];
};

export type CommandPolicyView = {
  state: Readonly<BattleState>;
  source: Readonly<Unit>;
  skills: ReadonlyMap<SkillId, SkillDef>;
  statusDefs: ReadonlyMap<StatusId, StatusDef>;
  options: CombatV6CommandOptions;
  pendingActionIds: ReadonlySet<UnitId>;
  turnOrderIds: readonly UnitId[];
  statusChangeCounts: ReadonlyMap<SkillId, ReadonlyMap<UnitId, number>>;
};

/** 规则插件。公式、死亡分型、默认指令都在这里，引擎保持规则无关。 */
export type Ruleset = {
  /** Re-evaluate a server-selected automatic policy in the actor’s action window. */
  reselectCommand?(view: CommandPolicyView, policy: string): Command | undefined;
  /** Final HP recovery multiplier; covers healing, exact recovery and revival. Defaults to 1. */
  hpRecoveryMultiplier?(state: BattleState): number;
  protectionTargetRatio?: number;
  name: string;
  /** Intent can be submitted before a player is revived or regains resources. */
  deferredPlayerCommands?: boolean;
  /** 指定单位逃跑成功时，同侧全员随其离场。 */
  fleeLeaderId?: UnitId;
  maxRounds: number;
  formulas: FormulaSet;
  hpZeroOutcome(unit: Unit): HpZeroOutcome;
  decideCommand(input: DecideCommandInput): Command;
};

export type BattleEvent =
  | {
      type: typeof EventType.BattleStart;
      seed: number;
      unitIds: UnitId[];
      versions: CombatV6VersionStamp;
    }
  | { type: typeof EventType.RoundStart; round: number }
  | { type: typeof EventType.CommandAccepted; unitId: UnitId; command: Command }
  | {
      type: typeof EventType.CommandDefaulted;
      unitId: UnitId;
      command: Command;
    }
  | { type: typeof EventType.TurnOrder; unitIds: UnitId[] }
  | { type: typeof EventType.ActionSkip; unitId: UnitId; reason: string }
  | { type: typeof EventType.ActionStart; unitId: UnitId; command: Command; skillName?: string }
  | {
      type: typeof EventType.Retarget;
      unitId: UnitId;
      from: UnitId;
      to: UnitId;
    }
  | {
      type: typeof EventType.Miss;
      sourceId: UnitId;
      targetId: UnitId;
      kind: DamageKind | typeof StatusHit.Seal;
    }
  | {
      type: typeof EventType.Hit;
      sourceId: UnitId;
      targetId: UnitId;
      kind: DamageKind;
      crit: boolean;
      fury: boolean;
    }
  | {
      type: typeof EventType.ProtectTrigger;
      protectorId: UnitId;
      originalTargetId: UnitId;
    }
  | {
      type: typeof EventType.Damage;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      hpAfter: number;
      kind: DamageKind;
    }
  | {
      type: typeof EventType.Heal;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      hpAfter: number;
    }
  | {
      type: typeof EventType.MpCost;
      unitId: UnitId;
      amount: number;
      mpAfter: number;
      absorbedDamage?: number;
      statusId?: StatusId;
    }
  | {
      type: typeof EventType.HpCost;
      unitId: UnitId;
      amount: number;
      hpAfter: number;
    }
  | {
      type: typeof EventType.MpDamage;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      mpAfter: number;
    }
  | {
      type: typeof EventType.Wound;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      maxHpAfter: number;
    }
  | {
      type: typeof EventType.WoundChanged;
      sourceId: UnitId;
      targetId: UnitId;
      before: number;
      after: number;
      hpAfter: number;
      recoverableHpAfter: number;
    }
  | {
      type: typeof EventType.BarrierChanged;
      sourceId: UnitId;
      unitId: UnitId;
      barrierId: string;
      before: number;
      after: number;
      reason:
        'applied' | 'refreshed' | 'absorbed' | 'expired' | 'downed' | 'decayed' | 'consumed' | 'dispelled';
    }
  | {
      type: typeof EventType.StatusApplied;
      stacks?: number;
      unitId: UnitId;
      statusId: StatusId;
      duration: number;
      untilBattleEnd?: true;
      sourceId?: UnitId;
    }
  | {
      type: typeof EventType.StatusRemoved;
      unitId: UnitId;
      statusId: StatusId;
      reason: string;
      sourceId?: UnitId;
    }
  | {
      type: typeof EventType.MechanicTriggered;
      mechanicId: string;
      name: string;
      sourceId: UnitId;
      targetId?: UnitId;
    }
  | {
      type: typeof EventType.ChanceResolved;
      branchId: string;
      sourceId: UnitId;
      targetId?: UnitId;
      chance: number;
      success: boolean;
    }
  | { type: typeof EventType.UnitDowned; unitId: UnitId }
  | { type: typeof EventType.UnitDead; unitId: UnitId }
  | { type: typeof EventType.UnitRevived; unitId: UnitId; hp: number }
  | { type: typeof EventType.UnitEscaped; unitId: UnitId }
  | { type: typeof EventType.PetSummoned; unitId: UnitId; petId: UnitId }
  | { type: typeof EventType.PetRecalled; unitId: UnitId; petId: UnitId }
  | {
      type: typeof EventType.UnitCaptured;
      unitId: UnitId;
      targetId: UnitId;
      generationSeed: number;
    }
  | {
      type: typeof EventType.MpRestore;
      unitId: UnitId;
      amount: number;
      mpAfter: number;
    }
  | {
      type: typeof EventType.ResourceChanged;
      sourceId: UnitId;
      unitId: UnitId;
      resourceId: string;
      before: number;
      after: number;
    }
  | { type: typeof EventType.ActionFailed; unitId: UnitId; reason: string }
  | { type: typeof EventType.RoundEnd; round: number }
  | {
      type: typeof EventType.BattleEnd;
      winner: BattleResult['winner'];
      reason: BattleResult['reason'];
    };

export type CreateBattleInput = {
  seed: number;
  versions: CombatV6VersionStamp;
  units: LineupUnit[];
  ruleset: Ruleset;
  skills?: SkillDef[];
  statusDefs?: StatusDef[];
};

export type ExprEnv = {
  strikeCrit?: boolean;
  targetSpellDamageTaken?: number;
  unprotectedDamage?: number;
  physicalStrikeAttempts?: number;
  actionDefeats?: readonly ActionDefeat[];
  actionFacts?: Readonly<Record<string, number | boolean>>;
  targetBeforeRefresh?: Readonly<Attrs>;
  attackOutcome?: AttackOutcome;
  strike?: StrikeFacts;
  initialSourceAttrs?: Readonly<Unit['attrs']>;
  initialSourceFacts?: Readonly<Record<string, number>>;
  targetGroupValues?: Readonly<Record<string, number>>;
  targetGroupMemberValues?: ReadonlyMap<UnitId, Readonly<Record<string, number>>>;
  targetGroupIds?: readonly UnitId[];
  sample?: { count: number; total: number; values?: Readonly<Record<string, number>> };
  resolvedHits?: number;
  firstStandingPlayerId?: UnitId;
  appliedStatusId?: StatusId;
  nativeSpell?: {
    impacts: Readonly<Record<UnitId, Readonly<ActionImpact>>>;
    defeatedIds?: readonly UnitId[];
    resourceBalances?: Readonly<Record<string, number>>;
  };
  targetPendingAction?: boolean;
  targetAlreadyActed?: boolean;
  paidMpCost?: number;
  paidBarrierId?: string;
  initialOwnedStatusKindsByTarget?: Readonly<Record<UnitId, readonly string[]>>;
  primaryTargetId?: UnitId;
  statusImproved?: boolean;
  statusResult?: StatusApplyResult;
  healingOutcome?: HealingOutcome;
  primaryTarget?: Unit;
  paidHpCost?: number;
  changedStatuses?: ChangedStatuses;
  resourceOverflow?: number;
  actionInitialSpeed?: number;
  removedStatusRounds?: number;
  removedStatusSkillLevel?: number;
  statusDuration?: number;
  statusChance?: number;
  statusDefs?: ReadonlyMap<string, StatusDef>;
  skills?: ReadonlyMap<string, SkillDef>;
  allyPetSkillUnused?: boolean;
  normalTargetIds?: string[];
  /** Frozen targets of the current action, independent of an attached effect's targets. */
  actionTargetIds?: readonly UnitId[];
  state?: Pick<BattleState, 'round' | 'units'> &
    Partial<Pick<BattleState, 'result'>>;
  skillLevel: number;
  targets: number;
  source: Unit;
  target?: Unit;
  damage?: number;
  /** 实际气血损失，已排除过量伤害。 */
  hpDamage?: number;
  hitResourceFactor?: number;
  /** 受疗倍率之前的治疗基数。 */
  healBase?: number;
  heal?: number;
  /** 本次出手技能的实际资源消耗，不含折扣前标价。 */
  resourceCost?: number;
  impactDamage?: number;
  targetStatusStacks?: number;
  originalResourceCost?: number;
  originalResourceCosts?: readonly { resourceId: string; amount: number }[];
};
