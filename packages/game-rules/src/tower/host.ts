import type { TowerBlessings, TowerBattleSnapshot } from '@daoyou/game-domain/tower';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import { playerAppearances } from '../combat/unit-appearance.js';

import { TOWER_ENCOUNTER_PACK, TOWER_BLESSINGS_PACK, compileTowerBlessingStrike } from '@daoyou/game-content/tower';

import {
  TOWER_CONTENT_VERSION,
  type TowerWeek,
} from './weekly.js';

import type { RealmType } from '@daoyou/constants/realms';

import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';

import { projectBeastRoster } from '../beasts/projection.js';


import { type Attrs, type SkillDef } from '@daoyou/combat-core/types';

import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';

import {
  type PveRestoredState,
  COMBAT_V6_CHARACTER_BUILD_VERSIONS,
} from '@daoyou/game-domain/combat';

import { CombatV6PveHostSession } from '../combat/encounter/host.js';

import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';

import { assistedBattle, assistantPartySize } from '../combat/assistants.js';
import { reinforceBattle } from '../combat/enemies/reinforcements.js';


import { compileTowerEncounter } from './content.js';

import { type PublishedTowerWeek } from '@daoyou/game-domain/tower';

import { publishedTowerEncounter } from './published.js';

export const TOWER_V6_VERSIONS = {
  ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
  autoPolicyVersion: AUTO_POLICY_VERSION,
  rulesetVersion: 'daoyou_rules_v15',
  contentVersion: TOWER_CONTENT_VERSION,
} as const;

function blessingStacks(
  blessings: TowerBlessings,
  id: keyof TowerBlessings,
  maxStacks: number,
) {
  return Math.max(0, Math.min(maxStacks, Math.floor(blessings[id] ?? 0)));
}

function rememberPassive(unit: { passives?: string[] }, id: string) {
  unit.passives = [...(unit.passives ?? []), id];
}

type BlessingUnit = { attrs: Partial<Attrs>; passives?: string[] };

function scaleAttribute(unit: BlessingUnit, key: keyof Attrs, factor: number) {
  const next = Math.floor((unit.attrs[key] ?? 0) * factor);
  unit.attrs[key] = next;
  if (key === 'maxHp') unit.attrs.hp = next;
}

/** Stacks add within a blessing. Different blessings stay active together. */
export function applyTowerBlessings(
  player: BlessingUnit,
  beasts: BlessingUnit[],
  blessings: TowerBlessings,
  pack = TOWER_BLESSINGS_PACK,
): SkillDef[] {
  const skills: SkillDef[] = [];
  for (const rule of pack.blessings) {
    const stacks = blessingStacks(blessings, rule.id, rule.maxStacks);
    if (!stacks) continue;
    const effect = rule.effect;
    const units = effect.target === 'beasts' ? beasts : [player];
    if (effect.kind === 'attributes') {
      const factor = 1 + stacks * effect.perStack;
      for (const unit of units)
        for (const key of effect.attributes) scaleAttribute(unit, key, factor);
      continue;
    }
    if (effect.kind === 'crit') {
      for (const unit of units) {
        unit.attrs.critRate = (unit.attrs.critRate ?? 0) + stacks * effect.perStack;
        unit.attrs.spellCritRate =
          (unit.attrs.spellCritRate ?? 0) + stacks * effect.perStack;
      }
      continue;
    }
    const id = `tower.blessing.${rule.id}`;
    const incoming = effect.kind === 'damageTaken';
    const factor = incoming
      ? 1 - stacks * effect.perStack
      : 1 + stacks * effect.perStack;
    for (const unit of units) rememberPassive(unit, id);
    skills.push(compileTowerBlessingStrike(id, rule.name, incoming, factor));
  }
  return skills;
}

export function projectTowerPlayer(
  player: CombatV6TrainingPlayerInput,
  blessings: TowerBlessings,
  pack = TOWER_BLESSINGS_PACK,
) {
  const projected = projectCharacterToCombatV6({
    ...structuredClone(player),
    side: 0,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) throw new Error('请先完成新版宗门构筑');
  applyTowerBlessings(projected.unit, [], blessings, pack);
  return projected;
}

export class TowerHost extends CombatV6PveHostSession {
  constructor(
    private readonly source: Pick<
      TowerBattleSnapshot,
      'version' | 'playerId' | 'input'
    >,
    restored?: PveRestoredState,
  ) {
    if (
      source.version !== 'tower-v6-v10' ||
      source.input.versions?.contentVersion !== TOWER_CONTENT_VERSION ||
      !source.input.enemyPlans
    )
      throw new Error('幻境内容已更新，请重新进入');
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
  runtimeSnapshot(): TowerBattleSnapshot {
    return structuredClone({ ...this.source, ...this.recordedState() });
  }
  trace() {
    return this.traceData();
  }
}

export function createTowerHost(
  player: CombatV6TrainingPlayerInput,
  realm: RealmType,
  floor: number,
  blessings: TowerBlessings,
  week: TowerWeek | undefined,
  seed: number,
  published?: PublishedTowerWeek,
  slots: readonly (string | null)[] = [],
) {
  if (!published && !week) throw new Error('幻境周配置缺失');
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
  const blessingSkills = applyTowerBlessings(unit, beasts, blessings);
  const assistantCount = assistantPartySize(slots) - 1;
  const enemies = published
    ? publishedTowerEncounter(published, realm, floor, assistantCount)
    : compileTowerEncounter(realm, floor, week!, assistantCount);
  const { floors, baselines } = TOWER_ENCOUNTER_PACK;
  const kind = floors[floor - 1].kind;
  const scene =
    kind === 'boss'
      ? 'towerBoss'
      : kind === 'elite'
        ? 'towerElite'
        : 'towerNormal';
  return new TowerHost({
    version: 'tower-v6-v10',
    playerId: unit.id!,
    input: reinforceBattle(
      {
        enemyPlans: enemies.plans,
        enemySources: enemies.sources,
        autoStrategy: player.autoStrategy,
        unitAppearances: {
          ...playerAppearances(player),
          ...enemies.unitAppearances,
        },
        seed,
        versions: {
          ...TOWER_V6_VERSIONS,
          contentVersion: published?.contentVersion ?? week!.version,
        },
        units: [unit, ...beasts, ...enemies.units],
        skills: [
          ...projected.skills,
          ...BEAST_SKILLS,
          ...blessingSkills,
          ...enemies.skills,
        ],
        statusDefs: [
          ...projected.statusDefs,
          ...BEAST_STATUS_DEFS,
          ...enemies.statusDefs,
        ],
      },
      slots,
      {
        id: scene,
        floor,
        referencePhysicalDef:
          baselines[realm as keyof typeof baselines].referencePhysicalDef,
        referenceMagicDef:
          baselines[realm as keyof typeof baselines].referenceMagicDef,
      },
    ),
  });
}
