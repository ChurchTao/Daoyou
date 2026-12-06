import {
  assembleEnemies,
  compileEnemyPreset,
  rotationPlan,
} from '../enemies/generator.js';
import { SECT_NPC_TEMPLATES } from '@daoyou/game-content/combat/sect-npc';
import type { SectBattleResourcePolicy, SectBattleOpponent, SectBattleSnapshot } from '@daoyou/game-domain/combat/challenges';

import { playerAppearances } from '../unit-appearance.js';

import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import { canonicalizeResourceParams } from '@daoyou/game-domain/resources';

import { BEAST_STATUS_DEFS, BEAST_SKILLS } from '@daoyou/game-content/beasts';

import { projectBeastRoster } from '../../beasts/projection.js';

import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';

import {
  type PveRestoredState,
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
} from '@daoyou/game-domain/combat';

import { CombatV6PveHostSession } from '../encounter/host.js';

import { projectCharacterToCombatV6 } from '../projection/project-character.js';

import { characterBattleSkills } from '../projection/character-battle-skills.js';

import { daoyouRulesetV6 } from '../daoyou/index.js';


import { realmEncounterBudget } from '../enemies/realm-budget.js';

export const SECT_BATTLE_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v13' as const,
  contentVersion: 'combat-v6-sect-task-v1' as const,
};

export function freezeSectNpcOpponent(
  template: keyof typeof SECT_NPC_TEMPLATES,
  level: number,
): SectBattleOpponent {
  if (!Number.isInteger(level) || level < 1 || level > 180)
    throw new Error('宗门试炼等级无效');
  const spec = SECT_NPC_TEMPLATES[template];
  const attrs = realmEncounterBudget(level, spec.kind);
  const skills = spec.skills.map((id) => {
    const skill = BEAST_SKILLS.find((definition) => definition.id === id);
    if (!skill) throw new Error(`未知宗门任务招式：${id}`);
    return skill;
  });
  const id = `sect.enemy.${template}`;
  const enemies = assembleEnemies([
    compileEnemyPreset({
      unitId: id,
      name: spec.name,
      portrait: spec.icon,
      side: 1,
      slot: 0,
      level,
      attrs,
      source: {
        kind: 'character',
        id: template,
        presetId: template,
        revision: SECT_BATTLE_VERSIONS.contentVersion,
      },
      plan: rotationPlan(
        skills.map(({ id }) => id),
        'attack',
        skills,
      ),
      skills,
      facts: {
        combatFacts: { isCharacter: spec.isCharacter },
        skillLevels: Object.fromEntries(
          skills.map((skill) => [skill.id, level]),
        ),
      },
    }),
  ]);
  return {
    version: 'sect-v6-opponent-v4',
    units: enemies.units,
    unitAppearances: enemies.appearances,
    enemyPlans: enemies.plans,
    enemySources: enemies.sources,
    skills: enemies.skills,
    statusDefs: enemies.statusDefs,
  };
}

export function freezeSectBattleOpponent(
  player: CombatV6TrainingPlayerInput,
): SectBattleOpponent {
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 1,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) throw new Error('宗门战斗目标缺少有效的新版构筑');
  return structuredClone({
    unitAppearances: playerAppearances(player),
    version: 'sect-v6-opponent-v4',
    enemyPlans: {},
    enemySources: {},
    units: [
      projected.unit,
      ...projectBeastRoster(
        player.beasts,
        projected.unit.id!,
        1,
        0,
        projected.unit.level,
        'full',
      ).filter((unit) => !unit.benched),
    ],
    skills: projected.skills,
    statusDefs: [...projected.statusDefs, ...BEAST_STATUS_DEFS],
  });
}

export class SectBattleHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      SectBattleSnapshot,
      'version' | 'playerId' | 'resourcePolicy' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (
      source.version !== 'sect-v6-battle-v2' ||
      source.input.versions?.contentVersion !==
        SECT_BATTLE_VERSIONS.contentVersion
    )
      throw new Error('宗门战斗版本无法恢复');
    super(
      {
        playerId: source.playerId,
        battleInput: {
          ...structuredClone(source.input),
          ruleset: daoyouRulesetV6,
        },
        enemyPlans: source.input.enemyPlans,
        automaticOwners: source.input.units
          .filter((unit) => unit.side === 1 && unit.kind === 'player')
          .map((unit) => unit.id!),
        sourceProjectionVersions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        playerAutoStrategy: source.input.autoStrategy,
      },
      restored,
      source.input.unitAppearances,
    );
  }

  runtimeSnapshot(): SectBattleSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }

  trace() {
    return this.traceData();
  }
}

export function createSectBattleHost(
  player: CombatV6TrainingPlayerInput,
  opponent: SectBattleOpponent,
  resourcePolicy: SectBattleResourcePolicy,
  seed: number,
): SectBattleHost {
  if (opponent.version !== 'sect-v6-opponent-v4')
    throw new Error('宗门战斗目标版本无效');
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy,
  });
  if (!projected.ok) throw new Error('请先完成新版宗门构筑并恢复气血');
  const battleSkills = new Map(BEAST_SKILLS.map((skill) => [skill.id, skill]));
  const units = [
    characterBattleSkills(projected.unit, projected.skills, battleSkills),
    ...projectBeastRoster(
      player.beasts,
      projected.unit.id!,
      0,
      0,
      projected.unit.level, 'persistent'
    ),
    ...opponent.units.map((unit) =>
      unit.kind === 'player'
        ? characterBattleSkills(unit, opponent.skills, battleSkills)
        : unit,
    ),
  ];
  if (
    opponent.units.some((unit) => unit.side !== 1 || unit.benched) ||
    new Set(units.map((unit) => unit.id)).size !== units.length
  )
    throw new Error('宗门战斗目标阵容无效');
  function merge<T extends { id: string }>(values: T[]): T[] {
    const result = new Map<string, T>();
    for (const value of values) {
      const previous = result.get(value.id);
      if (
        previous &&
        canonicalizeResourceParams(previous) !==
          canonicalizeResourceParams(value)
      )
        throw new Error(`宗门战斗定义冲突：${value.id}`);
      result.set(value.id, value);
    }
    return [...result.values()];
  }
  return new SectBattleHost({
    version: 'sect-v6-battle-v2',
    playerId: projected.unit.id!,
    resourcePolicy,
    input: structuredClone({
      enemyPlans: opponent.enemyPlans,
      enemySources: opponent.enemySources,
      autoStrategy: player.autoStrategy,
      unitAppearances: {
        ...playerAppearances(player),
        ...opponent.unitAppearances,
      },
      seed,
      versions: SECT_BATTLE_VERSIONS,
      units,
      skills: merge([
        ...battleSkills.values(),
        ...(opponent.units[0]?.kind === 'player' ? [] : opponent.skills),
      ]),
      statusDefs: merge([
        ...projected.statusDefs,
        ...opponent.statusDefs,
        ...BEAST_STATUS_DEFS,
      ]),
    }),
  });
}
