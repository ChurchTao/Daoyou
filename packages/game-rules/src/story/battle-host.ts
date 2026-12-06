import {
  assembleEnemies,
  resolveCharacter,
} from '../combat/enemies/generator.js';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import {
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  type CombatV6TrainingPlayerInput,
  type PveRestoredState,
} from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import type { StoryBattleSnapshot } from '@daoyou/game-domain/combat/challenges';
import type {
  StoryBattle,
  StoryBattleOutcome,
} from '@daoyou/game-domain/story';

import { projectBeastRoster } from '../beasts/projection.js';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { CombatV6PveHostSession } from '../combat/encounter/host.js';
import { STORY_CHARACTERS } from '@daoyou/game-content/story/battles';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { playerAppearances } from '../combat/unit-appearance.js';

const STORY_BATTLE_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v13',
  contentVersion: 'combat-v6-story-v1',
} as const;

/** 剧情战的战局：玩家一方对主线指定的对手，用的是全游戏同一套战斗规则。 */
export class StoryBattleHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      StoryBattleSnapshot,
      'version' | 'playerId' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (source.version !== 'story-v6-battle-v2')
      throw new Error('剧情战版本无法恢复');
    super(
      {
        playerId: source.playerId,
        battleInput: {
          ...structuredClone(source.input),
          ruleset: daoyouRulesetV6,
        },
        enemyPlans: source.input.enemyPlans,
        sourceProjectionVersions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
        playerAutoStrategy: source.input.autoStrategy,
      },
      restored,
      source.input.unitAppearances,
    );
  }
  runtimeSnapshot(): StoryBattleSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }
  trace() {
    return this.traceData();
  }
}

export function createStoryBattleHost(
  player: CombatV6TrainingPlayerInput,
  battle: StoryBattle,
  seed: number,
) {
  if (battle.solo) player = { ...player, beasts: undefined };
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'persistent',
  });
  if (!projected.ok) throw new Error('眼下的状态还不能迎战');
  const enemies = assembleEnemies(
    battle.opponents.map((opponent, slot) =>
      resolveCharacter(STORY_CHARACTERS, {
        ...opponent,
        unitId: `story.enemy.${battle.id}.${slot}`,
        side: 1,
        slot,
      }),
    ),
  );
  return new StoryBattleHost({
    version: 'story-v6-battle-v2',
    playerId: projected.unit.id!,
    input: structuredClone({
      enemyPlans: enemies.plans,
      enemySources: enemies.sources,
      autoStrategy: player.autoStrategy,
      unitAppearances: {
        ...playerAppearances(player),
        ...enemies.appearances,
      },
      seed,
      versions: STORY_BATTLE_VERSIONS,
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
    }),
  });
}

/**
 * 这一场眼下算什么结果。还没打完、也没到收场的回合就是空。
 * 赢了算赢；到了收场回合还没分胜负，算有人出手；其余都算输。
 */
export function storyBattleOutcome(
  battle: StoryBattle,
  state: { finished: boolean; outcome?: string; round: number },
): StoryBattleOutcome | null {
  if (state.finished) return state.outcome === 'victory' ? 'won' : 'lost';
  if (battle.rescueAfter && state.round > battle.rescueAfter) return 'rescued';
  return null;
}

/** Compare the same character at entry and at the end of the encounter. */
export function storyBattleResourceLoss(snapshot: StoryBattleSnapshot) {
  const entry = snapshot.input.units.find(({ id }) => id === snapshot.playerId);
  const final = snapshot.state.units.find(({ id }) => id === snapshot.playerId);
  if (!entry || !final) throw new Error('剧情战缺少角色战果');
  return {
    hp: Math.max(0, Math.floor(entry.attrs.hp - final.attrs.hp)),
    mp: Math.max(0, Math.floor((entry.attrs.mp ?? entry.attrs.maxMp ?? 0) - final.attrs.mp)),
  };
}
