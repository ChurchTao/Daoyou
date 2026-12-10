/**
 * 战斗领域类型。字符串枚举的取值见 enums.ts，这里只描述结构。
 */
import type { AttrName } from './constants.js';
import type {
  BattlePhase,
  CommandPolicy,
  DamageKind,
  DamageOrigin,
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

export type CombatResourceState = {
  id: string;
  name: string;
  current: number;
  /** null 表示本场累计资源没有玩法层数上限。 */
  max: number | null;
  /** Zero-based positions within a shared ordered resource pool. */
  positions?: number[];
};

export type BarrierState = {
  instance?: number;
  damageKinds?: DamageKind[];
  linkedStatusId?: StatusId;
  absorbsHealing?: boolean;
  breakStatus?: { id: string; duration: number; skillLevel: number };
  expireSameRound?: boolean;
  untilBattleEnd?: boolean;
  decayPerRound?: number;
  id: string;
  kind: string;
  name: string;
  current: number;
  remainingRounds: number;
  sourceId: UnitId;
  appliedRound: number;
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
  engineVersion: 'combat-v6' | 'combat-v6.1' | 'combat-v6.2';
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
    | 'daoyou_rules_v14_pvp';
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
    | 'training_encounter_v1'
    | 'wild_encounter_v1';
};

/** 场上一条状态。kind 是覆盖键（失心和定身 kind 不同，可并存）。 */
export type StatusInstance = {
  snapshotModifiers?: CombatModifier[];
  /** Applied strength and periodic MP loss remain stable after snapshot restoration. */
  priority?: number;
  tickMpPower?: number;
  /** A periodic tick was advanced to an earlier point in this round. */
  advancedTickRound?: number;
  id: StatusId;
  kind: string;
  remainingRounds: number;
  sourceId: UnitId;
  appliedRound: number;
  speedMod: number;
  attrMods: Partial<Attrs>;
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
  /** 横扫打完后置位，下一回合跳过出手 */
  skipNextAction: boolean;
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
  skillLevels: Record<SkillId, number>;
  /** 本单位对底表的覆盖（经脉改横扫段数等）。查找走 skillOf，不要直接读整场表。 */
  skillOverrides: Record<SkillId, SkillDef>;
  /** 单位标签（鬼魂系等），给 when.foeTags 用，不是门派 id。 */
  tags: string[];
  combatFacts?: Record<string, number>;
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
  resources: CombatResourceState[];
  barriers: BarrierState[];
  /** 本场/本回合「只触发一次」的键。 */
  marks: string[];
  statuses: StatusInstance[];
  flags: UnitFlags;
  /** A reflected fatal hit completes only after this unit's current action. */
  pendingRetaliationFatal?: { sourceId: UnitId; skillId?: SkillId };
  command?: Command;
  barrierSequence?: number;
  lockedSkillPayment?: { skillId: SkillId; payment: SkillPayment };
  lastCommand?: Command;
  lastTargetId?: UnitId;
};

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
  /** 排除来自本次施法者、已达到指定层数的目标。 */
  ownedStatusStackLimit?: { kind: string; max: number };
  secondaryOwnedStatusKind?: string;
  fillPriority?: 'speed' | 'delayedRevivalThenSpeed' | 'recoverableHp' | 'playerThenRecoverableHp';
  /** Fill available slots on targets that lack this status before refreshing it. */
  fillWithoutStatusKind?: string;
  excludeFillStatusKinds?: string[];
  fillPriorityPassives?: string[][];
  reserveExtraCost?: boolean;
  extraWhenAffordable?: boolean;
  /** Maximum manually selected targets; fill chooses the remainder. */
  maxSelected?: number;
  /** A submitted primary must still be legal at execution. */
  requireSelectedPrimary?: boolean;
  excludeSelf?: boolean;
  excludeStatusKinds?: string[];
  includeOwnedStatusKind?: string;
  side: TargetSide;
  requireKind?: UnitKind;
  requireKinds?: UnitKind[];
  /** Only the acting player's currently deployed pet. */
  requireOwnedPet?: boolean;
  /** explicit=只用指令目标；fill=指令目标优先再补满；all/random/lowestHp/lowestDef 由引擎选 */
  mode?: TargetMode;
  /** Prefer selectable allies with recoverable missing HP; retain the ordinary pool when none exist. */
  preferInjured?: boolean;
  /** Keep selected targets, then choose the remaining fill targets randomly. */
  randomFill?: boolean;
  count?: Expr;
  /** 满足资源门槛时替换作用人数；后定义的已满足规则优先。 */
  countByResource?: Array<{ resourceId: string; min: number; count: Expr }>;
  /** 选满 count 之后，按概率再补 extraCount（雷动秒五） */
  extraChance?: Expr;
  extraCount?: Expr;
  /** 倒地人物只能被复活类选中 */
  includeDowned?: boolean;
  onlyDowned?: boolean;
  requireRevivable?: boolean;
  includeDead?: boolean;
  requireStatusIds?: StatusId[];
  requireStatusKinds?: string[];
};

/** 钩子/效果的通用过滤。引擎只做匹配，不要在这里写门派名。 */
export type EffectWhen = {
  resolvedStatusIds?: StatusId[];
  resolvedStatusKinds?: string[];
  statusResults?: StatusApplyResult[];
  statusHit?: StatusHit;
  targetHasNegativeSpellResistance?: boolean;
  /** 不响应器诀调用的子技能；普通法连仍属于当前行动。 */
  rootActionOnly?: boolean;
  sameAttackTarget?: boolean;
  previousAttackKind?: DamageKind;
  repeatedIncomingSkill?: boolean;
  /** A spell repeat may deal damage without repeating this attached effect. */
  excludeSpellRepeat?: boolean;
  expression?: Expr;
  targetDowned?: boolean;
  targetDead?: boolean;
  excludeFoeKinds?: UnitKind[];
  targetOwnedStatus?: { kind: string; appliedThisRound?: boolean };
  enemyStatusCount?: { kind: string; min: number };
  removedStatusKind?: string;
  removedStatusCategory?: StatusCategory;
  removedStatusDispellable?: boolean;
  removedStatusWasSeal?: boolean;
  /** 任一指定控制旗标符合即可。 */
  removedStatusFlags?: StatusFlag[];
  excludedRemovedStatusFlags?: StatusFlag[];
  statusRemovedByAlly?: boolean;
  dotStatusIds?: StatusId[];
  statusRemoveReason?: string;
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
  sourceOwnedPetStatusKinds?: string[];
  targetOwnerStatusKinds?: string[];
  /** A target status applied by the attacking pet's owner. */
  targetStatusFromSourceOwnerKinds?: string[];
  targetHasSeal?: boolean;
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
  requireAbsentStatusIds?: StatusId[];
  requireAbsentStatusKinds?: string[];
  targetWithoutDelayedRevival?: boolean;
  targetSkillIds?: SkillId[];
  targetAbsentSkillIds?: SkillId[];
  targetStatusIds?: StatusId[];
  targetStatusKinds?: string[];
  targetAbsentStatusIds?: StatusId[];
  targetAbsentStatusKinds?: string[];
  targetStatusCategories?: StatusCategory[];
  targetStatusDispelClasses?: string[];
  targetStatusEnemyApplied?: boolean;
  targetAbsentStatusCategories?: StatusCategory[];
  targetStatusStack?: {
    statusId?: StatusId;
    kind?: string;
    min?: number;
    max?: number;
  };
  initialTargetStatusKinds?: string[];
  initialTargetOwnedStatus?: string;
  sourceInitialStatusIds?: StatusId[];
  primaryTargetStatusIds?: StatusId[];
  primaryTargetStatusKinds?: string[];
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
  sourceResource?: { id: string; min?: number; max?: number };
  /** 召唤者身上须带有其中一种状态。 */
  ownerStatusKinds?: string[];
  sourceDefending?: boolean;
  damageOrigins?: DamageOrigin[];
  retaliationDamage?: boolean;
  sourceStanding?: boolean;
};

type EffectCore =
  | { type: typeof EffectType.InvokeSkill; skillId: SkillId }
  | { type: typeof EffectType.InvokeAttackSkills }
  | {
      type: typeof EffectType.Repeat;
      min: number;
      max: number;
      effects: SkillEffect[];
    }
  | { type: typeof EffectType.ModifyFact; key: string; value: Expr }
  | {
      type: typeof EffectType.ModifyStatusDuration;
      maxRemaining?: number;
      kinds?: string[];
      categories?: StatusCategory[];
      maxCount?: number;
      random?: boolean;
      amount: Expr;
      ownedOnly?: boolean;
    }
  | {
      type: typeof EffectType.Rule;
      rule: string;
      dealsDirectDamage?: true;
      coeff?: number;
      power?: Expr;
    }
  | {
      type: typeof EffectType.RandomBranch;
      branchId: string;
      chance: Expr;
      successEffects: SkillEffect[];
      failureEffects: SkillEffect[];
    }
  | {
      type: typeof EffectType.PhysicalHit;
      hits?: Expr;
      coeff?: number | number[];
      /** Multiplies the resolved damage, rather than the attack formula. */
      resultFactors?: number[];
      attackFactors?: number[];
      /** Flat physical attack added after the attack multiplier, before defense. */
      attackAdd?: Expr;
      finalDamageAdd?: Expr;
      targetResultFactors?: number[];
      resultFactor?: number;
      checkHit?: boolean;
      critMultiplier?: number;
      /** 按物理打击的基础数值恢复目标气血，不产生伤害响应。 */
      healInstead?: boolean;
      power?: Expr;
      trueDamage?: boolean;
      formula?: FormulaFamily;
      defenseIgnore?: Expr;
      /** Subtract only the explicitly supplied defense contribution before percentage ignore. */
      defenseSubtract?: Expr;
      /** Override the ordinary physical defending multiplier. */
      defendFactor?: number;
      mpDamageRatio?: number;
      /** Retained for older skill definitions. Skill strikes always hit. */
      cannotMiss?: boolean;
      cannotKill?: boolean;
    }
  | {
      type: typeof EffectType.SpellHit;
      resultFactor?: Expr;
      finalDamageAdd?: Expr;
      hits?: Expr;
      coeff?: number | number[];
      /** Multiplies the resolved damage, rather than the attack formula. */
      resultFactors?: number[];
      power?: Expr;
      trueDamage?: boolean;
      formula?: FormulaFamily;
      defenseIgnore?: Expr;
      cannotKill?: boolean;
    }
  | {
      type: typeof EffectType.FixedHit;
      /** Damage based on the target's current/maximum HP, not an ordinary attack. */
      percentageDamage?: boolean;
      hits?: Expr;
      coeff?: number | number[];
      /** Multiplies the resolved damage, rather than the attack formula. */
      resultFactors?: number[];
      power?: Expr;
      formula?: FormulaFamily;
      origin?: DamageOrigin;
      cannotKill?: boolean;
    }
  | {
      type: typeof EffectType.Heal;
      power: Expr;
      healMaxHp?: boolean;
      self?: boolean;
      fixedBase?: boolean;
      includeHealPower?: boolean;
    }
  | {
      type: typeof EffectType.RestoreHp;
      power: Expr;
      maxGainPerAction?: Expr;
      /** Effective HP restored to each target by this source and skill in one round. */
      maxGainPerRound?: Expr;
      /** Increment this owner's combat fact once only if the effect restores HP. */
      gainCounter?: string;
      revive?: boolean;
      allowFatal?: boolean;
      clearStatuses?: boolean;
    }
  | { type: typeof EffectType.RestoreMp; power: Expr }
  | {
      type: typeof EffectType.Revive;
      hp?: Expr;
      hpRatio?: Expr;
      respectHealTaken?: boolean;
      /** Pay exact HP from the revived player's standing pet before revival. */
      ownedPetHpCostRatio?: Expr;
    }
  | {
      type: typeof EffectType.ApplyStatus;
      statusId: StatusId;
      duration: Expr;
      self?: boolean;
      storeTarget?: boolean;
      allowDowned?: boolean;
      /** 封印类走 sealHitChance，否则必中 */
      hit?: StatusHit;
      /** Multiplies the ordinary resolved seal chance; immunity still applies. */
      chanceFactor?: Expr;
    }
  | {
      type: typeof EffectType.RemoveStatus;
      statusIds?: StatusId[];
      kinds?: string[];
      maxCount?: Expr;
      ownedOnly?: boolean;
    }
  | {
      type: typeof EffectType.CopyStatus;
      statusIds?: StatusId[];
      kinds?: string[];
      maxCount?: Expr;
      durationAdd?: Expr;
    }
  | { type: typeof EffectType.EmitMechanic; mechanicId: string; name: string }
  | {
      type: typeof EffectType.Dispel;
      enemyAppliedOnly?: boolean;
      /** Additional category restriction; selectors below remain a union. */
      requireCategories?: StatusCategory[];
      kinds?: string[];
      statusIds?: StatusId[];
      categories?: StatusCategory[];
      maxCount?: Expr;
      categoryPriority?: StatusCategory[];
      random?: boolean;
      chance?: number;
      chanceByClass?: Record<string, number>;
      dispelClasses?: string[];
      includeStatusFlags?: StatusFlag[];
      excludeStatusFlags?: StatusFlag[];
      /** 仅驱散由宗门内容定义的状态。 */
      schoolOnly?: boolean;
      preventReapplyThisRound?: boolean;
      immunityRounds?: number;
    }
  | { type: typeof EffectType.SkipNextAction }
  | { type: typeof EffectType.DamageMp; power?: Expr }
  | { type: typeof EffectType.Wound; power?: Expr }
  | { type: typeof EffectType.RemoveWound; power: Expr }
  | {
      type: typeof EffectType.ApplyBarrier;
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
      /** 正向增加时，同一次行动内该单位此资源最多获得多少。 */
      maxGainPerAction?: Expr;
      affectTarget?: boolean;
    }
  | { type: typeof EffectType.ModifyChance; add?: Expr; factor?: Expr }
  | { type: typeof EffectType.ModifyCooldown; skillId: string; amount: Expr }
  | { type: typeof EffectType.LoseHp; power: Expr }
  | { type: typeof EffectType.SurviveFatal }
  | { type: typeof EffectType.ClearSkipNextAction };

export type SkillEffect = EffectCore & {
  when?: EffectWhen;
  targeting?: SkillTargeting;
};
export type RandomBranchEffect = Extract<
  SkillEffect,
  { type: typeof EffectType.RandomBranch }
>;

export type SkillHook = {
  /** This hook initiates an additional attack or skill. Passive reactions need no command. */
  followUpCommand?: 'attack' | 'skill' | 'invokedSkill';
  /** Reuse the triggering skill's level, identity and seal parameters. */
  effectSkill?: 'eventSkill';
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

/** 技能声明。主动效果在 effects，被动在 hooks；引擎不认技能 id。 */
/** 连续修正由拥有该技能的单位提供；不在核心识别内容 ID。 */
export type CombatModifier = {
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
  recoverySkipChance?: Expr;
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
  requirement?: Expr;
  requirementReason?: string;
  modifiers?: CombatModifier[];
  cooldownRounds?: number;
  initialCooldownRounds?: number;
  recoveryStatusId?: string;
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
  /** 技能族公式名，由 rules 插件解释，引擎不当分支 */
  formula?: FormulaFamily;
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
    spellRepeat?: { chance: number; factor: number };
    spellFluctuation?: { min: number; max: number };
    suppressPhysicalRetaliation?: boolean;
    ignoreParry?: boolean;
  };
};

/** 状态模板。字段是能力开关，不要为某个门派加专用字段。 */
export type StatusDef = {
  consumeOnSkippedAction?: boolean;
  physicalGuard?: { barrierId?: string; chance: number; slowerChance?: number };
  physicalKillFollowUp?: number;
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
  /** 倒地不清（锢魂：死亡期间仍禁止复活） */
  persistWhenDowned?: boolean;
  /** 收回时保留，板凳期间暂停持续时间。 */
  persistWhenBenched?: boolean;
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
  healingPerRound?: Expr;
  /** Consumed after physical/spell action damage, including barriers; fixed damage is excluded. */
  consumeAfterDamagingAction?: boolean;
  onTick?: {
    type: TickKind;
    ratioOfMaxHp?: number;
    ratioOfMaxMp?: number;
    hpCap?: Expr;
    mpCap?: Expr;
    hpPower?: Expr;
    mpPower?: Expr;
    snapshot?: boolean;
    affectsBarriers?: boolean;
  };
  /** 施加当回合结束也扣持续（复活当回合护体） */
  expireSameRound?: boolean;
  /** 承伤分流：目标留下 keep，其余 toCaster 打到状态来源 */
  redirectTaken?: { keep: number; toCaster: number; activeHostileOnly?: boolean };
  /** 受到治疗系数，1=不修正。销武/降疗走这里。 */
  healTaken?: number;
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
  percentageDamage?: boolean;
  origin?: DamageOrigin;
  family: FormulaFamily | (string & {});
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
  physicalBase(atk: number, def: number): number;
  spellBase(magicAtk: number, magicDef: number, power: number): number;
  /** 按 family 分发；未知 family 回退到 physical/spell */
  baseDamage(input: StrikeFormulaInput): number;
  /** Used by ordinary attacks. */
  physicalHitChance(source: Unit, target: Unit): number;
  /** Retained for formula-set compatibility. Skill strikes always hit. */
  spellHitChance(source: Unit, target: Unit): number;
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

/** 规则插件。公式、死亡分型、默认指令都在这里，引擎保持规则无关。 */
export type Ruleset = {
  filterSkillTarget?(ctx: import("./context.js").BattleContext, source: Unit, target: Unit, skill: SkillDef): boolean;
  skillTargetNote?(ctx: import("./context.js").BattleContext, source: Unit, target: Unit, skill: SkillDef): string | undefined;
  reservePassiveHooks?(unit: Unit): readonly SkillId[];
  /** Re-evaluate a server-selected automatic policy in the actor’s action window. */
  reselectCommand?(ctx: import("./context.js").BattleContext, unit: Unit, policy: string): Command | undefined;
  selectProtector?(ctx: import("./context.js").BattleContext, target: Unit): Unit | undefined;
  /** Adjust a new barrier after its ordinary calculation, before it enters the target's state. */
  newBarrierAmount?(ctx: import("./context.js").BattleContext, target: Unit, amount: number,
    barrier: Pick<BarrierState, 'absorbsHealing' | 'damageKinds'>): number;
  bindBattleRules?(ctx: import("./context.js").BattleContext): void;
  applyRuleEffect?(ctx: import("./context.js").BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]): void;
  /** Final HP recovery multiplier; covers healing, exact recovery and revival. Defaults to 1. */
  hpRecoveryMultiplier?(state: BattleState): number;
  protectionTargetRatio?: number;
  name: string;
  /** Intent can be submitted before a player is revived or regains resources. */
  deferredPlayerCommands?: boolean;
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
  killedTargetIds?: string[];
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
};
