import type { SkillDef, StatusDef } from './types.js';

const preparedDefinitions = new WeakSet<object>();

export function freezeDefinition<T extends object>(definition: T): T {
  for (const value of Object.values(definition)) {
    if (value && typeof value === 'object') freezeDefinition(value);
  }
  return Object.freeze(definition);
}

/** Snapshot mutable input once. Sessions can safely share a completed definition. */
export function prepareBattleDefinition<T extends SkillDef | StatusDef>(definition: T): T {
  if (preparedDefinitions.has(definition)) return definition;
  const snapshot = freezeDefinition(structuredClone(definition));
  preparedDefinitions.add(snapshot);
  return snapshot;
}
