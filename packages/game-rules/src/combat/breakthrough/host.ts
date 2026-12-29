import {
  BREAKTHROUGH_CHALLENGES,
  BREAKTHROUGH_SKILLS,
  BREAKTHROUGH_STATUS_DEFS,
  BREAKTHROUGH_SURGE,
} from '@daoyou/game-content/combat/breakthrough';
import type {
  BreakthroughChallengeId,
  BreakthroughSnapshot,
} from '@daoyou/game-domain/combat/challenges';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  assembleEnemies,
  compileEnemyPreset,
  rotationPlan,
} from '../enemies/generator.js';

import { playerAppearances } from '../unit-appearance.js';

import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';

import { projectBeastRoster } from '../../beasts/projection.js';

import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';

import {
  type PveRestoredState,
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
} from '@daoyou/game-domain/combat';

import { CombatV6PveHostSession } from '../encounter/host.js';

import { projectCharacterToCombatV6 } from '../projection/project-character.js';

import { assistantPartySize, assistedBattle } from '../assistants.js';
import { reinforceBattle } from '../enemies/reinforcements.js';

import { realmEncounterBudget } from '../enemies/realm-budget.js';

export const BREAKTHROUGH_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15',
  contentVersion: 'combat-v6-breakthrough-v2',
} as const;

export class BreakthroughHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      BreakthroughSnapshot,
      'version' | 'playerId' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (
      source.version !== 'breakthrough-v6-battle-v2' ||
      source.input.versions?.contentVersion !==
        BREAKTHROUGH_VERSIONS.contentVersion
    )
      throw new Error('突破战斗版本无法恢复');
    super(
      {
        playerId: source.playerId,
        ...assistedBattle(source.input, source.playerId),
        enemyPlans: source.input.enemyPlans,
        sourceProjectionVersions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        playerAutoStrategy: source.input.autoStrategy,
      },
      restored,
      source.input.unitAppearances,
    );
  }
  runtimeSnapshot(): BreakthroughSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }
  trace() {
    return this.traceData();
  }
}

export function createBreakthroughHost(
  player: CombatV6TrainingPlayerInput,
  challengeId: BreakthroughChallengeId,
  clearMind: boolean,
  seed: number,
  slots: readonly (string | null)[] = [],
) {
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'persistent',
  });
  if (!projected.ok) throw new Error('请先完成新版宗门构筑并恢复气血');
  const spec = BREAKTHROUGH_CHALLENGES[challengeId];
  const level = getRealmStageLevel(spec.fromRealm, '圆满');
  const mindFactor = clearMind ? 1 : (spec.withoutClearMindMultiplier ?? 1);
  const attrs = realmEncounterBudget(level, {
    rounds: spec.budget.rounds * mindFactor,
    output: spec.budget.output * mindFactor,
  });
  const enabled = new Set<string>([...spec.turns, ...spec.passives]);
  const assisted = assistantPartySize(slots) > 1;
  if (assisted) enabled.add(BREAKTHROUGH_SURGE.skill);
  const enemySkills = BREAKTHROUGH_SKILLS.filter(({ id }) => enabled.has(id));
  const plan = rotationPlan(spec.turns, 'attack', enemySkills);
  if (assisted) {
    const wave = {
      skill: BREAKTHROUGH_SURGE.skill,
      priority: 2,
      target: { side: 'enemy', count: 'skill' },
    } as const;
    plan.actions.push(
      { ...wave, round: { every: BREAKTHROUGH_SURGE.every, offset: 0 } },
      { ...wave, fromRound: BREAKTHROUGH_SURGE.fromRound },
    );
  }
  const opponent = compileEnemyPreset({
    unitId: `breakthrough.enemy.${challengeId}`,
    name: spec.name,
    portrait: spec.portrait,
    side: 1,
    slot: 0,
    level,
    attrs: assisted
      ? { ...attrs, sealResist: level * BREAKTHROUGH_SURGE.sealResistPerLevel }
      : attrs,
    source: {
      kind: 'character',
      id: challengeId,
      presetId: challengeId,
      revision: assisted
        ? 'breakthrough-opponents-v4'
        : 'breakthrough-opponents-v3',
    },
    plan,
    skills: enemySkills,
    statusDefs: BREAKTHROUGH_STATUS_DEFS,
    passives: spec.passives,
    facts: {
      skillLevels: Object.fromEntries(enemySkills.map(({ id }) => [id, level])),
    },
  });
  if (assisted) {
    opponent.appearance.enemyHints = {
      traits: [],
      actions: [BREAKTHROUGH_SURGE.hint],
    };
  }
  const enemies = assembleEnemies([opponent]);
  return new BreakthroughHost({
    version: 'breakthrough-v6-battle-v2',
    playerId: projected.unit.id!,
    input: reinforceBattle(
      {
        enemyPlans: enemies.plans,
        enemySources: enemies.sources,
        autoStrategy: player.autoStrategy,
        unitAppearances: {
          ...playerAppearances(player),
          ...enemies.appearances,
        },
        seed,
        versions: BREAKTHROUGH_VERSIONS,
        units: [
          projected.unit,
          ...projectBeastRoster(
            player.beasts,
            projected.unit.id!,
            0,
            0,
            projected.unit.level!,
            'persistent',
          ),
          ...enemies.units,
        ],
        skills: [...BEAST_SKILLS, ...projected.skills, ...enemies.skills],
        statusDefs: [
          ...projected.statusDefs,
          ...BEAST_STATUS_DEFS,
          ...enemies.statusDefs,
        ],
      },
      slots,
      'breakthrough',
    ),
  });
}
