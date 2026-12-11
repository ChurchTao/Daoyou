import type { SkillDef, StatusDef } from './types.js';
import { prepareSkillReadModel } from './read-model.js';

const preparedDefinitions = new WeakSet<object>();

export function freezeDefinition<T extends object>(definition: T): T {
  for (const value of Object.values(definition)) {
    if (value && typeof value === 'object') freezeDefinition(value);
  }
  return Object.freeze(definition);
}

/** Register a definition that the caller already owns. */
export function freezeBattleDefinition<T extends SkillDef | StatusDef>(definition: T): T {
  const snapshot = freezeDefinition(definition);
  preparedDefinitions.add(snapshot);
  if ('effects' in snapshot) prepareSkillReadModel(snapshot);
  return snapshot;
}

/** Snapshot mutable input once. Sessions can safely share a completed definition. */
export function prepareBattleDefinition<T extends SkillDef | StatusDef>(definition: T): T {
  if (preparedDefinitions.has(definition)) return definition;
  return freezeBattleDefinition(structuredClone(definition));
}
