import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import {
  getLevelRealmStage,
  getRealmStageLevel,
} from '@daoyou/game-domain/progression';
import { canonicalizeResourceParams } from '@daoyou/game-domain/resources';
import {
  getRealmStageNaturalAttributeValue,
  getRealmStageUnallocatedAttributeBudget,
} from '../progression/attributes.js';
import { autoCatalogV2, validateAutoPolicyV2 } from './auto-v2-catalog.js';
import { daoyouRulesetV6 } from './daoyou/index.js';
import { characterBattleSkills } from './projection/character-battle-skills.js';
import { projectCharacterToCombatV6 } from './projection/project-character.js';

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
    const { personId, unit, strategy, statusDefs } = projectAssistant(
      actor.level,
      id,
      index + 1,
    );
    if (people.has(personId) || units.some((u) => u.id === id))
      throw new Error(`助战不存在或重复：${id}`);
    people.add(personId);
    units.push(unit);
    assistantStrategies[id] = strategy;
    for (const skill of unit.skillOverrides ?? [])
      if (!skills.has(skill.id)) skills.set(skill.id, skill);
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

export function projectAssistant(actorLevel: number, id: string, slot = 1) {
  const entry = ASSISTANT_PACK.characters.find((c) => c.id === id);
  if (!entry) throw new Error(`助战不存在或重复：${id}`);
  const { realm, stage } = getLevelRealmStage(actorLevel);
  const natural = getRealmStageNaturalAttributeValue(realm, stage);
  const budget = getRealmStageUnallocatedAttributeBudget(realm, stage);
  const level = getRealmStageLevel(realm, stage);
  const sect = COMBAT_V6_SECT_DEFINITIONS[entry.sectId];
  const points = ASSISTANT_PACK.profiles[entry.profile].map((weight) =>
    Math.floor((budget * weight) / 100),
  );
  points[0] += budget - points.reduce((sum, v) => sum + v, 0);
  const [vitality, strength, spirit, endurance, speed, willpower] = points.map(
    (v) => natural + v,
  );
  const projected = projectCharacterToCombatV6({
    cultivator: {
      id,
      name: entry.name,
      realm,
      realm_stage: stage,
      attributes: { vitality, strength, spirit, endurance, speed, willpower },
    },
    side: 0,
    slot,
    resourcePolicy: 'full',
    equipment: {},
    manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
    sect: {
      version: 1,
      sectId: entry.sectId,
      activePathId: entry.pathId,
      methods: Object.fromEntries(
        sect.methods.map((method) => [method.id, level]),
      ),
      meridianDepth: 0,
      meridianLoadouts: [
        { pathId: sect.paths[0].id, nodeIds: [], revision: 0 },
        { pathId: sect.paths[1].id, nodeIds: [], revision: 0 },
      ],
    },
  });
  if (!projected.ok) throw new Error(`助战投影失败：${id}`);
  // 未到学习等级时留给宗门自动策略；错误技能引用仍交给目录校验拒绝。
  const path = sect.paths.find((p) => p.id === entry.pathId)!;
  const rules = entry.rules?.filter(({ action }) => {
    if (action.type !== 'skill') return true;
    const skill = [...sect.skills, ...(path.grantSkills ?? [])].find(
      (s) => s.definition.id === action.skillId,
    );
    return !skill || skill.unlockMethodLevel <= level;
  });
  const strategy = freezeAutoV2(
    entry.pathId,
    rules?.length
      ? {
          name: entry.name,
          character: {
            mode: 'customFirst',
            rules,
            permissions: {},
            fallback: { type: 'smart' },
          },
          beasts: {
            common: {
              mode: 'smart',
              rules: [],
              permissions: {},
              fallback: { type: 'smart' },
            },
            byInstance: {},
          },
        }
      : undefined,
  );
  if (strategy.plan) {
    const catalog = autoCatalogV2(
      'character',
      projected.skills.filter((skill) =>
        projected.unit.skills?.includes(skill.id),
      ),
      projected.unit.resources?.map((r) => r.id) ?? [],
      projected.statusDefs,
    );
    const issues = validateAutoPolicyV2(strategy.plan.character, catalog);
    if (issues.length) throw new Error(`${id} 策略无效：${issues[0].message}`);
  }
  return {
    personId: entry.personId,
    unit: characterBattleSkills(projected.unit, projected.skills, new Map()),
    statusDefs: projected.statusDefs,
    strategy,
  };
}
