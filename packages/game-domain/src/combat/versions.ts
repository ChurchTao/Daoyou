import { AUTO_POLICY_VERSION } from './auto-policy.js';
import type { CombatV6VersionStamp } from '@daoyou/combat-core/types';

const engineVersion = 'combat-v6.6';

/** Base projection stamp; copy values into snapshots rather than mutating it. */
export const COMBAT_V6_BASE_PROJECTION_VERSIONS: CombatV6VersionStamp = Object.freeze({
  engineVersion,
  rulesetVersion: 'daoyou_rules_v1',
  contentVersion: 'empty_content_v1',
  projectionVersion: 'character_panel_v3',
});

/** Current character build stamp. */
export const COMBAT_V6_CHARACTER_BUILD_VERSIONS: CombatV6VersionStamp = Object.freeze({
  engineVersion,
  rulesetVersion: 'daoyou_rules_v5',
  contentVersion: 'daoyou_character_build_content_v7',
  projectionVersion: 'character_build_v8',
});

export const COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS: CombatV6VersionStamp = Object.freeze({
  engineVersion,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15',
  contentVersion: 'daoyou_arena_beast_content_v1',
  projectionVersion: 'arena_beast_v2',
});
export const COMBAT_V6_SEAL_CURVE_TRAINING_VERSIONS: CombatV6VersionStamp = Object.freeze({
  ...COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
  contentVersion: 'daoyou_training_beast_content_v1',
  projectionVersion: 'training_beast_v2',
});
export const COMBAT_V6_SEAL_CURVE_WILD_VERSIONS: CombatV6VersionStamp = Object.freeze({
  ...COMBAT_V6_SEAL_CURVE_ARENA_VERSIONS,
  contentVersion: 'daoyou_wild_seeking_content_v2',
  projectionVersion: 'wild_individual_v3',
});
