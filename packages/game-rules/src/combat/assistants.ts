import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import { canonicalizeResourceParams } from '@daoyou/game-domain/resources';
import {
  assistantProjector,
  validateAssistantModel,
} from './assistant-model.js';
import { daoyouRulesetV6 } from './daoyou/index.js';

export const projectAssistant = assistantProjector(
  validateAssistantModel(ASSISTANT_PACK),
);

export function assistantPartySize(slots: readonly (string | null)[]) {
  if (slots.length > 3) throw new Error('助战席位无效');
  return 1 + slots.filter((id) => id !== null).length;
}

/** 云游开战和恢复共用身份校验。恢复只读本场输入，不重新检查周免。 */
export function assistedBattle(input: EnemyBattleInput, playerId: string) {
  const { assistantStrategies, ...battle } = structuredClone(input);
  const ids = Object.keys(assistantStrategies ?? {});
  if (
    assistantStrategies &&
    (!ids.length ||
      ids.length > 3 ||
      ids.some((id) => {
        const unit = battle.units.find((candidate) => candidate.id === id);
        return (
          !id.startsWith('assistant.') ||
          id === playerId ||
          battle.enemyPlans[id] ||
          unit?.side !== 0 ||
          unit.kind !== 'player' ||
          unit.ownerId != null
        );
      }))
  )
    throw new Error('助战战斗身份无效');
  return {
    automaticOwners: assistantStrategies,
    battleInput: {
      ...battle,
      ruleset: assistantStrategies
        ? { ...daoyouRulesetV6, fleeLeaderId: playerId }
        : daoyouRulesetV6,
    },
  };
}

/** 仅在本场组装时消费已核验的席位。 */
export function withAssistants(
  input: EnemyBattleInput,
  slots: readonly (string | null)[],
): EnemyBattleInput {
  return assembleAssistants(input, slots, projectAssistant);
}

export function assembleAssistants(
  input: EnemyBattleInput,
  slots: readonly (string | null)[],
  project: (
    level: number,
    id: string,
    slot: number,
  ) => ReturnType<typeof projectAssistant>,
): EnemyBattleInput {
  if (input.assistantStrategies) throw new Error('助战席位无效');
  if (assistantPartySize(slots) === 1) return input;
  const actors = input.units.filter((u) => u.side === 0 && u.kind === 'player');
  const actor = actors[0];
  if (actors.length !== 1 || actor.slot !== 0 || !actor.level)
    throw new Error('需要单人战斗队伍');
  const people = new Set<string>();
  const units = [...input.units];
  const skills = new Map(input.skills?.map((s) => [s.id, s]));
  const statuses = new Map(input.statusDefs?.map((s) => [s.id, s]));
  const assistantStrategies: NonNullable<
    EnemyBattleInput['assistantStrategies']
  > = {};
  for (const [index, id] of slots.entries()) {
    if (id === null) continue;
    const { personId, unit, strategy, statusDefs } = project(
      actor.level,
      id,
      index + 1,
    );
    if (people.has(personId) || units.some((u) => u.id === id))
      throw new Error(`助战不存在或重复：${id}`);
    people.add(personId);
    units.push(unit);
    assistantStrategies[id] = strategy;
    for (const skill of unit.skillOverrides ?? []) {
      const existing = skills.get(skill.id);
      if (
        existing &&
        skill.id.startsWith('assistant.') &&
        canonicalizeResourceParams(existing) !==
          canonicalizeResourceParams(skill)
      )
        throw new Error(`助战技能定义冲突：${skill.id}`);
      if (!existing) skills.set(skill.id, skill);
    }
    for (const status of statusDefs) {
      const existing = statuses.get(status.id);
      if (
        existing &&
        canonicalizeResourceParams(existing) !==
          canonicalizeResourceParams(status)
      )
        throw new Error(`助战状态定义冲突：${status.id}`);
      statuses.set(status.id, status);
    }
  }
  return {
    ...input,
    units,
    skills: [...skills.values()],
    statusDefs: [...statuses.values()],
    assistantStrategies,
  };
}
