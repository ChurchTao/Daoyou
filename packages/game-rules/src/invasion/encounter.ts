import type { RealmType } from '@daoyou/constants/realms';
import { earlyBaselines } from '@daoyou/game-content/combat/early-baselines';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_REVISION,
  invasionEnemyCatalog,
} from '@daoyou/game-content/invasion';
import { TOWER_ENCOUNTER_PACK } from '@daoyou/game-content/tower';
import {
  ENEMY_TRAINING_STATS,
  type EnemyTactics,
} from '@daoyou/game-domain/combat/enemies';
import { INVASION_WAVE_NAMES } from '@daoyou/game-domain/invasion';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { assembleEnemies, generateEnemy } from '../combat/enemies/generator.js';
import { compileExorcismEncounter } from '../dungeon/exorcism/encounter.js';
import { huntEnemyAttrs } from '../hunts/balance.js';

export const invasionHpMultiplier = (wave: number) => 1 + (wave - 1) * 0.08;
export const invasionAttackMultiplier = (wave: number) => 1.08 ** (wave - 1);

const HUNT_REFERENCE_WAVE = 6;
const HUNT_REFERENCE_PARTY_SIZE = 3;
const HUNT_ELITE_HP_FACTOR = 0.6;
const HUNT_ATTACK_MARGIN_FACTOR = 1.15;

function mergeTactics(adjustments: readonly EnemyTactics[]): EnemyTactics {
  const merged: EnemyTactics = Object.create(null);
  for (const adjustment of adjustments) {
    for (const [kit, rules] of Object.entries(adjustment)) {
      merged[kit] ??= Object.create(null);
      for (const [rule, change] of Object.entries(rules)) {
        merged[kit][rule] = { ...merged[kit][rule], ...change };
      }
    }
  }
  return merged;
}

export function compileInvasionEncounter(
  realm: RealmType,
  wave: number,
  formation: number,
  seed: number,
  revision = INVASION_ENEMY_REVISION,
  options?: { explain: boolean },
) {
  const { catalog, formations } = invasionEnemyCatalog(revision);
  if (
    !Number.isSafeInteger(wave) ||
    wave < 1 ||
    !Number.isInteger(formation) ||
    formation < 0 ||
    formation >= formations.groups.length
  ) {
    throw new Error('古魔波次或编排无效');
  }
  const level = getRealmStageLevel(realm, '中期');
  const earlyRealm = realm === '炼气' || realm === '筑基';
  const baseline = earlyRealm
    ? earlyBaselines[realm]
    : TOWER_ENCOUNTER_PACK.baselines[realm];
  const reference = earlyRealm
    ? compileExorcismEncounter({
        realm,
        tier: 'normal',
        stage: 1,
        bossId: 'withered_vine',
        lineageId: 'demonic',
      }).units[0].attrs
    : huntEnemyAttrs(level, 'elite', HUNT_REFERENCE_PARTY_SIZE);
  const { hp, ...base } = reference;
  delete base.mp;
  if (catalog.trainingProfiles) {
    for (const stat of ENEMY_TRAINING_STATS) delete base[stat];
  }
  const baseHp = earlyRealm
    ? hp
    : (hp * HUNT_ELITE_HP_FACTOR) / invasionHpMultiplier(HUNT_REFERENCE_WAVE);
  const attackGrowth =
    invasionAttackMultiplier(wave) *
    (earlyRealm
      ? 1
      : HUNT_ATTACK_MARGIN_FACTOR /
        invasionAttackMultiplier(HUNT_REFERENCE_WAVE));
  const phase = (wave - 1) % INVASION_WAVE_NAMES.length;
  const formationPlan = formations.groups[formation][phase];
  const bands = formations.tactics
    .filter(({ fromWave }) => wave >= fromWave)
    .map(({ adjust }) => adjust);
  const formationTactics = mergeTactics(bands);
  const leaderTactics = mergeTactics([...bands, formations.leaderTactics]);
  const { main, feature, guards, elites } = formationPlan;
  const templates = [
    main,
    ...guards,
    ...elites,
    'minion-physical',
    formation === 1 ? 'minion-spell' : 'minion-physical',
    'minion-spell',
  ];
  const mainTemplate = catalog.templates.find(({ id }) => id === main)!;
  const overrideHp =
    feature.hp === undefined
      ? 1
      : feature.hp / (mainTemplate.scale?.maxHp ?? 1);

  const entries = templates.map((templateId, slot) => {
    const leader = slot === 0;
    const scale = attackGrowth * (leader ? 1.25 : 1);
    const trainingProfile = catalog.trainingProfiles
      ? leader
        ? 'leader'
        : slot <= guards.length
          ? 'guard'
          : undefined
      : undefined;
    return generateEnemy(catalog, {
      templateId,
      unitId: `invasion.enemy.${slot}`,
      spawnKey: String(slot),
      side: 1,
      slot,
      level,
      seed,
      explain: options?.explain,
      trainingProfile,
      name: leader ? INVASION_WAVE_NAMES[phase] : undefined,
      portrait: leader ? 'icon:portrait-manifest-demonic' : undefined,
      basis: { ...base, maxHp: baseHp, maxMp: 100 + level * 10 },
      attackReference: {
        physical: baseline.referencePhysicalDef,
        magic: baseline.referenceMagicDef,
      },
      scale: {
        maxHp: invasionHpMultiplier(wave) * (leader ? (4 / 3) * overrideHp : 1),
        physicalAttackMargin: scale,
        magicAttackMargin: scale,
      },
      bindings: { protected: 'invasion.enemy.0' },
      addTraits: leader ? feature.traits : undefined,
      addKits: [
        'invasion-pressure',
        ...(leader && feature.kit ? [feature.kit] : []),
        ...(slot < 5 ? ['focus-players'] : []),
      ],
      tactics: leader ? leaderTactics : formationTactics,
    });
  });
  const encounter = assembleEnemies(entries, {
    size: 8,
    maxWithSkillTag: { seal: 1 },
    maxWithEffect: { heal: 1 },
  });
  return {
    ...encounter,
    ...(options?.explain && {
      statsTraces: Object.fromEntries(
        entries.map(({ unit, statsTrace }) => [unit.id, statsTrace]),
      ),
    }),
    skills: [...encounter.skills, ...INVASION_CARD_SKILLS],
    statusDefs: [...encounter.statusDefs, ...INVASION_CARD_STATUSES],
  };
}
