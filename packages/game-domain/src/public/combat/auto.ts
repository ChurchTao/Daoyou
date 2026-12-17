/** Public combat/auto capabilities. Keep implementation files private. */
export { AUTO_POLICY_VERSION } from '../../combat/auto-policy.js';
export {
  AUTO_STRATEGY_SLOT_LABELS,
  AutoStrategyBookSchema,
  AutoStrategySchema,
  AutoStrategySlotIndexSchema,
  MAX_AUTO_STRATEGY_RULES,
  MAX_AUTO_STRATEGY_SLOTS,
  SaveAutoStrategySchema,
  activateStoredAutoStrategySlot,
  activeStoredAutoStrategy,
  isVacantAutoStrategyBook,
  parseStoredAutoStrategyBook,
  preferDefaultAutoStrategy,
  removeAutoStrategySlot,
  saveAutoStrategySlot,
} from '../../combat/auto-strategy.js';
export type {
  AutoComparison,
  AutoStrategy,
  AutoStrategyBook,
  AutoStrategySlotIndex,
} from '../../combat/auto-strategy.js';

export {
  AUTO_V2_LIMITS,
  AutoBookV2Schema,
  AutoPlanV2Schema,
  AutoRuleV2Schema,
  AutoShareSchema,
  FrozenAutoV2Schema,
  freezeAutoV2,
  importAutoPlan,
  snapshotAutoPlan,
} from '../../combat/auto-v2.js';
export type {
  AutoBookV2,
  AutoConditionV2,
  AutoNumberTestV2,
  AutoPlanV2,
  AutoPredicateV2,
  AutoRuleV2,
  AutoScopeV2,
  AutoShare,
  AutoStatusV2,
  AutoTargetV2,
  FrozenAutoV2,
} from '../../combat/auto-v2.js';
