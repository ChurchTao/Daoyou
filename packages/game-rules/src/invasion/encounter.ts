import type { RealmType } from '@daoyou/constants/realms';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_CONTENT,
} from '@daoyou/game-content/invasion';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { generateEnemyRoster } from '../combat/enemies/roster.js';

export function compileInvasionEncounter(
  realm: RealmType,
  wave: number,
  seed: number,
  options?: { explain?: boolean },
) {
  if (!Number.isSafeInteger(wave) || wave < 1) throw new Error('古魔波次无效');
  const { catalog, roster } = INVASION_ENEMY_CONTENT;
  const stage = roster.stages.findLast(({ fromWave }) => fromWave <= wave)!;
  const end = roster.growth.findIndex((point) => point.wave >= wave);
  const high = roster.growth[end] ?? roster.growth.at(-1)!;
  const low = end > 0 ? roster.growth[end - 1] : high;
  const fraction = end > 0 ? (wave - low.wave) / (high.wave - low.wave) : 0;
  const tail = end === -1 ? roster.tailGrowth : undefined;
  const tailSteps = tail
    ? Math.log2(1 + (wave - high.wave) / tail.interval)
    : 0;
  const growth = (stat: 'hp' | 'attack' | 'speed' | 'defense') =>
    low[stat] +
    (high[stat] - low[stat]) * fraction +
    (tail?.[stat] ?? 0) * tailSteps;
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
