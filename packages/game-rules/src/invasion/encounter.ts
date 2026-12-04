import type { RealmType } from '@daoyou/constants/realms';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_CONTENT,
} from '@daoyou/game-content/invasion';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { generateEnemyRoster } from '../combat/enemies/roster.js';

type InvasionRoster = typeof INVASION_ENEMY_CONTENT.roster;

function scaleAt(
  points: InvasionRoster['growth'],
  wave: number,
  tail?: InvasionRoster['tailGrowth'],
) {
  const end = points.findIndex((point) => point.wave >= wave);
  const high = points[end] ?? points.at(-1)!;
  const low = end > 0 ? points[end - 1] : high;
  const fraction = end > 0 ? (wave - low.wave) / (high.wave - low.wave) : 0;
  const extension = end === -1 ? tail : undefined;
  const tailSteps = extension
    ? Math.log2(1 + (wave - high.wave) / extension.interval)
    : 0;
  const growth = (stat: 'hp' | 'attack' | 'speed' | 'defense') =>
    low[stat] +
    (high[stat] - low[stat]) * fraction +
    (extension?.[stat] ?? 0) * tailSteps;
  return {
    hp: growth('hp'),
    attack: growth('attack'),
    speed: growth('speed'),
    defense: growth('defense'),
  };
}

export function compileInvasionEncounter(
  realm: RealmType,
  wave: number,
  seed: number,
  options?: { explain?: boolean },
) {
  if (!Number.isSafeInteger(wave) || wave < 1) throw new Error('古魔波次无效');
  const { catalog, roster } = INVASION_ENEMY_CONTENT;
  const stage = roster.stages.findLast(({ fromWave }) => fromWave <= wave)!;
  const waveScale = scaleAt(roster.growth, wave, roster.tailGrowth);
  const groups = stage.groups.map((group) => {
    const track = roster.rankGrowth?.[group.rank];
    if (!track) return group;
    const scale = scaleAt(track, wave);
    return {
      ...group,
      scale: {
        ...group.scale,
        maxHp: scale.hp * (group.scale?.maxHp ?? 1),
        physicalAttackMargin:
          scale.attack * (group.scale?.physicalAttackMargin ?? 1),
        magicAttackMargin: scale.attack * (group.scale?.magicAttackMargin ?? 1),
        speed: scale.speed * (group.scale?.speed ?? 1),
        physicalDef: scale.defense * (group.scale?.physicalDef ?? 1),
        magicDef: scale.defense * (group.scale?.magicDef ?? 1),
      },
    };
  });
  const encounter = generateEnemyRoster(
    catalog,
    {
      groups,
      maxCopies: stage.maxCopies,
      variantWeights: stage.variantWeights,
      maxWithActionTag: stage.maxWithActionTag,
      minWithActionTag: stage.minWithActionTag,
    },
    {
      side: 1,
      level: getRealmStageLevel(realm, '中期'),
      seed,
      explain: options?.explain,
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
      addKits: roster.addKits,
    },
  );
  return {
    ...encounter,
    waveScale,
    stageFrom: stage.fromWave,
    skills: [...encounter.skills, ...INVASION_CARD_SKILLS],
    statusDefs: [...encounter.statusDefs, ...INVASION_CARD_STATUSES],
  };
}
