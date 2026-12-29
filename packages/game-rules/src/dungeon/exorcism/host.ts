import { reinforceBattle } from '../../combat/enemies/reinforcements.js';
import type { RealmType } from '@daoyou/constants/realms';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { DUEL_ARTS } from '@daoyou/game-content/combat/enemies';
import { BAIXIAO_EXAMINER } from '@daoyou/game-content/dungeon/exorcism';
import {
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  type CombatV6TrainingPlayerInput,
  type PveRestoredState,
} from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import type { DungeonDifficultyTier } from '@daoyou/game-domain/dungeon';
import type {
  ExorcismBattleSnapshot,
  ExorcismRunState,
} from '@daoyou/game-domain/dungeon/exorcism';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { projectBeastRoster } from '../../beasts/projection.js';
import { assistedBattle, assistantPartySize, withAssistants } from '../../combat/assistants.js';
import { CombatV6PveHostSession } from '../../combat/encounter/host.js';
import {
  assembleEnemies,
  compileEnemyWithKits,
} from '../../combat/enemies/generator.js';
import { realmEncounterBudget } from '../../combat/enemies/realm-budget.js';
import { projectCharacterToCombatV6 } from '../../combat/projection/project-character.js';
import { playerAppearances } from '../../combat/unit-appearance.js';
import { compileExorcismEncounter } from './encounter.js';
import { exorcismCurrentStage } from './state.js';

export const EXORCISM_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15' as const,
  contentVersion: 'combat-v6-exorcism-v1' as const,
};

export class ExorcismHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      ExorcismBattleSnapshot,
      'version' | 'playerId' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (
      source.version !== 'exorcism-v6-v2' ||
      source.input.versions?.contentVersion !== EXORCISM_VERSIONS.contentVersion
    )
      throw new Error('除祟战斗版本无法恢复');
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

  runtimeSnapshot(): ExorcismBattleSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }

  trace() {
    return this.traceData();
  }

  /** 用于除祟评级的终局气血比例。 */
  finalHpRatio() {
    const player = this.state.units.find((unit) => unit.id === this.playerId);
    if (!player) throw new Error('除祟战局缺少人物');
    return player.attrs.maxHp > 0 ? player.attrs.hp / player.attrs.maxHp : 0;
  }
}

export function createExorcismHost(
  player: CombatV6TrainingPlayerInput,
  encounter: { realm: RealmType; tier: DungeonDifficultyTier },
  run: Pick<ExorcismRunState, 'wins' | 'bossId' | 'lineageId'>,
  seed: number,
  slots: readonly (string | null)[] = [],
) {
  const compiled = compileExorcismEncounter({
    ...encounter,
    partySize: assistantPartySize(slots),
    stage: exorcismCurrentStage(run),
    bossId: run.bossId,
    lineageId: run.lineageId,
  });
  return createExorcismBattle(player, compiled, seed, slots);
}

export function createBaixiaoExaminerHost(
  player: CombatV6TrainingPlayerInput,
  seed: number,
  slots: readonly (string | null)[] = [],
) {
  const { realm, realm_stage } = player.cultivator;
  const level = getRealmStageLevel(realm, realm_stage);
  const exam = BAIXIAO_EXAMINER;
  const examiner = compileEnemyWithKits(
    DUEL_ARTS,
    {
      unitId: 'exorcism.enemy.0',
      name: exam.name,
      portrait: exam.portrait,
      level,
      side: 1,
      slot: 0,
    },
    realmEncounterBudget(level, exam.budget),
    exam.kits,
    {
      kind: 'character',
      id: 'baixiao.examiner',
      presetId: 'exam',
      revision: 'baixiao-exam-v2',
    },
  );
  return createExorcismBattle(
    player,
    assembleEnemies([examiner]),
    seed,
    slots,
    (input, seats) => reinforceBattle(input, seats, 'examiner'),
  );
}

function createExorcismBattle(
  player: CombatV6TrainingPlayerInput,
  compiled: ReturnType<typeof compileExorcismEncounter>,
  seed: number,
  slots: readonly (string | null)[] = [],
  assemble = withAssistants,
) {
  const projected = projectCharacterToCombatV6({
    ...structuredClone(player),
    side: 0,
    slot: 0,
    resourcePolicy: 'persistent',
  });
  if (!projected.ok) throw new Error('请先完成新版宗门构筑');
  const unit = projected.unit;
  const beasts = projectBeastRoster(
    player.beasts,
    unit.id!,
    0,
    0,
    unit.level,
    'persistent',
  );
  return new ExorcismHost({
    version: 'exorcism-v6-v2',
    playerId: unit.id!,
    input: assemble(
      {
        enemyPlans: compiled.plans,
        enemySources: compiled.sources,
        autoStrategy: player.autoStrategy,
        unitAppearances: {
          ...playerAppearances(player),
          ...compiled.appearances,
        },
        seed,
        versions: EXORCISM_VERSIONS,
        units: [unit, ...beasts, ...compiled.units],
        skills: [...projected.skills, ...BEAST_SKILLS, ...compiled.skills],
        statusDefs: [
          ...projected.statusDefs,
          ...BEAST_STATUS_DEFS,
          ...compiled.statusDefs,
        ],
      },
      slots,
    ),
  });
}
