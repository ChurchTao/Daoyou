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
import { generateEnemyRoster } from '../combat/enemies/roster.js';
import { compileExorcismEncounter } from '../dungeon/exorcism/encounter.js';
import { huntEnemyAttrs } from '../hunts/balance.js';
import { invasionFormation } from './calendar.js';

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
  seed: number,
  options?: {
    revision?: string;
    week?: string;
    legacyFormation?: number;
    explain?: boolean;
  },
) {
  if (!Number.isSafeInteger(wave) || wave < 1) throw new Error('古魔波次无效');
  const content = invasionEnemyCatalog(
    options?.revision ?? INVASION_ENEMY_REVISION,
  );
  const level = getRealmStageLevel(realm, '中期');
  const encounter =
    'roster' in content
      ? compileRandomInvasion(content, wave, seed, level, options?.explain)
      : compileFixedInvasion(
          content,
          realm,
          wave,
          options?.legacyFormation ??
            (options?.week ? invasionFormation(options.week, wave) : undefined),
          seed,
          level,
          options?.explain,
        );
  return {
    ...encounter,
    skills: [...encounter.skills, ...INVASION_CARD_SKILLS],
    statusDefs: [...encounter.statusDefs, ...INVASION_CARD_STATUSES],
  };
}

type InvasionContent = ReturnType<typeof invasionEnemyCatalog>;
type AttackReference = { physical: number; magic: number };

function compileRandomInvasion(
  { catalog, roster }: Extract<InvasionContent, { roster: unknown }>,
  wave: number,
  seed: number,
  level: number,
  explain?: boolean,
) {
  const stage = roster.stages.findLast(({ fromWave }) => fromWave <= wave)!;
  const end = roster.growth.findIndex((point) => point.wave >= wave);
  const high = roster.growth[end] ?? roster.growth.at(-1)!;
  const low = end > 0 ? roster.growth[end - 1] : high;
  const fraction = end > 0 ? (wave - low.wave) / (high.wave - low.wave) : 1;
  const growth = (stat: 'hp' | 'attack' | 'speed' | 'defense') =>
    low[stat] + (high[stat] - low[stat]) * fraction;
  const waveScale = {
    hp: growth('hp'),
    attack: growth('attack'),
    speed: growth('speed'),
    defense: growth('defense'),
  };
  const encounter = generateEnemyRoster(
    catalog,
    {
      groups: stage.groups,
      maxCopies: stage.maxCopies,
      variantWeights: stage.variantWeights,
      maxWithActionTag: stage.maxWithActionTag,
    },
    {
      side: 1,
      level,
      seed,
      explain,
      unitIdPrefix: 'invasion.enemy',
      positiveAttackMargins: true,
      scale: {
        maxHp: waveScale.hp,
        healPower: waveScale.hp,
        physicalAttackMargin: waveScale.attack,
        magicAttackMargin: waveScale.attack,
        speed: waveScale.speed,
        physicalDef: waveScale.defense,
        magicDef: waveScale.defense,
      },
      addKits: ['invasion-pressure'],
    },
  );
  return { ...encounter, waveScale, stageFrom: stage.fromWave };
}

function compileFixedInvasion(
  { catalog, formations }: Extract<InvasionContent, { formations: unknown }>,
  realm: RealmType,
  wave: number,
  formation: number | undefined,
  seed: number,
  level: number,
  explain?: boolean,
) {
  if (
    formation === undefined ||
    !Number.isInteger(formation) ||
    formation < 0 ||
    formation >= formations.groups.length
  )
    throw new Error('古魔旧版编排无效');
  const earlyRealm = realm === '炼气' || realm === '筑基';
  const baseline = earlyRealm
    ? earlyBaselines[realm]
    : TOWER_ENCOUNTER_PACK.baselines[realm];
  const attackReference: AttackReference = {
    physical: baseline.referencePhysicalDef,
    magic: baseline.referenceMagicDef,
  };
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
      explain,
      trainingProfile,
      name: leader ? INVASION_WAVE_NAMES[phase] : undefined,
      portrait: leader ? 'icon:portrait-manifest-demonic' : undefined,
      basis: { ...base, maxHp: baseHp, maxMp: 100 + level * 10 },
      attackReference,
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
    waveScale: undefined,
    stageFrom: undefined,
    rejected: 0,
    ...(explain && {
      statsTraces: Object.fromEntries(
        entries.map(({ unit, statsTrace }) => [unit.id, statsTrace]),
      ),
    }),
  };
}
