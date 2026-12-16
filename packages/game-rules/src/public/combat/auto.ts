/** Public combat/auto capabilities. Keep implementation files private. */
export { autoComparison } from '../../combat/auto-strategy.js';
export { AUTO_DELAY_MS, automaticCommands } from '../../combat/auto.js';
export type { AutoOptions } from '../../combat/auto.js';
export { validateCommandGroup } from '../../combat/controlled-commands.js';

export {
  autoCatalogV2,
  clarityRule,
  validateAutoPolicyV2,
} from '../../combat/auto-v2-catalog.js';
export type {
  AutoCatalogV2,
  AutoIssueV2,
} from '../../combat/auto-v2-catalog.js';
export { createAutoV2Evaluator } from '../../combat/auto-v2.js';
export type { AutoV2Input } from '../../combat/auto-v2.js';
