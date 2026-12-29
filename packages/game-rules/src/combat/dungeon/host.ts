import {
  DUNGEON_ENEMIES,
  dungeonEnemyKits,
  DUNGEON_ENEMY_PACK,
} from '@daoyou/game-content/combat/dungeon';
import type { DungeonTemplate, DungeonBattleSnapshot } from '@daoyou/game-domain/combat/challenges';

import { playerAppearances } from '../unit-appearance.js';

import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import type { DungeonDifficultyTier } from '@daoyou/game-domain/dungeon';

import type { RealmStage, RealmType } from '@daoyou/constants/realms';

import { getRealmStageLevel } from '@daoyou/game-domain/progression';

import { BEAST_STATUS_DEFS, BEAST_SKILLS } from '@daoyou/game-content/beasts';

import { projectBeastRoster } from '../../beasts/projection.js';

import { generateEnemy } from '../enemies/generator.js';
import { assembleFormation, planFormation, scaleCoreAttack } from '../enemies/formations.js';
import { assistedBattle, assistantPartySize, withAssistants } from '../assistants.js';


import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';

import {
  type PveRestoredState,
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
} from '@daoyou/game-domain/combat';

import { CombatV6PveHostSession } from '../encounter/host.js';

import { projectCharacterToCombatV6 } from '../projection/project-character.js';



import { dungeonEncounterBudget } from './budget.js';

export const DUNGEON_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15' as const,
  contentVersion: 'combat-v6-dungeon-v1' as const,
};

export class DungeonHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      DungeonBattleSnapshot,
      'version' | 'playerId' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (
      source.version !== 'dungeon-v6-v2' ||
      source.input.versions?.contentVersion !== DUNGEON_VERSIONS.contentVersion
    )
      throw new Error('秘境战斗版本无法恢复');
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
  runtimeSnapshot(): DungeonBattleSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }
  trace() {
    return this.traceData();
  }
}

export function dungeonBattleParty(player: CombatV6TrainingPlayerInput) {
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'persistent',
  });
  if (!projected.ok) throw new Error('请先完成新版宗门构筑');
  return {
    playerId: projected.unit.id!,
    autoStrategy: player.autoStrategy,
    unitAppearances: playerAppearances(player),
    units: [
      projected.unit,
      ...projectBeastRoster(
        player.beasts,
        projected.unit.id!,
        0,
        0,
        projected.unit.level,
        'persistent',
      ),
    ],
    skills: [...projected.skills, ...BEAST_SKILLS],
    statusDefs: [...projected.statusDefs, ...BEAST_STATUS_DEFS],
  };
}

export function compileDungeonEncounter(
  encounter: {
    realm: RealmType;
    stage: RealmStage;
    template: DungeonTemplate;
    tier: DungeonDifficultyTier;
    enemyIcon?: string;
    enemyName?: string;
  },
  seed: number,
  partySize = 1,
) {
  const level = getRealmStageLevel(encounter.realm, encounter.stage);
  const count = DUNGEON_ENEMY_PACK.kinds[encounter.template].count;
  const basis = dungeonEncounterBudget({ ...encounter, partySize });
  const prolonged = partySize > 1 && ['hard', 'elite', 'boss'].includes(encounter.tier);
  const mp = 100 + level * 10;
  const profile = { normal: 'normal', elite: 'elitePair', boss: 'single' } as const;
  const plan = planFormation(profile[encounter.template], partySize, count);
  const baseline = DUNGEON_ENEMY_PACK.baselines[encounter.realm];
  return assembleFormation(
    plan,
    Array.from({ length: count }, (_, slot) => {
      const name =
        encounter.enemyName && count > 1
          ? `${encounter.enemyName}·${'甲乙丙丁戊'[slot] ?? slot + 1}`
          : encounter.enemyName;
      return generateEnemy(DUNGEON_ENEMIES, {
        templateId: encounter.template,
        addKits: dungeonEnemyKits(encounter.template, slot, level, prolonged),
        seed,
        spawnKey: String(slot),
        unitId: `dungeon.enemy.${slot}`,
        name: name?.slice(0, 40),
        portrait: encounter.enemyIcon,
        side: 1,
        slot,
        level,
        basis: {
          ...basis,
          maxHp: Math.round(basis.maxHp * plan.coreHp),
          maxMp: mp,
          physicalAtk: scaleCoreAttack(basis.physicalAtk, baseline.referencePhysicalDef, plan.coreOutput),
          magicAtk: scaleCoreAttack(basis.magicAtk, baseline.referenceMagicDef, plan.coreOutput),
        },
      });
    }),
    plan.additions.map(({ key, slot, hp, output }) => {
      // 探秘 basis 已按原守卫数分摊。随从份额取自分摊前的整场参考值。
      const attack = (value: number, reference: number) =>
        Math.round(reference + (value - reference) * count * output);
      return generateEnemy(DUNGEON_ENEMIES, {
        templateId: 'normal', seed, spawnKey: key, unitId: `dungeon.enemy.${key}`,
        side: 1, slot, level,
        basis: {
          ...basis, maxMp: mp, maxHp: Math.max(1, Math.round(basis.maxHp * count * hp)),
          physicalAtk: attack(basis.physicalAtk, baseline.referencePhysicalDef),
          magicAtk: attack(basis.magicAtk, baseline.referenceMagicDef),
        },
      });
    }),
  );
}

export function createDungeonHost(
  player: CombatV6TrainingPlayerInput,
  encounter: Parameters<typeof compileDungeonEncounter>[0],
  seed: number,
  slots: readonly (string | null)[] = [],
) {
  const party = dungeonBattleParty(player);
  const enemies = compileDungeonEncounter(encounter, seed, assistantPartySize(slots));
  return new DungeonHost({
    version: 'dungeon-v6-v2',
    playerId: party.playerId,
    input: withAssistants({
      autoStrategy: party.autoStrategy,
      enemyPlans: enemies.plans,
      enemySources: enemies.sources,
      unitAppearances: { ...party.unitAppearances, ...enemies.appearances },
      seed,
      versions: DUNGEON_VERSIONS,
      units: [...party.units, ...enemies.units],
      skills: [...party.skills, ...enemies.skills],
      statusDefs: [...party.statusDefs, ...enemies.statusDefs],
    }, slots),
  });
}
