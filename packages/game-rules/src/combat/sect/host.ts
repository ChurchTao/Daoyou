import {
  assembleEnemies,
  compileEnemyWithKits,
} from '../enemies/generator.js';
import { DUEL_ARTS } from '@daoyou/game-content/combat/enemies';
import {
  SECT_NPC_TEMPLATES,
  SECT_TASK_ENEMY_DIFFICULTY_SCALE,
} from '@daoyou/game-content/combat/sect-npc';
import type { SectBattleResourcePolicy, SectBattleOpponent, SectBattleSnapshot } from '@daoyou/game-domain/combat/challenges';
import type { DailyTaskDifficulty } from '@daoyou/game-domain/cultivation';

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

import { assistedBattle } from '../assistants.js';
import { reinforceBattle } from '../enemies/reinforcements.js';


import { realmEncounterBudget } from '../enemies/realm-budget.js';

export const SECT_BATTLE_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15' as const,
  contentVersion: 'combat-v6-sect-task-v1' as const,
};

export function freezeSectNpcOpponent(
  template: keyof typeof SECT_NPC_TEMPLATES,
  level: number,
  options?: { name?: string; difficulty: DailyTaskDifficulty },
): SectBattleOpponent {
  if (!Number.isInteger(level) || level < 1 || level > 180)
    throw new Error('宗门试炼等级无效');
  const spec = SECT_NPC_TEMPLATES[template];
  const scale = options
    ? SECT_TASK_ENEMY_DIFFICULTY_SCALE[options.difficulty]
    : 1;
  const attrs = realmEncounterBudget(level, {
    rounds: spec.budget.rounds * scale,
    output: spec.budget.output * scale,
  });
  const enemy = compileEnemyWithKits(
    DUEL_ARTS,
    {
      unitId: `sect.enemy.${template}`,
      name: options?.name ?? spec.name,
      portrait: spec.icon,
      level,
      side: 1,
      slot: 0,
    },
    attrs,
    spec.kits,
    { kind: 'character', id: template, presetId: template, revision: 'sect-opponents-v2' },
    { tactics: spec.tactics },
  );
  enemy.unit.combatFacts = { isCharacter: spec.isCharacter };
  const enemies = assembleEnemies([enemy]);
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
    const battle = assistedBattle(source.input, source.playerId);
    super(
      {
        playerId: source.playerId,
        ...battle,
        enemyPlans: source.input.enemyPlans,
        automaticOwners: {
          ...battle.automaticOwners,
          ...Object.fromEntries(
            source.input.units
              .filter((unit) => unit.side === 1 && unit.kind === 'player')
              .map((unit) => [unit.id!, undefined]),
          ),
        },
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
  slots: readonly (string | null)[] = [],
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
      projected.unit.level,
      'persistent',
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
  const coreId = opponent.units[0]?.id;
  const scene =
    coreId === 'sect.enemy.mine_patrol'
      ? 'minePatrol'
      : coreId === 'sect.enemy.weekly_bounty_battle'
        ? 'sectBounty'
        : undefined;
  return new SectBattleHost({
    version: 'sect-v6-battle-v2',
    playerId: projected.unit.id!,
    resourcePolicy,
    input: reinforceBattle(
      structuredClone({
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
      slots,
      scene,
    ),
  });
}
