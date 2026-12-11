import type { SkillDef, SkillEffect, StatusDef } from './types.js';
import { prepareSkillReadModel } from './read-model.js';
import { prepareStatusSelection } from './status-selection.js';

const preparedDefinitions = new WeakSet<object>();

export function freezeDefinition<T extends object>(definition: T, combat = false): T {
  for (const value of Object.values(definition)) {
    if (value && typeof value === 'object') freezeDefinition(value, combat);
  }
  if (combat && 'type' in definition) {
    const effect = definition as SkillEffect;
    if (effect.type === 'dispel' || effect.type === 'changeStatuses' || effect.type === 'removeStatus' || effect.type === 'copyStatus')
      prepareStatusSelection(effect);
    if (effect.type === 'strike' && effect.kind === 'spell' && effect.beforeImpact?.dispel)
      prepareStatusSelection(effect.beforeImpact.dispel);
  }
  return Object.freeze(definition);
}

/** Register a definition that the caller already owns. */
export function freezeBattleDefinition<T extends SkillDef | StatusDef>(definition: T): T {
  const snapshot = freezeDefinition(definition, true);
  preparedDefinitions.add(snapshot);
  if ('effects' in snapshot) prepareSkillReadModel(snapshot);
  return snapshot;
}

/** Snapshot mutable input once. Sessions can safely share a completed definition. */
export function prepareBattleDefinition<T extends SkillDef | StatusDef>(definition: T): T {
  if (preparedDefinitions.has(definition)) return definition;
  return freezeBattleDefinition(structuredClone(definition));
}
